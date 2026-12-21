"use strict";

/* ═══════════════════════════════════════════════════════════════
   1. AYARLAR
   ═══════════════════════════════════════════════════════════════ */

// Sunucu uç noktaları bağlanınca false yapın; başka bir şey değişmez.
const USE_MOCK = false;

// app.py içindeki MAX_UPLOAD_BYTES ile aynı tutulmalıdır.
const MAX_CSV_BYTES = 25 * 1024 * 1024;

// Bu boyutun üstünde düzey 5 ve 6 için uyarı gösterilir.
const SLOW_WARNING_BYTES = 1024 * 1024;
const MAX_COMPARE_BYTES = 2 * 1024 * 1024;
const USER_RESULT = "__yuklenen__";

/* ═══════════════════════════════════════════════════════════════
   2. SABİT VERİLER
   ═══════════════════════════════════════════════════════════════ */

const LEVELS = [
  { level: 1, name: "Çok Hafif", desc: "Tüm dosyada RLE dener; küçülmezse dosyayı ham saklar." },
  { level: 2, name: "Hafif", desc: "RLE'ye ek olarak tüm dosyada Huffman kodlamasını dener." },
  { level: 3, name: "Orta", desc: "Dosyayı 16 KB bloklara böler, her bloğa en iyi yöntemi seçer." },
  { level: 4, name: "Yüksek (Greedy)", desc: "Blok sınırlarını CSV satır sonlarında açgözlü seçimle belirler." },
  { level: 5, name: "Çok Yüksek (DP)", desc: "Blok sınırlarını dinamik programlamayla en küçük toplama göre seçer." },
  { level: 6, name: "Maksimum", desc: "Tekrar eden sütun değerlerini sözlükle kodlar; en güçlü ve en yavaş düzey." },
];

// Arşivin 5. baytı (indeks 4) saklama yöntemini belirtir; IZK1 ve IZK2'de aynı yerdedir.
// Örnek mod IZK1 üretir; sunucu (algorithms/izkod/api.py) IZK2 üretir, ikisini de açar.
const ARCHIVE_MAGIC = [0x49, 0x5a, 0x4b, 0x31]; // "IZK1"
const ARCHIVE_MAGICS = [ARCHIVE_MAGIC, [0x49, 0x5a, 0x4b, 0x32]]; // "IZK1", "IZK2"
const METHODS = {
  0: "Ham",
  1: "RLE",
  2: "Huffman",
  3: "Bloklar",
  4: "Sözlük",
};

// Megabayt başına kabaca sıkıştırma süresi (saniye), yerel ölçümlerden.
const SECONDS_PER_MB = { 1: 0.1, 2: 0.2, 3: 0.45, 4: 2.5, 5: 14, 6: 15 };

