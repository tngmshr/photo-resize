import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { crc32 as referenceCrc32, deflateRawSync, inflateRawSync } from "node:zlib";

const html = await readFile(new URL("../photo-resize.html", import.meta.url), "utf8");
const coreScript = html.match(/<script id="core">([\s\S]*?)<\/script>/);
assert.ok(coreScript, 'photo-resize.html に <script id="core"> が必要');
const core = runInNewContext(coreScript[1] + "\nPhotoResizeCore;", {
  Blob, TextEncoder, TextDecoder, Uint8Array, RangeError, btoa,
}, { filename: "photo-resize.html（core）" });

const {
  computeSize, fitCanvasSize, fitByteLimit, outputName, uniqueName, crc32, createZip, hasJpegGps, base64Chunks,
  readJpegExif, exifDateTime, dateParts, folderOf, safeFolder, readZip, shareOfBudget, zipEntryOverhead, zipOverhead,
  withinByteLimit, csvText, describeSettings,
} = core;
const utf8 = (text) => new TextEncoder().encode(text);

test("Android 転送の Base64 は128 KiBずつに分かれ、元のバイト列に戻せる", async () => {
  const size = 128 * 1024;
  const source = Buffer.from(Uint8Array.from({ length: 2 * size + 1 }, (_, index) => index % 256));
  const chunks = await Array.fromAsync(base64Chunks(new Blob([source])));
  const decoded = chunks.map((chunk) => Buffer.from(chunk, "base64"));
  assert.deepEqual(decoded.map((chunk) => chunk.length), [size, size, 1]);
  assert.deepEqual(Buffer.concat(decoded), source);
  assert.deepEqual(await Array.fromAsync(base64Chunks(new Blob())), []);
});

test("長辺を指定し、向きと縦横比を維持する", () => {
  assert.deepEqual({ ...computeSize(4000, 3000, "long", 1600) }, { width: 1600, height: 1200 });
  assert.deepEqual({ ...computeSize(3000, 4000, "long", 1024) }, { width: 768, height: 1024 });
  assert.deepEqual({ ...computeSize(5939, 7, "long", 1920) }, { width: 1920, height: 2 });
});

test("倍率、原寸、拡大しない境界、無効な値", () => {
  assert.deepEqual({ ...computeSize(403, 303, "percent", 50) }, { width: 201, height: 151 });
  assert.deepEqual({ ...computeSize(403, 303, "percent", 125) }, { width: 403, height: 303 });
  assert.deepEqual({ ...computeSize(403, 303, "long", 640) }, { width: 403, height: 303 });
  assert.deepEqual({ ...computeSize(403, 303, "keep") }, { width: 403, height: 303 });
  assert.deepEqual({ ...computeSize(403, 303, "long", 1) }, { width: 1, height: 1 });
  assert.throws(() => computeSize(10, 10, "percent", 0), RangeError);
  assert.throws(() => computeSize(0, 10, "keep"), RangeError);
});

const summarySettings = {
  mode: "long", size: 1280, format: "image/jpeg", quality: 0.85,
  maxBytes: null, totalBytes: null, naming: { mode: "original", prefix: "" },
};

test("上限なしでは長辺と指定画質での保存を要約する", () => {
  assert.equal(describeSettings(summarySettings), "長辺1280ピクセルまで縮める・JPEG（画質85）で保存　名前：元の名前_resized.jpg");
});

test("1枚ごとの上限と自動の画質を要約する", () => {
  const settings = { ...summarySettings, maxBytes: 500 * 1024, capacityValue: 500, capacityUnit: "KB" };
  assert.equal(
    describeSettings(settings),
    "長辺1280ピクセルまで縮める・JPEGで保存・1枚500KB以内（画質は自動で調整）　名前：元の名前_resized.jpg",
  );
});

test("合計の上限を1枚ずつ振り分けると要約する", () => {
  const settings = { ...summarySettings, totalBytes: 10 * 1024 ** 2, totalCapacityValue: 10 };
  assert.equal(
    describeSettings(settings),
    "長辺1280ピクセルまで縮める・JPEGで保存・全部で10MB以内（1枚ずつ自動で振り分け）　名前：元の名前_resized.jpg",
  );
});

