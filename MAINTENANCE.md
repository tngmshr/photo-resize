# 写真リサイズの保守

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `photo-resize.html` | 正本とPC配布用。設定・画面・CSS・JavaScriptを収録 |
| `docs/index.html` | 正本のコピー。GitHub Pages用 |
| `docs/sw.js` | PWAのオフライン用キャッシュと版数 |
| `docs/manifest.webmanifest`、`docs/` 内の画像 | ホーム画面追加用の設定とアイコン |
| `update-docs.ps1` | PWA用HTMLをコピーし、文字コード・版数・コピー結果を確認 |
| `tests/core.test.mjs` | HTML内の `<script id="core">` をNodeでテスト |

## よくある修正

メモ帳で `photo-resize.html` を開き、Ctrl+Fで次の名前を探す。「名前を付けて保存」の文字コードは「UTF-8」を選ぶ。

- **既定サイズ**　「設定値」ブロックの `DEFAULT_LONG_SIDE`（px）、`DEFAULT_PERCENT`（%）を変更。画質は `DEFAULT_QUALITY`（0〜100）。初期値の確認時は、保存済みの設定がないブラウザのプロファイルで開く。
- **プリセット**　「設定値」の `LONG_SIDE_PRESETS` に長辺の数値を並べる。容量は `CAPACITY_PRESETS` の `value` と `unit`（`"KB"` または `"MB"`）を変更。
- **サムネイル**　「設定値」の `PHOTO_PREVIEW_SIZE` が選択欄、`RESULT_PREVIEW_SIZE` が結果欄の生成時の長辺（px）。画面上の枠はCSSの `.preview-button` と `.thumbnail` で調整。
- **文言**　画面に出ている文言をCtrl+Fで探す。ボタンや見出しはHTML、枚数やエラーなどの表示はJavaScript。ボタンの `id`、入力欄の `value` は画面の処理から参照するため、表示する文字だけを変更。
- **色**　CSS冒頭の「配色」で、`--page`（背景）、`--surface`（パネル）、`--line`（枠）、`--accent`（アクセント）を変更。ダークモードはすぐ下の `prefers-color-scheme: dark` を編集。
- **HEICの変換部品**　「設定値」の `HEIC_URL` と `HEIC_INTEGRITY` に固定版のURLと検証値を設定し、`<head>` のCSPにある許可URLも合わせる。

## 不具合を調べる

EdgeまたはChromeでHTMLを開く。F12を押し、「コンソール」を開いて操作を再現する。

- ボタンが動かない場合は、再読み込み直後の赤いエラーを確認。右端の `photo-resize.html` を押すとエラーの箇所に移動する。
- 写真が処理できない場合は「写真の処理に失敗」「HEICの変換に失敗」、保存できない場合は「ZIPの作成に失敗」「写真の共有に失敗」の詳細を確認。
- PWAのオフライン起動ができない場合は「オフライン用ワーカーの登録に失敗」を確認。開発者ツールの「アプリケーション」から「サービス ワーカー」と「キャッシュ ストレージ」を開き、現在の版数とキャッシュを確認。

## テスト

リポジトリ直下で実行。Node.js 24を使用。追加パッケージは不要。

```powershell
node --test tests/
```

画面を変えたら、`photo-resize.html` をブラウザで直接開き、写真の選択・拡大・リサイズ・保存を確認。向きと位置情報の確認には [検証用JPEG](tests/fixtures/orientation-6-gps.jpg) を使用。「縮小しない」で結果が240 × 320 px、保存した写真を選び直すと元の位置情報の表示が消える。

## 版を上げてPWAへ反映する

1. `photo-resize.html` の「設定値」にある `VERSION` と `docs/sw.js` 先頭の `VERSION` を同じ新しい番号にする。HTML・マニフェスト・アイコンを変更して配布するときも版を上げる。
2. リポジトリ直下で次のコマンドを実行。正本が `docs/index.html` にコピーされ、版数とSHA-256の一致が表示される。

   ```powershell
   powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\update-docs.ps1
   ```

3. GitHub Pagesでは公開元に `/docs` を指定する。公開後はHTTPSで開き、新しい版の表示と、オフラインでの再読み込みを確認する。
