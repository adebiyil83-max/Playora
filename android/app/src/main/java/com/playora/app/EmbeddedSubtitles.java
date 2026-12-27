package com.playora.app;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Pure-Java reader for subtitle tracks inside Matroska (MKV/WebM) and MP4/MOV files.
 *
 * It reads the container itself instead of using MediaExtractor, so subtitles are still
 * found when the device media extractor cannot open a video or audio codec in the file
 * (common with downloaded MKV movies: AC3, EAC3, DTS, HEVC and 10-bit video).
 *
 * Supported text tracks:
 *  - Matroska: S_TEXT/UTF8, S_TEXT/ASCII, S_TEXT/SSA, S_TEXT/ASS, S_TEXT/WEBVTT,
 *    D_WEBVTT/SUBTITLES.
 *  - MP4/MOV: tx3g (timed text), QuickTime text, wvtt (WebVTT in MP4).
 * Bitmap subtitle tracks (PGS, VobSub, DVB) are detected and skipped because they are images.
 */
public final class EmbeddedSubtitles {

    private EmbeddedSubtitles() { }

    /** Random-access byte source. On Android this is backed by a content file channel. */
    public interface Source {
        long length() throws IOException;
        int read(long pos, byte[] dst, int off, int len) throws IOException;
    }

    public static final class FileSource implements Source {
        private final RandomAccessFile raf;
        private final long len;
        public FileSource(File f) throws IOException {
            raf = new RandomAccessFile(f, "r");
            len = raf.length();
        }
        @Override public long length() { return len; }
        @Override public int read(long pos, byte[] dst, int off, int len2) throws IOException {
            if (pos < 0 || pos >= len || len2 <= 0) return -1;
            int want = (int) Math.min(len2, len - pos);
            raf.seek(pos);
            return raf.read(dst, off, want);
        }
        public void close() { try { raf.close(); } catch (Throwable t) { } }
    }

    public static final class Cue {
        public final double start;
        public final double end;
        public final String text;
        public Cue(double start, double end, String text) {
            this.start = start;
            this.end = end;
            this.text = text;
        }
    }

    public static final class Track {
        public final int index;
        public final String format;
        public final String language;
        public final String label;
        public final List<Cue> cues;
        public Track(int index, String format, String language, String label, List<Cue> cues) {
            this.index = index;
            this.format = format;
            this.language = language;
            this.label = label;
            this.cues = cues;
        }
    }

    /** Read every supported text subtitle track in the file. Never throws for bad data. */
    public static List<Track> read(Source src) {
        List<Track> out = new ArrayList<>();
        try {
            long len = src.length();
            if (len < 16) return out;
            R r = new R(src);
            byte[] head = new byte[16];
            int n = src.read(0, head, 0, 16);
            if (n < 8) return out;
            if ((head[0] & 0xFF) == 0x1A && (head[1] & 0xFF) == 0x45 && (head[2] & 0xFF) == 0xDF && (head[3] & 0xFF) == 0xA3) {
                readMatroska(r, len, out);
            } else if (isMp4Header(head, n)) {
                readMp4(r, len, out);
            }
        } catch (Throwable t) {
            // Keep whatever tracks were already decoded.
        }
        // Remove empty tracks and give every remaining track a stable, unique index.
        List<Track> clean = new ArrayList<>();
        int idx = 0;
        for (Track t : out) {
            if (t == null || t.cues == null || t.cues.isEmpty()) continue;
            clean.add(new Track(idx++, t.format, t.language, t.label, t.cues));
        }
        return clean;
    }

    private static boolean isMp4Header(byte[] b, int n) {
        if (n < 8) return false;
        String t = new String(b, 4, 4, StandardCharsets.ISO_8859_1);
        return "ftyp".equals(t) || "moov".equals(t) || "mdat".equals(t) || "free".equals(t)
                || "wide".equals(t) || "skip".equals(t) || "styp".equals(t);
    }

    // =====================================================================
    // Shared low-level helpers
    // =====================================================================

    private static final class R {
        final Source s;
        final long len;
        R(Source s) throws IOException { this.s = s; this.len = s.length(); }
        boolean ok(long pos, long count) { return pos >= 0 && count >= 0 && pos + count <= len; }
        int u8(long pos) {
            if (!ok(pos, 1)) return -1;
            byte[] b = new byte[1];
            try { int n = s.read(pos, b, 0, 1); return n == 1 ? (b[0] & 0xFF) : -1; } catch (IOException e) { return -1; }
        }
        int u16(long pos) {
            if (!ok(pos, 2)) return -1;
            byte[] b = new byte[2];
            try { int n = s.read(pos, b, 0, 2); if (n != 2) return -1; return ((b[0] & 0xFF) << 8) | (b[1] & 0xFF); } catch (IOException e) { return -1; }
        }
        long u32(long pos) {
            if (!ok(pos, 4)) return -1;
            byte[] b = new byte[4];
            try { int n = s.read(pos, b, 0, 4); if (n != 4) return -1; return ((long) (b[0] & 0xFF) << 24) | ((long) (b[1] & 0xFF) << 16) | ((long) (b[2] & 0xFF) << 8) | (b[3] & 0xFF); } catch (IOException e) { return -1; }
        }
        long u64(long pos) {
            long hi = u32(pos);
            long lo = u32(pos + 4);
            if (hi < 0 || lo < 0) return -1;
            return (hi << 32) | (lo & 0xFFFFFFFFL);
        }
        byte[] bytes(long pos, int count) {
            if (count <= 0 || !ok(pos, count)) return new byte[0];
            byte[] b = new byte[count];
            int off = 0;
            try {
                while (off < count) {
                    int n = s.read(pos + off, b, off, count - off);
                    if (n <= 0) break;
                    off += n;
                }
            } catch (IOException e) { return new byte[0]; }
            if (off < count) {
                byte[] cut = new byte[off];
                System.arraycopy(b, 0, cut, 0, off);
                return cut;
            }
            return b;
        }
        String str(long pos, int count) {
            return new String(bytes(pos, count), StandardCharsets.UTF_8).trim();
        }
    }