test("元の大きさに対する割合、先頭の文字と連番を要約する", () => {
  const settings = {
    ...summarySettings, mode: "percent", size: 50, format: "image/webp",
    totalBytes: 2 * 1024 ** 2, totalCapacityValue: 2,
    naming: { mode: "serial", prefix: "現場A:" },
  };
  assert.equal(
    describeSettings(settings),
    "元の50％に縮める・WebPで保存・全部で2MB以内（1枚ずつ自動で振り分け）　名前：現場A_001.webp",
  );
});

test("縮小しない設定のPNGでは容量を寸法で調整し、上限なしでは画質を省く", () => {
  const settings = {
    ...summarySettings, mode: "keep", format: "image/png",
    maxBytes: 1024 ** 2, capacityValue: 1, capacityUnit: "MB",
    naming: { mode: "date", prefix: "" },
  };
  assert.equal(
    describeSettings(settings),
    "大きさはそのまま・PNGで保存・1枚1MB以内（大きさを自動で調整）　名前：20261201_143005.png",
  );
  assert.equal(describeSettings({ ...settings, maxBytes: null }), "大きさはそのまま・PNGで保存　名前：20261201_143005.png");
});

test("元と同じ形式ではJPEG・WebPの画質を示し、拡張子の例を固定しない", () => {
  const settings = { ...summarySettings, mode: "percent", size: 125, format: "same" };
  assert.equal(
    describeSettings(settings),
    "大きさはそのまま・元と同じ形式で保存（JPEG・WebPは画質85）　名前：元の名前_resized.拡張子",
  );
  assert.equal(
    describeSettings({ ...settings, maxBytes: 1024 ** 2, capacityValue: 1, capacityUnit: "MB" }),
    "大きさはそのまま・元と同じ形式で保存・1枚1MB以内（JPEG・WebPの画質は自動で調整）　名前：元の名前_resized.拡張子",
  );
});

test("巨大画像を canvas の辺と面積の制限両方に収める", () => {
  const size = fitCanvasSize(12000, 9000, 8000, 15_000_000);
  assert.ok(size.width <= 8000 && size.height <= 8000);
  assert.ok(size.width * size.height <= 15_000_000);
  assert.deepEqual({ ...fitCanvasSize(10000, 1, 8000, 15_000_000) }, { width: 8000, height: 1 });
  assert.deepEqual({ ...fitCanvasSize(4000, 3000, 8000, 15_000_000) }, { width: 4000, height: 3000 });
});

test("ファイル名の拡張子、出力形式、重複とパス文字の処理", () => {
  assert.equal(outputName("取引先/写真.原本.JPG", "image/jpeg"), "写真.原本_resized.jpg");
  assert.equal(outputName("sample", "image/png"), "sample_resized.png");
  assert.equal(outputName("まち:夜景.heic", "image/webp"), "まち_夜景_resized.webp");
  const used = new Set();
  assert.equal(uniqueName("写真_resized.jpg", used), "写真_resized.jpg");
  assert.equal(uniqueName("写真_resized.jpg", used), "写真_resized_2.jpg");
  assert.equal(uniqueName("写真_resized.JPG", used), "写真_resized_3.JPG");
  assert.equal(uniqueName("ガ_resized.jpg", used), "ガ_resized.jpg");
  assert.equal(uniqueName("ガ_resized.jpg", used), "ガ_resized_2.jpg");
});

