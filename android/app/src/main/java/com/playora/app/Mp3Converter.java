package com.playora.app;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;

/**
 * Real video-to-MP3 conversion for Android.
 *
 * Android has an MP3 decoder but no MP3 encoder. This converter:
 *   1. opens the video with MediaExtractor and picks its audio track,
 *   2. decodes that audio stream to 16-bit PCM with MediaCodec (AAC, MP3, Opus, Vorbis,
 *      FLAC, PCM and every other codec this phone can decode),
 *   3. downmixes more than two channels to stereo, and resamples only when the decoded rate
 *      is one LAME cannot encode,
 *   4. encodes the PCM to real MP3 frames with Jump3r (pure-Java LAME) at the chosen bitrate,
 *   5. verifies the written file before the caller saves it.
 *
 * The original video is read only. It is never changed or deleted.
 * Large files are streamed buffer by buffer, so memory stays small.
 */
public final class Mp3Converter {
    private static final int PCM_16BIT = AudioFormat.ENCODING_PCM_16BIT;
    private static final long TIMEOUT_US = 10_000L;
    /** Turns with no decoder input or output before the conversion gives up. */
    private static final int MAX_IDLE_TURNS = 1500;

    private Mp3Converter() { }

    /** Progress and cancel hook. Both methods may be called from the conversion thread. */
    public interface Listener {
        /** percent is 0..98 during conversion, or -1 when the percentage cannot be measured. */
        void onProgress(int percent, String stage);
        boolean isCancelled();
    }

    public static final class Result {
        public long durationMs;
        public int sampleRate;
        public int channels;
        public int bitrateKbps;
        public long frames;
    }

    /** Thrown when the user cancels. The caller deletes the partial file. */
    public static final class CancelledException extends IOException {
        public CancelledException() { super("Conversion cancelled"); }
    }

    /**
     * Convert the audio stream of {@code source} to MP3 in {@code output}.
     * Throws CancelledException on cancel and IOException with a user-readable reason on failure.
     */
    public static Result convert(Context context, Uri source, File output, int requestedBitrateKbps, Listener listener)
            throws IOException, CancelledException {
        if (source == null) throw new IOException("The video location is missing.");
        if (output == null) throw new IOException("The MP3 output location is missing.");

        MediaExtractor extractor = new MediaExtractor();
        MediaCodec decoder = null;
        Mp3EncoderCore encoder = null;
        OutputStream out = null;
        boolean ok = false;
        try {
            checkCancelled(listener);
            openSource(context, source, extractor);

            int trackIndex = -1;
            MediaFormat trackFormat = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    trackIndex = i;
                    trackFormat = f;
                    break;
                }
            }
            if (trackIndex < 0 || trackFormat == null) {
                throw new IOException("This video has no audio track, so there is nothing to convert.");
            }
            String sourceMime = trackFormat.getString(MediaFormat.KEY_MIME);
            extractor.selectTrack(trackIndex);

            long durationUs = 0;
            try {
                if (trackFormat.containsKey(MediaFormat.KEY_DURATION)) {
                    durationUs = trackFormat.getLong(MediaFormat.KEY_DURATION);
                }
            } catch (Throwable ignored) { }
            if (durationUs <= 0) durationUs = probeDurationUs(context, source);
            if (durationUs < 0) durationUs = 0;

            try {
                decoder = MediaCodec.createDecoderByType(sourceMime == null ? "" : sourceMime);
            } catch (Throwable t) {
                throw new IOException("This phone cannot decode " + readableMime(sourceMime)
                        + " audio. The video was not changed.");
            }
            try {
                trackFormat.setInteger(MediaFormat.KEY_PCM_ENCODING, PCM_16BIT);
            } catch (Throwable ignored) { }
            try {
                decoder.configure(trackFormat, null, null, 0);
                decoder.start();
            } catch (Throwable t) {
                throw new IOException("This phone cannot decode " + readableMime(sourceMime)
                        + " audio: " + safeMessage(t));
            }
            report(listener, 0, "Reading the audio track…");

