package com.umpirescall.demo;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Third Umpire (demo): the game, built for the web (apps/preview), in a full-screen WebView. Its files ship inside the
 * APK under assets/www and are served to the WebView as https://appassets.androidplatform.net/..., so it runs offline
 * and keeps its progress (localStorage) like a website would. Nothing is fetched from the network.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/phone.html?app=1";

    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        web = new WebView(this);
        web.setBackgroundColor(0xFF000000);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // progress and settings
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100); // the phone's font size would push the HUD out of place
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new Files());
        web.addJavascriptInterface(new Bridge(), "UCAndroid");
        WebView.setWebContentsDebuggingEnabled(true); // a demo build: chrome://inspect over USB
        setContentView(web);
        hideBars();
        web.loadUrl(START);
    }

    /** Full screen: the status and navigation bars stay hidden until swiped in. */
    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) hideBars();
    }

    /** Back goes to the game: it closes a menu screen or pauses a match. On the home screen the app steps aside. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.ucBack && window.ucBack()) ? 1 : 0", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"1".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onPause() {
        web.evaluateJavascript("window.ucPause && window.ucPause()", null); // pause the match, quiet the crowd
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.evaluateJavascript("window.ucResume && window.ucResume()", null);
        hideBars();
    }

    /** The phone switched between light and dark: the game's Auto theme follows (the activity isn't recreated). */
    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (web != null) web.evaluateJavascript("window.ucTheme && window.ucTheme()", null);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    /** Serves the game's files from the APK, and nothing from anywhere else. */
    private class Files extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) return missing();
            String path = u.getPath();
            if (path == null || path.equals("/")) path = "/phone.html";
            try {
                InputStream in = getAssets().open("www" + path);
                String type = mime(path);
                boolean text = type.startsWith("text/") || type.endsWith("json");
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-cache");
                headers.put("Access-Control-Allow-Origin", "*");
                return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK", headers, in);
            } catch (IOException e) {
                return missing();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            return !HOST.equals(req.getUrl().getHost()); // stay in the game
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(),
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            case "ttf": return "font/ttf";
            case "woff2": return "font/woff2";
            case "mp3": return "audio/mpeg";
            case "glb": return "model/gltf-binary";
            case "ktx2": return "image/ktx2";
            default: return "application/octet-stream";
        }
    }

    /** What the game asks of the phone: its share sheet, for the result card, its voice, for the commentary, and
     *  whether it is in dark mode, for the game's Auto theme. */
    private class Bridge {
        /** The phone's own dark mode (the WebView would only report this app's window, which is always dark). */
        @JavascriptInterface
        public boolean nightMode() {
            int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
            return night == Configuration.UI_MODE_NIGHT_YES;
        }

        @JavascriptInterface
        public void shareImage(String png64, String text) {
            try {
                byte[] png = Base64.decode(png64, Base64.DEFAULT);
                File card = new File(getCacheDir(), CardProvider.FILE);
                FileOutputStream out = new FileOutputStream(card);
                try {
                    out.write(png);
                } finally {
                    out.close();
                }
                Uri uri = Uri.parse("content://" + CardProvider.AUTHORITY + "/" + CardProvider.FILE);
                final Intent send = new Intent(Intent.ACTION_SEND)
                        .setType("image/png")
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .putExtra(Intent.EXTRA_TEXT, text)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri("", uri));
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        startActivity(Intent.createChooser(send, "Share your call"));
                    }
                });
            } catch (IOException | IllegalArgumentException e) {
                // nothing to share
            }
        }
    }
}