test("CRC32 の既知値", () => {
  assert.equal(crc32(utf8("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test("日本語・重複ファイル名入りの無圧縮 ZIP を展開し、CRC を検証する", async () => {
  const entries = [
    { name: "写真_resized.jpg", data: utf8("first") },
    { name: "写真_resized.jpg", data: new Blob([utf8("second")]) },
  ];
  const zip = await createZip(entries);
  const bytes = Buffer.from(await zip.arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(bytes.readUInt16LE(end + 10), entries.length);
  const directoryStart = bytes.readUInt32LE(end + 16);
  assert.equal(directoryStart + bytes.readUInt32LE(end + 12), end);

  let entry = directoryStart;
  const names = [];
  const contents = [];
  for (let index = 0; index < entries.length; index += 1) {
    assert.equal(bytes.readUInt32LE(entry), 0x02014b50);
    assert.equal(bytes.readUInt16LE(entry + 8) & 0x800, 0x800);
    assert.equal(bytes.readUInt16LE(entry + 10), 0);
    const checksum = bytes.readUInt32LE(entry + 16);
    const size = bytes.readUInt32LE(entry + 20);
    const nameLength = bytes.readUInt16LE(entry + 28);
    const name = bytes.toString("utf8", entry + 46, entry + 46 + nameLength);

    const local = bytes.readUInt32LE(entry + 42);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local + 6) & 0x800, 0x800);
    assert.equal(bytes.readUInt16LE(local + 8), 0);
    assert.equal(bytes.readUInt32LE(local + 14), checksum);
    assert.equal(bytes.readUInt32LE(local + 22), size);
    assert.equal(bytes.readUInt16LE(local + 26), nameLength);
    assert.equal(bytes.toString("utf8", local + 30, local + 30 + nameLength), name);
    const dataStart = local + 30 + nameLength + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(dataStart, dataStart + size);
    assert.equal(referenceCrc32(data), checksum);

    names.push(name);
    contents.push(data.toString("utf8"));
    entry += 46 + nameLength + bytes.readUInt16LE(entry + 30) + bytes.readUInt16LE(entry + 32);
  }
  assert.equal(entry, end);
  assert.deepEqual(names, ["写真_resized.jpg", "写真_resized_2.jpg"]);
  assert.deepEqual(contents, ["first", "second"]);
});

test("JPEG/WebP は寸法を維持して上限に収まる最高画質を探す", async () => {
  const qualities = [];
  const result = await fitByteLimit({
    width: 800, height: 600, maxBytes: 650, lossy: true,
    encode: async (width, height, quality) => {
      assert.deepEqual([width, height], [800, 600]);
      qualities.push(quality);
      return { size: 100 + quality * 1000 };
    },
  });
  assert.deepEqual(qualities.slice(0, 3), [1, 0, 0.5]);
  assert.ok(result.quality > 0.54 && result.quality <= 0.55);
  assert.equal(result.metLimit, true);
});

test("最低画質で収まらなければ寸法を 0.85 倍にし、改めて画質を探す", async () => {
  const calls = [];
  const result = await fitByteLimit({
    width: 100, height: 80, maxBytes: 6500, lossy: true,
    encode: async (width, height, quality) => {
      calls.push([width, height, quality]);
      return { size: width * height + quality * 1000 };
    },
  });
  assert.deepEqual(calls.slice(0, 3), [[100, 80, 1], [100, 80, 0], [85, 68, 1]]);
  assert.deepEqual([result.width, result.height, result.metLimit], [85, 68, true]);
});

test("PNG は寸法だけを調整し、達成できないときも最小の結果を返す", async () => {
  const calls = [];
  const result = await fitByteLimit({
    width: 5, height: 4, maxBytes: 49, lossy: false,
    encode: async (width, height, quality) => {
      calls.push([width, height, quality]);
      return { size: 50 + width * height };
    },
  });
  assert.deepEqual(calls, [[5, 4, undefined], [4, 3, undefined], [3, 2, undefined], [2, 1, undefined], [1, 1, undefined]]);
  assert.deepEqual([result.width, result.height, result.data.size, result.metLimit], [1, 1, 51, false]);
});

test("検証用ファイルで JPEG の GPS を検出し、壊れた EXIF を安全に扱う", async () => {
  const jpeg = await readFile(new URL("./fixtures/orientation-6-gps.jpg", import.meta.url));
  assert.equal(await hasJpegGps(new Blob([jpeg])), true);
  assert.equal(await hasJpegGps(new Blob([jpeg.subarray(0, 30)])), false);
  assert.equal(await hasJpegGps(new Blob([utf8("not jpeg")])), false);
});

// 撮影日時（DateTimeOriginal）だけを持つ、最小の EXIF 入り JPEG を作る。
function jpegWithDate(text) {
  const tiff = Buffer.alloc(44 + 20);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8); // IFD0: 撮影情報の表へのポインタ1件
  tiff.writeUInt16BE(0x8769, 10);
  tiff.writeUInt16BE(4, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt32BE(26, 18);
  tiff.writeUInt16BE(1, 26); // 撮影情報: DateTimeOriginal 1件
  tiff.writeUInt16BE(0x9003, 28);
  tiff.writeUInt16BE(2, 30);
  tiff.writeUInt32BE(20, 32);
  tiff.writeUInt32BE(44, 36);
  tiff.write(text + "\0", 44, "latin1");
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), length, payload, Buffer.from([0xff, 0xd9])]);
}

