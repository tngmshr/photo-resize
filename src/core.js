(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PhotoResizeCore = factory();
  }
})(globalThis, function () {
  "use strict";

  function scaledSize(width, height, scale) {
    return {
      width: Math.max(1, Math.floor(width * scale)),
      height: Math.max(1, Math.floor(height * scale)),
    };
  }

  function computeSize(width, height, mode, value) {
    if (![width, height].every((side) => Number.isSafeInteger(side) && side > 0)) {
      throw new RangeError("画像の寸法が正しくありません。");
    }
    if (mode === "keep") return { width, height };
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError("サイズを正の数で入力してください。");
    }
    if (mode === "long") {
      const longSide = Math.max(width, height);
      const target = Math.min(longSide, Math.max(1, Math.floor(value)));
      return {
        width: width === longSide ? target : Math.max(1, Math.floor(width * target / longSide)),
        height: height === longSide ? target : Math.max(1, Math.floor(height * target / longSide)),
      };
    }
    if (mode === "percent") {
      return scaledSize(width, height, Math.min(1, value / 100));
    }
    throw new RangeError("サイズの指定方法が正しくありません。");
  }

  function fitCanvasSize(width, height, maxSide, maxPixels) {
    const scale = Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / width / height));
    const size = scaledSize(width, height, scale);
    // 片側が 1px になる極端に細長い画像も、面積制限に収める。
    if (size.width === 1) size.height = Math.min(size.height, maxPixels);
    if (size.height === 1) size.width = Math.min(size.width, maxPixels);
    return size;
  }

  async function fitByteLimit({ width, height, maxBytes, lossy, encode }) {
    let smallest;
    while (true) {
      const attempt = async (quality) => {
        const data = await encode(width, height, quality);
        const result = { data, width, height, quality, metLimit: data.size <= maxBytes };
        if (!smallest || data.size < smallest.data.size) smallest = result;
        return result;
      };

      const bestQuality = await attempt(lossy ? 1 : undefined);
      if (bestQuality.metLimit) return bestQuality;
      if (lossy) {
        let best = await attempt(0);
        if (best.metLimit) {
          let upper = 1;
          for (let step = 0; step < 7; step += 1) {
            const candidate = await attempt((best.quality + upper) / 2);
            if (candidate.metLimit) best = candidate;
            else upper = candidate.quality;
          }
          return best;
        }
      }
      if (width === 1 && height === 1) return smallest;
      ({ width, height } = scaledSize(width, height, 0.85));
    }
  }

  function outputName(original, format) {
    const leaf = original.split(/[\\/]/).pop();
    const dot = leaf.lastIndexOf(".");
    const stem = (dot > 0 ? leaf.slice(0, dot) : leaf)
      .replace(/[<>:"|?*\u0000-\u001f]/g, "_")
      .trim()
      .replace(/[. ]+$/, "");
    const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[format];
    if (!extension) throw new RangeError("出力形式が正しくありません。");
    return `${stem || "photo"}_resized.${extension}`;
  }

  function uniqueName(name, used) {
    const key = (candidate) => candidate.normalize("NFC").toLowerCase();
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    let index = 2;
    while (used.has(key(candidate))) {
      candidate = `${stem}_${index}${extension}`;
      index += 1;
    }
    used.add(key(candidate));
    return candidate;
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    }
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function createZip(entries, readBlob = (blob) => blob.arrayBuffer()) {
    const uint16Max = 0xffff;
    const uint32Max = 0xffffffff;
    if (entries.length >= uint16Max) throw new RangeError("ZIP に入れられる枚数を超えています。");
    const text = new TextEncoder();
    const used = new Set();
    const files = [];
    const directory = [];
    let offset = 0;
    let directoryLength = 0;

    for (const { name, data } of entries) {
      const safeName = name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, "_").replace(/[. ]+$/, "") || "photo";
      const filename = text.encode(uniqueName(safeName, used));
      const size = data instanceof Uint8Array ? data.byteLength : data.size;
      const nextOffset = offset + 30 + filename.length + size;
      if (filename.length > uint16Max || nextOffset >= uint32Max) {
        throw new RangeError("無圧縮 ZIP のサイズ上限を超えています。");
      }
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(await readBlob(data));
      const checksum = crc32(bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 33, true); // MS-DOS 日付 1980-01-01
      local.setUint32(14, checksum, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, filename.length, true);
      files.push(local.buffer, filename, data);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(8, 0x0800, true);
      central.setUint16(14, 33, true);
      central.setUint32(16, checksum, true);
      central.setUint32(20, size, true);
      central.setUint32(24, size, true);
      central.setUint16(28, filename.length, true);
      central.setUint32(42, offset, true);
      directory.push(central.buffer, filename);
      directoryLength += 46 + filename.length;
      offset = nextOffset;
    }

    if (offset + directoryLength + 22 >= uint32Max) {
      throw new RangeError("無圧縮 ZIP のサイズ上限を超えています。");
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, directoryLength, true);
    end.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end.buffer], { type: "application/zip" });
  }

  function exifHasGps(buffer) {
    const view = new DataView(buffer);
    if (view.byteLength < 14 || view.getUint32(0) !== 0x45786966 || view.getUint16(4) !== 0) return false;
    const start = 6;
    const byteOrder = view.getUint16(start);
    if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return false;
    const little = byteOrder === 0x4949;
    const u16 = (offset) => view.getUint16(offset, little);
    const u32 = (offset) => view.getUint32(offset, little);
    if (u16(start + 2) !== 42) return false;

    function findTag(relativeOffset, tag) {
      const offset = start + relativeOffset;
      if (relativeOffset < 8 || offset + 2 > view.byteLength) return -1;
      const count = u16(offset);
      if (offset + 2 + count * 12 > view.byteLength) return -1;
      for (let index = 0; index < count; index += 1) {
        const entry = offset + 2 + index * 12;
        if (u16(entry) === tag) return entry;
      }
      return -1;
    }

    const pointer = findTag(u32(start + 4), 0x8825);
    if (pointer < 0 || u16(pointer + 2) !== 4 || u32(pointer + 4) !== 1) return false;
    const gps = u32(pointer + 8);
    return findTag(gps, 2) >= 0 && findTag(gps, 4) >= 0;
  }

  async function hasJpegGps(file, readBlob = (blob) => blob.arrayBuffer()) {
    const signature = new Uint8Array(await readBlob(file.slice(0, 2)));
    if (signature[0] !== 0xff || signature[1] !== 0xd8) return false;
    let offset = 2;
    while (offset + 2 <= file.size) {
      const header = new Uint8Array(await readBlob(file.slice(offset, offset + 4)));
      const marker = header[1];
      if (header[0] !== 0xff || marker === 0xda || marker === 0xd9) return false;
      if (marker === 0xff) {
        offset += 1;
        continue;
      }
      if (header.length < 4) return false;
      const length = (header[2] << 8) | header[3];
      const next = offset + 2 + length;
      if (length < 2 || next > file.size) return false;
      if (marker === 0xe1 && exifHasGps(await readBlob(file.slice(offset + 4, next)))) return true;
      offset = next;
    }
    return false;
  }

  return { computeSize, fitCanvasSize, fitByteLimit, outputName, uniqueName, crc32, createZip, hasJpegGps };
});
