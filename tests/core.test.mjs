import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import core from "../src/core.js";

const { computeSize, fitCanvasSize, fitByteLimit, outputName, uniqueName, crc32, createZip, hasJpegGps } = core;
const utf8 = (text) => new TextEncoder().encode(text);

test("長辺を指定し、向きと縦横比を維持する", () => {
  assert.deepEqual(computeSize(4000, 3000, "long", 1600), { width: 1600, height: 1200 });
  assert.deepEqual(computeSize(3000, 4000, "long", 1024), { width: 768, height: 1024 });
  assert.deepEqual(computeSize(5939, 7, "long", 1920), { width: 1920, height: 2 });
});

test("倍率、原寸、拡大しない境界、無効な値", () => {
  assert.deepEqual(computeSize(403, 303, "percent", 50), { width: 201, height: 151 });
  assert.deepEqual(computeSize(403, 303, "percent", 125), { width: 403, height: 303 });
  assert.deepEqual(computeSize(403, 303, "long", 640), { width: 403, height: 303 });
  assert.deepEqual(computeSize(403, 303, "keep"), { width: 403, height: 303 });
  assert.deepEqual(computeSize(403, 303, "long", 1), { width: 1, height: 1 });
  assert.throws(() => computeSize(10, 10, "percent", 0), RangeError);
  assert.throws(() => computeSize(0, 10, "keep"), RangeError);
});

test("巨大画像を canvas の辺と面積の制限両方に収める", () => {
  const size = fitCanvasSize(12000, 9000, 8000, 15_000_000);
  assert.ok(size.width <= 8000 && size.height <= 8000);
  assert.ok(size.width * size.height <= 15_000_000);
  assert.deepEqual(fitCanvasSize(10000, 1, 8000, 15_000_000), { width: 8000, height: 1 });
  assert.deepEqual(fitCanvasSize(4000, 3000, 8000, 15_000_000), { width: 4000, height: 3000 });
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

test("日本語・重複ファイル名入りの無圧縮 ZIP を Python で展開できる", async () => {
  const entries = [
    { name: "写真_resized.jpg", data: utf8("first") },
    { name: "写真_resized.jpg", data: new Blob([utf8("second")]) },
  ];
  const zip = await createZip(entries);
  const python = [
    "import io, sys, zipfile",
    "with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:",
    "    files = z.infolist()",
    "    stem = chr(0x5199) + chr(0x771f) + '_resized'",
    "    assert z.namelist() == [stem + '.jpg', stem + '_2.jpg']",
    "    assert all(f.flag_bits & 0x800 and f.compress_type == zipfile.ZIP_STORED for f in files)",
    "    assert [z.read(f) for f in files] == [b'first', b'second']",
    "    assert z.testzip() is None",
  ].join("\n");
  execFileSync("python", ["-c", python], { input: Buffer.from(await zip.arrayBuffer()) });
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