// compare_codecs.py ile ölçülen gerçek sonuçlar (bayt, ms).
const SAMPLES = [
  {
    file: "test_verisi.csv",
    label: "Sipariş verisi",
    original: 81948,
    levels: [
      { size: 81953, method: 0, encodeMs: 8.6, decodeMs: 0.01 },
      { size: 43403, method: 2, encodeMs: 19.8, decodeMs: 27.86 },
      { size: 43403, method: 2, encodeMs: 39.73, decodeMs: 27.73 },
      { size: 43403, method: 2, encodeMs: 224.85, decodeMs: 28.56 },
      { size: 43273, method: 3, encodeMs: 1262.37, decodeMs: 27.15 },
      { size: 19938, method: 4, encodeMs: 1329.06, decodeMs: 13.68 },
    ],
  },
  {
    file: "test_az_tekrar.csv",
    label: "Az tekrar",
    original: 82833,
    levels: [
      { size: 82838, method: 0, encodeMs: 6.23, decodeMs: 0.0 },
      { size: 61840, method: 2, encodeMs: 13.03, decodeMs: 22.8 },
      { size: 61840, method: 2, encodeMs: 26.8, decodeMs: 22.97 },
      { size: 61840, method: 2, encodeMs: 133.45, decodeMs: 23.57 },
      { size: 61840, method: 2, encodeMs: 898.88, decodeMs: 22.68 },
      { size: 61840, method: 2, encodeMs: 904.98, decodeMs: 25.97 },
    ],
  },
  {
    file: "test_dengeli_tekrar.csv",
    label: "Dengeli tekrar",
    original: 82833,
    levels: [
      { size: 82838, method: 0, encodeMs: 4.93, decodeMs: 0.0 },
      { size: 56204, method: 2, encodeMs: 11.68, decodeMs: 20.3 },
      { size: 56204, method: 2, encodeMs: 24.61, decodeMs: 20.68 },
      { size: 56204, method: 2, encodeMs: 132.94, decodeMs: 20.3 },
      { size: 56204, method: 2, encodeMs: 807.84, decodeMs: 21.05 },
      { size: 36659, method: 4, encodeMs: 816.58, decodeMs: 14.17 },
    ],
  },
  {
    file: "test_yogun_tekrar.csv",
    label: "Yoğun tekrar",
    original: 82833,
    levels: [
      { size: 68815, method: 1, encodeMs: 6.52, decodeMs: 5.48 },
      { size: 41510, method: 2, encodeMs: 17.28, decodeMs: 26.51 },
      { size: 41510, method: 2, encodeMs: 34.77, decodeMs: 26.26 },
      { size: 41510, method: 2, encodeMs: 165.9, decodeMs: 25.64 },
      { size: 41510, method: 2, encodeMs: 1108.18, decodeMs: 27.28 },
      { size: 7041, method: 4, encodeMs: 1156.42, decodeMs: 5.11 },
    ],
  },
];

/* ═══════════════════════════════════════════════════════════════
   3. API KATMANI
   Her iki uygulama da aynı sözleşmeyi izler:
     compress(file: File|Blob, level: 1–6, signal) → Promise<Blob>  (.izkod baytları)
     decompress(file: File|Blob, signal)           → Promise<Blob>  (CSV baytları)
     compare(file: File|Blob, signal)              → Promise<{file, original, levels}>
   Sunucu, algoritmanın süresini yanıt başlığında gönderir; httpApi bunu
   Blob'un serverMs alanına koyar. Örnek modda serverMs yoktur.
   Hata durumunda ApiError fırlatır; iptalde AbortError.
   ═══════════════════════════════════════════════════════════════ */

class ApiError extends Error {}

const httpApi = {
  async compress(file, level, signal) {
    const body = new FormData();
    body.append("file", file);
    body.append("level", String(level));
    return postForBlob("/compress", body, signal, "X-Sikistirma-Ms");
  },

  async decompress(file, signal) {
    const body = new FormData();
    body.append("file", file);
    return postForBlob("/decompress", body, signal, "X-Acma-Ms");
  },

  async compare(file, signal) {
    // İş kimliği: iptal edilince sunucu kalan düzeyleri hesaplamayı bıraksın.
    const job = newJobId();
    const body = new FormData();
    body.append("file", file);
    body.append("job", job);
    const cancelOnServer = () => {
      fetch(`/compare/${job}/iptal`, { method: "POST", keepalive: true }).catch(() => {});
    };
    signal?.addEventListener("abort", cancelOnServer, { once: true });
    try {
      return await postForJson("/compare", body, signal);
    } finally {
      signal?.removeEventListener("abort", cancelOnServer);
    }
  },
};