    /** Small cursor over an in-memory buffer (used for CodecPrivate and MP4 samples). */
    private static final class Cur {
        final byte[] b;
        int p;
        final int end;
        Cur(byte[] b) { this(b, 0, b.length); }
        Cur(byte[] b, int start, int end) { this.b = b; this.p = Math.max(0, start); this.end = Math.min(b.length, end); }
        int remaining() { return Math.max(0, end - p); }
        int u8() { return p < end ? (b[p++] & 0xFF) : -1; }
        int u16() { int a = u8(), c = u8(); return (a < 0 || c < 0) ? -1 : ((a << 8) | c); }
        long u32() {
            long a = u8(), c = u8(), d = u8(), e = u8();
            if (a < 0 || c < 0 || d < 0 || e < 0) return -1;
            return (a << 24) | (c << 16) | (d << 8) | e;
        }
        long s64() {
            long hi = u32(), lo = u32();
            if (hi < 0 || lo < 0) return -1;
            return (hi << 32) | (lo & 0xFFFFFFFFL);
        }
        void skip(long n) { p = (int) Math.min(end, p + Math.max(0, n)); }
        byte[] take(int n) {
            n = Math.min(Math.max(0, n), remaining());
            byte[] out = new byte[n];
            System.arraycopy(b, p, out, 0, n);
            p += n;
            return out;
        }
    }

    private static String cleanText(String t) {
        if (t == null) return "";
        String s = t.replace("\uFEFF", "").replace("\u0000", "");
        s = s.replace("\r\n", "\n").replace('\r', '\n');
        // Trim blank lines around the text.
        while (s.startsWith("\n")) s = s.substring(1);
        while (s.endsWith("\n")) s = s.substring(0, s.length() - 1);
        return s.trim();
    }

    private static double hmsToSec(String raw) {
        try {
            String s = raw.trim().replace(',', '.').replaceAll("[a-zA-Z].*$", "").trim();
            String[] p = s.split(":");
            if (p.length == 3) return Integer.parseInt(p[0].trim()) * 3600.0 + Integer.parseInt(p[1].trim()) * 60.0 + Double.parseDouble(p[2].trim());
            if (p.length == 2) return Integer.parseInt(p[0].trim()) * 60.0 + Double.parseDouble(p[1].trim());
            if (p.length == 1 && !p[0].isEmpty()) return Double.parseDouble(p[0].trim());
        } catch (Throwable t) { }
        return -1;
    }

    static String languageFullName(String code) {
        if (code == null) return "";
        String c = code.trim().toLowerCase(Locale.US);
        if (c.isEmpty() || "und".equals(c) || "unk".equals(c) || "unknown".equals(c)) return "";
        switch (c) {
            case "en": case "eng": case "english": return "English";
            case "fr": case "fre": case "fra": case "french": return "French";
            case "es": case "spa": case "spanish": case "castilian": return "Spanish";
            case "de": case "ger": case "deu": case "german": return "German";
            case "it": case "ita": case "italian": return "Italian";
            case "pt": case "por": case "portuguese": return "Portuguese";
            case "ar": case "ara": case "arabic": return "Arabic";
            case "hi": case "hin": case "hindi": return "Hindi";
            case "ru": case "rus": case "russian": return "Russian";
            case "zh": case "chi": case "zho": case "chinese": return "Chinese";
            case "ja": case "jpn": case "japanese": return "Japanese";
            case "ko": case "kor": case "korean": return "Korean";
            case "nl": case "dut": case "nld": case "dutch": return "Dutch";
            case "tr": case "tur": case "turkish": return "Turkish";
            case "pl": case "pol": case "polish": return "Polish";
            case "sv": case "swe": case "swedish": return "Swedish";
            case "da": case "dan": case "danish": return "Danish";
            case "fi": case "fin": case "finnish": return "Finnish";
            case "no": case "nor": case "nb": case "nob": case "norwegian": return "Norwegian";
            case "cs": case "cze": case "ces": case "czech": return "Czech";
            case "el": case "gre": case "ell": case "greek": return "Greek";
            case "he": case "heb": case "iw": case "hebrew": return "Hebrew";
            case "fa": case "per": case "fas": case "persian": return "Persian";
            case "id": case "ind": case "indonesian": return "Indonesian";
            case "ms": case "may": case "msa": case "malay": return "Malay";
            case "th": case "tha": case "thai": return "Thai";
            case "vi": case "vie": case "vietnamese": return "Vietnamese";
            case "uk": case "ukr": case "ukrainian": return "Ukrainian";
            case "ro": case "rum": case "ron": case "romanian": return "Romanian";
            case "hu": case "hun": case "hungarian": return "Hungarian";
            case "bg": case "bul": case "bulgarian": return "Bulgarian";
            case "sr": case "srp": case "serbian": return "Serbian";
            case "hr": case "hrv": case "croatian": return "Croatian";
            case "sk": case "slo": case "slk": case "slovak": return "Slovak";
            case "sl": case "slv": case "slovenian": return "Slovenian";
            case "et": case "est": case "estonian": return "Estonian";
            case "lv": case "lav": case "latvian": return "Latvian";
            case "lt": case "lit": case "lithuanian": return "Lithuanian";
            case "sq": case "alb": case "sqi": case "albanian": return "Albanian";
            case "bs": case "bos": case "bosnian": return "Bosnian";
            case "mk": case "mac": case "mkd": case "macedonian": return "Macedonian";
            default: return code.trim();
        }
    }

    // =====================================================================
    // Matroska / WebM (EBML)
    // =====================================================================

