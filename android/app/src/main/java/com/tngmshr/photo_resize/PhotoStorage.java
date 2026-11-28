package com.tngmshr.photo_resize;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

// 写真・ZIP の MediaStore 保存と、共有用ファイルへの書き込みを扱う。
final class PhotoStorage {
    static final String SHARE_FOLDER = "photo-resize-share";
    private static final String ZIP = "application/zip";
    private static final String TAG = "PhotoStorage";
    private final ContentResolver resolver;
    private final File shareRoot;

    // MediaStore とアプリ専用キャッシュへ書き込む準備をする。
    PhotoStorage(Context context) {
        resolver = context.getContentResolver();
        shareRoot = new File(context.getCacheDir(), SHARE_FOLDER);
    }

    // 新規起動時に、前回の共有で使ったキャッシュだけを片付ける。
    void clearShareCache() {
        File[] folders = shareRoot.listFiles();
        if (folders == null) return;
        for (File folder : folders) {
            if (!ShareProvider.isShareId(folder.getName())) continue;
            File[] files = folder.listFiles();
            if (files != null) {
                for (File file : files) remove(file);
            }
            remove(folder);
        }
    }

    // MIME と名前を確認し、出力先を開く。開けなければ途中のファイルや登録を取り消す。
    Target begin(String filename, String mime, boolean forShare) throws IOException {
        String name = safeName(filename, mime);
        if (forShare) return beginShare(name);

        boolean zip = ZIP.equals(mime);
        String folder = (zip ? Environment.DIRECTORY_DOWNLOADS : Environment.DIRECTORY_PICTURES)
                + "/写真リサイズ";
        Uri collection = zip ? MediaStore.Downloads.EXTERNAL_CONTENT_URI
                : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folder + "/");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(collection, values);
        if (uri == null) throw new IOException("保存先を作れません。");
        Target target = new Target(uri, null, folder);
        try {
            target.stream = resolver.openOutputStream(uri, "w");
            if (target.stream == null) throw new IOException("保存先を開けません。");
            return target;
        } catch (IOException | RuntimeException exception) {
            target.discard();
            throw exception;
        }
    }

    // 共有1件ごとに専用の一時フォルダを作り、同じ名前のファイルを上書きしない。
    private Target beginShare(String filename) throws IOException {
        File folder = new File(shareRoot, UUID.randomUUID().toString());
        if (!folder.mkdirs()) throw new IOException("共有用フォルダを作れません。");
        Target target = new Target(null, new File(folder, filename), null);
        try {
            target.stream = new FileOutputStream(target.file);
            return target;
        } catch (IOException | RuntimeException exception) {
            target.discard();
            throw exception;
        }
    }

    // 出力形式を確認し、安全な名前と拡張子にそろえる。
    private static String safeName(String filename, String mime) {
        String extension = switch (mime) {
            case "image/jpeg" -> ".jpg";
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            case ZIP -> ".zip";
            default -> throw new IllegalArgumentException("対応していない出力形式です。");
        };
        String name = filename.replaceAll("[\\\\/<>:\"|?*\\p{Cntrl}]", "_");
        if (name.endsWith(extension)) name = name.substring(0, name.length() - extension.length());
        while (name.getBytes(StandardCharsets.UTF_8).length > 220) {
            name = name.substring(0, name.offsetByCodePoints(name.length(), -1));
        }
        name = name.replaceAll("[. ]+$", "").trim();
        return (name.isEmpty() ? "photo" : name) + extension;
    }

    // 共有に使えなかったファイルとその専用フォルダを片付ける。
    static void discardShare(File file) {
        remove(file);
        remove(file.getParentFile());
    }

    // 対象が残った場合は端末ログで追跡できるようにする。
    private static void remove(File file) {
        if (file.exists() && !file.delete()) Log.w(TAG, "共有キャッシュを削除できません。");
    }

    // 1ファイル分の出力先。正常時は公開し、失敗時は途中のデータを取り消す。
    final class Target {
        final Uri mediaUri;
        final File file;
        final String folder;
        OutputStream stream;

        // MediaStore 行または共有用の一時ファイルを保持する。
        Target(Uri mediaUri, File file, String folder) {
            this.mediaUri = mediaUri;
            this.file = file;
            this.folder = folder;
        }

        // 書き込みが完了した写真・ZIP をギャラリーやファイルアプリに公開する。
        void finish() throws IOException {
            stream.close();
            stream = null;
            if (mediaUri != null) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                if (resolver.update(mediaUri, values, null, null) != 1) {
                    throw new IOException("保存したファイルを公開できません。");
                }
            }
        }

        // 失敗・キャンセル時にストリームを閉じ、未完成のファイルを片付ける。
        void discard() {
            try {
                if (stream != null) stream.close();
            } catch (IOException exception) {
                Log.w(TAG, "保存先を閉じられません。", exception);
            }
            try {
                if (mediaUri != null) resolver.delete(mediaUri, null, null);
                if (file != null) discardShare(file);
            } catch (RuntimeException exception) {
                Log.w(TAG, "未完了の保存を取り消せません。", exception);
            }
        }
    }
}