function newJobId() {
  // randomUUID yalnızca güvenli bağlamda (localhost, https) vardır.
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

async function postForBlob(url, body, signal, timingHeader) {
  const response = await post(url, body, signal);
  const blob = await response.blob();
  const serverMs = Number.parseFloat(response.headers.get(timingHeader) ?? "");
  if (Number.isFinite(serverMs)) blob.serverMs = serverMs;
  return blob;
}

async function postForJson(url, body, signal) {
  return (await post(url, body, signal)).json();
}

async function post(url, body, signal) {
  let response;
  try {
    response = await fetch(url, { method: "POST", body, signal });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Sunucuya ulaşılamadı. Uygulamanın çalıştığından emin olun.");
  }
  if (!response.ok) {
    let message = `Sunucu hatası (${response.status}).`;
    try {
      const data = await response.json();
      if (data && data.hata) message = data.hata;
    } catch {}
    throw new ApiError(message);
  }
  return response;
}

// Örnek katman: gerçek düzey 1 arşiv biçimini (IZK1 + 00 ham / 01 RLE)
// tarayıcıda üretir. Bu arşivleri gerçek Python çözücüsü de açabilir.
const mockApi = {
  async compress(file, level, signal) {
    const data = new Uint8Array(await file.arrayBuffer());
    await simulatedDelay(estimateSeconds(level, data.length), signal);

    const rle = rleEncode(data);
    return rle.length < data.length
      ? new Blob([new Uint8Array(ARCHIVE_MAGIC), new Uint8Array([1]), rle])
      : new Blob([new Uint8Array(ARCHIVE_MAGIC), new Uint8Array([0]), data]);
  },

  async decompress(file, signal) {
    const archive = new Uint8Array(await file.arrayBuffer());
    await simulatedDelay(0.3, signal);

    const method = readMethod(archive);
    const payload = archive.subarray(5);
    if (method === 0) return new Blob([payload], { type: "text/csv" });
    if (method === 1) return new Blob([rleDecode(payload)], { type: "text/csv" });
    throw new ApiError(
      `${METHODS[method]} arşivleri örnek modda açılamaz; sunucu bağlantısı gerekir.`,
    );
  },

  async compare() {
    throw new ApiError("Altı düzey karşılaştırması için sunucu bağlantısı gerekir.");
  },
};

const api = USE_MOCK ? mockApi : httpApi;

function simulatedDelay(seconds, signal) {
  const ms = Math.min(Math.max(seconds, 0.4), 2.5) * 1000;
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("İptal edildi", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

// algorithms/codecs/rle/rle.py ile aynı biçim: (tekrar, bayt) çiftleri, en fazla 255.
function rleEncode(data) {
  if (data.length === 0) return new Uint8Array(0);
  const out = new Uint8Array(data.length * 2);
  let length = 0;
  let current = data[0];
  let count = 1;
  for (let i = 1; i < data.length; i++) {
    if (data[i] === current && count < 255) {
      count++;
    } else {
      out[length++] = count;
      out[length++] = current;
      current = data[i];
      count = 1;
    }
  }
  out[length++] = count;
  out[length++] = current;
  return out.slice(0, length);
}

function rleDecode(data) {
  if (data.length === 0 || data.length % 2 !== 0) {
    throw new ApiError("RLE verisi bozuk.");
  }
  let total = 0;
  for (let i = 0; i < data.length; i += 2) {
    if (data[i] === 0) throw new ApiError("RLE verisi bozuk.");
    total += data[i];
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < data.length; i += 2) {
    out.fill(data[i + 1], offset, offset + data[i]);
    offset += data[i];
  }
  return out;
}

/* ═══════════════════════════════════════════════════════════════
   4. YARDIMCILAR
   ═══════════════════════════════════════════════════════════════ */

const integerFormat = new Intl.NumberFormat("tr-TR");
const decimalFormat = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

function formatBytes(bytes) {
  return `${integerFormat.format(bytes)} bayt`;
}

function formatSize(bytes) {
  if (bytes < 1024) return formatBytes(bytes);
  if (bytes < 1024 * 1024) return `${shortFormat.format(bytes / 1024)} KB`;
  return `${shortFormat.format(bytes / (1024 * 1024))} MB`;
}

function formatChange(size, original) {
  if (!original) return "—";
  const change = (size / original - 1) * 100;
  const sign = change > 0 ? "+" : change < 0 ? "−" : "";
  return `${sign}${decimalFormat.format(Math.abs(change))}%`;
}

function formatDuration(ms) {
  if (ms < 1000) return `${decimalFormat.format(ms)} ms`;
  return `${shortFormat.format(ms / 1000)} sn`;
}

function estimateSeconds(level, bytes) {
  return SECONDS_PER_MB[level] * (bytes / (1024 * 1024));
}

function hasMagic(bytes) {
  return (
    bytes.length >= 5 &&
    ARCHIVE_MAGICS.some((magic) => magic.every((value, index) => bytes[index] === value))
  );
}

function readMethod(bytes) {
  if (!hasMagic(bytes) || !(bytes[4] in METHODS)) {
    throw new ApiError("Bu dosya geçerli bir İzKod arşivi değil.");
  }
  return bytes[4];
}

async function methodOf(blob) {
  return readMethod(new Uint8Array(await blob.slice(0, 5).arrayBuffer()));
}

async function sameBytes(a, b) {
  if (a.size !== b.size) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]).then((buffers) =>
    buffers.map((buffer) => new Uint8Array(buffer)),
  );
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

function baseName(name, extension) {
  return name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name;
}

function levelLabel(level) {
  return `${level} - ${LEVELS[level - 1].name}`;
}

function showMessage(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

function setStatus(element, kind, text) {
  element.className = `status status-${kind}`;
  element.textContent = text;
}

// Kısa boyut ve altında tam bayt sayısı (80 KB ile 80 KB ayırt edilebilsin).
function showSize(element, bytes) {
  element.replaceChildren(
    formatSize(bytes),
    Object.assign(document.createElement("small"), { textContent: formatBytes(bytes) }),
  );
}

function replaceDownload(link, blob, filename) {
  if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(blob);
  link.download = filename;
}

const $ = (selector, root = document) => root.querySelector(selector);

/* ═══════════════════════════════════════════════════════════════
   5. ARAYÜZ DURUMU
   ═══════════════════════════════════════════════════════════════ */

const state = {
  csvFile: null,
  sampleFile: null, // yüklü dosya bir örnekse adı
  level: 6,
  archive: null, // { blob, name, source }
  archiveFile: null,
  originalFile: null,
  chartSample: SAMPLES[0].file,
  userResult: null, 
  busy: false,
};

/* ─── Tema ──────────────────────────────────────────────────── */

function initTheme() {
  $("#theme-toggle").addEventListener("click", () => {
    const current =
      document.documentElement.dataset.theme ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("izkod-tema", next);
    } catch {}
  });
}

/* ─── Sekmeler ──────────────────────────────────────────────── */

function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = tabs[(index + step + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });
}

function selectTab(selected) {
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  });
}

