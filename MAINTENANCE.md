# 写真リサイズの保守

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `photo-resize.html` | 正本とPC配布用。設定・画面・CSS・JavaScriptを収録 |
| `写真リサイズを開く.bat`、`photo-resize.ico` | Edge の専用ウィンドウを開くBATとショートカット用アイコン |
| `CHANGELOG.md` | 版ごとの更新点。HTML内の `CHANGELOG` と同じ内容 |
| `docs/index.html` | 正本のコピー。GitHub Pages用 |
| `docs/sw.js` | PWAのオフライン用キャッシュと版数 |
| `docs/manifest.webmanifest`、`docs/` 内の画像 | ホーム画面追加用の設定とアイコン |
| `update-docs.ps1` | Web用とAndroid用のHTMLをコピーし、文字コード・版数・SHA-256を確認 |
| `android/` | Android 10以上用のJavaプロジェクト |
| `tools/make_app_icons.py` | HTMLのアクセント色からWebとAndroidのアイコンを生成 |
| `tests/core.test.mjs` | HTML内の `<script id="core">` をNodeでテスト |

## よくある修正

メモ帳で `photo-resize.html` を開き、Ctrl+Fで次の名前を探す。「名前を付けて保存」の文字コードは「UTF-8」を選ぶ。

- **既定サイズ**　「設定値」ブロックの `DEFAULT_LONG_SIDE`（px）、`DEFAULT_PERCENT`（%）を変更。画質は `DEFAULT_QUALITY`（0〜100）。初期値の確認時は、保存済みの設定がないブラウザのプロファイルで開く。
- **かんたんの用途**　`EASY_PURPOSES` の各行で `label`（用途名）、`mode`（長辺は `"long"`、縮小しないときは `"keep"`）、`longSide`（長辺のpx）、`format`、`quality`（0〜100）、`capacity`、`unit` を変更する。上限なしは `capacity: ""`、今の画質設定を使うときは `quality` を省く。初期選択は `DEFAULT_EASY_PURPOSE` に用途の `id` を指定する。
- **プリセット**　「設定値」の `LONG_SIDE_PRESETS` に長辺の数値を並べ、ボタンに目安を添えるときは `LONG_SIDE_HINTS` を編集。容量は `CAPACITY_PRESETS` の `value` と `unit`（`"KB"` または `"MB"`）を変更。
- **同時に処理する枚数**　「設定値」の `PARALLEL_DESKTOP`（パソコン）、`PARALLEL_MOBILE`（スマホ）。増やすと速くなるが、メモリの少ない端末では失敗しやすくなる。
- **サムネイル**　「設定値」の `PHOTO_PREVIEW_SIZE` が選択欄、`RESULT_PREVIEW_SIZE` が結果欄の生成時の長辺（px）。画面上の枠はCSSの `.preview-button` と `.thumbnail` で調整。
- **文言**　画面に出ている文言をCtrl+Fで探す。ボタンや見出しはHTML、枚数やエラーなどの表示はJavaScript。ボタンの `id`、入力欄の `value` は画面の処理から参照するため、表示する文字だけを変更。
- **色**　CSS冒頭の「配色」で、`--page`（背景）、`--surface`（パネル）、`--line`（枠）、`--accent`（アクセント）を変更。ダークモードはすぐ下の `prefers-color-scheme: dark` を編集。
- **HEICの変換部品**　取得はパソコンで初期状態がオフ、Android・iPhoneなどの対象端末でオン。設定は自動保存とプリセットに含まれる。変換部品を更新するときは「設定値」の `HEIC_URL` と `HEIC_INTEGRITY` に固定版のURLと検証値を設定し、`<head>` のCSPと `LocalPage.java` にある許可URLも合わせる。
- **Windows 用BAT**　`写真リサイズを開く.bat` は改行を CRLF、文字コードを cp932（Windows-31J）にして保存する。

## 設定画面とショートカット

- 「くわしく」はサイズ、容量の上限、形式と画質の順に表示する。まずサイズの指定を適用し、容量の上限があるときは JPEG・WebP の画質を100%から調整する。それでも収まらなければ寸法を85%ずつ縮める。PNG は寸法で調整する。
- 容量の上限は `capacityMode`（`none`・`each`・`total`）で保存し、処理中は選んだ上限だけを有効にする。旧設定・プリセットに両方の値があれば、読み込み時に合計を選ぶ。
- 「全部の合計」は、ZIP 内のフォルダ付きの UTF-8 ファイル名とヘッダーの分を引いてから、残りを未処理の写真に分ける。処理に失敗した写真の分は後の写真に回す。保存直前には ZIP の実サイズを照合する。処理結果の上限は、実行時に使った設定を参照する。
- Windows 用BATを実行すると、デスクトップのショートカットが指す `--app=` の URL を確認する。起動したフォルダのHTMLと参照先が異なる場合は更新する。

