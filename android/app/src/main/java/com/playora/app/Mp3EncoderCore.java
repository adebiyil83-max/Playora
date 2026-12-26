package com.playora.app;

import java.io.IOException;
import java.io.OutputStream;

import de.sciss.jump3r.mp3.BitStream;
import de.sciss.jump3r.mp3.GainAnalysis;
import de.sciss.jump3r.mp3.ID3Tag;
import de.sciss.jump3r.mp3.Lame;
import de.sciss.jump3r.mp3.LameGlobalFlags;
import de.sciss.jump3r.mp3.MPEGMode;
import de.sciss.jump3r.mp3.Presets;
import de.sciss.jump3r.mp3.Quantize;
import de.sciss.jump3r.mp3.QuantizePVT;
import de.sciss.jump3r.mp3.Reservoir;
import de.sciss.jump3r.mp3.Takehiro;
import de.sciss.jump3r.mp3.VBRTag;
import de.sciss.jump3r.mp3.Version;
import de.sciss.jump3r.mpg.Common;
import de.sciss.jump3r.mpg.Interface;
import de.sciss.jump3r.mpg.MPGLib;

/**
 * Pure-Java MP3 encoder built on Jump3r (a Java port of LAME, LGPL-2.1-or-later).
 *
 * Jump3r's own low-level facade uses javax.sound.sampled, which Android does not have.
 * This class wires the Jump3r LAME modules directly, the same way the Jump3r facade
 * wires them. It has no Android imports, so it can be compiled and tested on a desktop
 * JVM with the same jar that the Android app uses.
 *
 * Input is interleaved signed 16-bit PCM. Output is a plain sequence of MP3 frames
 * (constant bitrate, no ID3 tag), written straight to the OutputStream. MP3 tags and
 * library metadata are stored by the caller in Android MediaStore.
 */
public final class Mp3EncoderCore implements AutoCloseable {
    /** LAME quality scale: 0 = slowest/best, 9 = fastest. 5 is LAME's "good" default. */
    public static final int DEFAULT_QUALITY = 5;
    /** Sample frames handed to LAME per call. Keeps the work buffers small on a phone. */
    private static final int CHUNK_FRAMES = 8192;
    /** LAME's own advice for the output size of one call, plus the flush. */
    private static final int FLUSH_OVERHEAD_BYTES = 7200;

    private static final int[] SUPPORTED_RATES = { 8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000 };

    private final Lame lame = new Lame();
    private final LameGlobalFlags flags;
    private final int channels;
    private final int sampleRate;
    private final int bitrateKbps;
    private int[] left = new int[0];
    private int[] right = new int[0];
    private byte[] outBuf = new byte[0];
    private boolean finished;
    private boolean closed;

    /** True when LAME can encode at this sample rate (MPEG-1, MPEG-2 or MPEG-2.5). */
    public static boolean supportsSampleRate(int rate) {
        for (int r : SUPPORTED_RATES) if (r == rate) return true;
        return false;
    }

    /** Closest sample rate that LAME supports. */
    public static int nearestSupportedRate(int rate) {
        int best = SUPPORTED_RATES[0];
        int bestDiff = Math.abs(rate - best);
        for (int r : SUPPORTED_RATES) {
            int d = Math.abs(rate - r);
            if (d < bestDiff) { best = r; bestDiff = d; }
        }
        return best;
    }

    /** Highest constant bitrate allowed by the MP3 standard at this sample rate. */
    public static int maxBitrateFor(int sampleRate) {
        if (sampleRate >= 32000) return 320;
        if (sampleRate >= 16000) return 160;
        return 56;
    }

    /** Clamp the user's bitrate choice to what the MP3 standard allows at this rate. */
    public static int clampBitrate(int sampleRate, int requestedKbps) {
        int b = requestedKbps <= 0 ? 192 : requestedKbps;
        int max = maxBitrateFor(sampleRate);
        if (b > max) b = max;
        if (b < 32) b = Math.min(32, max);
        return b;
    }

    public Mp3EncoderCore(int sampleRate, int channels, int bitrateKbps) throws IOException {
        this(sampleRate, channels, bitrateKbps, DEFAULT_QUALITY);
    }