/* ─── Sürükle-bırak ─────────────────────────────────────────── */

function initDropzone(zone, input, onFile) {
  input.addEventListener("change", () => {
    if (input.files.length) onFile(input.files[0], input.files.length);
    input.value = "";
  });

  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("is-dragging");
  });
  zone.addEventListener("dragleave", (event) => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove("is-dragging");
  });
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("is-dragging");
    const files = event.dataTransfer.files;
    if (files.length) onFile(files[0], files.length);
  });
}

// Alan dışına bırakılan dosyanın tarayıcıda açılmasını önle.
["dragover", "drop"].forEach((type) =>
  window.addEventListener(type, (event) => event.preventDefault()),
);

/* ─── 1. CSV seçimi ─────────────────────────────────────────── */

function initCsvPicker() {
  $("[data-max-size]").textContent = formatSize(MAX_CSV_BYTES);
  initDropzone($("#csv-drop"), $("#csv-input"), (file, count) => {
    setCsvFile(file, { count });
  });
  $("#csv-file [data-clear]").addEventListener("click", () => setCsvFile(null));

  const row = $("#sample-buttons");
  for (const sample of SAMPLES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = sample.label;
    button.addEventListener("click", () => loadSample(sample, button));
    row.append(button);
  }
}

function validateCsv(file, count = 1) {
  if (count > 1) return "Lütfen tek bir dosya seçin.";
  if (!file.name.toLowerCase().endsWith(".csv")) return "Yalnızca .csv uzantılı dosyalar kabul edilir.";
  if (file.size === 0) return "Dosya boş.";
  if (file.size > MAX_CSV_BYTES) {
    return `Dosya çok büyük (${formatSize(file.size)}). En fazla ${formatSize(MAX_CSV_BYTES)} yüklenebilir.`;
  }
  return "";
}

