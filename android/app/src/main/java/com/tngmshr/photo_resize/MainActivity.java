package com.tngmshr.photo_resize;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

// 写真リサイズの画面を作り、アプリの起動・再共有・戻る操作を受け付ける。
public final class MainActivity extends Activity {
    private WebView webView;
    private PhotoPicker picker;
    private IncomingPhotos incoming;
    private PhotoResizeBridge bridge;

    // 共有写真を受け付けてから、同梱の HTML を読み込む。
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        PhotoStorage storage = new PhotoStorage(this);
        incoming = new IncomingPhotos(getContentResolver());
        if (savedInstanceState == null) {
            storage.clearShareCache();
            incoming.accept(getIntent());
        }
        picker = new PhotoPicker(this);
        bridge = new PhotoResizeBridge(this, storage, incoming);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        webView.setWebViewClient(new LocalPage(this, incoming));
        webView.setWebChromeClient(picker);
        webView.addJavascriptInterface(bridge, "PhotoResizeAndroid");
        setContentView(makeContent());
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::closePreviewOrFinish);
        }
        webView.loadUrl(LocalPage.HOME);
    }

    // システムバー・切り欠き・キーボードに合わせて WebView の表示領域を確保する。
    private FrameLayout makeContent() {
        FrameLayout content = new FrameLayout(this);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        content.setBackgroundColor(Color.parseColor(dark ? "#1e1e1e" : "#f4f4f4"));
        int matchParent = FrameLayout.LayoutParams.MATCH_PARENT;
        content.addView(webView, new FrameLayout.LayoutParams(matchParent, matchParent));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        return content;
    }

    // 起動済みの画面に共有を通知する。読み込み前の共有は HTML の初期化時に取り込む。
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (incoming.accept(intent)) {
            webView.evaluateJavascript("window.importAndroidShares?.()", null);
        }
    }

    // 画像ピッカーの結果またはキャンセルを WebView に返す。
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        picker.deliver(requestCode, resultCode, data);
    }

    // Android 10〜12 の戻る操作も同じ処理に渡す。
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        closePreviewOrFinish();
    }

    // 拡大中ならダイアログを閉じ、それ以外は画面を終了する。
    private void closePreviewOrFinish() {
        webView.evaluateJavascript(
                "(() => { const dialog = document.getElementById('preview-dialog');"
                        + " if (!dialog?.open) return false; dialog.close(); return true; })()",
                closed -> {
                    if (!"true".equals(closed) && !isDestroyed()) finish();
                });
    }

    // ピッカーと書きかけの保存を終了し、WebView を破棄する。
    @Override
    protected void onDestroy() {
        picker.cancel();
        bridge.close();
        ((FrameLayout) webView.getParent()).removeView(webView);
        webView.destroy();
        super.onDestroy();
    }
}