    private static final long ID_SEGMENT = 0x18538067L;
    private static final long ID_INFO = 0x1549A966L;
    private static final long ID_TIMESTAMP_SCALE = 0x2AD7B1L;
    private static final long ID_TRACKS = 0x1654AE6BL;
    private static final long ID_TRACK_ENTRY = 0xAE;
    private static final long ID_TRACK_NUMBER = 0xD7L;
    private static final long ID_TRACK_TYPE = 0x83L;
    private static final long ID_CODEC_ID = 0x86L;
    private static final long ID_CODEC_PRIVATE = 0x63A2L;
    private static final long ID_LANGUAGE = 0x22B59CL;
    private static final long ID_LANGUAGE_IETF = 0x22B59DL;
    private static final long ID_NAME = 0x536EL;
    private static final long ID_FLAG_DEFAULT = 0x88L;
    private static final long ID_CLUSTER = 0x1F43B675L;
    private static final long ID_CLUSTER_TIME = 0xE7L;
    private static final long ID_SIMPLE_BLOCK = 0xA3L;
    private static final long ID_BLOCK_GROUP = 0xA0L;
    private static final long ID_BLOCK = 0xA1L;
    private static final long ID_BLOCK_DURATION = 0x9BL;

    private static final class MbTrack {
        long number;
        long type;
        String codecId = "";
        String languageCode = "";
        String language = "";
        String name = "";
        byte[] codecPrivate = new byte[0];
        boolean isDefault;
        final List<MbBlock> blocks = new ArrayList<>();
        int order;
    }

    private static final class MbBlock {
        final long timeNs;
        final byte[] data;
        long durationNs;
        MbBlock(long timeNs, byte[] data) { this.timeNs = timeNs; this.data = data; }
    }

    private static final class Ebml {
        long id;
        long data;
        long size; // -1 = unknown
        long next; // -1 = unknown
    }

    private static Ebml readEbml(R r, long pos, long limit) {
        if (pos < 0 || pos >= limit) return null;
        int b = r.u8(pos);
        if (b < 0) return null;
        int idMask = 0x80, idLen = 1;
        while (idLen <= 4 && (b & idMask) == 0) { idMask >>= 1; idLen++; }
        if (idLen > 4 || pos + idLen >= limit) return null;
        long id = 0;
        for (int i = 0; i < idLen; i++) {
            int x = r.u8(pos + i);
            if (x < 0) return null;
            id = (id << 8) | (x & 0xFFL);
        }
        long p = pos + idLen;
        int sb = r.u8(p);
        if (sb < 0) return null;
        int sizeMask = 0x80, sizeLen = 1;
        while (sizeLen <= 8 && (sb & sizeMask) == 0) { sizeMask >>= 1; sizeLen++; }
        if (sizeLen > 8 || p + sizeLen > limit) return null;
        long size = sb & (sizeMask - 1);
        boolean allOnes = (sb & (sizeMask - 1)) == (sizeMask - 1);
        for (int i = 1; i < sizeLen; i++) {
            int x = r.u8(p + i);
            if (x < 0) return null;
            size = (size << 8) | (x & 0xFFL);
            if (x != 0xFF) allOnes = false;
        }
        boolean unknown = (sizeLen == 8 || sizeLen == 1) && allOnes;
        Ebml e = new Ebml();
        e.id = id;
        e.data = p + sizeLen;
        e.size = unknown ? -1 : size;
        e.next = unknown ? -1 : Math.min(limit, e.data + size);
        return e;
    }

    private static long ebmlUint(R r, long pos, int size) {
        if (size <= 0 || size > 8) return 0;
        long v = 0;
        for (int i = 0; i < size; i++) {
            int x = r.u8(pos + i);
            if (x < 0) return v;
            v = (v << 8) | (x & 0xFFL);
        }
        return v;
    }

    private static String ebmlStr(R r, long pos, long size) {
        if (size <= 0 || size > 65536) return "";
        return r.str(pos, (int) size);
    }

    private static boolean isMatroskaTopLevel(long id) {
        return id == ID_SEGMENT || id == ID_INFO || id == ID_TRACKS || id == ID_CLUSTER
                || id == 0x1C53BB6BL // Cues
                || id == 0x1254C367L // Tags
                || id == 0x114D9B74L // SeekHead
                || id == 0x1941A469L // Attachments
                || id == 0x1043A770L; // Chapters
    }

