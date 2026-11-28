package com.tngmshr.photo_resize;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;

// 同梱 HTML から、共有写真の取得と画像・ZIP の保存および共有を受け付ける。
public final class PhotoResizeBridge {
    private static final int CHUNK_BYTES = 128 * 1024;
    private static final int CHUNK_BASE64_LENGTH = 4 * ((CHUNK_BYTES + 2) / 3);
    private static final String TAG = "PhotoResizeBridge";
    private final Activity activity;
    private final PhotoStorage storage;
    private final IncomingPhotos incoming;
    private final ArrayList<File> preparedShares = new ArrayList<>();
    private PhotoStorage.Target target;
    private long remaining;
    private boolean closed;

    // 画面と入出力の担当を受け取る。
    PhotoResizeBridge(Activity activity, PhotoStorage storage, IncomingPhotos incoming) {
        this.activity = activity;
        this.storage = storage;
        this.incoming = incoming;
    }

    // 共有元から届き、HTML がまだ読み込んでいない写真の番号を返す。
    @JavascriptInterface
    public String sharedPhotoIds() {
        return incoming.ids();
    }

    // HTML が処理した番号を待機一覧から外す。
    @JavascriptInterface
    public void acknowledgeSharedPhoto(String id) {
        incoming.acknowledge(id);
    }

    // 1ファイル分の転送を開始し、保存先または共有用キャッシュを開く。
    @JavascriptInterface
    public synchronized boolean beginFile(String filename, String mime, long bytes, boolean forShare) {
        if (closed || target != null || bytes <= 0 || bytes > 0xffffffffL) return false;
        try {
            target = storage.begin(filename, mime, forShare);
            remaining = bytes;
            return true;
        } catch (IOException | RuntimeException exception) {
            Log.w(TAG, "書き込みを開始できません。", exception);
            return false;
        }
    }

    // Base64 の1区画を展開し、出力先に直接書き込む。
    @JavascriptInterface
    public synchronized boolean appendFile(String base64) {
        if (target == null || base64 == null || base64.length() > CHUNK_BASE64_LENGTH) return false;
        try {
            byte[] chunk = Base64.decode(base64, Base64.DEFAULT);
            if (chunk.length == 0 || chunk.length > CHUNK_BYTES || chunk.length > remaining) return false;
            target.stream.write(chunk);
            remaining -= chunk.length;
            return true;
        } catch (IOException | RuntimeException exception) {
            Log.w(TAG, "データを書き込めません。", exception);
            return false;
        }
    }

    // 指定されたバイト数を書き終えたファイルを確定し、保存したフォルダを返す。
    @JavascriptInterface
    public synchronized String finishFile() {
        if (target == null || remaining != 0) return null;
        try {
            target.finish();
            if (target.file != null) preparedShares.add(target.file);
            String folder = target.folder != null ? target.folder : "";
            target = null;
            return folder;
        } catch (IOException | RuntimeException exception) {
            Log.w(TAG, "ファイルを確定できません。", exception);
            return null;
        }
    }

    // 転送途中のファイルと、共有シートに渡す前の一時ファイルを片付ける。
    @JavascriptInterface
    public synchronized void cancelTransfer() {
        if (target != null) {
            target.discard();
            target = null;
        }
        for (File file : preparedShares) PhotoStorage.discardShare(file);
        preparedShares.clear();
    }

    // 共有用に準備し終えた写真をまとめて Android の共有シートに渡す。
    @JavascriptInterface
    public synchronized boolean sharePrepared() {
        if (closed || target != null || preparedShares.isEmpty()) return false;
        ArrayList<File> files = new ArrayList<>(preparedShares);
        preparedShares.clear();
        activity.runOnUiThread(() -> launchShare(files));
        return true;
    }

    // 共有ファイルの読み取りだけを相手アプリに許可し、1件・複数件の Intent を使い分ける。
    private void launchShare(ArrayList<File> files) {
        try {
            if (activity.isFinishing() || activity.isDestroyed()) {
                for (File file : files) PhotoStorage.discardShare(file);
                return;
            }
            ArrayList<Uri> uris = new ArrayList<>();
            String mime = ShareProvider.mime(files.get(0));
            for (File file : files) {
                uris.add(ShareProvider.uri(activity, file));
                if (!mime.equals(ShareProvider.mime(file))) mime = "image/*";
            }
            Uri first = uris.get(0);
            ClipData clip = ClipData.newRawUri(null, first);
            for (int index = 1; index < uris.size(); index++) {
                clip.addItem(new ClipData.Item(uris.get(index)));
            }
            Intent intent;
            if (uris.size() == 1) {
                intent = new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, first);
            } else {
                intent = new Intent(Intent.ACTION_SEND_MULTIPLE)
                        .putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            intent.setType(mime);
            intent.setClipData(clip);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(Intent.createChooser(intent, null));
        } catch (RuntimeException exception) {
            for (File file : files) PhotoStorage.discardShare(file);
            Log.w(TAG, "共有シートを開けません。", exception);
            Toast.makeText(activity, "共有できません。「保存」を使ってください。", Toast.LENGTH_SHORT).show();
        }
    }

    // 画面の終了時に、書きかけの転送を取り消す。
    synchronized void close() {
        closed = true;
        cancelTransfer();
    }
}
