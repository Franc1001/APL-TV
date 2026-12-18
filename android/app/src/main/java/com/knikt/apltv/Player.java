package com.knikt.apltv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.ExtractorsFactory;
import androidx.media3.extractor.ts.TsExtractor;
import androidx.media3.extractor.ts.TsPayloadReader;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/* The video, under the page: ExoPlayer (HLS, DASH, MPEG-TS, MP4, MKV…), driven by the page with the
   same calls as Samsung's AVPlay (js/android.js turns them into these). Events go back to the page as
   __aplEvent(name, …): prepared, buffering, time, ended, error, subtitle, seeked. */
@UnstableApi
final class Player {
    private final Activity act;
    private final FrameLayout root;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private PlayerView view;
    private ExoPlayer exo;
    private DefaultTrackSelector selector;
    private WebView web;
    private String url = null;
    private boolean prepared = false, wantPlay = false, suspended = false, wasPlaying = false;
    private volatile double durationMs = 0, positionMs = 0;
    private volatile String tracksJson = "[]", currentJson = "[]", statsJson = "{}", videoJson = "{}";
    private volatile long statsWanted = 0;
    private volatile int videoOverride = -1;
    private DefaultBandwidthMeter meter;
    private final List<int[]> audio = new ArrayList<>(), text = new ArrayList<>(), video = new ArrayList<>();
    private double[] lastRect = {0, 0, 1920, 1080};
    private static final String UA = "APL TV (Android)";
    /* AV Sync (Settings > Playback): the picture follows the sound's clock; that clock is shifted by this much.
       + = the sound later than the picture, - = earlier. Changed while playing, the picture catches up at once. */
    static volatile long audioOffsetUs = 0;
    /* Development builds: our MP2 decoder before the device's, to try it on a device that has its own */
    static volatile boolean mp2First = false;
    /* (2.0.1) Tunneled playback (Settings > Playback, off unless you turn it on): the TV's own chip shows each frame in
       step with the sound, instead of the app. A 24 fps movie on a 60 Hz screen keeps its even 3:2 rhythm on a slow
       box (a TCL with a Realtek chip placed a fifth of its frames a refresh early or late). ExoPlayer uses it only
       where the decoder and the sound both can, and plays as before otherwise. Not with a playback speed. */
    static volatile boolean tunnel = false;
    /* (test build 18/12) Smooth 50 and 60 fps on MPEG-TS. An MPEG-TS channel never says its frame rate (media3's H.264 and
       H.265 readers don't read it; an HLS playlist says it): with none, media3 sets no speed on the decoder and counts on
       an "assumed minimum" of 30 frames a second (MediaCodecVideoRenderer, assumedMinimumCodecOperatingRate). A TV's chip
       (an MStar, OMX.MS.AVC.Decoder, 18/12: 5642 pictures dropped for 335 shown) then decodes at its easy pace: 25 and 30
       fps play, 50 and 60 fall behind, and the late pictures are dropped. TiviMate plays the same channel smoothly there.
       So, with no frame rate known: the decoder told to run for 60 a second (KEY_OPERATING_RATE), up to Full HD (4K: only
       a rate counted before), and the rate counted on that channel before given as its frame rate (KEY_FRAME_RATE). */
    static volatile boolean speedHint = true;
    static volatile float hintFps = 0;
    static volatile float opRate = -1;
    private static final class FastVideo extends androidx.media3.exoplayer.video.MediaCodecVideoRenderer {
        FastVideo(android.content.Context c, androidx.media3.exoplayer.mediacodec.MediaCodecAdapter.Factory f, androidx.media3.exoplayer.mediacodec.MediaCodecSelector s,
                  long join, boolean fallback, android.os.Handler h, androidx.media3.exoplayer.video.VideoRendererEventListener l) {
            super(c, f, s, join, fallback, h, l, 50);
        }
        @Override protected float getCodecOperatingRateV23(float speed, Format format, Format[] formats) {
            float r = super.getCodecOperatingRateV23(speed, format, formats);
            if (r != CODEC_OPERATING_RATE_UNSET || !speedHint) return r;
            float known = hintFps;
            if (format.width > 1920 || format.height > 1088) return known > 30 ? known * speed : r;
            return Math.max(known, 60f) * speed;
        }
        @Override protected android.media.MediaFormat getMediaFormat(Format format, String mime, CodecMaxValues max, float rate, boolean noPost, int tunnelId) {
            android.media.MediaFormat m = super.getMediaFormat(format, mime, max, rate, noPost, tunnelId);
            if (speedHint && hintFps > 0 && !m.containsKey(android.media.MediaFormat.KEY_FRAME_RATE)) m.setFloat(android.media.MediaFormat.KEY_FRAME_RATE, hintFps);
            opRate = m.containsKey(android.media.MediaFormat.KEY_OPERATING_RATE) ? m.getFloat(android.media.MediaFormat.KEY_OPERATING_RATE) : -1;
            return m;
        }
    }
    private static final class SyncedRenderers extends DefaultRenderersFactory {
        SyncedRenderers(android.content.Context c) { super(c); }
        @Override protected void buildVideoRenderers(android.content.Context c, int mode, androidx.media3.exoplayer.mediacodec.MediaCodecSelector sel, boolean fallback,
                android.os.Handler handler, androidx.media3.exoplayer.video.VideoRendererEventListener listener, long joining, java.util.ArrayList<androidx.media3.exoplayer.Renderer> out) {
            out.add(new FastVideo(c, getCodecAdapterFactory(), sel, joining, fallback, handler, listener));
        }
        /* (2.0, #33) MP2 sound (channels from satellite): our own decoder after the device's, for the devices with none
           (Fire TV Stick 4K Plus). A device that has one keeps it: the player takes the first renderer that can. */
        @Override protected void buildAudioRenderers(android.content.Context c, int mode, androidx.media3.exoplayer.mediacodec.MediaCodecSelector sel, boolean fallback,
                androidx.media3.exoplayer.audio.AudioSink sink, android.os.Handler handler, androidx.media3.exoplayer.audio.AudioRendererEventListener listener,
                java.util.ArrayList<androidx.media3.exoplayer.Renderer> out) {
            super.buildAudioRenderers(c, mode, sel, fallback, sink, handler, listener, out);
            out.add(mp2First ? 0 : out.size(), new com.knikt.apltv.mp2.Mp2Renderer(handler, listener, sink));
        }
        @Override protected androidx.media3.exoplayer.audio.AudioSink buildAudioSink(android.content.Context c, boolean floatOut, boolean params) {
            androidx.media3.exoplayer.audio.AudioSink sink = super.buildAudioSink(c, floatOut, params);
            if (sink == null) return null;
            return new androidx.media3.exoplayer.audio.ForwardingAudioSink(sink) {
                @Override public long getCurrentPositionUs(boolean sourceEnded) {
                    long p = super.getCurrentPositionUs(sourceEnded);
                    return p == androidx.media3.exoplayer.audio.AudioSink.CURRENT_POSITION_NOT_SET ? p : Math.max(0, p + audioOffsetUs);
                }
            };
        }
    }