function setCsvFile(file, { count = 1, sample = null } = {}) {
  const error = file ? validateCsv(file, count) : "";
  showMessage($("#csv-error"), error);
  if (error) return;

  state.csvFile = file;
  state.sampleFile = sample;
  const chip = $("#csv-file");
  chip.hidden = !file;
  $("#csv-drop").hidden = Boolean(file);
  if (file) {
    $("[data-name]", chip).textContent = file.name;
    $("[data-meta]", chip).textContent = `${formatSize(file.size)} · ${formatBytes(file.size)}`;
  }
  if (sample) setChartSample(sample);
  updateCompressControls();
}

async function loadSample(sample, button) {
  button.disabled = true;
  showMessage($("#csv-error"), "");
  try {
    const response = await fetch(`/ornek-veri/${sample.file}`);
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    setCsvFile(new File([blob], sample.file, { type: "text/csv" }), { sample: sample.file });
  } catch {
    showMessage(
      $("#csv-error"),
      "Örnek veri yüklenemedi. Arayüzü sunucuyla açın: proje kökünde “python app.py”.",
    );
  } finally {
    button.disabled = false;
  }
}

/* ─── 2. Düzey seçimi ───────────────────────────────────────── */

function initLevels() {
  const group = $("#level-options");
  for (const { level, name, desc } of LEVELS) {
    const option = document.createElement("label");
    option.className = "level-option";
    option.innerHTML = `
      <input type="radio" name="level" value="${level}">
      <span class="level-number">${level}</span>
      <span class="level-name"></span>
      <span class="level-desc"></span>
      <span class="level-speed"></span>`;
    $(".level-name", option).textContent = name;
    $(".level-desc", option).textContent = desc;
    $(".level-speed", option).textContent = `≈ ${shortFormat.format(SECONDS_PER_MB[level])} sn/MB`;
    const input = $("input", option);
    input.checked = level === state.level;
    input.addEventListener("change", () => {
      state.level = level;
      updateCompressControls();
      renderChart();
    });
    group.append(option);
  }
}

function updateCompressControls() {
  const file = state.csvFile;
  const button = $("#compress-button");
  button.disabled = !file || state.busy;
  $("#compare-button").disabled = !file || state.busy || file.size > MAX_COMPARE_BYTES;
  $("#compress-hint").textContent = file
    ? `${levelLabel(state.level)} ile sıkıştırılacak.`
    : "Önce bir CSV dosyası seçin.";

  const slow = file && state.level >= 5 && file.size > SLOW_WARNING_BYTES;
  const seconds = file ? estimateSeconds(state.level, file.size) : 0;
  showMessage(
    $("#level-warning"),
    slow
      ? `Düzey ${state.level} bu dosyada yaklaşık ${Math.ceil(seconds)} saniye sürebilir. ` +
          "Daha hızlı sonuç için Düzey 2 veya 3'ü deneyin."
      : "",
  );
}

/* ─── İlerleme göstergesi ──────────────────────────────────── */

function startProgress(container, label, estimate, onCancel) {
  const bar = $("[data-bar]", container);
  const text = $("[data-text]", container);
  const cancel = $("[data-cancel]", container);
  const started = performance.now();
  container.hidden = false;
  cancel.onclick = onCancel;

  const tick = () => {
    const elapsed = (performance.now() - started) / 1000;
    // Süre bilinmediğinden çubuk tahmine yaklaşır ama %95'i geçmez.
    const fraction = 1 - Math.exp(-elapsed / Math.max(estimate, 0.5));
    bar.style.width = `${Math.min(fraction, 0.95) * 100}%`;
    const hint = estimate > 3 ? ` · tahmini ~${Math.ceil(estimate)} sn` : "";
    text.textContent = `${label} ${shortFormat.format(elapsed)} sn${hint}`;
  };
  tick();
  const timer = setInterval(tick, 100);

  return () => {
    clearInterval(timer);
    bar.style.width = "0";
    container.hidden = true;
    cancel.onclick = null;
  };
}