test("EXIF の撮影日時を読み、壊れた・ない場合は null を返す", async () => {
  const exif = await readJpegExif(new Blob([jpegWithDate("2026:12:01 14:30:05")]));
  assert.deepEqual({ ...exifDateTime(exif) }, { year: 2026, month: 12, day: 1, hour: 14, minute: 30, second: 5 });
  assert.equal(exifDateTime(await readJpegExif(new Blob([jpegWithDate("0000:00:00 00:00:00")]))), null);
  assert.equal(await readJpegExif(new Blob([utf8("not jpeg")])), null);
  const fixture = await readFile(new URL("./fixtures/orientation-6-gps.jpg", import.meta.url));
  assert.equal(await hasJpegGps(new Blob([fixture])), true);
  assert.doesNotThrow(() => exifDateTime(new ArrayBuffer(3)));
});

test("撮影日時・連番・接頭語でファイル名を付ける", () => {
  const date = { year: 2026, month: 12, day: 1, hour: 9, minute: 5, second: 7 };
  assert.equal(outputName("IMG_1.HEIC", "image/jpeg", { mode: "date", date }), "20261201_090507.jpg");
  assert.equal(outputName("IMG_1.jpg", "image/jpeg", { mode: "date", date, prefix: "現場A_" }), "現場A_20261201_090507.jpg");
  assert.equal(outputName("IMG_1.jpg", "image/png", { mode: "serial", index: 0, total: 12 }), "001.png");
  assert.equal(outputName("IMG_1.jpg", "image/png", { mode: "serial", index: 1233, total: 1500, prefix: "a/b" }), "a_b1234.png");
  assert.equal(outputName("IMG_1.jpg", "image/jpeg", { mode: "original", prefix: "報告_" }), "報告_IMG_1_resized.jpg");
  assert.deepEqual({ ...dateParts(new Date(2026, 0, 2, 3, 4, 5).getTime()) },
    { year: 2026, month: 1, day: 2, hour: 3, minute: 4, second: 5 });
});

test("フォルダ名を取り出し、危ない区切りを除く", () => {
  assert.equal(folderOf("現場A/2日目/IMG_1.jpg"), "現場A/2日目/");
  assert.equal(folderOf("IMG_1.jpg"), "");
  assert.equal(folderOf(String.raw`..\a:b/./c/x.jpg`), "a_b/c/");
  assert.equal(safeFolder("/v1.0/"), "v1.0/");
  const used = new Set();
  assert.equal(uniqueName("v1.0/写真", used), "v1.0/写真");
  assert.equal(uniqueName("v1.0/写真", used), "v1.0/写真_2");
});