    Player(Activity act, FrameLayout root) { this.act = act; this.root = root; }

    /* 4K first only where it can be shown and decoded: a 4K mode on the screen and a decoder for HEVC 2160p at 50
       frames a second (a Fire TV Stick on an HD TV, or an older box, gets the FHD version of a channel first).
       (2.1.3) And 2.5 GB of memory or more: a TCL Smart TV Pro of 2 GB closed a few seconds into a 4K HEVC 10-bit
       channel (crash report #125, a native crash); its HD version first there. */
    static boolean canUhd(Activity a) {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return false;
            if (Crash.under2g5(a)) return false;
            boolean panel = false;
            android.view.Display d = a.getWindowManager().getDefaultDisplay();
            for (android.view.Display.Mode m : d.getSupportedModes()) if (Math.max(m.getPhysicalWidth(), m.getPhysicalHeight()) >= 3840) panel = true;
            if (!panel) return false;
            for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (i.isEncoder()) continue;
                for (String t : i.getSupportedTypes()) {
                    if (!"video/hevc".equalsIgnoreCase(t)) continue;
                    android.media.MediaCodecInfo.VideoCapabilities v = i.getCapabilitiesForType(t).getVideoCapabilities();
                    if (v != null && v.areSizeAndRateSupported(3840, 2160, 50)) return true;
                }
            }
        } catch (Exception e) { /* unknown: FHD first */ }
        return false;
    }

    void attach(WebView web) {
        this.web = web;
        view = new PlayerView(act);
        view.setUseController(false);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setKeepContentOnPlayerReset(false);
        view.setFocusable(false);
        if (view.getSubtitleView() != null) view.getSubtitleView().setVisibility(View.GONE);   // the app draws them
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setVisibility(View.GONE);
        root.addView(view, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void ensure() {
        if (exo != null) return;
        selector = new DefaultTrackSelector(act);
        selector.setParameters(selector.buildUponParameters().setTunnelingEnabled(tunnel));
        // IPTV MPEG-TS streams: keyframes not always marked; pictures told apart by the stream's own markers (TsFactory)
        androidx.media3.extractor.ExtractorsFactory ex = new TsFactory();
        http = new DefaultHttpDataSource.Factory()
            .setUserAgent(UA).setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15000).setReadTimeoutMs(20000);
        /* The video kept ahead: ExoPlayer's own limit is about 140 MB, taken from what the app may use. On a device with
           little memory (a Fire TV Stick lets an app use 256 MB or less) that alone, with a guide or a playlist, was
           enough to close the app: a quarter of what the app may use instead, 16 to 128 MB (about 20 s of 4K at 256 MB). */
        android.app.ActivityManager am = (android.app.ActivityManager) act.getSystemService(android.content.Context.ACTIVITY_SERVICE);
        long heapMb = am != null ? am.getLargeMemoryClass() : 256;
        // little memory: 32 MB (about 50 s of a 1080p channel); (2.1.3) under 2.5 GB (Light Mode turned off): 64 MB
        int bufferBytes = (int) Math.max(16L << 20, Math.min(Crash.small(act) ? 32L << 20 : Crash.under2g5(act) ? 64L << 20 : 128L << 20, (heapMb << 20) / 4));
        // (test build 18/12) Live Buffer (Settings > Playback, Stream Info): how much is kept before the picture starts
        builtMode = bufMode;
        int[] bm = "extra".equals(bufMode) ? new int[]{20000, 60000, 9000, 12000} : "steady".equals(bufMode) ? new int[]{15000, 50000, 5000, 8000} : new int[]{15000, 50000, 2500, 5000};
        DefaultLoadControl load = new DefaultLoadControl.Builder().setBufferDurationsMs(bm[0], bm[1], bm[2], bm[3]).setTargetBufferBytes(bufferBytes).build();
        meter = new DefaultBandwidthMeter.Builder(act).build();
        builtAsync = asyncDecode;
        SyncedRenderers rf = new SyncedRenderers(act);
        rf.setEnableDecoderFallback(true);
        if (asyncDecode) rf.forceEnableMediaCodecAsynchronousQueueing();      // (test build 18/12) Decoding: Fast
        exo = new ExoPlayer.Builder(act, rf)
            .setTrackSelector(selector)
            .setBandwidthMeter(meter)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(http, ex))
            .setLoadControl(load)
            .build();
        view.setPlayer(exo);
        exo.setVolume(volume);
        // (2.1.3) the video's decoder, for the log (decoderSaid)
        exo.addAnalyticsListener(new androidx.media3.exoplayer.analytics.AnalyticsListener() {
            @Override public void onVideoDecoderInitialized(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, String name, long initializedMs, long durationMs) {
                vDec = name;
                decoderSaid(name, durationMs);
            }
            @Override public void onAudioDecoderInitialized(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, String name, long initializedMs, long durationMs) {
                aDec = name;
                kindOf(name);
            }
        });
        exo.setVideoFrameMetadataListener((pts, rel, fmt, mf) -> frameSeen(pts, rel));
        exo.addListener(new androidx.media3.common.Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                if (s == androidx.media3.common.Player.STATE_BUFFERING) event("buffering", "true");
                else if (s == androidx.media3.common.Player.STATE_READY) {
                    durationMs = exo.isCurrentMediaItemLive() || exo.getDuration() == C.TIME_UNSET ? 0 : exo.getDuration();
                    readTracks();
                    if (!prepared) { prepared = true; exo.setPlayWhenReady(wantPlay); event("prepared", null); }
                    event("buffering", "false");
                } else if (s == androidx.media3.common.Player.STATE_ENDED) event("ended", null);
            }
            @Override public void onPlayerError(PlaybackException e) {
                int ec = e.errorCode;
                if (asyncDecode && ec >= PlaybackException.ERROR_CODE_DECODER_INIT_FAILED && ec <= PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED) {
                    asyncDecode = false; event("asyncfail", JSONObject.quote(e.getErrorCodeName()));
                }
                event("error", JSONObject.quote(e.getErrorCodeName() + (e.getCause() != null ? " " + e.getCause().getClass().getSimpleName() : "")));
            }
            @Override public void onTracksChanged(Tracks t) { readTracks(); }
            @Override public void onCues(CueGroup g) {
                StringBuilder b = new StringBuilder();
                for (Cue c : g.cues) if (c.text != null) { if (b.length() > 0) b.append("\n"); b.append(c.text); }
                event("subtitle", JSONObject.quote(b.toString()));
            }
            @Override public void onPositionDiscontinuity(androidx.media3.common.Player.PositionInfo a, androidx.media3.common.Player.PositionInfo b, int reason) {
                if (reason == androidx.media3.common.Player.DISCONTINUITY_REASON_SEEK && pendingSeek != 0) { event("seeked", String.valueOf(pendingSeek)); pendingSeek = 0; }
            }
        });
        ui.removeCallbacks(ticker);
        ui.post(ticker);
    }

    /* (2.1.3) Which decoder plays the picture (the chip's own or a software one) and whether it plays tunneled: the page
       writes it in its log, so a crash report says what decoded a picture that closed the app (#125: a TCL of 2 GB, a
       native crash 3 to 8 s into a 4K HEVC 10-bit channel, and nothing in the log said which decoder it was). Read away
       from the screen's thread: the list of decoders takes a moment on a slow box. */
    private static final java.util.Map<String, String> decoders = new java.util.concurrent.ConcurrentHashMap<>();
    private void decoderSaid(final String name, final long ms) {
        if (name == null) return;
        final boolean asked = tunnel;
        new Thread(() -> {
            String how = decoders.get(name);
            if (how == null) {
                how = "?";
                try {
                    for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos()) {
                        if (i.isEncoder() || !name.equals(i.getName())) continue;
                        boolean tun = false;
                        for (String t : i.getSupportedTypes())
                            if (t.startsWith("video/") && i.getCapabilitiesForType(t).isFeatureSupported(android.media.MediaCodecInfo.CodecCapabilities.FEATURE_TunneledPlayback)) tun = true;
                        boolean sw = android.os.Build.VERSION.SDK_INT >= 29 ? i.isSoftwareOnly() : name.startsWith("OMX.google.") || name.startsWith("c2.android.");
                        how = (sw ? "software" : "hardware") + "," + (tun ? "can" : "cannot");
                        break;
                    }
                } catch (Exception ignored) {}
                decoders.put(name, how);
            }
            try {
                JSONObject o = new JSONObject();
                o.put("name", name);
                o.put("ms", ms);
                o.put("kind", how.startsWith("software") ? "software" : how.startsWith("hardware") ? "hardware" : "");
                o.put("tunnel", !asked ? "off" : how.endsWith(",can") ? "on" : how.endsWith(",cannot") ? "asked, not with this decoder" : "asked");
                event("decoder", o.toString());
            } catch (Exception ignored) {}
        }, "decoder-info").start();
    }

    /* The page hears the time twice a second while it plays.
       A picture that stays still while the sound goes on (a 4K stream a Fire TV Stick cannot keep up with: every
       frame comes too late and is dropped) is told to the page once, after 5 s: it takes a lower quality. */
    private int lastRendered = -1;
    private long lastFrameAt = 0;
    private boolean stallSaid = false;
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (exo != null) {
                positionMs = exo.getCurrentPosition();
                if (exo.isPlaying()) {
                    event("time", String.valueOf((long) positionMs));
                    DecoderCounters dc = exo.getVideoFormat() != null ? exo.getVideoDecoderCounters() : null;
                    if (dc != null) {
                        dc.ensureUpdated();
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (dc.renderedOutputBufferCount != lastRendered || lastFrameAt == 0) { lastRendered = dc.renderedOutputBufferCount; lastFrameAt = now; }
                        else if (!stallSaid && now - lastFrameAt > 5000) { stallSaid = true; event("videostall", String.valueOf(dc.droppedBufferCount)); }
                        rateTick(dc, now);
                        rateWindow(dc, now);
                        if (!hitchSaid) { int h = hitchesLastMinute(); if (h >= 4) { hitchSaid = true; event("hitches", String.valueOf(h)); } }
                    }
                }
                if (System.currentTimeMillis() - statsWanted < 4000) readStats();
            }
            ui.postDelayed(this, 500);
        }
    };
    private int pendingSeek = 0;

    private void event(String name, String arg) {
        if (web == null) return;
        final String js = "window.__aplEvent&&__aplEvent('" + name + "'" + (arg != null ? "," + arg : "") + ")";
        // the page of that moment: it may have been replaced in between (MainActivity.pageGone)
        ui.post(() -> { WebView w = web; if (w != null) w.evaluateJavascript(js, null); });
    }
    /* A new page after Android stopped the old one (MainActivity.pageGone); null while there is none */
    void page(WebView w) { web = w; }

    /* ---------- AVPlay's calls ---------- */
    void open(String u) {
        ui.post(() -> {
            if (exo != null && ((builtMode != null && !builtMode.equals(bufMode)) || builtAsync != asyncDecode)) { exo.release(); exo = null; }
            Float learnt = rates.get(u); hintFps = learnt != null ? learnt : 0;
            ensure();
            smoothReset();
            url = u; prepared = false; wantPlay = false; durationMs = 0; positionMs = 0; lastSummary = "";
            lastRendered = -1; lastFrameAt = 0; stallSaid = false;
            rateDone = false; rateT0 = 0; ui.removeCallbacks(rateBack);
            videoOverride = -1; video.clear(); videoJson = "{}"; statsJson = "{}";
            selector.setParameters(selector.buildUponParameters().setForceHighestSupportedBitrate(false).clearOverrides().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).setTunnelingEnabled(tunnel));
            if (tunnel) exo.setPlaybackParameters(PlaybackParameters.DEFAULT);
            exo.stop();
            exo.clearMediaItems();
            view.setVisibility(View.VISIBLE);
        });
    }
    void prepare() {
        ui.post(() -> {
            if (exo == null || url == null) return;
            tsGuess = guessed(url); picGen++;
            exo.setMediaItem(item(url));
            exo.setPlayWhenReady(false);
            exo.prepare();
        });
    }
    private static MediaItem item(String u) {
        MediaItem.Builder b = new MediaItem.Builder().setUri(Uri.parse(u));
        String l = u.toLowerCase();
        if (l.contains(".m3u8") || l.contains("/hls/") || l.contains("format=m3u8")) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if (l.contains(".mpd")) b.setMimeType(MimeTypes.APPLICATION_MPD);
        return b.build();
    }

    /* (test build 18/12, 2) Where one picture ends and the next begins, in an MPEG-TS channel's H.264.
       The stream marks each picture's start (an access unit delimiter: broadcast H.264 has one before every picture, and
       HLS in media3 goes by it alone). APL TV had media3 guess the starts from the slices as well
       (FLAG_DETECT_ACCESS_UNITS), which media3 says to use only for streams without the markers: with them, each
       picture came out twice under one time (the marker alone, then the picture), and on 50/60 fps channels the TVs'
       decoders dropped pictures by the thousand (Fuego 5642 for 335 shown, Felsen 59308 for 2237, the S9 202 for 837)
       where HLS, on the same phone, showed 50 of 50. Now the markers, as HLS. A channel without any (no picture could
       come: media3 would wait for one) is seen in its first 15 packets of video and starts again at once with the
       guessing, and is remembered (tsGuess). H.265 and MPEG-2 have their own picture markers and never needed it. */
    private volatile boolean tsGuess = false;
    private volatile int picGen = 0;
    private static final String GUESS_PREFS = "ts_guess";
    private boolean guessed(String u) {
        try { return u != null && act.getSharedPreferences(GUESS_PREFS, 0).getStringSet("urls", java.util.Collections.emptySet()).contains(u); }
        catch (Exception e) { return false; }
    }
    private void remember(String u, boolean on) {
        try {
            android.content.SharedPreferences sp = act.getSharedPreferences(GUESS_PREFS, 0);
            java.util.Set<String> set = new java.util.HashSet<>(sp.getStringSet("urls", java.util.Collections.emptySet()));
            if (on ? !set.add(u) : !set.remove(u)) return;
            if (set.size() > 400) { set.clear(); if (on) set.add(u); }
            sp.edit().putStringSet("urls", set).apply();
        } catch (Exception ignored) {}
    }
    /* told from the loading thread: markers seen, or none in the first packets */
    private void markersSeen(int gen, boolean seen, boolean guessing) {
        ui.post(() -> {
            if (gen != picGen || url == null || exo == null) return;
            if (seen) { if (guessing) remember(url, false); return; }      // the channel has them now: the markers next time
            if (guessing || tsGuess) return;
            tsGuess = true; picGen++; remember(url, true);
            boolean pw = exo.getPlayWhenReady();
            exo.stop();
            exo.setMediaItem(item(url));
            exo.prepare();
            exo.setPlayWhenReady(pw);
        });
    }
    private final class TsFactory implements ExtractorsFactory {
        private final DefaultExtractorsFactory base = new DefaultExtractorsFactory();
        private boolean transcode = true;
        private androidx.media3.extractor.text.SubtitleParser.Factory parsers = new androidx.media3.extractor.text.DefaultSubtitleParserFactory();
        @Override public synchronized ExtractorsFactory experimentalSetTextTrackTranscodingEnabled(boolean on) {
            transcode = on; base.experimentalSetTextTrackTranscodingEnabled(on); return this;
        }
        @Override public synchronized ExtractorsFactory setSubtitleParserFactory(androidx.media3.extractor.text.SubtitleParser.Factory f) {
            parsers = f; base.setSubtitleParserFactory(f); return this;
        }
        @Override public synchronized ExtractorsFactory experimentalSetCodecsToParseWithinGopSampleDependencies(int codecs) {
            base.experimentalSetCodecsToParseWithinGopSampleDependencies(codecs); return this;
        }
        @Override public Extractor[] createExtractors() { return createExtractors(Uri.EMPTY, new java.util.HashMap<>()); }
        @Override public synchronized Extractor[] createExtractors(Uri uri, java.util.Map<String, List<String>> headers) {
            Extractor[] a = base.createExtractors(uri, headers);
            final boolean guessing = tsGuess; final int gen = picGen;
            int flags = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES | (guessing ? DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS : 0);
            for (int i = 0; i < a.length; i++) {
                if (!(a[i] instanceof TsExtractor)) continue;
                final DefaultTsPayloadReaderFactory d = new DefaultTsPayloadReaderFactory(flags, java.util.Collections.<Format>emptyList());
                TsPayloadReader.Factory f = new TsPayloadReader.Factory() {
                    @Override public android.util.SparseArray<TsPayloadReader> createInitialPayloadReaders() { return d.createInitialPayloadReaders(); }
                    @Override public TsPayloadReader createPayloadReader(int type, TsPayloadReader.EsInfo es) {
                        TsPayloadReader r = d.createPayloadReader(type, es);
                        return r != null && type == TsExtractor.TS_STREAM_TYPE_H264 ? new MarkerWatch(r, gen, guessing) : r;
                    }
                };
                a[i] = new TsExtractor(TsExtractor.MODE_SINGLE_PMT, transcode ? 0 : TsExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA, parsers,
                        new androidx.media3.common.util.TimestampAdjuster(0), f, TsExtractor.DEFAULT_TIMESTAMP_SEARCH_BYTES);
            }
            return a;
        }
    }
    /* Passes the video on untouched, looking for 00 00 01 09 (an H.264 access unit delimiter; a picture's own bytes can't
       hold 00 00 01, and the packet's header starts with 00 00 01 E0-EF) until it finds one or 15 packets went by. */
    private final class MarkerWatch implements TsPayloadReader {
        private final TsPayloadReader in; private final int gen; private final boolean guessing;
        private int starts = 0, zeros = 0; private boolean code = false, said = false;
        MarkerWatch(TsPayloadReader in, int gen, boolean guessing) { this.in = in; this.gen = gen; this.guessing = guessing; }
        @Override public void init(androidx.media3.common.util.TimestampAdjuster t, androidx.media3.extractor.ExtractorOutput o, TsPayloadReader.TrackIdGenerator g) { in.init(t, o, g); }
        @Override public void seek() { zeros = 0; code = false; in.seek(); }
        @Override public void consume(androidx.media3.common.util.ParsableByteArray data, int flags) throws androidx.media3.common.ParserException {
            if (!said) {
                if ((flags & FLAG_PAYLOAD_UNIT_START_INDICATOR) != 0) { starts++; zeros = 0; code = false; }
                byte[] a = data.getData();
                for (int i = data.getPosition(), l = data.limit(); i < l && !said; i++) {
                    int b = a[i] & 0xFF;
                    if (code) { code = false; if ((b & 0x9F) == 0x09) { said = true; markersSeen(gen, true, guessing); } }
                    if (b == 0) zeros++;
                    else { if (b == 1 && zeros >= 2) code = true; zeros = 0; }
                }
                if (!said && starts > 15) { said = true; markersSeen(gen, false, guessing); }
            }
            in.consume(data, flags);
        }
    }

    void play() { ui.post(() -> { wantPlay = true; if (exo != null) exo.setPlayWhenReady(true); }); }
    void pause() { ui.post(() -> { wantPlay = false; if (exo != null) exo.setPlayWhenReady(false); }); }
    void stop() { ui.post(() -> { wantPlay = false; if (exo != null) exo.stop(); }); }
    /* (2.0) The sound on or off, the picture going on (js/player.js setMuted: the multiview gives the sound to another tile) */
    void volume(float v) { ui.post(() -> { volume = v; if (exo != null) exo.setVolume(v); }); }
    private float volume = 1f;
    void close() {
        ui.post(() -> {
            ui.removeCallbacks(rateBack); ui.postDelayed(rateBack, 4000);     // the screen's own rate again, unless a video comes back
            wantPlay = false; url = null; prepared = false;
            if (exo != null) { exo.stop(); exo.clearMediaItems(); }
            view.setVisibility(View.GONE);
            tracksJson = "[]"; currentJson = "[]"; audio.clear(); text.clear(); video.clear(); videoJson = "{}"; statsJson = "{}";
        });
    }
    void seek(long ms, int id) { ui.post(() -> { if (exo == null) return; pendingSeek = id; exo.seekTo(Math.max(0, ms)); positionMs = ms; }); }
    double duration() { return durationMs; }
    double position() { return positionMs; }

    /* Where the picture goes, in the page's coordinates (1920 wide; 1080 on a phone held upright, js/core.js) */
    static volatile float pageW = 1920f;
    void rect(double x, double y, double w, double h) {
        lastRect = new double[]{x, y, w, h};
        ui.post(this::placeView);
    }
    void replace() { ui.post(this::placeView); }
    private void placeView() {
        if (view == null || web == null || lastRect == null) return;
        float k = (web.getWidth() > 0 ? web.getWidth() : act.getResources().getDisplayMetrics().widthPixels) / pageW;
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.round((float) lastRect[2] * k), Math.round((float) lastRect[3] * k));
        p.leftMargin = Math.round((float) lastRect[0] * k);
        p.topMargin = Math.round((float) lastRect[1] * k);
        view.setLayoutParams(p);
    }
    void method(String m) {
        // (2.1.2) ZOOM: the whole screen filled, the picture's edges cut off (js/player.js canZoom); FULL_SCREEN: stretched
        int mode = m != null && m.contains("ZOOM") ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                 : m != null && m.contains("FULL_SCREEN") ? AspectRatioFrameLayout.RESIZE_MODE_FILL : AspectRatioFrameLayout.RESIZE_MODE_FIT;
        ui.post(() -> view.setResizeMode(mode));
    }
    private DefaultHttpDataSource.Factory http;
    /* (2.0) The picture on screen now, small (384 wide, JPEG), for a channel's card on Home: PixelCopy reads the
       video's surface (Android 7 and later) and scales it on the way; the page gets event "snap" { id, img } */
    void snapshot(final int id) {
        ui.post(() -> {
            View sv = view != null ? view.getVideoSurfaceView() : null;
            // (2.0.1) tunneled: the picture goes from the decoder to the screen without the app's surface (it would read black)
            if (tunnel || android.os.Build.VERSION.SDK_INT < 24 || !(sv instanceof android.view.SurfaceView) || exo == null || view.getVisibility() != View.VISIBLE
                || sv.getWidth() <= 0 || sv.getHeight() <= 0) { event("snap", "{\"id\":" + id + "}"); return; }
            int w = 384, h = Math.max(1, Math.round(384f * sv.getHeight() / sv.getWidth()));
            final android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888);
            try {
                android.view.PixelCopy.request((android.view.SurfaceView) sv, bmp, result -> {
                    String img = null;
                    if (result == android.view.PixelCopy.SUCCESS) {
                        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, out);
                        img = "data:image/jpeg;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
                    }
                    bmp.recycle();
                    event("snap", "{\"id\":" + id + (img != null ? ",\"img\":\"" + img + "\"" : "") + "}");
                }, ui);
            } catch (Exception e) { bmp.recycle(); event("snap", "{\"id\":" + id + "}"); }
        });
    }

    void property(String key, String value) {
        // a server that only lets some players in (the app remembered which): its streams under the same name
        // (2.0) playback speed, from the player's menu (0.5 to 2)
        if ("SPEED".equals(key)) {
            float v = 1f;
            try { v = Float.parseFloat(value); } catch (Exception e) { v = 1f; }
            final float sp = tunnel ? 1f : Math.max(0.25f, Math.min(4f, v));   // (2.0.1) tunneled playback keeps the normal speed
            ui.post(() -> { if (exo != null) exo.setPlaybackParameters(new PlaybackParameters(sp)); });
            return;
        }
        if ("USER_AGENT".equals(key)) { String ua = value == null || value.isEmpty() ? UA : value; ui.post(() -> { if (http != null) http.setUserAgent(ua); }); return; }
        // "the best quality from the start" (Samsung's ADAPTIVE_INFO STARTBITRATE=HIGHEST)
        if ("ADAPTIVE_INFO".equals(key) && value != null && value.contains("HIGHEST"))
            ui.post(() -> { if (selector != null) selector.setParameters(selector.buildUponParameters().setForceHighestSupportedBitrate(true)); });
    }

    /* ---------- tracks, in AVPlay's shape ---------- */
    private void readTracks() {
        if (exo == null) return;
        audio.clear(); text.clear(); video.clear();
        JSONArray all = new JSONArray(), cur = new JSONArray(), vids = new JSONArray();
        StringBuilder sum = new StringBuilder();
        boolean anyAudio = false, audioOk = false;
        String badAudio = "";
        try {
            List<Tracks.Group> groups = exo.getCurrentTracks().getGroups();
            for (int g = 0; g < groups.size(); g++) {
                Tracks.Group grp = groups.get(g);
                int type = grp.getType();
                if (type != C.TRACK_TYPE_AUDIO && type != C.TRACK_TYPE_TEXT && type != C.TRACK_TYPE_VIDEO) continue;
                // the log line: every track, with what this device can play
                for (int i = 0; i < grp.length; i++) {
                    Format f = grp.getTrackFormat(i);
                    boolean ok = grp.isTrackSupported(i, true);
                    if (sum.length() > 0) sum.append(", ");
                    sum.append(type == C.TRACK_TYPE_VIDEO ? "video " : type == C.TRACK_TYPE_AUDIO ? "audio " : "text ").append(describe(f));
                    if (!ok && type != C.TRACK_TYPE_TEXT) sum.append(" (not supported here)");
                    if (type == C.TRACK_TYPE_AUDIO) { anyAudio = true; if (ok) audioOk = true; else if (badAudio.isEmpty()) badAudio = shortName(f.sampleMimeType); }
                }
                // the qualities of the picture (a stream with several): for the Quality button
                if (type == C.TRACK_TYPE_VIDEO) for (int i = 0; i < grp.length; i++) {
                    if (!grp.isTrackSupported(i, true)) continue;
                    Format f = grp.getTrackFormat(i);
                    // an HLS I-frame playlist (EXT-X-I-FRAME-STREAM-INF) is for previews while seeking, not a quality (#72)
                    if ((f.roleFlags & C.ROLE_FLAG_TRICK_PLAY) != 0) continue;
                    JSONObject q = new JSONObject();
                    q.put("index", video.size()); q.put("w", f.width); q.put("h", f.height); q.put("bitrate", f.bitrate > 0 ? f.bitrate : 0);
                    video.add(new int[]{g, i});
                    vids.put(q);
                }
                for (int i = 0; i < grp.length; i++) {
                    // A track beyond what the decoder announces (4K HEVC on a small device) can still be the
                    // one that plays: keep it when it is selected
                    if (!grp.isTrackSupported(i, true) && !grp.isTrackSelected(i) && type != C.TRACK_TYPE_TEXT) continue;
                    Format f = grp.getTrackFormat(i);
                    JSONObject extra = new JSONObject();
                    String kind; int index;
                    if (type == C.TRACK_TYPE_AUDIO) { kind = "AUDIO"; index = audio.size(); audio.add(new int[]{g, i}); }
                    else if (type == C.TRACK_TYPE_TEXT) { kind = "TEXT"; index = text.size(); text.add(new int[]{g, i}); }
                    else { kind = "VIDEO"; index = 0; }
                    extra.put("language", f.language != null ? f.language : "");
                    extra.put("fourCC", f.codecs != null ? f.codecs : (f.sampleMimeType != null ? f.sampleMimeType : ""));
                    if (type == C.TRACK_TYPE_AUDIO) extra.put("channels", f.channelCount > 0 ? String.valueOf(f.channelCount) : "");
                    if (type == C.TRACK_TYPE_VIDEO) {
                        extra.put("Width", f.width); extra.put("Height", f.height);
                        extra.put("FrameRate", f.frameRate > 0 ? String.valueOf(Math.round(f.frameRate)) : "");
                        extra.put("Bit_rate", f.bitrate > 0 ? String.valueOf(f.bitrate) : "");
                    }
                    if (f.label != null) extra.put("label", f.label);
                    JSONObject t = new JSONObject();
                    t.put("index", index); t.put("type", kind); t.put("extra_info", extra.toString());
                    if (type != C.TRACK_TYPE_VIDEO) all.put(t);
                    if (grp.isTrackSelected(i)) cur.put(t);
                }
            }
        } catch (Exception ignored) {}
        tracksJson = all.toString();
        currentJson = cur.toString();
        try { JSONObject v = new JSONObject(); v.put("override", videoOverride); v.put("list", vids); videoJson = v.toString(); } catch (Exception ignored) {}
        String s = sum.toString();
        if (s.length() > 0 && !s.equals(lastSummary)) {
            lastSummary = s;
            try {
                JSONObject o = new JSONObject();
                o.put("tracks", s.length() > 600 ? s.substring(0, 600) + "…" : s);
                o.put("noAudio", anyAudio && !audioOk ? badAudio : "");
                event("info", o.toString());
            } catch (Exception ignored) {}
        }
    }
    private String lastSummary = "";
    private static String describe(Format f) {
        StringBuilder b = new StringBuilder(shortName(f.sampleMimeType));
        if (f.codecs != null) b.append(" ").append(f.codecs);
        if (f.width > 0) b.append(" ").append(f.width).append("x").append(f.height);
        if (f.channelCount > 0) b.append(" ").append(f.channelCount).append("ch");
        if (f.language != null) b.append(" ").append(f.language);
        return b.toString();
    }
    /* "audio/vnd.dts.hd" → "DTS-HD": the name people know */
    private static String shortName(String mime) {
        if (mime == null) return "?";
        switch (mime) {
            case MimeTypes.AUDIO_AC3: return "AC3";
            case MimeTypes.AUDIO_E_AC3: case MimeTypes.AUDIO_E_AC3_JOC: return "E-AC3";
            case MimeTypes.AUDIO_AC4: return "AC4";
            case MimeTypes.AUDIO_DTS: return "DTS";
            case MimeTypes.AUDIO_DTS_HD: return "DTS-HD";
            case MimeTypes.AUDIO_DTS_EXPRESS: return "DTS Express";
            case MimeTypes.AUDIO_TRUEHD: return "TrueHD";
            case MimeTypes.AUDIO_AAC: return "AAC";
            case MimeTypes.AUDIO_MPEG: return "MP3";
            case MimeTypes.AUDIO_OPUS: return "Opus";
            case MimeTypes.AUDIO_FLAC: return "FLAC";
            case MimeTypes.VIDEO_H265: return "HEVC";
            case MimeTypes.VIDEO_H264: return "H.264";
            case MimeTypes.VIDEO_AV1: return "AV1";
            case MimeTypes.VIDEO_VP9: return "VP9";
            case MimeTypes.VIDEO_MPEG2: return "MPEG-2";
            default: return mime.replaceFirst("^[a-z]+/", "");
        }
    }
    /* Stream Info (the page asks once a second while it shows it): the picture, the sound, the connection */
    private void readStats() {
        if (exo == null) return;
        try {
            JSONObject o = new JSONObject();
            Format v = exo.getVideoFormat(), a = exo.getAudioFormat();
            if (v != null) {
                o.put("w", v.width); o.put("h", v.height);
                if (v.frameRate > 0) o.put("fps", v.frameRate);
                o.put("vcodec", v.codecs != null ? v.codecs : (v.sampleMimeType != null ? v.sampleMimeType : ""));
                if (v.bitrate > 0) o.put("vbitrate", v.bitrate);
                if (v.colorInfo != null) {
                    if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_ST2084) o.put("hdr", MimeTypes.VIDEO_DOLBY_VISION.equals(v.sampleMimeType) ? "Dolby Vision" : "HDR10");
                    else if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_HLG) o.put("hdr", "HLG");
                }
            }
            if (a != null) {
                o.put("acodec", a.sampleMimeType != null ? a.sampleMimeType : (a.codecs != null ? a.codecs : ""));
                if (a.channelCount > 0) o.put("channels", a.channelCount);
                if (a.sampleRate > 0) o.put("rate", a.sampleRate);
                if (a.bitrate > 0) o.put("abitrate", a.bitrate);
            }
            if (meter != null) o.put("bandwidth", meter.getBitrateEstimate());
            o.put("buffered", exo.getTotalBufferedDuration() / 1000.0);
            DecoderCounters dc = exo.getVideoDecoderCounters();
            if (dc != null) { dc.ensureUpdated(); o.put("dropped", dc.droppedBufferCount); o.put("frames", dc.renderedOutputBufferCount); }
            smoothStats(o);
            statsJson = o.toString();
        } catch (Exception ignored) {}
    }
    String stats() {
        if (System.currentTimeMillis() - statsWanted > 4000) ui.post(this::readStats);
        statsWanted = System.currentTimeMillis();
        return statsJson;
    }
    String videoJson() { return videoJson; }
    /* One quality of the picture (index in the list), or -1: automatic again */
    void selectVideo(int index) {
        ui.post(() -> {
            if (exo == null) return;
            if (index < 0 || index >= video.size()) {
                videoOverride = -1;
                exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO).build());
            } else {
                int[] gi = video.get(index);
                Tracks.Group grp = exo.getCurrentTracks().getGroups().get(gi[0]);
                videoOverride = index;
                exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon()
                    .setOverrideForType(new TrackSelectionOverride(grp.getMediaTrackGroup(), gi[1])).build());
            }
        });
    }
    String tracksJson() { return tracksJson; }
    String currentJson() { return currentJson; }
    void select(String type, int index) {
        ui.post(() -> {
            if (exo == null) return;
            List<int[]> list = "AUDIO".equals(type) ? audio : text;
            if (index < 0 || index >= list.size()) return;
            int[] gi = list.get(index);
            Tracks.Group grp = exo.getCurrentTracks().getGroups().get(gi[0]);
            exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(grp.getType(), false)
                .setOverrideForType(new TrackSelectionOverride(grp.getMediaTrackGroup(), gi[1])).build());
        });
    }
    void subtitles(boolean on) {
        ui.post(() -> { if (exo != null) exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !on).build()); });
    }

    /* The app in the background: the picture waits (a channel starts again live when it comes back) */
    /* (2.0.1) Tunneled playback on or off (Settings > Playback): from the next video, and the one playing now */
    void tunneling(boolean on) {
        ui.post(() -> {
            tunnel = on;
            if (selector != null) selector.setParameters(selector.buildUponParameters().setTunnelingEnabled(on));
            if (on && exo != null) exo.setPlaybackParameters(PlaybackParameters.DEFAULT);
        });
    }
    /* (test build 18/12) Smoothness (Stream Info): each picture as it goes to the screen (VideoFrameMetadataListener, on
       the player's thread: arithmetic only). Its time in the stream (pts) gives the channel's frame rate, counted, and
       whether the provider's timing is even; its time on the screen gives the hitches: a picture held 2.5 frames or
       more (45 ms at least), a stall of under 3 s included. A picture sent to the screen after its time: late. */
    static volatile String bufMode = "fast";
    private String builtMode = null;
    private volatile String vDec = "", aDec = "";
    private final long[] ptsD = new long[128];
    private final long[] hitchAt = new long[64];
    private int ptsN = 0, hitchN = 0, lateN = 0, frameN = 0;
    private long lastPts = -1, lastRel = -1, perUs = 0;
    private boolean hitchSaid = false;
    static volatile boolean asyncDecode = false;
    private boolean builtAsync = false;
    private static final java.util.Map<String, Float> rates = new java.util.concurrent.ConcurrentHashMap<>();
    private long winT = 0; private int winAll = 0, winShown = 0;
    private float streamFps = 0, shownFps = 0;
    /* each half second: pictures in (shown + dropped + skipped) and shown, over a few seconds */
    private void rateWindow(DecoderCounters dc, long now) {
        int all = dc.renderedOutputBufferCount + dc.droppedBufferCount + dc.skippedOutputBufferCount, shown = dc.renderedOutputBufferCount;
        if (winT == 0 || all < winAll) { winT = now; winAll = all; winShown = shown; return; }
        long dt = now - winT;
        if (dt < 3000) return;
        float f = (all - winAll) * 1000f / dt, s = (shown - winShown) * 1000f / dt;
        // (18/12) a decoder dropping by the thousand (a Felsen TV, HiSilicon: 59308 dropped, "968 fps"): the rate from the
        // pictures' own times instead, the shortest gap that comes often (a tenth of them) between two shown in a row
        if (f > 75 || f < 5) { float p = ptsRate(); if (p > 0) f = p; else return; }
        streamFps = streamFps == 0 ? f : streamFps * 0.5f + f * 0.5f; shownFps = shownFps == 0 ? s : shownFps * 0.5f + s * 0.5f;
        winT = now; winAll = all; winShown = shown;
        float snap = 0; for (float r : RATES) if (Math.abs(streamFps - r) / r < 0.06f) snap = r;
        if (snap > 0 && url != null) { if (rates.size() > 400) rates.clear(); rates.put(url, snap); }
    }
    private synchronized float ptsRate() {
        int n = Math.min(ptsN, ptsD.length);
        if (n < 16) return 0;
        long[] c = java.util.Arrays.copyOf(ptsD, n); java.util.Arrays.sort(c);
        long d = c[n / 10];
        return d > 0 ? 1e6f / d : 0;
    }
    private synchronized void smoothReset() { winT = 0; streamFps = 0; shownFps = 0; ptsN = 0; hitchN = 0; lateN = 0; frameN = 0; lastPts = -1; lastRel = -1; perUs = 0; hitchSaid = false; }
    private synchronized void frameSeen(long pts, long rel) {
        long now = System.nanoTime();
        frameN++;
        if (rel < now - 2000000L) lateN++;
        if (lastPts >= 0) {
            long d = pts - lastPts;
            if (d > 0 && d < 200000) {
                ptsD[ptsN % ptsD.length] = d; ptsN++;
                if (ptsN % 32 == 0) { int n = Math.min(ptsN, ptsD.length); long[] c = java.util.Arrays.copyOf(ptsD, n); java.util.Arrays.sort(c); perUs = c[n / 2]; }
            }
        }
        long pu = streamFps > 5 ? (long) (1e6 / streamFps) : perUs;
        if (lastRel >= 0 && pu > 0) {
            long gap = rel - lastRel, per = pu * 1000L;
            if (gap > Math.max(per * 5 / 2, 45000000L) && gap < 3000000000L) { hitchAt[hitchN % hitchAt.length] = android.os.SystemClock.elapsedRealtime(); hitchN++; }
        }
        lastPts = pts; lastRel = rel;
    }
    private synchronized int hitchesLastMinute() {
        long t = android.os.SystemClock.elapsedRealtime() - 60000; int c = 0;
        for (int i = 0; i < Math.min(hitchN, hitchAt.length); i++) if (hitchAt[i] >= t) c++;
        return c;
    }
    private static String kindOf(String name) {
        if (name == null || name.isEmpty()) return "";
        if (name.startsWith("APL TV")) return "app";
        String how = decoders.get(name);
        if (how == null) {
            how = name.startsWith("OMX.google.") || name.startsWith("c2.android.") ? "software" : "hardware";
            try {
                for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos())
                    if (!i.isEncoder() && name.equals(i.getName())) { if (android.os.Build.VERSION.SDK_INT >= 29) how = i.isSoftwareOnly() ? "software" : "hardware"; break; }
            } catch (Exception ignored) {}
            decoders.put(name, how + ",?");
        }
        return how.startsWith("software") ? "software" : "hardware";
    }
    private void smoothStats(JSONObject o) throws org.json.JSONException {
        synchronized (this) {
            int n = Math.min(ptsN, ptsD.length);
            long pu = streamFps > 5 ? (long) (1e6 / streamFps) : perUs;
            if (streamFps > 5) o.put("fpsc", Math.round(streamFps * 10) / 10.0);
            if (shownFps > 0) o.put("shownFps", Math.round(shownFps * 10) / 10.0);
            if (n >= 32 && pu > 0) {           // the provider's timing: each gap against the nearest whole number of pictures
                long dev = 0; for (int i = 0; i < n; i++) { long m = ptsD[i] % pu; dev += Math.min(m, pu - m); }
                o.put("jitter", Math.round(dev / (double) n / 100.0) / 10.0);           // ms
            }
            o.put("hitches", hitchesLastMinute());
            o.put("late", lateN); o.put("shown", frameN);
        }
        try { o.put("hz", Math.round(act.getWindowManager().getDefaultDisplay().getRefreshRate() * 100) / 100.0); } catch (Exception ignored) {}
        o.put("vdec", vDec); o.put("vkind", kindOf(vDec));
        o.put("adec", aDec); o.put("akind", kindOf(aDec));
        o.put("buf", builtMode != null ? builtMode : bufMode);
        o.put("tunnel", tunnel);
        o.put("oprate", Math.round(opRate)); o.put("async", builtAsync);
        Format vf = exo != null ? exo.getVideoFormat() : null;
        o.put("media3", androidx.media3.common.MediaLibraryInfo.VERSION);
        if (vf != null) o.put("pics", MimeTypes.VIDEO_H264.equals(vf.sampleMimeType) && tsGuess ? "guessed" : "markers");
    }
    void decoding(boolean fast, boolean hint) { asyncDecode = fast; speedHint = hint; }
    void bufferMode(String m) { bufMode = "steady".equals(m) || "extra".equals(m) ? m : "fast"; }

    /* (test build 17/12) Match Frame Rate (Settings > Playback): the screen at the channel's own rate while it plays full
       screen, 50 Hz for a 25/50 fps channel, 60 for 30/60, 24 for a 24 fps film, as TiviMate and Kodi do. A 50 fps channel
       on a 60 Hz screen shows every fifth picture twice: ten hitches a second, plain on a football pan. An MPEG-TS
       channel doesn't say its rate (HLS does, in its playlist): it is counted from the pictures shown, over 2.5 s.
       Only full screen (the previews would make the screen go black at each channel), the TV's own size kept. */
    static volatile boolean matchRate = false;
    private boolean rateDone = false;
    private long rateT0 = 0;
    private int rateN0 = 0;
    private static final float[] RATES = { 23.976f, 24f, 25f, 29.97f, 30f, 47.952f, 48f, 50f, 59.94f, 60f };
    void matchRate(boolean on) { ui.post(() -> { matchRate = on; if (!on) rateBack.run(); else rateDone = false; }); }
    private final Runnable rateBack = this::rateRestore;
    private void rateRestore() {
        try {
            android.view.WindowManager.LayoutParams lp = act.getWindow().getAttributes();
            if (lp.preferredDisplayModeId != 0) { lp.preferredDisplayModeId = 0; act.getWindow().setAttributes(lp); }
        } catch (Exception ignored) {}
    }
    private boolean fullScreen() {
        if (lastRect == null) return false;
        return lastRect[2] >= pageW * 0.9 && lastRect[0] <= pageW * 0.05;
    }
    private void rateTick(DecoderCounters dc, long now) {
        if (!matchRate || rateDone || android.os.Build.VERSION.SDK_INT < 23) return;
        int n = dc.renderedOutputBufferCount + dc.droppedBufferCount + dc.skippedOutputBufferCount;
        Format f = exo.getVideoFormat();
        float fps = f != null && f.frameRate > 0 ? f.frameRate : 0;
        if (fps <= 0) {
            if (rateT0 == 0 || n < rateN0) { rateT0 = now; rateN0 = n; return; }
            if (now - rateT0 < 2500) return;
            fps = (n - rateN0) * 1000f / (now - rateT0);
        }
        float snap = 0;
        for (float r : RATES) if (Math.abs(fps - r) / r < 0.04f && (snap == 0 || Math.abs(fps - r) < Math.abs(fps - snap))) snap = r;
        if (snap == 0) { rateT0 = 0; return; }                  // not settled yet (a slow start): counted again
        if (!fullScreen()) return;                               // counted; applied once it is full screen
        rateDone = true;
        try {
            android.view.Display d = act.getWindowManager().getDefaultDisplay();
            android.view.Display.Mode cur = d.getMode();
            if (fits(cur.getRefreshRate(), snap)) { event("framerate", "{\"fps\":" + Math.round(snap) + ",\"hz\":" + Math.round(cur.getRefreshRate()) + ",\"same\":true}"); return; }
            android.view.Display.Mode best = null;
            for (android.view.Display.Mode m : d.getSupportedModes()) {
                if (m.getPhysicalWidth() != cur.getPhysicalWidth() || m.getPhysicalHeight() != cur.getPhysicalHeight()) continue;
                if (!fits(m.getRefreshRate(), snap)) continue;
                if (best == null || m.getRefreshRate() < best.getRefreshRate()) best = m;     // 50 before 100, 24 before 48
            }
            if (best == null) { event("framerate", "{\"fps\":" + Math.round(snap) + ",\"none\":true}"); return; }
            android.view.WindowManager.LayoutParams lp = act.getWindow().getAttributes();
            lp.preferredDisplayModeId = best.getModeId();
            act.getWindow().setAttributes(lp);
            event("framerate", "{\"fps\":" + Math.round(snap) + ",\"hz\":" + Math.round(best.getRefreshRate()) + "}");
        } catch (Exception e) { /* no switch */ }
    }
    /* a screen rate that shows every picture the same time: the rate itself or twice it (59.94 and 60 kept apart) */
    private static boolean fits(float hz, float fps) {
        for (int k = 1; k <= 2; k++) if (Math.abs(hz - fps * k) < 0.05f * k) return true;
        return false;
    }

    /* Whether a video decoder of this device can play tunneled (H.264 or HEVC): the setting shows only there */
    static boolean canTunnel() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 21) return false;
            for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (i.isEncoder()) continue;
                for (String t : i.getSupportedTypes()) {
                    if (!"video/avc".equalsIgnoreCase(t) && !"video/hevc".equalsIgnoreCase(t)) continue;
                    if (i.getCapabilitiesForType(t).isFeatureSupported(android.media.MediaCodecInfo.CodecCapabilities.FEATURE_TunneledPlayback)) return true;
                }
            }
        } catch (Exception e) { /* unknown: not offered */ }
        return false;
    }

    void suspend() { ui.post(() -> { if (exo == null || suspended) return; suspended = true; wasPlaying = exo.getPlayWhenReady(); exo.setPlayWhenReady(false); }); }
    void restore() { ui.post(() -> { if (exo == null || !suspended) return; suspended = false; if (wasPlaying) exo.setPlayWhenReady(true); }); }
    void release() { ui.removeCallbacks(ticker); if (exo != null) { exo.release(); exo = null; } }
}