    private static void readMatroska(R r, long len, List<Track> out) {
        long timestampScale = 1000000L; // nanoseconds per tick
        Map<Long, MbTrack> tracks = new LinkedHashMap<>();
        long segStart = -1, segEnd = len;

        // 1. Find the Segment.
        long pos = 0;
        int guard = 0;
        while (pos < len && guard++ < 64) {
            Ebml e = readEbml(r, pos, len);
            if (e == null) break;
            if (e.id == ID_SEGMENT) {
                segStart = e.data;
                segEnd = e.size >= 0 ? Math.min(len, e.data + e.size) : len;
                break;
            }
            if (e.next < 0) break;
            pos = e.next;
        }
        if (segStart < 0) return;

        // 2. Read Info (timestamp scale) and Tracks (before the clusters).
        pos = segStart;
        guard = 0;
        boolean tracksDone = false;
        while (pos < segEnd && guard++ < 100000) {
            Ebml e = readEbml(r, pos, segEnd);
            if (e == null) break;
            if (e.id == ID_INFO) {
                long p = e.data, end = e.size >= 0 ? Math.min(segEnd, e.data + e.size) : segEnd;
                int g2 = 0;
                while (p < end && g2++ < 64) {
                    Ebml c = readEbml(r, p, end);
                    if (c == null || c.next < 0) break;
                    if (c.id == ID_TIMESTAMP_SCALE) {
                        long v = ebmlUint(r, c.data, (int) Math.min(8, c.size));
                        if (v > 0) timestampScale = v;
                    }
                    p = c.next;
                }
            } else if (e.id == ID_TRACKS) {
                parseMatroskaTracks(r, e, segEnd, tracks);
                tracksDone = true;
            } else if (e.id == ID_CLUSTER) {
                // Clusters start after Tracks in every normal file. Stop the first pass here.
                break;
            }
            if (e.next < 0) break;
            pos = e.next;
        }
        if (!tracksDone || tracks.isEmpty()) return;

        // 3. Second pass: collect every subtitle block from the clusters.
        pos = segStart;
        guard = 0;
        while (pos < segEnd && guard++ < 500000) {
            Ebml e = readEbml(r, pos, segEnd);
            if (e == null) break;
            if (e.id == ID_CLUSTER) {
                long clusterTime = 0;
                long p = e.data;
                long cEnd = e.size >= 0 ? Math.min(segEnd, e.data + e.size) : segEnd;
                int g2 = 0;
                while (p < cEnd && g2++ < 200000) {
                    Ebml c = readEbml(r, p, cEnd);
                    if (c == null) break;
                    if (c.size < 0) {
                        // Unknown-size cluster: stop when the next element is a top-level one.
                        if (isMatroskaTopLevel(c.id)) {
                            cEnd = p;
                            break;
                        }
                        // Unknown-size child: not valid for these blocks. Advance by 1 byte.
                        p++;
                        continue;
                    }
                    if (c.id == ID_CLUSTER_TIME) {
                        clusterTime = ebmlUint(r, c.data, (int) Math.min(8, c.size));
                    } else if (c.id == ID_SIMPLE_BLOCK) {
                        parseMatroskaBlock(r, c.data, (int) c.size, clusterTime, timestampScale, false, 0, tracks);
                    } else if (c.id == ID_BLOCK_GROUP) {
                        long bp = c.data, bEnd = Math.min(cEnd, c.data + c.size);
                        long blockPos = -1, blockSize = 0, dur = 0;
                        int g3 = 0;
                        while (bp < bEnd && g3++ < 32) {
                            Ebml b = readEbml(r, bp, bEnd);
                            if (b == null || b.next < 0 || b.next > bEnd) break;
                            if (b.id == ID_BLOCK) { blockPos = b.data; blockSize = b.size; }
                            else if (b.id == ID_BLOCK_DURATION) { dur = ebmlUint(r, b.data, (int) Math.min(8, b.size)); }
                            bp = b.next;
                        }
                        if (blockPos >= 0 && blockSize > 0) {
                            parseMatroskaBlock(r, blockPos, (int) blockSize, clusterTime, timestampScale, true, dur, tracks);
                        }
                    }
                    if (c.next < 0 || c.next <= p) break;
                    p = c.next;
                }
                if (e.next < 0) break;
                pos = e.next;
            } else {
                if (e.next < 0) break;
                pos = e.next;
            }
        }

        // 4. Convert the collected blocks of each subtitle track into cues.
        for (MbTrack t : tracks.values()) {
            if (t.type != 0x11 || t.blocks.isEmpty()) continue;
            String codec = t.codecId == null ? "" : t.codecId.toUpperCase(Locale.US);
            boolean isAss = codec.contains("SSA") || codec.contains("ASS");
            boolean isVtt = codec.contains("WEBVTT");
            boolean isUtf8 = codec.contains("UTF8") || codec.contains("ASCII") || isVtt || isAss;
            if (!isUtf8) continue; // bitmap or unknown codec

            Collections.sort(t.blocks, new Comparator<MbBlock>() {
                @Override public int compare(MbBlock a, MbBlock c) { return Double.compare(a.timeNs, c.timeNs); }
            });
            List<Cue> cues = new ArrayList<>();
            int nTracks = t.blocks.size();
            for (int i = 0; i < nTracks; i++) {
                MbBlock blk = t.blocks.get(i);
                double start = blk.timeNs / 1e9;
                double nextStart = i + 1 < nTracks ? t.blocks.get(i + 1).timeNs / 1e9 : -1;
                double end = -1;
                if (blk.durationNs > 0) end = start + blk.durationNs / 1e9;
                else if (nextStart > start) end = nextStart;
                else end = start + 3.0;
                String text = new String(blk.data, StandardCharsets.UTF_8);
                text = cleanText(text);
                if (text.isEmpty()) continue;
                if (isAss) {
                    // Two shapes exist inside Matroska:
                    //  1) "Dialogue: ..." with fields that follow the Format line in CodecPrivate.
                    //  2) The compact form written by ffmpeg/mkvmerge: 9 fields without timing,
                    //     ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text.
                    // Block timestamps are always used when there is no timing in the data.
                    String raw = text;
                    String[] fmt = assFormat(t.codecPrivate);
                    int textIdx;
                    boolean hasTiming;
                    if (raw.startsWith("Dialogue:") || raw.startsWith("Comment:")) {
                        if (raw.startsWith("Comment:")) continue;
                        raw = raw.substring(9).trim();
                        if (fmt.length == 0) fmt = new String[]{ "Layer", "Start", "End", "Style", "Name", "MarginL", "MarginR", "MarginV", "Effect", "Text" };
                        int ti = indexOf(fmt, "Text");
                        textIdx = ti >= 0 ? ti : fmt.length - 1;
                        hasTiming = indexOf(fmt, "Start") >= 0 && indexOf(fmt, "End") >= 0;
                    } else {
                        fmt = new String[]{ "ReadOrder", "Layer", "Style", "Name", "MarginL", "MarginR", "MarginV", "Effect", "Text" };
                        textIdx = 8;
                        hasTiming = false;
                    }
                    String[] parts = splitAssFields(raw, Math.max(1, fmt.length));
                    // If the line has fewer commas than expected (a plain 9-field line while the
                    // header lists 10 fields), fall back to the compact form.
                    if (parts.length < fmt.length) {
                        String[] compact = splitAssFields(raw, 9);
                        if (compact.length == 9) { parts = compact; textIdx = 8; hasTiming = false; }
                    }
                    if (parts.length > 0) {
                        int ti = Math.min(textIdx, parts.length - 1);
                        StringBuilder tb = new StringBuilder();
                        for (int k = ti; k < parts.length; k++) { if (k > ti) tb.append(','); tb.append(parts[k]); }
                        text = tb.toString();
                        if (hasTiming) {
                            int si = indexOf(fmt, "Start");
                            int ei = indexOf(fmt, "End");
                            if (si >= 0 && si < parts.length) {
                                double sv = hmsToSec(parts[si]);
                                if (sv >= 0) start = sv;
                            }
                            if (ei >= 0 && ei < parts.length) {
                                double ev = hmsToSec(parts[ei]);
                                if (ev > start) end = ev;
                            }
                        }
                    }
                } else if (isVtt) {
                    // Matroska WebVTT blocks are usually one cue with a timing line.
                    String[] lines = text.split("\n");
                    for (int li = 0; li < lines.length; li++) {
                        if (lines[li].contains("-->")) {
                            String[] ab = lines[li].split("-->");
                            double sv = hmsToSec(ab[0].replaceAll("^\\W+", ""));
                            double ev = ab.length > 1 ? hmsToSec(ab[1].trim().split("\\s+")[0]) : -1;
                            if (sv >= 0 && ev > sv) { start = sv; end = ev; }
                            StringBuilder tb = new StringBuilder();
                            for (int k = li + 1; k < lines.length; k++) { if (tb.length() > 0) tb.append('\n'); tb.append(lines[k]); }
                            text = tb.toString();
                            break;
                        }
                    }
                }
                text = cleanText(text);
                if (text.isEmpty()) continue;
                if (end <= start) end = start + 2.0;
                cues.add(new Cue(start, end, text));
            }
            if (cues.isEmpty()) continue;
            String lang = languageFullName(!t.language.isEmpty() ? t.language : t.languageCode);
            String label = !t.name.isEmpty() ? t.name : (lang.isEmpty() ? "Subtitle " + (out.size() + 1) : lang);
            if (!t.name.isEmpty() && !lang.isEmpty() && !t.name.toLowerCase(Locale.US).contains(lang.toLowerCase(Locale.US))) {
                label = t.name + " (" + lang + ")";
            }
            out.add(new Track(out.size(), isAss ? "text/x-ssa" : (isVtt ? "text/webvtt" : "application/x-subrip"), lang, label, cues));
        }
    }