test("フォルダ付きで作った ZIP を読み戻し、deflate と Shift_JIS 名の ZIP も読む", async () => {
  const zip = await createZip([
    { name: "a.jpg", data: utf8("one"), folder: "現場A/2日目/" },
    { name: "a.jpg", data: utf8("two"), folder: "現場A/2日目/" },
    { name: "b.jpg", data: utf8("three") },
  ]);
  const entries = await readZip(new Uint8Array(await zip.arrayBuffer()), inflateRawSync);
  assert.deepEqual(Array.from(entries, (entry) => entry.path), ["現場A/2日目/a.jpg", "現場A/2日目/a_2.jpg", "b.jpg"]);
  assert.deepEqual(Array.from(entries, (entry) => Buffer.from(entry.data).toString()), ["one", "two", "three"]);

  // Windows の「送る→圧縮フォルダー」と同じく、UTF-8 の印なし・Shift_JIS 名・deflate の ZIP を組み立てる。
  const name = Buffer.from([0x8e, 0xca, 0x90, 0x5e, 0x2f, 0x61, 0x2e, 0x6a, 0x70, 0x67]); // 写真/a.jpg
  const content = Buffer.from("deflated content ".repeat(20));
  const packed = deflateRawSync(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE((10 << 11) | (20 << 5) | 15, 12); // 10:20:30
  central.writeUInt16LE(((2026 - 1980) << 9) | (12 << 5) | 1, 14); // 2026-12-01
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(name.length, 28);
  const directoryStart = 30 + name.length + packed.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(directoryStart, 16);
  const windowsZip = Buffer.concat([local, name, packed, central, name, end]);
  const [entry] = await readZip(new Uint8Array(windowsZip), inflateRawSync);
  assert.equal(entry.path, "写真/a.jpg");
  assert.equal(Buffer.from(entry.data).toString(), content.toString());
  assert.equal(entry.modified.getHours(), 10);
  assert.equal(entry.modified.getDate(), 1);
  await assert.rejects(readZip(utf8("not a zip")), { name: "ZipRead" });
});

test("上限と同じバイト数は保存でき、1バイトの超過は認めない", () => {
  const limit = 100 * 1024;
  assert.equal(withinByteLimit(limit - 1, limit), true);
  assert.equal(withinByteLimit(limit, limit), true);
  assert.equal(withinByteLimit(limit + 1, limit), false);
  assert.equal(withinByteLimit(1, 0), false);
  assert.equal(withinByteLimit(limit + 1, null), true);
});

test("ZIP の余分には長い日本語のフォルダ、重複名と名前の UTF-8 バイト数も含む", async () => {
  const folder = `現場記録/${"工事写真".repeat(20)}/二階/`;
  const name = "施工状況と確認記録".repeat(7) + ".jpg";
  const first = { name, folder, data: new Blob(["photo"]) };
  const duplicate = { ...first, data: utf8("image data") };
  const entries = [first, duplicate];
  const filenameBytes = utf8(folder + name).length;
  assert.equal(zipEntryOverhead(first), 30 + 46 + 2 * filenameBytes);
  assert.equal(zipOverhead([]), 22);
  // 重複名には2つ目だけ「_2」が付き、ヘッダーの両方に入る。
  assert.equal(zipOverhead(entries), 22 + 2 * (30 + 46) + 2 * (2 * filenameBytes + 2));
  const zip = await createZip(entries);
  assert.equal(zip.size, zipOverhead(entries) + first.data.size + duplicate.data.byteLength);
  assert.equal(withinByteLimit(zip.size, zip.size), true);
  assert.equal(withinByteLimit(zip.size, zip.size - 1), false);
});

test("合計容量を未着手の枚数で分け、余りを後に回す", () => {
  assert.equal(shareOfBudget(1003, 4), 250);
  assert.equal(shareOfBudget(1003 - 100, 3), 301);
  assert.equal(shareOfBudget(2, 3), 0);
  assert.equal(shareOfBudget(-50, 3), 0);
});

test("CSV は BOM 付きで、区切り文字と数式を安全に書く", () => {
  const text = csvText([["名前", "容量"], ['a,"b"', 12.5], ["=SUM(A1)", null]]);
  assert.equal(text, '﻿名前,容量\r\n"a,""b""",12.5\r\n\'=SUM(A1),\r\n');
});
