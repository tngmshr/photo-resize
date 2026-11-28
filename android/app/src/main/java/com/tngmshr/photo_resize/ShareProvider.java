package com.tngmshr.photo_resize;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;

// アプリの共有用キャッシュを、URI の読み取りを許可されたアプリにだけ提供する。
public final class ShareProvider extends ContentProvider {
    // 別の初期化を待たず、共有相手からの要求を受け付ける。
    @Override
    public boolean onCreate() {
        return true;
    }

    // 共有ファイル1件の URI を組み立てる。パスには専用フォルダとファイル名を含める。
    static Uri uri(Context context, File file) {
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".share")
                .appendPath(file.getParentFile().getName()).appendPath(file.getName()).build();
    }

    // URI の先頭が、共有ファイル用に作る UUID 形式かを判定する。
    static boolean isShareId(String id) {
        return id.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    }

    // 専用キャッシュ内にある、指定されたファイル1件だけを解決する。
    private File resolve(Uri uri) throws FileNotFoundException {
        List<String> path = uri.getPathSegments();
        if (path.size() != 2 || !isShareId(path.get(0))) throw new FileNotFoundException();
        String name = path.get(1);
        if (name.equals(".") || name.equals("..") || name.contains("/") || name.contains("\\")) {
            throw new FileNotFoundException();
        }
        try {
            File root = new File(getContext().getCacheDir(), PhotoStorage.SHARE_FOLDER).getCanonicalFile();
            File file = new File(new File(root, path.get(0)), name);
            if (file.equals(file.getCanonicalFile()) && file.isFile()) return file;
        } catch (IOException exception) {
            throw new FileNotFoundException();
        }
        throw new FileNotFoundException();
    }

    // 共有相手に読み取り専用のファイル記述子を渡す。
    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(resolve(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    // 共有先が一覧や取り込みで使うファイル名とバイト数を返す。
    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        String[] columns = projection == null
                ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        try {
            File file = resolve(uri);
            Object[] row = new Object[columns.length];
            for (int index = 0; index < columns.length; index++) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[index])) row[index] = file.getName();
                if (OpenableColumns.SIZE.equals(columns[index])) row[index] = file.length();
            }
            cursor.addRow(row);
        } catch (FileNotFoundException exception) {
            // 次回起動時に片付けたファイルは、結果なしとして返す。
        }
        return cursor;
    }

    // 共有ファイルの MIME を返す。
    @Override
    public String getType(Uri uri) {
        try {
            return mime(resolve(uri));
        } catch (FileNotFoundException exception) {
            return null;
        }
    }

    // 保存時に付けた拡張子を MIME に変換する。
    static String mime(File file) {
        String name = file.getName();
        String extension = name.substring(name.lastIndexOf('.') + 1);
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        return type != null ? type : "application/octet-stream";
    }

    // 共有先からのファイル追加を拒否する。
    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    // 共有先からのファイル更新を拒否する。
    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    // 共有先からのファイル削除を拒否する。
    @Override
    public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