    private static void parseMatroskaTracks(R r, Ebml tracksElem, long segEnd, Map<Long, MbTrack> tracks) {
        long p = tracksElem.data;
        long end = tracksElem.size >= 0 ? Math.min(segEnd, tracksElem.data + tracksElem.size) : segEnd;
        int guard = 0;
        while (p < end && guard++ < 512) {
            Ebml e = readEbml(r, p, end);
            if (e == null || e.next < 0 || e.next > end) break;
            if (e.id == ID_TRACK_ENTRY) {
                MbTrack t = new MbTrack();
                long q = e.data;
                long qEnd = Math.min(end, e.data + e.size);
                int g2 = 0;
                while (q < qEnd && g2++ < 256) {
                    Ebml c = readEbml(r, q, qEnd);
                    if (c == null || c.next < 0 || c.next > qEnd) break;
                    if (c.id == ID_TRACK_NUMBER) t.number = ebmlUint(r, c.data, (int) Math.min(8, c.size));
                    else if (c.id == ID_TRACK_TYPE) t.type = ebmlUint(r, c.data, (int) Math.min(8, c.size));
                    else if (c.id == ID_CODEC_ID) t.codecId = ebmlStr(r, c.data, c.size);
                    else if (c.id == ID_LANGUAGE) t.languageCode = ebmlStr(r, c.data, c.size);
                    else if (c.id == ID_LANGUAGE_IETF) t.language = ebmlStr(r, c.data, c.size);
                    else if (c.id == ID_NAME) t.name = ebmlStr(r, c.data, c.size);
                    else if (c.id == ID_FLAG_DEFAULT) t.isDefault = ebmlUint(r, c.data, (int) Math.min(8, c.size)) != 0;
                    else if (c.id == ID_CODEC_PRIVATE) {
                        if (c.size > 0 && c.size < 2 * 1024 * 1024) t.codecPrivate = r.bytes(c.data, (int) c.size);
                    }
                    q = c.next;
                }
                if (t.number > 0 && t.type > 0) {
                    t.order = tracks.size();
                    tracks.put(t.number, t);
                }
            }
            p = e.next;
        }
    }

    private static void parseMatroskaBlock(R r, long pos, int size, long clusterTime, long timestampScale,
                                           boolean fromGroup, long blockDurationTicks, Map<Long, MbTrack> tracks) {
        if (size < 4) return;
        byte[] buf = r.bytes(pos, size);
        if (buf.length < 4) return;
        Cur c = new Cur(buf);
        int first = c.u8();
        if (first < 0) return;
        int mask = 0x80, len = 1;
        while (len <= 8 && (first & mask) == 0) { mask >>= 1; len++; }
        if (len > 8) return;
        long trackNo = first & (mask - 1);
        for (int i = 1; i < len; i++) {
            int x = c.u8();
            if (x < 0) return;
            trackNo = (trackNo << 8) | (x & 0xFF);
        }
        MbTrack t = tracks.get(trackNo);
        if (t == null || t.type != 0x11) return;
        int timeLow = c.u8();
        int timeHigh = c.u8();
        if (timeLow < 0 || timeHigh < 0) return;
        int rel = (short) ((timeLow << 8) | timeHigh);
        int flags = c.u8();
        if (flags < 0) return;
        int lacing = (flags >> 1) & 0x03;
        List<byte[]> frames = new ArrayList<>();
        if (lacing == 0) {
            frames.add(c.take(c.remaining()));
        } else if (lacing == 1) {
            // Xiph lacing
            int count = c.u8();
            if (count < 0) return;
            int total = count + 1;
            int[] sizes = new int[total];
            for (int i = 0; i < total - 1; i++) {
                int s = 0, b;
                do { b = c.u8(); if (b < 0) return; s += b; } while (b == 255);
                sizes[i] = s;
            }
            for (int i = 0; i < total; i++) {
                int n = i == total - 1 ? c.remaining() : sizes[i];
                frames.add(c.take(n));
            }
        } else if (lacing == 2) {
            // Fixed-size lacing
            int count = c.u8();
            if (count < 0) return;
            int total = count + 1;
            int each = c.remaining() / total;
            for (int i = 0; i < total; i++) frames.add(c.take(each));
        } else {
            // EBML lacing
            int count = c.u8();
            if (count < 0) return;
            int total = count + 1;
            int[] sizes = new int[total];
            int firstB = c.b[c.p] & 0xFF;
            int fm = 0x80, fl = 1;
            while (fl <= 8 && (firstB & fm) == 0) { fm >>= 1; fl++; }
            if (fl > 8) return;
            long s0 = firstB & (fm - 1);
            c.p++;
            for (int i = 1; i < fl; i++) { int x = c.u8(); if (x < 0) return; s0 = (s0 << 8) | x; }
            sizes[0] = (int) s0;
            for (int i = 1; i < total - 1; i++) {
                int b = c.u8();
                if (b < 0) return;
                int m = 0x80, l = 1;
                while (l <= 4 && (b & m) == 0) { m >>= 1; l++; }
                long val = b & (m - 1);
                for (int k = 1; k < l; k++) { int x = c.u8(); if (x < 0) return; val = (val << 8) | x; }
                long bias = (1L << (7 * l - 1)) - 1;
                long delta = val - bias;
                sizes[i] = (int) (sizes[i - 1] + delta);
            }
            for (int i = 0; i < total; i++) {
                int n = i == total - 1 ? c.remaining() : Math.max(0, sizes[i]);
                frames.add(c.take(n));
            }
        }
        long baseNs = (clusterTime + rel) * timestampScale;
        long durNs = blockDurationTicks > 0 ? blockDurationTicks * timestampScale : 0;
        for (int i = 0; i < frames.size(); i++) {
            byte[] f = frames.get(i);
            if (f == null || f.length == 0) continue;
            MbBlock b = new MbBlock(baseNs, f);
            if (durNs > 0) b.durationNs = durNs;
            t.blocks.add(b);
        }
    }