/* ─── 3. Sıkıştırma ────────────────────────────────────────── */

function initCompress() {
  $("#compress-button").addEventListener("click", runCompress);
  $("#compare-button").addEventListener("click", runCompare);
  $("#run-result [data-open-archive]").addEventListener("click", () => {
    if (!state.archive) return;
    setArchiveFile(state.archive.blob, state.archive.name);
    setOriginalFile(state.archive.source);
    selectTab($("#tab-decompress"));
    $("#tab-decompress").focus();
  });
}

async function runCompress() {
  const file = state.csvFile;
  const level = state.level;
  if (!file || state.busy) return;

  const controller = new AbortController();
  state.busy = true;
  updateCompressControls();
  showMessage($("#compress-error"), "");
  const stop = startProgress(
    $("#compress-progress"),
    "Sıkıştırılıyor…",
    estimateSeconds(level, file.size),
    () => controller.abort(),
  );

  try {
    let started = performance.now();
    const archive = await api.compress(file, level, controller.signal);
    // Sunucunun ölçtüğü algoritma süresi; örnek modda tarayıcıdaki toplam süre.
    const encodeMs = archive.serverMs ?? performance.now() - started;

    // Kayıpsızlık denetimi: arşivi hemen geri açıp özgün dosyayla karşılaştır.
    started = performance.now();
    const restored = await api.decompress(archive, controller.signal);
    const decodeMs = restored.serverMs ?? performance.now() - started;
    const lossless = await sameBytes(file, restored);

    const name = `${baseName(file.name, ".csv")}.izkod`;
    state.archive = { blob: archive, name, source: file };
    renderRunResult({ file, archive, level, encodeMs, decodeMs, lossless, method: await methodOf(archive) });
  } catch (error) {
    const message =
      error.name === "AbortError" ? "Sıkıştırma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#compress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    stop();
    state.busy = false;
    updateCompressControls();
  }
}

async function runCompare() {
  const file = state.csvFile;
  if (!file || state.busy) return;

  const controller = new AbortController();
  state.busy = true;
  updateCompressControls();
  showMessage($("#compress-error"), "");
  const estimate = LEVELS.reduce((sum, { level }) => sum + estimateSeconds(level, file.size), 0);
  const stop = startProgress(
    $("#compress-progress"),
    "Altı düzey ölçülüyor…",
    estimate,
    () => controller.abort(),
  );

  try {
    state.userResult = await api.compare(file, controller.signal);
    $("#user-dataset").hidden = false;
    setChartSample(USER_RESULT);
    $(".comparison").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    const message =
      error.name === "AbortError" ? "Karşılaştırma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#compress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    stop();
    state.busy = false;
    updateCompressControls();
  }
}

function renderRunResult({ file, archive, level, encodeMs, decodeMs, lossless, method }) {
  const root = $("#run-result");
  const stat = (key) => $(`[data-stat="${key}"]`, root);

  showSize(stat("original"), file.size);
  showSize(stat("archive"), archive.size);
  stat("change").textContent = formatChange(archive.size, file.size);
  stat("encode").textContent = formatDuration(encodeMs);
  stat("decode").textContent = formatDuration(decodeMs);
  stat("method").innerHTML = "";
  stat("method").append(METHODS[method], Object.assign(document.createElement("small"), {
    textContent: `${levelLabel(level)} · bayt 5 = ${method.toString(16).padStart(2, "0")}`,
  }));

  setStatus(
    $("[data-verify]", root),
    lossless ? "good" : "critical",
    lossless ? "Kayıpsız doğrulandı" : "Geri açılan veri özgün dosyayla eşleşmiyor",
  );
  replaceDownload($("[data-download]", root), archive, state.archive.name);
  $("[data-mock-note]", root).hidden = !USE_MOCK;

  root.hidden = false;
  $("#run-empty").hidden = true;
}

/* ─── 4. Geri açma ─────────────────────────────────────────── */

