(() => {
  "use strict";

  const {
    computeSize, fitCanvasSize, fitByteLimit, outputName, uniqueName, createZip, hasJpegGps,
  } = window.PhotoResizeCore;
  const $ = (id) => document.getElementById(id);
  const filesInput = $("photo-files");
  const dropZone = $("drop-zone");
  const selectedList = $("selected-files");
  const form = $("resize-form");
  const longSide = $("long-side");
  const percent = $("percent");
  const format = $("format");
  const quality = $("quality");
  const capacity = $("capacity");
  const unit = $("capacity-unit");
  const zipButton = $("save-zip");
  const maxCanvasSide = 8000;
  const maxCanvasPixels = 15000000;
  const jpeg = "image/jpeg";
  const png = "image/png";
  const webp = "image/webp";
  const supportedFormats = [jpeg, png, webp];
  const storageKey = "photo-resize-settings-v1";
  const heicMessage = "HEIC はこの PC では開けません。iPhone の「設定」→「カメラ」→「フォーマット」→「互換性優先」にすると、新しく撮る写真が JPEG になります。手元の写真は iPhone の共有メニューで「オプション」→「互換性優先」を選べる場合があります。";
  const heicUrl = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js";
  const heicIntegrity = "sha512-VjmsArkf8Vv2yyvbXCyVxp+R3n4N2WyS1GEQ+YQxa7Hu0tx836WpY4nW9/T1W5JBmvuIsxkVH/DlHgp7NEMjDw==";
  const photos = [];
  const results = [];
  let busy = false;
  let heicScript;
  let preparedZip;

  function supportsWebp() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    try {
      return canvas.toDataURL(webp).startsWith("data:image/webp;");
    } catch {
      return false;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  const webpSupported = supportsWebp();
  $("webp-option").disabled = !webpSupported;

  function status(message) {
    $("progress").textContent = message;
  }

  function sizeLabel(bytes) {
    const kb = bytes / 1024;
    return bytes > 0 && kb < 0.1 ? "< 0.1 KB" : `${kb.toLocaleString("ja-JP", { maximumFractionDigits: 1 })} KB`;
  }

  function currentMode() {
    return form.elements["size-mode"].value;
  }

  function restoreSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (!saved || typeof saved !== "object") return;
      if (["long", "percent", "keep"].includes(saved.mode)) form.elements["size-mode"].value = saved.mode;
      if ([...supportedFormats, "same"].includes(saved.format)) {
        format.value = saved.format === webp && !webpSupported ? jpeg : saved.format;
      }
      if (["KB", "MB"].includes(saved.unit)) unit.value = saved.unit;
      for (const field of [longSide, percent, quality, capacity]) {
        if (typeof saved[field.id] === "string") {
          const initial = field.value;
          field.value = saved[field.id];
          if (!field.validity.valid || (field !== capacity && !field.value)) field.value = initial;
        }
      }
    } catch {
      // file:// やブラウザの設定でストレージが使えない場合も処理は続ける。
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        mode: currentMode(),
        format: format.value,
        unit: unit.value,
        [longSide.id]: longSide.value,
        [percent.id]: percent.value,
        [quality.id]: quality.value,
        [capacity.id]: capacity.value,
      }));
    } catch {
      // 写真と処理結果はストレージに保存しない。
    }
  }

  function updateSettings() {
    const mode = currentMode();
    $("long-settings").hidden = longSide.disabled = mode !== "long";
    $("percent-settings").hidden = percent.disabled = mode !== "percent";
    $("keep-hint").hidden = mode !== "keep";
    $("format-hint").hidden = webpSupported;
    $("format-hint").textContent = "このブラウザでは WebP で書き出せません。";
    $("quality-settings").hidden = format.value === png;
    quality.disabled = format.value === png || capacity.value !== "";
    $("quality-value").textContent = `${quality.value}%`;
    const qualityHint = $("quality-hint");
    qualityHint.hidden = !capacity.value;
    qualityHint.textContent = "容量上限に合わせて画質を自動調整します。";
    for (const button of $("long-presets").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", Number(button.dataset.value) === longSide.valueAsNumber);
    }
    for (const button of $("cap-presets").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", Number(button.dataset.value) === capacity.valueAsNumber && button.dataset.unit === unit.value);
    }
    $("clear-capacity").disabled = capacity.value === "" && !capacity.validity.badInput;
  }

  function settingsChanged() {
    capacity.setCustomValidity("");
    updateSettings();
    saveSettings();
  }

  form.addEventListener("input", settingsChanged);
  $("long-presets").addEventListener("click", (event) => {
    if (!event.target.matches("button[data-value]")) return;
    longSide.value = event.target.dataset.value;
    settingsChanged();
  });
  $("cap-presets").addEventListener("click", (event) => {
    if (!event.target.matches("button[data-value]")) return;
    capacity.value = event.target.dataset.value;
    unit.value = event.target.dataset.unit;
    settingsChanged();
  });
  $("clear-capacity").addEventListener("click", () => {
    capacity.value = "";
    settingsChanged();
  });

  function updateActions() {
    selectedList.hidden = photos.length === 0;
    $("convert").disabled = busy || photos.length === 0;
    zipButton.hidden = results.length === 0;
    zipButton.disabled = busy;
    $("individual-title").hidden = results.length === 0;
    $("empty-results").hidden = $("results").childElementCount > 0;
    $("results").hidden = $("results").childElementCount === 0;
  }

  function setBusy(value) {
    busy = value;
    filesInput.disabled = value;
    dropZone.querySelector("label").setAttribute("aria-disabled", String(value));
    $("settings").disabled = value;
    for (const button of selectedList.querySelectorAll("button:not(.preview-button)")) button.disabled = value;
    updateActions();
  }

  function readBlob(blob) {
    if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  }

  function addPhotos(files) {
    if (busy) return;
    let skipped = 0;
    for (const file of files) {
      if (!file.type.startsWith("image/") && !/\.(heic|heif|jpe?g|png|webp|gif|bmp|tiff?|avif|svg|ico|jxl)$/i.test(file.name)) {
        skipped += 1;
        continue;
      }
      const node = $("file-template").content.firstElementChild.cloneNode(true);
      node.querySelector(".file-name").textContent = file.name;
      const detail = node.querySelector(".file-detail");
      detail.textContent = sizeLabel(file.size);
      const gps = hasJpegGps(file, readBlob).catch(() => false);
      gps.then((found) => {
        if (found) detail.textContent = `${sizeLabel(file.size)} ／ 位置情報あり`;
      });
      const photo = { file, gps, previewUrl: null, removed: false };
      const previewButton = node.querySelector(".preview-button");
      previewButton.setAttribute("aria-label", `${file.name} を大きく表示`);
      previewButton.addEventListener("click", () => showPreview(photo));
      queuePreview(photo, node);
      const remove = node.querySelector("button:not(.preview-button)");
      remove.setAttribute("aria-label", `${file.name} を選択から削除`);
      remove.addEventListener("click", () => {
        photos.splice(photos.indexOf(photo), 1);
        photo.removed = true;
        if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
        photo.previewUrl = null;
        node.remove();
        updateActions();
        selectionStatus();
      });
      photos.push(photo);
      selectedList.append(node);
    }
    updateActions();
    selectionStatus(skipped);
  }

  // 選んだ写真の小さなプレビュー。スマホのメモリを守るため1枚ずつ順番に作る。
  // HEIC など標準で読めない形式は、プレビューのためだけに外部の変換部品を読み込まない。
  let previewChain = Promise.resolve();
  function queuePreview(photo, node) {
    previewChain = previewChain.then(() => makePreview(photo, node)).catch(() => {});
  }

  async function makePreview(photo, node) {
    if (photo.removed) return;
    const placeholder = node.querySelector(".preview-placeholder");
    let decoded;
    let canvas;
    try {
      decoded = await decodeImage(photo.file);
      const edge = 160;
      const scale = Math.min(1, edge / Math.max(decoded.width, decoded.height));
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      canvas = draw(decoded.image, width, height, false);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, jpeg, 0.8));
      if (!blob || photo.removed) return;
      photo.previewUrl = URL.createObjectURL(blob);
      const img = node.querySelector(".preview");
      img.src = photo.previewUrl;
      img.hidden = false;
      placeholder.hidden = true;
      node.querySelector(".preview-button").disabled = false;
    } catch {
      placeholder.textContent = /\.hei[cf]$/i.test(photo.file.name) ? "HEIC" : "表示不可";
    } finally {
      if (canvas) releaseCanvas(canvas);
      if (decoded) decoded.close();
    }
  }

  let largeUrl = null;
  const previewDialog = $("preview-dialog");
  const previewLarge = $("preview-large");
  function closeLarge() {
    previewLarge.removeAttribute("src");
    if (largeUrl) URL.revokeObjectURL(largeUrl);
    largeUrl = null;
  }
  previewDialog.addEventListener("close", closeLarge);
  previewDialog.addEventListener("click", (event) => {
    if (event.target === previewDialog) previewDialog.close();
  });

  function showPreview(photo) {
    if (!photo.previewUrl) return;
    closeLarge();
    // 大きい表示は元のファイルをそのまま見せる（ブラウザが向きを反映して縮小表示する）。
    largeUrl = URL.createObjectURL(photo.file);
    previewLarge.src = largeUrl;
    previewLarge.alt = photo.file.name;
    $("preview-caption").textContent = `${photo.file.name}（${sizeLabel(photo.file.size)}）`;
    if (typeof previewDialog.showModal === "function") previewDialog.showModal();
    else window.open(largeUrl, "_blank");
  }

  function selectionStatus(skipped = 0) {
    const count = photos.length;
    const message = count ? `${count} 枚を選択中です。` : "写真を選ぶとリサイズできます。";
    status(skipped ? `${message} 画像以外の ${skipped} 件を除きました。` : message);
  }

  filesInput.addEventListener("change", () => {
    addPhotos(filesInput.files);
    filesInput.value = "";
  });

  for (const type of ["dragover", "drop"]) {
    window.addEventListener(type, (event) => {
      if (Array.from(event.dataTransfer.types).includes("Files")) event.preventDefault();
    });
  }
  let dragDepth = 0;
  dropZone.addEventListener("dragenter", (event) => {
    if (busy || !Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    dragDepth += 1;
    dropZone.classList.add("dragging");
  });
  dropZone.addEventListener("dragover", (event) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? "none" : "copy";
  });
  dropZone.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropZone.classList.remove("dragging");
  });
  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove("dragging");
    addPhotos(event.dataTransfer.files);
  });

  async function decodeImage(blob) {
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
        return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
      } catch {
        // ブラウザによっては img 要素でだけ読み込める形式がある。
      }
    }

    const url = URL.createObjectURL(blob);
    const image = new Image();
    const close = () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
      return { image, width: image.naturalWidth, height: image.naturalHeight, close };
    } catch {
      close();
      throw new Error("画像を開けませんでした。");
    }
  }

  async function isHeic(file) {
    if (/\.hei[cf]$/i.test(file.name) || /^image\/hei[cf](?:-sequence)?$/i.test(file.type)) return true;
    const head = new Uint8Array(await readBlob(file.slice(0, 64)));
    const type = (index) => String.fromCharCode(...head.subarray(index, index + 4));
    if (type(4) !== "ftyp") return false;
    const length = new DataView(head.buffer).getUint32(0);
    for (let index = 8; index + 4 <= Math.min(length, head.length); index += 4) {
      if (index !== 12 && /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs)$/.test(type(index))) return true;
    }
    return false;
  }

  function loadHeicDecoder() {
    if (!heicScript) {
      heicScript = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const finish = () => {
          clearTimeout(timer);
          script.remove();
          if (typeof window.heic2any === "function") resolve(window.heic2any);
          else reject(new Error(heicMessage));
        };
        const timer = setTimeout(finish, 12000);
        script.onload = script.onerror = finish;
        script.crossOrigin = "anonymous";
        script.integrity = heicIntegrity;
        script.src = heicUrl;
        document.head.append(script);
      });
    }
    return heicScript;
  }

  async function openPhoto(file) {
    try {
      return await decodeImage(file);
    } catch {
      if (!await isHeic(file)) throw new Error("この画像を開けません。形式やファイルの状態を確認してください。");
    }
    let timeout;
    try {
      const convertHeic = await loadHeicDecoder();
      const worker = window.__heic2any__worker;
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => {
          // 固定バージョンのワーカーが応答しない場合は、残りの写真の処理に進む。
          if (worker) worker.terminate();
          delete window.heic2any;
          heicScript = undefined;
          reject(new Error(heicMessage));
        }, 45000);
      });
      const converted = await Promise.race([convertHeic({ blob: file, toType: png }), deadline]);
      return await decodeImage(Array.isArray(converted) ? converted[0] : converted);
    } catch {
      throw new Error(heicMessage);
    } finally {
      clearTimeout(timeout);
    }
  }

  function outputFormat(file, preferred) {
    if (preferred !== "same") return { mime: preferred, notice: "" };
    const extensions = { jpg: jpeg, jpeg, png, webp };
    const mime = supportedFormats.includes(file.type) ? file.type : extensions[file.name.split(".").pop().toLowerCase()];
    if (mime === webp && !webpSupported) return { mime: jpeg, notice: "WebP の書き出しに対応していないため、JPEG で保存します。" };
    if (supportedFormats.includes(mime)) return { mime, notice: "" };
    return { mime: jpeg, notice: "元の形式で書き出せないため、JPEG で保存します。" };
  }

  class CanvasFailure extends Error {}
  class UnsupportedFormat extends Error {}

  function releaseCanvas(canvas) {
    canvas.width = canvas.height = 0;
  }

  function draw(source, width, height, white) {
    const canvas = document.createElement("canvas");
    try {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (white) {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
      }
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, width, height);
      return canvas;
    } catch {
      releaseCanvas(canvas);
      throw new CanvasFailure("画像を描画できませんでした。");
    }
  }

  function drawResized(photo, width, height, mime, useSteps) {
    let source = photo.image;
    let intermediate;
    let size = photo;
    try {
      while (useSteps && Math.min(size.width / width, size.height / height) > 2) {
        const half = computeSize(size.width, size.height, "percent", 50);
        const step = fitCanvasSize(half.width, half.height, maxCanvasSide, maxCanvasPixels);
        if (step.width <= width || step.height <= height) break;
        const next = draw(source, step.width, step.height, false);
        if (intermediate) releaseCanvas(intermediate);
        intermediate = source = next;
        size = step;
      }
      return draw(source, width, height, mime === jpeg);
    } finally {
      if (intermediate) releaseCanvas(intermediate);
    }
  }

  async function encodeCanvas(canvas, mime, value) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, value));
    if (!blob || !blob.size) throw new CanvasFailure("画像を書き出せませんでした。");
    if (blob.type !== mime) throw new UnsupportedFormat("この形式で書き出せませんでした。");
    return blob;
  }

  async function convertPhoto(photo, requested, mime, settings) {
    let size = fitCanvasSize(requested.width, requested.height, maxCanvasSide, maxCanvasPixels);
    let canvas;
    let progressive = true;
    let constrained = size.width !== requested.width || size.height !== requested.height;
    const encode = async (width, height, value) => {
      if (canvas && (canvas.width !== width || canvas.height !== height)) {
        releaseCanvas(canvas);
        canvas = null;
      }
      if (!canvas) canvas = drawResized(photo, width, height, mime, progressive);
      return encodeCanvas(canvas, mime, value);
    };
    try {
      let output;
      while (!output) {
        try {
          if (settings.maxBytes !== null) {
            output = await fitByteLimit({ ...size, maxBytes: settings.maxBytes, lossy: mime !== png, encode });
          } else {
            output = { ...size, data: await encode(size.width, size.height, settings.quality), metLimit: true };
          }
        } catch (error) {
          if (!(error instanceof CanvasFailure)) throw error;
          if (canvas) {
            releaseCanvas(canvas);
            canvas = null;
          }
          if (progressive) {
            progressive = false;
            continue;
          }
          if (size.width === 1 && size.height === 1) throw error;
          size = computeSize(size.width, size.height, "percent", 85);
          constrained = true;
        }
      }
      return { ...output, thumbnail: await makeThumbnail(photo, canvas, output, mime), constrained };
    } finally {
      if (canvas) releaseCanvas(canvas);
    }
  }

  async function makeThumbnail(photo, canvas, output, mime) {
    const size = computeSize(output.width, output.height, "long", 176);
    let thumbnail;
    try {
      const matches = canvas && canvas.width === output.width && canvas.height === output.height;
      thumbnail = draw(matches ? canvas : photo.image, size.width, size.height, mime === jpeg);
      return await encodeCanvas(thumbnail, png);
    } catch {
      return null;
    } finally {
      if (thumbnail) releaseCanvas(thumbnail);
    }
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      // 保存処理が URL を取得するまで待つ。
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }

  function addResult(file, result, error) {
    const node = $("result-template").content.firstElementChild.cloneNode(true);
    node.querySelector(".file-name").textContent = result ? result.name : file.name;
    const warning = node.querySelector(".result-warning");
    if (!result) {
      warning.hidden = false;
      warning.textContent = error.message;
      node.querySelector(".result-size").hidden = true;
      node.querySelector(".result-bytes").hidden = true;
    } else {
      const image = node.querySelector("img");
      if (result.previewUrl) {
        image.src = result.previewUrl;
        image.hidden = false;
      }
      node.querySelector(".result-size").textContent =
        `${result.originalWidth} × ${result.originalHeight} px → ${result.width} × ${result.height} px`;
      node.querySelector(".result-bytes").textContent = `${sizeLabel(file.size)} → ${sizeLabel(result.data.size)}`;
      const note = node.querySelector(".result-note");
      note.hidden = !result.gps;
      note.textContent = "位置情報: 削除済み";
      const warnings = [
        result.notice,
        result.constrained && "ブラウザで扱える寸法に縮小しました。",
        !result.metLimit && `容量上限（${sizeLabel(result.maxBytes)}）に収まりませんでした。`,
      ].filter(Boolean);
      warning.hidden = warnings.length === 0;
      warning.textContent = warnings.join("\n");
      node.querySelector(".result-actions").hidden = false;
      const save = node.querySelector(".save-photo");
      save.setAttribute("aria-label", `${result.name} を保存`);
      save.addEventListener("click", () => download(result.data, result.name));
      addShareAction(node.querySelector(".share-photo"), result);
    }
    $("results").append(node);
    updateActions();
  }

  function addShareAction(button, result) {
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return;
    const shared = { files: [new File([result.data], result.name, { type: result.data.type })] };
    try {
      if (!navigator.canShare(shared)) return;
    } catch {
      return;
    }
    button.hidden = false;
    button.addEventListener("click", async () => {
      try {
        await navigator.share(shared);
      } catch (error) {
        if (error.name !== "AbortError") status("共有できませんでした。写真ごとの「保存」をお試しください。");
      }
    });
  }

  function clearResults() {
    for (const result of results) {
      if (result.previewUrl) URL.revokeObjectURL(result.previewUrl);
    }
    results.length = 0;
    preparedZip = null;
    $("results").textContent = "";
    updateActions();
  }

  async function processPhoto(entry, settings, usedNames) {
    const photo = await openPhoto(entry.file);
    try {
      const requested = computeSize(photo.width, photo.height, settings.mode, settings.size);
      let { mime, notice } = outputFormat(entry.file, settings.format);
      let output;
      try {
        output = await convertPhoto(photo, requested, mime, settings);
      } catch (error) {
        if (!(error instanceof UnsupportedFormat) || mime !== webp) throw error;
        mime = jpeg;
        notice = "WebP で書き出せなかったため、JPEG で保存します。";
        output = await convertPhoto(photo, requested, mime, settings);
      }
      return {
        ...output,
        name: uniqueName(outputName(entry.file.name, mime), usedNames),
        originalWidth: photo.width,
        originalHeight: photo.height,
        previewUrl: output.thumbnail ? URL.createObjectURL(output.thumbnail) : null,
        gps: await entry.gps,
        notice,
        maxBytes: settings.maxBytes,
      };
    } finally {
      photo.close();
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || !photos.length) return;
    const mode = currentMode();
    const maxBytes = capacity.value === "" ? null : Math.floor(capacity.valueAsNumber * (unit.value === "MB" ? 1024 ** 2 : 1024));
    if (maxBytes !== null && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) {
      capacity.setCustomValidity("容量上限を正の数で入力してください。");
      capacity.reportValidity();
      return;
    }
    const settings = {
      mode,
      size: mode === "long" ? longSide.valueAsNumber : percent.valueAsNumber,
      quality: quality.valueAsNumber / 100,
      format: format.value,
      maxBytes,
    };
    setBusy(true);
    clearResults();
    const usedNames = new Set();
    const total = photos.length;
    if (typeof window.heic2any !== "function") heicScript = undefined;
    try {
      for (const [index, entry] of photos.entries()) {
        status(`${index + 1} / ${total} 枚を処理中…`);
        // 各写真の前にブラウザに描画の機会を戻す。
        await new Promise((resolve) => setTimeout(resolve, 0));
        try {
          const result = await processPhoto(entry, settings, usedNames);
          results.push(result);
          addResult(entry.file, result);
        } catch (error) {
          addResult(entry.file, null, error instanceof Error ? error : new Error("処理できませんでした。"));
        }
      }
      const failures = total - results.length;
      const oversize = results.filter((result) => !result.metLimit).length;
      const messages = [`${results.length} / ${total} 枚の書き出しが完了しました。`];
      if (failures) messages.push(`${failures} 枚は処理できませんでした。`);
      if (oversize) messages.push(`${oversize} 枚は容量上限を超えています。`);
      status(messages.join(" "));
    } finally {
      setBusy(false);
    }
  });

  zipButton.addEventListener("click", async () => {
    if (busy || !results.length) return;
    if (preparedZip) {
      download(preparedZip, "resized-photos.zip");
      if ($("progress").textContent === "ZIP の準備ができました。保存ボタンをもう一度押してください。") {
        status("ZIP を保存できます。");
      }
      return;
    }
    const previousStatus = $("progress").textContent;
    setBusy(true);
    status("ZIP を作成中…");
    try {
      preparedZip = await createZip(results, readBlob);
      if (navigator.userActivation && navigator.userActivation.isActive) {
        download(preparedZip, "resized-photos.zip");
        status(previousStatus);
      } else {
        status("ZIP の準備ができました。保存ボタンをもう一度押してください。");
      }
    } catch (error) {
      status(`ZIP を作成できませんでした。 ${error.message} 写真ごとの「保存」をお試しください。`);
    } finally {
      setBusy(false);
    }
  });

  restoreSettings();
  updateSettings();
  updateActions();

  if (location.protocol === "https:") {
    for (const [rel, href] of [["manifest", "./manifest.webmanifest"], ["apple-touch-icon", "./icon-192.png"]]) {
      const link = document.createElement("link");
      link.rel = rel;
      link.href = href;
      document.head.append(link);
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.warn("オフライン用の準備ができませんでした。", error);
      });
    }
  }
})();
