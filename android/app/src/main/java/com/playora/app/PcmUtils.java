package com.playora.app;

/**
 * Small pure-Java PCM helpers for the MP3 converter. No Android imports, so they can be
 * compiled and tested on a desktop JVM.
 */
public final class PcmUtils {
    private PcmUtils() { }

    /**
     * Downmix interleaved 16-bit PCM with more than two channels to stereo (or to mono when
     * targetChannels is 1). Left keeps channel 0, right keeps channel 1. Every other channel
     * is mixed equally into both at half level. Values are clamped, never wrapped.
     */
    public static short[] downmix(short[] in, int frames, int inChannels, int outChannels) {
        if (outChannels != 1 && outChannels != 2) throw new IllegalArgumentException("outChannels must be 1 or 2");
        if (inChannels <= outChannels) return in;
        short[] out = new short[frames * outChannels];
        for (int i = 0; i < frames; i++) {
            int at = i * inChannels;
            long l = in[at];
            long r = in[at + 1];
            long extra = 0;
            for (int c = 2; c < inChannels; c++) extra += in[at + c];
            l += extra / 2;
            r += extra / 2;
            if (outChannels == 1) {
                out[i] = clamp((l + r) / 2);
            } else {
                out[2 * i] = clamp(l);
                out[2 * i + 1] = clamp(r);
            }
        }
        return out;
    }

    private static short clamp(long v) {
        if (v > 32767) return 32767;
        if (v < -32768) return -32768;
        return (short) v;
    }

    /**
     * Streaming linear resampler for interleaved 16-bit PCM. Use it only when the decoded
     * sample rate is one that LAME cannot encode. It keeps its place between calls, so audio
     * is continuous across decoder buffers.
     */
    public static final class Resampler {
        private final double step; // input frames per output frame
        private final int channels;
        private double pos;
        private boolean started;
        private final int[] last;

        public Resampler(int inRate, int outRate, int channels) {
            if (inRate <= 0 || outRate <= 0) throw new IllegalArgumentException("rates must be positive");
            if (channels != 1 && channels != 2) throw new IllegalArgumentException("channels must be 1 or 2");
            this.step = inRate / (double) outRate;
            this.channels = channels;
            this.last = new int[channels];
        }

        /** Feed one decoded chunk. Returns the resampled chunk (may be empty). */
        public short[] process(short[] in, int frames) {
            if (frames <= 0) return new short[0];
            if (!started) {
                for (int c = 0; c < channels; c++) last[c] = in[c];
                started = true;
                pos = 0;
            }
            // The virtual input is [last frame, in[0], in[1], ... in[frames-1]].
            // A position t maps to the virtual frame at index t, interpolated between
            // floor(t) and floor(t)+1. Index k maps to in[k-1] for k >= 1.
            int maxOut = (int) Math.ceil((frames + 1) / step) + 2;
            short[] out = new short[maxOut * channels];
            int outFrames = 0;
            while (pos <= frames - 1) {
                int i0 = (int) Math.floor(pos);
                double f = pos - i0;
                for (int c = 0; c < channels; c++) {
                    int a = i0 == 0 ? last[c] : in[(i0 - 1) * channels + c];
                    int b = in[i0 * channels + c];
                    double v = a + (b - a) * f;
                    long r = Math.round(v);
                    if (r > 32767) r = 32767;
                    if (r < -32768) r = -32768;
                    out[outFrames * channels + c] = (short) r;
                }
                outFrames++;
                pos += step;
            }
            for (int c = 0; c < channels; c++) last[c] = in[(frames - 1) * channels + c];
            pos -= (frames - 1);
            if (outFrames * channels == out.length) return out;
            short[] trimmed = new short[outFrames * channels];
            System.arraycopy(out, 0, trimmed, 0, trimmed.length);
            return trimmed;
        }
    }
}
