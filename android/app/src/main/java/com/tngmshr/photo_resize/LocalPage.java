package com.tngmshr.photo_resize;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

// アプリ用の HTTPS オリジンへ同梱 HTML と共有された写真を返す。
final class LocalPage extends WebViewClient {
    static final String HOME = "https://appassets.androidplatform.net/index.html";
    private static final String HEIC = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js";
    private final Activity activity;
    private final IncomingPhotos incoming;

    // WebView の読み込みと外部リンクの処理に使う参照を保持する。
    LocalPage(Activity activity, IncomingPhotos incoming) {
        this.activity = activity;
        this.incoming = incoming;
    }

    // WebView 内の画面遷移を同梱 HTML に限定し、外部の HTTP(S) リンクはブラウザへ渡す。
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!request.isForMainFrame()) return true;
        if (HOME.equals(url.toString())) return false;
        if (!isLocal(url) && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException exception) {
                Toast.makeText(activity, "ブラウザを開けません。", Toast.LENGTH_SHORT).show();
            }
        }
        return true;
    }

    // GET で同梱 HTML と共有写真を返す。通信するのは固定の HEIC 変換スクリプトだけ。
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!"GET".equals(request.getMethod())) return unavailable();
        if (!request.isForMainFrame() && HEIC.equals(url.toString())) return null;
        if (!isLocal(url)) return unavailable();
        if (request.isForMainFrame() && HOME.equals(url.toString())) {
            try {
                return new WebResourceResponse("text/html", "UTF-8", activity.getAssets().open("index.html"));
            } catch (IOException exception) {
                return unavailable();
            }
        }
        String path = url.getEncodedPath();
        if (!request.isForMainFrame() && path != null && path.matches("/shared/[0-9]+")) {
            WebResourceResponse photo = incoming.open(path.substring("/shared/".length()));
            if (photo != null) return photo;
        }
        return unavailable();
    }

    // 擬似ホストがアプリ用 HTTPS オリジンと一致するか確認する。
    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getAuthority());
    }

    // 未対応の要求をネットに流さず、空の 404 を返す。
    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }
}