## 不具合を調べる

EdgeまたはChromeでHTMLを開く。F12を押し、「コンソール」を開いて操作を再現する。

- ボタンが動かない場合は、再読み込み直後の赤いエラーを確認。右端の `photo-resize.html` を押すとエラーの箇所に移動する。
- 設定の保存（プリセット）はブラウザの localStorage を使う。保存できない場合は、ブラウザがサイトデータを保存できる設定か確認する。
- 写真が処理できない場合は「写真の処理に失敗」「HEICの変換に失敗」、保存できない場合は「ZIPの作成に失敗」「ZIPの保存に失敗」「写真の共有に失敗」の詳細を確認。
- PWAのオフライン起動ができない場合は「オフライン用ワーカーの登録に失敗」を確認。開発者ツールの「アプリケーション」から「サービス ワーカー」と「キャッシュ ストレージ」を開き、現在の版数とキャッシュを確認。

## テスト

リポジトリ直下で実行。Node.js 24を使用。追加パッケージは不要。

```powershell
node --test tests/
```

画面を変えたら、`photo-resize.html` をブラウザで直接開き、写真の選択・拡大・リサイズ・保存を確認。向きと位置情報の確認には [検証用JPEG](tests/fixtures/orientation-6-gps.jpg) を使用。「縮小しない」で結果が240 × 320 px、保存した写真を選び直すと元の位置情報の表示が消える。

## 版を上げてPWAへ反映する

1. `photo-resize.html` と `docs/sw.js` の `VERSION`、`android/app/build.gradle` の `versionName` を同じ新しい番号にする。HTML・マニフェスト・アイコンを変更して配布するときも版を上げる。
   あわせて `photo-resize.html` の「設定値」にある `CHANGELOG` の先頭に新しい版の更新点を足し、`CHANGELOG.md` にも同じ内容を書く。
2. リポジトリ直下で次のコマンドを実行。正本がWeb用とAndroid用にコピーされ、版数とSHA-256の一致が表示される。

   ```powershell
   powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\update-docs.ps1
   ```

3. GitHub Pagesでは公開元に `/docs` を指定する。公開後はHTTPSで開き、新しい版の表示と、オフラインでの再読み込みを確認する。

## Android アプリの構成

| 場所 | 役割 |
| --- | --- |
| `android/settings.gradle`、`android/gradle/wrapper/` | プロジェクトとGradle 9.3.1の指定 |
| `android/gradle.properties` | AGPの組み込みKotlinとAndroidXを無効化 |
| `android/app/build.gradle` | AGP 9.1.0、SDK 36、minSdk 29、版数とrelease署名 |
| `android/app/src/main/AndroidManifest.xml` | アプリ名、入口、画像の受信、共有用Provider、INTERNET権限 |
| `android/app/src/main/assets/index.html` | 正本のコピー |
| `android/app/src/main/java/com/tngmshr/photo_resize/` | WebView、画像選択、共有受信、保存、共有のJava実装 |
| `android/app/src/main/res/` | 画面テーマとランチャーアイコン |

## Android アプリのビルド

1. HTMLを変えたら、必要に応じてHTML・Service Workerの `VERSION` とGradleの `versionName` をそろえ、上記の `update-docs.ps1` を実行する。
2. `versionCode` は1.4.2で `6`。次のAPKを配布するときは `android/app/build.gradle` の `versionCode` を前回より大きくする。
3. JDK 17以上とAndroid SDK Platform 36、Build Tools 36.0.0を用意する。JDKは下記のMicrosoft製か、Android Studioに同梱された対応バージョンを使う。SDKの場所は環境変数 `ANDROID_HOME` または `android/local.properties` の `sdk.dir` で指定する。
4. リポジトリ直下で実行する。release版の署名には他の自作アプリと同じ `%USERPROFILE%\.android\debug.keystore` を使う。アップデート時も同じ鍵で署名する。

   ```powershell
   $env:JAVA_HOME = 'C:\Program Files\Microsoft\jdk-17.0.20.101-hotspot'
   $env:ANDROID_HOME = 'E:\dev\android-sdk'
   .\android\gradlew.bat -p .\android assembleRelease
   ```

APKの出力先は `android/app/build/outputs/apk/release/app-release.apk`。

実機では、複数選択とキャンセル、写真アプリからの初回・再共有、画像と数十MBのZIPの保存・展開、1枚と複数枚の共有、縦横画面でのシステムバー、拡大中の戻る操作を確認する。HEICは端末で直接開ける写真と、通信が必要な写真の両方で確認する。

## アイコンを作り直す

Pillowが入ったPythonで `python tools/make_app_icons.py` を実行する。HTMLのライト配色の `--accent` が背景色になり、Androidのアイコンと `docs/` のSVG・PNG・ICOが更新される。Windows 用には `docs/favicon.ico` をルートの `photo-resize.ico` にコピーする。
