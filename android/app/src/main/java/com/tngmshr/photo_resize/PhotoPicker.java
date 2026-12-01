package com.tngmshr.photo_resize;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;

import java.util.LinkedHashSet;

// WebView の画像入力を標準の画像ピッカーにつなぐ。
final class PhotoPicker extends WebChromeClient {
    private static final int REQUEST = 1;
    private final Activity activity;
    private ValueCallback<Uri[]> pending;

    // ピッカーを起動する Activity を保持する。
    PhotoPicker(Activity activity) {
        this.activity = activity;
    }

    // 画像の複数選択を許可し、起動できなかった場合もコールバックを完了する。
    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        cancel();
        pending = callback;
        // 写真と ZIP（中の写真を取り出して処理する）を選べるようにする。
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "application/zip", "application/x-zip-compressed"});
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            activity.startActivityForResult(intent, REQUEST);
        } catch (ActivityNotFoundException | SecurityException exception) {
            cancel();
            Toast.makeText(activity, "写真を選択できません。", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    // 画像ピッカーの結果を一度だけ返し、キャンセルや選択なしでは null を返す。
    void deliver(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST || pending == null) return;
        LinkedHashSet<Uri> photos = new LinkedHashSet<>();
        if (resultCode == Activity.RESULT_OK && data != null) {
            addContentUri(photos, data.getData());
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int index = 0; index < clip.getItemCount(); index++) {
                    addContentUri(photos, clip.getItemAt(index).getUri());
                }
            }
        }
        complete(photos.isEmpty() ? null : photos.toArray(new Uri[0]));
    }

    // 端末やクラウドの画像を提供する content URI のみ受け付ける。
    private static void addContentUri(LinkedHashSet<Uri> photos, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())) photos.add(uri);
    }

    // 保留中の選択を取り消す。
    void cancel() {
        complete(null);
    }

    // 次の選択に備えて参照を解除してから WebView に結果を渡す。
    private void complete(Uri[] files) {
        ValueCallback<Uri[]> callback = pending;
        pending = null;
        if (callback != null) callback.onReceiveValue(files);
    }
}