    private static String[] assFormat(byte[] codecPrivate) {
        if (codecPrivate == null || codecPrivate.length == 0) return new String[0];
        try {
            String text = new String(codecPrivate, StandardCharsets.UTF_8);
            int inEvents = 0;
            for (String raw : text.split("\\r?\\n")) {
                String line = raw.trim();
                if (line.startsWith("[")) {
                    inEvents = line.equalsIgnoreCase("[Events]") ? 1 : 0;
                    continue;
                }
                if (inEvents == 1 && line.toLowerCase(Locale.US).startsWith("format:")) {
                    String body = line.substring(7).trim();
                    String[] parts = body.split(",");
                    for (int i = 0; i < parts.length; i++) parts[i] = parts[i].trim();
                    return parts;
                }
            }
        } catch (Throwable t) { }
        return new String[0];
    }

    private static String[] splitAssFields(String raw, int fields) {
        // Split on the first (fields - 1) commas; the Text field can contain commas.
        List<String> out = new ArrayList<>();
        int start = 0;
        int max = Math.max(0, fields - 1);
        for (int i = 0; i < raw.length() && out.size() < max; i++) {
            if (raw.charAt(i) == ',') {
                out.add(raw.substring(start, i).trim());
                start = i + 1;
            }
        }
        out.add(raw.substring(Math.min(start, raw.length())));
        return out.toArray(new String[0]);
    }

    private static int indexOf(String[] arr, String name) {
        for (int i = 0; i < arr.length; i++) if (arr[i] != null && arr[i].equalsIgnoreCase(name)) return i;
        return -1;
    }

    // =====================================================================
    // MP4 / MOV (ISO BMFF)
    // =====================================================================

    private static final class Box {
        long start;
        long data;
        long end;
        String type;
    }

    private static Box readBox(R r, long pos, long limit) {
        if (pos + 8 > limit) return null;
        long size = r.u32(pos);
        String type = r.str(pos + 4, 4);
        if (size < 0 || type.isEmpty()) return null;
        long header = 8;
        if (size == 1) {
            size = r.u64(pos + 8);
            header = 16;
        } else if (size == 0) {
            size = limit - pos;
        }
        if (size < header) return null;
        if (pos + size > limit) size = limit - pos;
        Box b = new Box();
        b.start = pos;
        b.data = pos + header;
        b.end = pos + size;
        b.type = type;
        return b;
    }

    private static Box findBox(R r, long start, long end, String type) {
        long p = start;
        int guard = 0;
        while (p + 8 <= end && guard++ < 200000) {
            Box b = readBox(r, p, end);
            if (b == null) return null;
            if (type.equals(b.type)) return b;
            if (b.end <= p) return null;
            p = b.end;
        }
        return null;
    }

    private static List<Box> childBoxes(R r, Box parent) {
        List<Box> list = new ArrayList<>();
        long p = parent.data;
        int guard = 0;
        while (p + 8 <= parent.end && guard++ < 200000) {
            Box b = readBox(r, p, parent.end);
            if (b == null) break;
            list.add(b);
            if (b.end <= p) break;
            p = b.end;
        }
        return list;
    }

    private static void readMp4(R r, long len, List<Track> out) {
        Box moov = null;
        long p = 0;
        int guard = 0;
        while (p + 8 <= len && guard++ < 10000) {
            Box b = readBox(r, p, len);
            if (b == null) break;
            if ("moov".equals(b.type)) { moov = b; break; }
            if (b.end <= p) break;
            p = b.end;
        }
        if (moov == null) return;

        int subCount = 0;
        for (Box trak : childBoxes(r, moov)) {
            if (!"trak".equals(trak.type)) continue;
            try {
                Track t = readMp4Track(r, trak, subCount);
                if (t != null && !t.cues.isEmpty()) {
                    out.add(t);
                    subCount++;
                }
            } catch (Throwable ignored) {
                // Skip one damaged track and keep the others.
            }
        }
    }