    public Mp3EncoderCore(int sampleRate, int channels, int bitrateKbps, int quality) throws IOException {
        if (!supportsSampleRate(sampleRate)) {
            throw new IOException("MP3 encoding does not support " + sampleRate + " Hz audio");
        }
        if (channels != 1 && channels != 2) {
            throw new IOException("MP3 encoding supports mono and stereo audio only");
        }
        this.channels = channels;
        this.sampleRate = sampleRate;
        this.bitrateKbps = clampBitrate(sampleRate, bitrateKbps);

        GainAnalysis gain = new GainAnalysis();
        BitStream bits = new BitStream();
        Presets presets = new Presets();
        QuantizePVT quantizePvt = new QuantizePVT();
        Quantize quantize = new Quantize();
        VBRTag vbr = new VBRTag();
        Version version = new Version();
        ID3Tag id3 = new ID3Tag();
        Reservoir reservoir = new Reservoir();
        Takehiro takehiro = new Takehiro();
        MPGLib mpg = new MPGLib();
        Interface decoderInterface = new Interface();
        Common common = new Common();

        // Same wiring as Jump3r's own low-level LameEncoder.
        lame.setModules(gain, bits, presets, quantizePvt, quantize, vbr, version, id3, mpg);
        bits.setModules(gain, mpg, version, vbr);
        id3.setModules(bits, version);
        presets.setModules(lame);
        quantize.setModules(bits, reservoir, quantizePvt, takehiro);
        quantizePvt.setModules(takehiro, reservoir, lame.enc.psy);
        reservoir.setModules(bits);
        takehiro.setModules(quantizePvt);
        vbr.setModules(lame, bits, version);
        mpg.setModules(decoderInterface, common);
        decoderInterface.setModules(vbr, common);

        flags = lame.lame_init();
        if (flags == null) throw new IOException("The MP3 encoder could not start");
        flags.num_channels = channels;
        flags.in_samplerate = sampleRate;
        flags.mode = channels == 1 ? MPEGMode.MONO : MPEGMode.JOINT_STEREO;
        flags.brate = this.bitrateKbps;
        flags.quality = Math.max(0, Math.min(9, quality));
        // Plain MP3 frames only: no leading ID3 block and no Xing frame (no seeking index needed).
        id3.id3tag_init(flags);
        flags.write_id3tag_automatic = false;
        flags.bWriteVbrTag = false;
        flags.findReplayGain = false;
        int rc = lame.lame_init_params(flags);
        if (rc < 0) {
            close();
            throw new IOException("The MP3 encoder cannot encode " + channels + " channel(s) at "
                    + sampleRate + " Hz and " + this.bitrateKbps + " kbps");
        }
    }

    public int getSampleRate() { return sampleRate; }
    public int getChannels() { return channels; }
    public int getBitrateKbps() { return bitrateKbps; }

    /**
     * Encode interleaved signed 16-bit PCM. {@code frames} is the number of sample frames
     * (for stereo, pcm has frames * 2 samples).
     */
    public void encode(short[] pcm, int frames, OutputStream out) throws IOException {
        requireOpen();
        if (finished) throw new IOException("The MP3 encoder has already been finished");
        if (frames <= 0) return;
        if (pcm.length < frames * channels) throw new IOException("PCM buffer is smaller than the frame count");
        for (int from = 0; from < frames; from += CHUNK_FRAMES) {
            int count = Math.min(CHUNK_FRAMES, frames - from);
            if (left.length < count) {
                left = new int[count];
                right = new int[count];
            }
            if (channels == 1) {
                for (int i = 0; i < count; i++) left[i] = pcm[from + i] << 16;
                int made = lame.lame_encode_buffer_int(flags, left, left, count, ensureOut(count), 0, outBuf.length);
                if (made < 0) throw new IOException("MP3 encoding failed with code " + made);
                if (made > 0) out.write(outBuf, 0, made);
            } else {
                for (int i = 0; i < count; i++) {
                    int at = (from + i) * 2;
                    left[i] = pcm[at] << 16;
                    right[i] = pcm[at + 1] << 16;
                }
                int made = lame.lame_encode_buffer_int(flags, left, right, count, ensureOut(count), 0, outBuf.length);
                if (made < 0) throw new IOException("MP3 encoding failed with code " + made);
                if (made > 0) out.write(outBuf, 0, made);
            }
        }
    }

    /** Write the frames still held by the encoder and release it. Call once after the last PCM. */
    public void finish(OutputStream out) throws IOException {
        requireOpen();
        if (finished) return;
        finished = true;
        if (outBuf.length < FLUSH_OVERHEAD_BYTES) outBuf = new byte[FLUSH_OVERHEAD_BYTES];
        int made = lame.lame_encode_flush(flags, outBuf, 0, outBuf.length);
        if (made < 0) throw new IOException("The MP3 encoder could not finish with code " + made);
        if (made > 0) out.write(outBuf, 0, made);
        out.flush();
    }

    private byte[] ensureOut(int frames) {
        int need = frames * 5 / 4 + FLUSH_OVERHEAD_BYTES;
        if (outBuf.length < need) outBuf = new byte[need];
        return outBuf;
    }

    private void requireOpen() throws IOException {
        if (closed) throw new IOException("The MP3 encoder is closed");
    }

    @Override
    public void close() {
        if (closed) return;
        closed = true;
        if (flags != null) {
            try { lame.lame_close(flags); } catch (Throwable ignored) { }
        }
        left = new int[0];
        right = new int[0];
        outBuf = new byte[0];
    }
}
