package com.tngmshr.photo_resize;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;

// ギャラリーから届いた画像 URI を、HTML が取得し終えるまで保持する。
final class IncomingPhotos {
    private final ContentResolver resolver;
    private final Map<String, Uri> pending = new LinkedHashMap<>();
    private long nextId;

    // 共有元の URI を開くための ContentResolver を保持する。
    IncomingPhotos(ContentResolver resolver) {
        this.resolver = resolver;
    }

    // 共有の EXTRA_STREAM と ClipData を集め、同じ画像が二重に届く場合はまとめる。
    @SuppressWarnings("deprecation")
    synchronized boolean accept(Intent intent) {
        String mime = intent.getType();
        String action = intent.getAction();
        if (mime == null || !mime.startsWith("image/")
                || (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action))) {
            return false;
        }
        LinkedHashSet<Uri> photos = new LinkedHashSet<>();
        try {
            if (Intent.ACTION_SEND.equals(action)) {
                Object stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                addUri(photos, stream);
            } else {
                ArrayList<?> streams = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (streams != null) {
                    for (Object stream : streams) addUri(photos, stream);
                }
            }
        } catch (RuntimeException exception) {
            // EXTRA_STREAM を読めなくても、ClipData に画像があれば受け取る。
        }
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int index = 0; index < clip.getItemCount(); index++) {
                addUri(photos, clip.getItemAt(index).getUri());
            }
        }
        for (Uri photo : photos) pending.put(Long.toString(nextId++), photo);
        return !photos.isEmpty();
    }

    // 共有元が Android のコンテンツとして提供した URI だけを受け取る。
    private static void addUri(LinkedHashSet<Uri> photos, Object value) {
        if (value instanceof Uri && "content".equals(((Uri) value).getScheme())) photos.add((Uri) value);
    }

    // HTML がこれから読み込む共有写真の番号を返す。
    synchronized String ids() {
        return new JSONArray(pending.keySet()).toString();
    }

    // HTML で取り込みが済んだ写真を待機一覧から外す。
    synchronized void acknowledge(String id) {
        pending.remove(id);
    }

    // 共有写真を読み出し、画像 MIME と URL エンコードした名前を添えてストリームで返す。
    WebResourceResponse open(String id) {
        Uri uri;
        synchronized (this) {
            uri = pending.get(id);
        }
        if (uri == null) return null;
        try {
            String mime = resolver.getType(uri);
            if (mime == null || !mime.matches("image/[a-zA-Z0-9.+-]+")) mime = "application/octet-stream";
            String name = displayName(uri, id);
            InputStream stream = resolver.openInputStream(uri);
            if (stream == null) return null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Type", mime);
            headers.put("X-Photo-Name", Uri.encode(name));
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Content-Security-Policy", "sandbox; default-src 'none'");
            headers.put("X-Frame-Options", "DENY");
            return new WebResourceResponse(mime, null, 200, "OK", headers, stream);
        } catch (RuntimeException | IOException exception) {
            return null;
        }
    }

    // 共有元が公開するファイル名を取得し、不明な場合は番号付きの名前を返す。
    private String displayName(Uri uri, String id) {
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                String name = column >= 0 ? cursor.getString(column) : null;
                if (name != null && !name.isEmpty()) return name;
            }
        } catch (RuntimeException exception) {
            // 名前が取得できなくてもストリームは開ける場合がある。
        }
        return "共有写真-" + id;
    }
}