    private static Track readMp4Track(R r, Box trak, int subCount) {
        Box mdia = findBox(r, trak.data, trak.end, "mdia");
        if (mdia == null) return null;
        Box hdlr = findBox(r, mdia.data, mdia.end, "hdlr");
        String handler = "";
        if (hdlr != null && hdlr.data + 12 <= hdlr.end) handler = r.str(hdlr.data + 8, 4);
        boolean subHandler = "sbtl".equals(handler) || "subt".equals(handler) || "text".equals(handler) || "clcp".equals(handler);
        if (!subHandler) return null;

        // Media timescale and language code from mdhd.
        long timescale = 1000;
        String langCode = "";
        Box mdhd = findBox(r, mdia.data, mdia.end, "mdhd");
        if (mdhd != null) {
            int version = r.u8(mdhd.data);
            long tsPos = version == 1 ? mdhd.data + 20 : mdhd.data + 12;
            long ts = r.u32(tsPos);
            if (ts > 0) timescale = ts;
            int langBits = r.u16(tsPos + 8);
            if (langBits > 0) {
                int c1 = ((langBits >> 10) & 0x1F) + 0x60;
                int c2 = ((langBits >> 5) & 0x1F) + 0x60;
                int c3 = (langBits & 0x1F) + 0x60;
                if (c1 >= 'a' && c1 <= 'z' && c2 >= 'a' && c2 <= 'z' && c3 >= 'a' && c3 <= 'z') {
                    langCode = "" + (char) c1 + (char) c2 + (char) c3;
                }
            }
        }

        // Optional track name from udta/name or the handler name.
        String trackName = "";
        if (hdlr != null && hdlr.data + 24 < hdlr.end) {
            int nameLen = (int) Math.min(512, hdlr.end - (hdlr.data + 24));
            String hn = r.str(hdlr.data + 24, nameLen);
            int nul = hn.indexOf('\u0000');
            if (nul >= 0) hn = hn.substring(0, nul);
            hn = hn.trim();
            // "SubtitleHandler" and "Subtitle" are generic handler names, not a track name.
            if (!hn.isEmpty() && !hn.equalsIgnoreCase("Subtitle") && !hn.equalsIgnoreCase("SubtitleHandler") && !hn.equalsIgnoreCase("TextHandler") && !hn.equalsIgnoreCase("Core Media Text")) {
                trackName = hn;
            }
        }
        Box udta = findBox(r, trak.data, trak.end, "udta");
        if (udta != null) {
            Box name = findBox(r, udta.data, udta.end, "name");
            if (name != null && name.end > name.data) {
                trackName = r.str(name.data, (int) Math.min(512, name.end - name.data)).trim();
            }
        }

        Box minf = findBox(r, mdia.data, mdia.end, "minf");
        if (minf == null) return null;
        Box stbl = findBox(r, minf.data, minf.end, "stbl");
        if (stbl == null) return null;
        List<Box> kids = childBoxes(r, stbl);
        Box stsd = null, stts = null, stsc = null, stsz = null, stco = null, co64 = null;
        for (Box b : kids) {
            if ("stsd".equals(b.type)) stsd = b;
            else if ("stts".equals(b.type)) stts = b;
            else if ("stsc".equals(b.type)) stsc = b;
            else if ("stsz".equals(b.type)) stsz = b;
            else if ("stco".equals(b.type)) stco = b;
            else if ("co64".equals(b.type)) co64 = b;
        }
        if (stsd == null || stsz == null || (stco == null && co64 == null)) return null;

        // Sample entry format (first entry in stsd).
        String entryType = "";
        if (stsd.data + 8 <= stsd.end) {
            entryType = r.str(stsd.data + 12, 4);
        }
        boolean isTx3g = "tx3g".equals(entryType);
        boolean isQtText = "text".equals(entryType);
        boolean isWvtt = "wvtt".equals(entryType);
        if (!isTx3g && !isQtText && !isWvtt) return null;

        // Sample sizes.
        long sampleSizeFixed = r.u32(stsz.data + 4);
        long sampleCount = r.u32(stsz.data + 8);
        if (sampleCount < 0 || sampleCount > 4000000L) return null;
        long[] sizes = new long[(int) sampleCount];
        if (sampleSizeFixed == 0) {
            for (int i = 0; i < sizes.length; i++) {
                long v = r.u32(stsz.data + 12 + (long) i * 4);
                sizes[i] = Math.max(0, v);
            }
        } else {
            for (int i = 0; i < sizes.length; i++) sizes[i] = sampleSizeFixed;
        }

        // Sample durations from stts.
        long[] deltas = new long[(int) sampleCount];
        if (stts != null) {
            long entries = r.u32(stts.data + 4);
            int si = 0;
            long ep = stts.data + 8;
            for (long e = 0; e < entries && si < sampleCount; e++, ep += 8) {
                long cnt = r.u32(ep);
                long delta = r.u32(ep + 4);
                if (cnt < 0 || delta < 0) break;
                for (long k = 0; k < cnt && si < sampleCount; k++) deltas[si++] = delta;
            }
        }

        // Chunk offsets.
        int chunkCount;
        long[] chunkOffsets;
        if (stco != null) {
            chunkCount = (int) Math.max(0, Math.min(4000000L, r.u32(stco.data + 4)));
            chunkOffsets = new long[chunkCount];
            for (int i = 0; i < chunkCount; i++) chunkOffsets[i] = r.u32(stco.data + 8 + (long) i * 4);
        } else {
            chunkCount = (int) Math.max(0, Math.min(4000000L, r.u32(co64.data + 4)));
            chunkOffsets = new long[chunkCount];
            for (int i = 0; i < chunkCount; i++) chunkOffsets[i] = r.u64(co64.data + 8 + (long) i * 8);
        }

        // stsc: first_chunk (1-based), samples_per_chunk, sample_desc_index.
        List<long[]> stscEntries = new ArrayList<>();
        if (stsc != null) {
            long entries = Math.min(100000, Math.max(0, r.u32(stsc.data + 4)));
            for (long e = 0; e < entries; e++) {
                long ep = stsc.data + 8 + e * 12;
                long firstChunk = r.u32(ep);
                long spc = r.u32(ep + 4);
                if (firstChunk > 0 && spc >= 0) stscEntries.add(new long[]{ firstChunk, spc });
            }
        }
        if (stscEntries.isEmpty()) stscEntries.add(new long[]{ 1, 1 });

        // Walk samples: offset -> time is derived from stts.
        List<Cue> cues = new ArrayList<>();
        int sampleIndex = 0;
        double timeUnits = 0;
        int stscPos = 0;
        for (int chunk = 1; chunk <= chunkCount && sampleIndex < sampleCount; chunk++) {
            while (stscPos + 1 < stscEntries.size() && stscEntries.get(stscPos + 1)[0] <= chunk) stscPos++;
            long spc = stscEntries.get(stscPos)[1];
            long off = chunkOffsets[chunk - 1];
            for (long k = 0; k < spc && sampleIndex < sampleCount; k++) {
                long size = sizes[sampleIndex];
                long delta = deltas[sampleIndex];
                if (size <= 0 || off < 0) {
                    // Skip an impossible entry but keep the timeline moving.
                    sampleIndex++;
                    timeUnits += delta;
                    continue;
                }
                double start = timeUnits / (double) timescale;
                double end = (timeUnits + Math.max(0, delta)) / (double) timescale;
                final int startI = (int) sampleIndex;
                byte[] sample = r.bytes(off, (int) Math.min(size, 1024 * 1024));
                if (sample.length > 0) {
                    String text = "";
                    if (isTx3g || isQtText) {
                        if (sample.length >= 2) {
                            int tlen = ((sample[0] & 0xFF) << 8) | (sample[1] & 0xFF);
                            int avail = Math.min(tlen, sample.length - 2);
                            if (avail > 0) {
                                // tx3g: UTF-16BE per spec. Some writers (ffmpeg) store UTF-8.
                                // UTF-16BE ASCII text has zero bytes; UTF-8 text never does.
                                boolean hasZero = false;
                                for (int z = 2; z < 2 + avail && z < Math.min(sample.length, 2 + avail); z++) {
                                    if (sample[z] == 0) { hasZero = true; break; }
                                }
                                boolean decodeUtf8 = !isTx3g || !hasZero;
                                if (decodeUtf8) {
                                    String u = new String(sample, 2, avail, StandardCharsets.UTF_8);
                                    if (u.indexOf('\uFFFD') >= 0 && isTx3g) {
                                        text = new String(sample, 2, avail, StandardCharsets.UTF_16BE);
                                    } else {
                                        text = u;
                                    }
                                    if (!isTx3g && text.indexOf('\uFFFD') >= 0) text = new String(sample, 2, avail, StandardCharsets.ISO_8859_1);
                                } else {
                                    text = new String(sample, 2, avail, StandardCharsets.UTF_16BE);
                                }
                                int nul = text.indexOf('\u0000');
                                if (nul >= 0) text = text.substring(0, nul);
                            }
                        }
                    } else if (isWvtt) {
                        text = decodeWvttSample(sample);
                    }
                    text = cleanText(text);
                    if (!text.isEmpty()) {
                        if (end <= start) end = start + 2.0;
                        cues.add(new Cue(start, end, text));
                    }
                }
                off += size;
                timeUnits += delta;
                sampleIndex = startI + 1;
            }
        }
        if (cues.isEmpty()) return null;
        String lang = languageFullName(langCode);
        String label = trackName.isEmpty() ? (lang.isEmpty() ? "Subtitle " + (subCount + 1) : lang) : trackName;
        if (!trackName.isEmpty() && !lang.isEmpty() && !trackName.toLowerCase(Locale.US).contains(lang.toLowerCase(Locale.US))) {
            label = trackName + " (" + lang + ")";
        }
        String format = isWvtt ? "text/vtt" : "application/x-quicktime-tx3g";
        return new Track(subCount, format, lang, label, cues);
    }