function initDecompress() {
  initDropzone($("#archive-drop"), $("#archive-input"), (file, count) => {
    if (count > 1) {
      showMessage($("#archive-error"), "Lütfen tek bir dosya seçin.");
      return;
    }
    setArchiveFile(file, file.name);
    setOriginalFile(null);
  });
  $("#archive-file [data-clear]").addEventListener("click", () => setArchiveFile(null));

  $("#original-input").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) setOriginalFile(file);
  });

  $("#decompress-button").addEventListener("click", runDecompress);
}

async function setArchiveFile(blob, name) {
  showMessage($("#archive-error"), "");
  $("#decompress-result").hidden = true;
  state.archiveFile = null;

  const chip = $("#archive-file");
  chip.hidden = !blob;
  $("#archive-drop").hidden = Boolean(blob);
  updateDecompressControls();
  if (!blob) return;

  $("[data-name]", chip).textContent = name;
  $("[data-meta]", chip).textContent = formatSize(blob.size);
  try {
    if (!name.toLowerCase().endsWith(".izkod")) {
      throw new ApiError("Yalnızca .izkod uzantılı arşivler kabul edilir.");
    }
    const method = await methodOf(blob);
    state.archiveFile = { blob, name, method };
    $("[data-meta]", chip).textContent = `${formatSize(blob.size)} · yöntem: ${METHODS[method]}`;
  } catch (error) {
    showMessage($("#archive-error"), error.message);
  }
  updateDecompressControls();
}

function setOriginalFile(file) {
  state.originalFile = file;
  $("#original-name").textContent = file ? `${file.name} · ${formatSize(file.size)}` : "";
}

function updateDecompressControls() {
  $("#decompress-button").disabled = !state.archiveFile || state.busy;
}

async function runDecompress() {
  const archive = state.archiveFile;
  if (!archive || state.busy) return;

  const controller = new AbortController();
  state.busy = true;
  updateDecompressControls();
  showMessage($("#decompress-error"), "");
  $("#decompress-result").hidden = true;
  const stop = startProgress($("#decompress-progress"), "Geri açılıyor…", 0.5, () => controller.abort());

  try {
    const started = performance.now();
    const restored = await api.decompress(archive.blob, controller.signal);
    const decodeMs = restored.serverMs ?? performance.now() - started;

    const root = $("#decompress-result");
    const stat = (key) => $(`[data-stat="${key}"]`, root);
    showSize(stat("archive"), archive.blob.size);
    showSize(stat("restored"), restored.size);
    stat("decode").textContent = formatDuration(decodeMs);
    stat("method").textContent = METHODS[archive.method];

    const verify = $("[data-verify]", root);
    if (state.originalFile) {
      const lossless = await sameBytes(state.originalFile, restored);
      setStatus(
        verify,
        lossless ? "good" : "critical",
        lossless ? "Kayıpsız doğrulandı" : "Özgün CSV ile eşleşmiyor",
      );
    } else {
      setStatus(verify, "neutral", "Karşılaştırma için özgün CSV seçilmedi");
    }

    replaceDownload($("[data-download]", root), restored, `${baseName(archive.name, ".izkod")}.csv`);
    root.hidden = false;
  } catch (error) {
    const message =
      error.name === "AbortError" ? "Geri açma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#decompress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    stop();
    state.busy = false;
    updateDecompressControls();
  }
}

/* ─── 5. Karşılaştırma grafiği ─────────────────────────────── */

function initChart() {
  const group = $("#chart-datasets");
  for (const sample of SAMPLES) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.file = sample.file;
    button.textContent = sample.label;
    button.addEventListener("click", () => setChartSample(sample.file));
    group.append(button);
  }
    // Yüklenen dosyanın sekmesi: ilk karşılaştırmadan sonra görünür.
  const userButton = document.createElement("button");
  userButton.type = "button";
  userButton.id = "user-dataset";
  userButton.dataset.file = USER_RESULT;
  userButton.textContent = "Yüklenen dosya";
  userButton.hidden = true;
  userButton.addEventListener("click", () => setChartSample(USER_RESULT));
  group.append(userButton);

  renderChart();
}