            out = new BufferedOutputStream(new FileOutputStream(output), 128 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

            boolean inputDone = false;
            boolean done = false;
            boolean moved = true;
            int idle = 0;
            long totalFrames = 0;
            long lastReportAt = 0;
            int srcChannels = 0;
            int srcRate = 0;
            int encChannels = 0;
            PcmUtils.Resampler resampler = null;

            while (!done) {
                checkCancelled(listener);
                long waitUs = moved ? 0 : TIMEOUT_US;
                moved = false;

                // 1. Feed compressed audio samples into the decoder.
                if (!inputDone) {
                    int inIndex = decoder.dequeueInputBuffer(0);
                    if (inIndex >= 0) {
                        ByteBuffer ib = decoder.getInputBuffer(inIndex);
                        int size = ib == null ? -1 : extractor.readSampleData(ib, 0);
                        if (size < 0) {
                            decoder.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            long pts = extractor.getSampleTime();
                            decoder.queueInputBuffer(inIndex, 0, size, Math.max(0, pts), 0);
                            extractor.advance();
                        }
                        moved = true;
                    }
                }

                // 2. Take one decoded buffer.
                int index;
                try {
                    index = decoder.dequeueOutputBuffer(info, waitUs);
                } catch (Throwable t) {
                    throw new IOException("The audio decoder failed: " + safeMessage(t));
                }
                if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED || (index >= 0 && encoder == null)) {
                    MediaFormat outFmt = decoder.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                        try {
                            int enc = outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING);
                            if (enc != PCM_16BIT) {
                                throw new IOException("The audio decoder returned an unsupported sample format (" + enc + ").");
                            }
                        } catch (IOException e) {
                            throw e;
                        } catch (Throwable ignored) { }
                    }
                    int nowRate = 0, nowChannels = 0;
                    try {
                        nowRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                        nowChannels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    } catch (Throwable ignored) { }
                    if (encoder == null) {
                        if (nowRate <= 0 || nowChannels < 1 || nowChannels > 8) {
                            throw new IOException("The video's audio has an unsupported shape ("
                                    + nowChannels + " channels at " + nowRate + " Hz).");
                        }
                        srcRate = nowRate;
                        srcChannels = nowChannels;
                        encChannels = nowChannels == 1 ? 1 : 2;
                        int targetRate = Mp3EncoderCore.supportsSampleRate(nowRate)
                                ? nowRate : Mp3EncoderCore.nearestSupportedRate(nowRate);
                        if (targetRate != nowRate) {
                            resampler = new PcmUtils.Resampler(nowRate, targetRate, encChannels);
                        }
                        encoder = new Mp3EncoderCore(targetRate, encChannels, requestedBitrateKbps);
                    } else if (nowRate != srcRate || nowChannels != srcChannels) {
                        throw new IOException("The audio format changed during conversion.");
                    }
                    moved = true;
                }

                if (index >= 0) {
                    moved = true;
                    boolean eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    if (info.size > 0 && encoder != null) {
                        ByteBuffer data = decoder.getOutputBuffer(index);
                        if (data != null) {
                            data.position(info.offset);
                            data.limit(info.offset + info.size);
                            ShortBuffer shorts = data.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
                            int available = shorts.remaining();
                            int frames = srcChannels > 0 ? available / srcChannels : 0;
                            if (frames > 0) {
                                short[] pcm = new short[frames * srcChannels];
                                shorts.get(pcm, 0, pcm.length);
                                short[] ready = pcm;
                                int readyFrames = frames;
                                if (srcChannels > encChannels) {
                                    ready = PcmUtils.downmix(pcm, frames, srcChannels, encChannels);
                                }
                                if (resampler != null) {
                                    ready = resampler.process(ready, readyFrames);
                                    readyFrames = ready.length / encChannels;
                                }
                                if (readyFrames > 0) {
                                    encoder.encode(ready, readyFrames, out);
                                    totalFrames += readyFrames;
                                }
                                long nowMs = System.currentTimeMillis();
                                if (durationUs > 0) {
                                    long ptsUs = Math.max(0, info.presentationTimeUs);
                                    if (nowMs - lastReportAt >= 150 || ptsUs >= durationUs) {
                                        lastReportAt = nowMs;
                                        int pct = (int) Math.max(0, Math.min(95, ptsUs * 95 / durationUs));
                                        report(listener, pct, "Encoding MP3… " + pct + "%");
                                    }
                                } else if (lastReportAt == 0) {
                                    // The percentage cannot be measured for this file.
                                    lastReportAt = nowMs;
                                    report(listener, -1, "Encoding MP3…");
                                }
                            }
                        }
                    }
                    decoder.releaseOutputBuffer(index, false);
                    if (eos) done = true;
                }

                if (moved) idle = 0;
                else if (++idle > MAX_IDLE_TURNS) {
                    throw new IOException("The audio decoder stopped responding. The video may use an unsupported audio codec.");
                }
            }

            if (encoder == null || totalFrames == 0) {
                throw new IOException("No audio could be decoded from this video.");
            }
            checkCancelled(listener);
            report(listener, 96, "Finishing the MP3 file…");
            encoder.finish(out);
            out.flush();
            out.close();
            out = null;

            int outRate = encoder.getSampleRate();
            Result result = new Result();
            result.frames = totalFrames;
            result.sampleRate = outRate;
            result.channels = encoder.getChannels();
            result.bitrateKbps = encoder.getBitrateKbps();
            result.durationMs = Math.round(totalFrames * 1000.0 / Math.max(1, outRate));
            // Use the real stream duration when it is known and sensible.
            long streamMs = durationUs > 0 ? Math.round(durationUs / 1000.0) : 0;
            if (streamMs > 0 && Math.abs(streamMs - result.durationMs) < 3000) result.durationMs = streamMs;

            report(listener, 98, "Checking the MP3 file…");
            checkCancelled(listener);
            if (!verifyMp3(output)) {
                throw new IOException("The MP3 file failed its check after writing. It was not saved.");
            }
            ok = true;
            return result;
        } finally {
            if (out != null) { try { out.close(); } catch (Throwable ignored) { } }
            if (encoder != null) { try { encoder.close(); } catch (Throwable ignored) { } }
            stopAndRelease(decoder);
            try { extractor.release(); } catch (Throwable ignored) { }
            if (!ok) { try { if (output != null && output.exists()) output.delete(); } catch (Throwable ignored) { } }
        }
    }

    private static void openSource(Context context, Uri source, MediaExtractor extractor) throws IOException {
        try {
            extractor.setDataSource(context, source, null);
            return;
        } catch (Throwable first) {
            // Some providers need an explicit file descriptor.
            AssetFileDescriptor afd = null;
            try {
                afd = context.getContentResolver().openAssetFileDescriptor(source, "r");
                if (afd == null) throw first;
                long len = afd.getLength();
                if (len >= 0) {
                    extractor.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), len);
                } else {
                    extractor.setDataSource(afd.getFileDescriptor());
                }
            } catch (Throwable second) {
                throw new IOException("The video could not be opened. The file may have moved, or PLAYORA may no longer have access to it. ("
                        + safeMessage(second) + ")");
            } finally {
                try { if (afd != null) afd.close(); } catch (Throwable ignored) { }
            }
        }
    }

    private static long probeDurationUs(Context context, Uri source) {
        MediaMetadataRetriever mmr = null;
        try {
            mmr = new MediaMetadataRetriever();
            mmr.setDataSource(context, source);
            String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (d != null && !d.isEmpty()) return Long.parseLong(d) * 1000L;
        } catch (Throwable ignored) { }
        finally { try { if (mmr != null) mmr.release(); } catch (Throwable ignored) { } }
        return 0;
    }

    private static String readableMime(String mime) {
        if (mime == null || mime.isEmpty()) return "the";
        String s = mime.startsWith("audio/") ? mime.substring(6) : mime;
        return s.toUpperCase(java.util.Locale.US);
    }

    private static String safeMessage(Throwable t) {
        String m = t == null ? "" : t.getMessage();
        return m == null || m.isEmpty() ? "unknown error" : m;
    }

    private static void checkCancelled(Listener listener) throws CancelledException {
        if (listener != null && listener.isCancelled()) throw new CancelledException();
    }

    private static void report(Listener listener, int percent, String stage) {
        if (listener == null) return;
        try { listener.onProgress(percent, stage); } catch (Throwable ignored) { }
    }

    private static void stopAndRelease(MediaCodec codec) {
        if (codec == null) return;
        try { codec.stop(); } catch (Throwable ignored) { }
        try { codec.release(); } catch (Throwable ignored) { }
    }

    /** True when the first bytes start like an MP3: an ID3 tag or an MPEG audio frame. */
    public static boolean looksLikeMp3(File file) {
        if (file == null || !file.isFile()) return false;
        byte[] head = new byte[4];
        int read = 0;
        try (InputStream in = new FileInputStream(file)) {
            read = in.read(head);
        } catch (IOException e) {
            return false;
        }
        if (read < 3) return false;
        if (head[0] == 'I' && head[1] == 'D' && head[2] == '3') return true;
        int b0 = head[0] & 0xFF, b1 = head[1] & 0xFF;
        return b0 == 0xFF && (b1 & 0xE0) == 0xE0 && (b1 & 0x06) != 0;
    }

    /**
     * Check the finished file before it is saved: it must have a real MP3 header, and Android's
     * own media framework must see an audio/mpeg track and read at least one sample from it.
     * This rejects empty and corrupted files, and files that are not MP3.
     */
    public static boolean verifyMp3(File file) {
        if (file == null || !file.isFile() || file.length() < 512) return false;
        if (!looksLikeMp3(file)) return false;
        MediaExtractor check = new MediaExtractor();
        try {
            check.setDataSource(file.getAbsolutePath());
            int track = -1;
            for (int i = 0; i < check.getTrackCount(); i++) {
                MediaFormat f = check.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if ("audio/mpeg".equals(mime)) { track = i; break; }
            }
            if (track < 0) return false;
            check.selectTrack(track);
            ByteBuffer buf = ByteBuffer.allocate(64 * 1024);
            int n = check.readSampleData(buf, 0);
            return n > 0;
        } catch (Throwable t) {
            return false;
        } finally {
            try { check.release(); } catch (Throwable ignored) { }
        }
    }
}