    /** WebVTT in MP4: the sample holds boxes (vttc -> payl, optional sttg). */
    private static String decodeWvttSample(byte[] sample) {
        StringBuilder out = new StringBuilder();
        int p = 0;
        while (p + 8 <= sample.length) {
            long size = ((long) (sample[p] & 0xFF) << 24) | ((sample[p + 1] & 0xFF) << 16) | ((sample[p + 2] & 0xFF) << 8) | (sample[p + 3] & 0xFF);
            String type = new String(sample, p + 4, 4, StandardCharsets.ISO_8859_1);
            int header = 8;
            if (size == 1 && p + 16 <= sample.length) {
                size = 0;
                for (int i = 0; i < 8; i++) size = (size << 8) | (sample[p + 8 + i] & 0xFFL);
                header = 16;
            }
            if (size < header || p + size > sample.length) break;
            if ("vttc".equals(type)) {
                int q = p + header;
                int end = (int) (p + size);
                while (q + 8 <= end) {
                    long cs = ((long) (sample[q] & 0xFF) << 24) | ((sample[q + 1] & 0xFF) << 16) | ((sample[q + 2] & 0xFF) << 8) | (sample[q + 3] & 0xFF);
                    String ct = new String(sample, q + 4, 4, StandardCharsets.ISO_8859_1);
                    if (cs < 8 || q + cs > end) break;
                    if ("payl".equals(ct)) {
                        if (out.length() > 0) out.append('\n');
                        out.append(new String(sample, q + 8, (int) cs - 8, StandardCharsets.UTF_8));
                    }
                    q += cs;
                }
            }
            p += (int) size;
        }
        if (out.length() > 0) return out.toString();
        // Some writers store a plain WebVTT cue without boxes.
        String raw = new String(sample, StandardCharsets.UTF_8);
        if (raw.contains("-->")) {
            String[] lines = raw.replace("\r", "").split("\n");
            StringBuilder tb = new StringBuilder();
            boolean after = false;
            for (String line : lines) {
                if (!after) { if (line.contains("-->")) after = true; continue; }
                if (tb.length() > 0) tb.append('\n');
                tb.append(line);
            }
            return tb.toString();
        }
        return out.toString();
    }
}