function setChartSample(file) {
  state.chartSample = file;
  renderChart();
}

function renderChart() {
  const isUser = state.chartSample === USER_RESULT;
  const sample = isUser ? state.userResult : SAMPLES.find((item) => item.file === state.chartSample);  document.querySelectorAll("#chart-datasets button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.file === state.chartSample));
    });
  const source = isUser ? "Yüklediğiniz dosyanın ölçümü" : "Örnek sonuçlar";
  $("#chart-subtitle").textContent = `${source} · ${sample.file} · özgün ${formatBytes(sample.original)}`;

  const chart = $("#level-chart");
  const table = $("#chart-table");
  chart.innerHTML = "";
  table.innerHTML = "";

  sample.levels.forEach((result, index) => {
    const level = index + 1;
    const ratio = result.size / sample.original;
    const change = formatChange(result.size, sample.original);

    const row = document.createElement("div");
    row.className = "bar-row";
    row.classList.toggle("is-selected", level === state.level);
    row.setAttribute("role", "listitem");
    row.tabIndex = 0;
    row.setAttribute(
      "aria-label",
      `${levelLabel(level)}: ${formatBytes(result.size)}, ${change}, yöntem ${METHODS[result.method]}`,
    );
    row.innerHTML = `
      <span class="bar-label"></span>
      <span class="bar-track"><span class="bar" style="display:block;width:${Math.min(ratio, 1) * 100}%"></span></span>
      <span class="bar-value"></span>`;
    $(".bar-label", row).textContent = levelLabel(level);
    $(".bar-value", row).append(
      formatBytes(result.size),
      Object.assign(document.createElement("span"), { textContent: ` · ${change}` }),
    );
    attachTooltip(row, sample, result, level);
    chart.append(row);

    const tr = document.createElement("tr");
    for (const [value, numeric] of [
      [levelLabel(level), false],
      [integerFormat.format(result.size), true],
      [change, true],
      [METHODS[result.method], false],
      [formatDuration(result.encodeMs), true],
      [formatDuration(result.decodeMs), true],
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      if (numeric) td.className = "num";
      tr.append(td);
    }
    table.append(tr);
  });
}

function attachTooltip(row, sample, result, level) {
  const tooltip = $("#chart-tooltip");

  const show = (x, y) => {
    tooltip.innerHTML = "<strong></strong><dl></dl>";
    $("strong", tooltip).textContent = levelLabel(level);
    const list = $("dl", tooltip);
    for (const [term, value] of [
      ["Arşiv", formatBytes(result.size)],
      ["Değişim", formatChange(result.size, sample.original)],
      ["Yöntem", METHODS[result.method]],
      ["Sıkıştırma", formatDuration(result.encodeMs)],
      ["Geri açma", formatDuration(result.decodeMs)],
    ]) {
      list.append(
        Object.assign(document.createElement("dt"), { textContent: term }),
        Object.assign(document.createElement("dd"), { textContent: value }),
      );
    }
    tooltip.hidden = false;
    const { width, height } = tooltip.getBoundingClientRect();
    const left = Math.min(x + 14, window.innerWidth - width - 8);
    const top = y + height + 20 > window.innerHeight ? y - height - 14 : y + 14;
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  };
  const hide = () => (tooltip.hidden = true);

  row.addEventListener("mousemove", (event) => show(event.clientX, event.clientY));
  row.addEventListener("mouseleave", hide);
  row.addEventListener("focus", () => {
    const rect = row.getBoundingClientRect();
    show(rect.left + rect.width / 2, rect.bottom - 8);
  });
  row.addEventListener("blur", hide);
}

/* ═══════════════════════════════════════════════════════════════
   6. BAŞLAT
   ═══════════════════════════════════════════════════════════════ */

$("#mode-badge").hidden = !USE_MOCK;
initTheme();
initTabs();
initCsvPicker();
initLevels();
initCompress();
initDecompress();
initChart();
updateCompressControls();
