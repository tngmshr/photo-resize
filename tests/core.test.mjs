import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { crc32 as referenceCrc32 } from "node:zlib";

const html = await readFile(new URL("../photo-resize.html", import.meta.url), "utf8");
const coreScript = html.match(/<script id="core">([\s\S]*?)<\/script>/);
assert.ok(coreScript, 'photo-resize.html に <script id="core"> が必要');
const core = runInNewContext(coreScript[1] + "\nPhotoResizeCore;", {
  Blob, TextEncoder, Uint8Array, RangeError, btoa,
}, { filename: "photo-resize.html（core）" });

const { computeSize, fitCanvasSize, fitByteLimit, outputName, uniqueName, crc32, createZip, hasJpegGps, base64Chunks } = core;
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
