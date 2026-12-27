package com.playora.app;

import android.content.Context;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Reads embedded subtitle tracks and timed text cues from MKV, MP4 and other containers
 * using the Android MediaExtractor. Supports SubRip (SRT), ASS/SSA, WebVTT and MP4 timed text.
 */
public class SubtitleExtractor {

    public static class Track {
        public int index;
        public String mime = "";
        public String language = "";
        public String label = "";
    }

    private static boolean isSubtitleMime(String mime) {
        if (mime == null) return false;
        String m = mime.toLowerCase(Locale.US);
        return m.startsWith("text/")
                || m.contains("subrip")
                || m.contains("ssa")
                || m.contains("vtt")
                || m.contains("ttml")
                || m.contains("timedtext")
                || m.contains("x-sub");
    }

    public static List<Track> listTracks(Context ctx, String uriStr) {
        List<Track> out = new ArrayList<>();
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(ctx, Uri.parse(uriStr), null);
            int n = ex.getTrackCount();
            for (int i = 0; i < n; i++) {
                MediaFormat f = ex.getTrackFormat(i);
                if (f == null) continue;
                String mime = "";
                try { mime = f.getString(MediaFormat.KEY_MIME); } catch (Exception e) { /* ignore */ }
                if (!isSubtitleMime(mime)) continue;
                Track t = new Track();
                t.index = i;
                t.mime = mime == null ? "" : mime;
                String lang = "";
                try { lang = f.getString(MediaFormat.KEY_LANGUAGE); } catch (Exception e) { /* ignore */ }
                t.language = lang == null ? "" : lang;
                String label = "";
                try { label = f.getString("track-name"); } catch (Exception e) { /* ignore */ }
                t.label = label == null ? "" : label;
                out.add(t);
            }
        } catch (Throwable t) {
            // Unsupported container or unreadable file: return an empty list.
        } finally {
            try { ex.release(); } catch (Throwable t) { /* ignore */ }
        }
        return out;
    }

    private static String stripTags(String s) {
        if (s == null) return "";
        return s.replaceAll("<[^>]+>", "").replace("\u0000", "").trim();
    }

    private static String decodeTimedTextBlock(String payload) {
        // Full SRT / WebVTT block with a timing line: keep the text lines after the timing.
        String p = payload.replace("\r", "");
        String[] lines = p.split("\n");
        int ti = -1;
        for (int i = 0; i < lines.length; i++) {
            if (lines[i].contains("-->")) { ti = i; break; }
        }
        if (ti < 0) return payload;
        StringBuilder sb = new StringBuilder();
        for (int i = ti + 1; i < lines.length; i++) {
            if (sb.length() > 0) sb.append('\n');
            sb.append(lines[i]);
        }
        return sb.toString();
    }

    private static String decodeSampleBytes(String mime, byte[] data) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.US);
        if (m.contains("3gpp") || m.contains("timedtext")) {
            // MP4 tx3g: 2-byte big-endian text length, then UTF-8 text, then style boxes.
            if (data.length >= 2) {
                int len = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
                if (len > 0 && len + 2 <= data.length) {
                    return new String(data, 2, len, StandardCharsets.UTF_8);
                }
            }
        }
        String p = new String(data, StandardCharsets.UTF_8);
        if (p.startsWith("\uFEFF")) p = p.substring(1);
        if (m.contains("ssa") || m.contains("ass")) {
            if (p.indexOf("Dialogue:") >= 0) {
                p = p.substring(p.indexOf("Dialogue:") + 9).trim();
            }
            String[] parts = p.split(",", 9);
            if (parts.length >= 9) p = parts[8];
            else if (parts.length > 1) p = parts[parts.length - 1];
            p = p.replaceAll("\\{[^}]*\\}", "");
            p = p.replace("\\N", "\n").replace("\\n", "\n").replace("\\h", " ");
            return p.trim();
        }
        if (m.contains("vtt") || m.contains("subrip") || p.contains("-->")) {
            p = decodeTimedTextBlock(p);
        }
        return stripTags(p);
    }

    public static JSONArray extractCues(Context ctx, String uriStr, int trackIndex) throws Exception {
        JSONArray result = new JSONArray();
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(ctx, Uri.parse(uriStr), null);
            int n = ex.getTrackCount();
            if (trackIndex < 0 || trackIndex >= n) return result;
            MediaFormat fmt = ex.getTrackFormat(trackIndex);
            String mime = "";
            try { mime = fmt.getString(MediaFormat.KEY_MIME); } catch (Exception e) { /* ignore */ }
            if (!isSubtitleMime(mime)) return result;
            ex.selectTrack(trackIndex);
            try { ex.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC); } catch (Throwable t) { /* ignore */ }

            ByteBuffer buf = ByteBuffer.allocate(1024 * 1024);
            List<Double> starts = new ArrayList<>();
            List<String> texts = new ArrayList<>();
            int guard = 0;
            while (guard++ < 30000) {
                buf.clear();
                int size = ex.readSampleData(buf, 0);
                if (size < 0) break;
                long timeUs = ex.getSampleTime();
                if (size > 0) {
                    byte[] data = new byte[size];
                    buf.position(0);
                    buf.get(data);
                    String text = decodeSampleBytes(mime, data);
                    if (text != null) text = text.trim();
                    double start = timeUs < 0 ? 0 : (timeUs / 1000000.0);
                    if (text != null && !text.isEmpty()) {
                        // A new cue at the same time replaces the previous one (rolling subtitles).
                        if (!starts.isEmpty() && Math.abs(starts.get(starts.size() - 1) - start) < 0.01) {
                            texts.set(texts.size() - 1, text);
                        } else {
                            starts.add(start);
                            texts.add(text);
                        }
                    }
                }
                if (!ex.advance()) break;
            }

            for (int i = 0; i < starts.size(); i++) {
                double start = starts.get(i);
                double next = i + 1 < starts.size() ? starts.get(i + 1) : start + 5.0;
                double end = Math.min(next, start + 7.0);
                if (end <= start + 0.05) end = start + 1.5;
                JSONObject cue = new JSONObject();
                cue.put("start", Math.round(start * 1000.0) / 1000.0);
                cue.put("end", Math.round(end * 1000.0) / 1000.0);
                cue.put("text", texts.get(i));
                result.put(cue);
            }
        } finally {
            try { ex.release(); } catch (Throwable t) { /* ignore */ }
        }
        return result;
    }
}
