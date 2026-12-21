"use strict";

/* ═══════════════════════════════════════════════════════════════
   1. AYARLAR
   ═══════════════════════════════════════════════════════════════ */

// app.py içindeki MAX_UPLOAD_BYTES ve algorithms/izkod/limits.py içindeki
// MAX_OUTPUT ile aynı tutulmalıdır.
const MAX_CSV_BYTES = 25 * 1024 * 1024;

// app.py içindeki MAX_COMPARE_BYTES ile aynı tutulmalıdır.
const MAX_COMPARE_BYTES = 2 * 1024 * 1024;

// Bu boyutun üstünde düzey 5 ve 6 için uyarı gösterilir.
const SLOW_WARNING_BYTES = 1024 * 1024;

// Grafikte yüklenen dosyanın karşılaştırma sonucunu temsil eden anahtar.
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

// Arşiv biçimleri (bkz. algorithms/IZK2.md). Sunucu IZK2 üretir; IZK1 eski
// arşivler için hâlâ açılabilir. Yöntem baytı ikisinde de indeks 4'tedir.
//   IZK1: "IZK1" + yöntem (1 bayt) + veri
//   IZK2: ">4sBQQI" = "IZK2" + yöntem + özgün boyut (8) + veri boyutu (8) + CRC32 (4), toplam 25 bayt
const IZK1_MAGIC = [0x49, 0x5a, 0x4b, 0x31]; // "IZK1"
const IZK2_MAGIC = [0x49, 0x5a, 0x4b, 0x32]; // "IZK2"
const IZK1_HEADER_SIZE = 5;
const IZK2_HEADER_SIZE = 25;
const METHODS = {
  0: "Ham",
  1: "RLE",
  2: "Huffman",
  3: "Bloklar",
  4: "Sözlük",
};

// Megabayt başına kabaca sıkıştırma süresi (saniye), yerel ölçümlerden.
const SECONDS_PER_MB = { 1: 0.1, 2: 0.2, 3: 0.45, 4: 2.5, 5: 14, 6: 15 };

// Örnek CSV'lerin gerçek ölçümleri (bayt, ms), /compare ile alındı. Boyutlar
// IZK2 arşivleri içindir; tüm düzeylerde kayıpsız geri açma doğrulandı.
const SAMPLES = [
  {
    file: "test_verisi.csv",
    label: "Sipariş verisi",
    original: 81948,
    levels: [
      { size: 81973, method: 0, encodeMs: 8.6, decodeMs: 0.01, lossless: true },
      { size: 43423, method: 2, encodeMs: 19.8, decodeMs: 27.86, lossless: true },
      { size: 43423, method: 2, encodeMs: 39.73, decodeMs: 27.73, lossless: true },
      { size: 43423, method: 2, encodeMs: 224.85, decodeMs: 28.56, lossless: true },
      { size: 43293, method: 3, encodeMs: 1262.37, decodeMs: 27.15, lossless: true },
      { size: 19958, method: 4, encodeMs: 1329.06, decodeMs: 13.68, lossless: true },
    ],
  },
  {
    file: "test_az_tekrar.csv",
    label: "Az tekrar",
    original: 82833,
    levels: [
      { size: 82858, method: 0, encodeMs: 6.23, decodeMs: 0.0, lossless: true },
      { size: 61860, method: 2, encodeMs: 13.03, decodeMs: 22.8, lossless: true },
      { size: 61860, method: 2, encodeMs: 26.8, decodeMs: 22.97, lossless: true },
      { size: 61860, method: 2, encodeMs: 133.45, decodeMs: 23.57, lossless: true },
      { size: 61860, method: 2, encodeMs: 898.88, decodeMs: 22.68, lossless: true },
      { size: 61860, method: 2, encodeMs: 904.98, decodeMs: 25.97, lossless: true },
    ],
  },
  {
    file: "test_dengeli_tekrar.csv",
    label: "Dengeli tekrar",
    original: 82833,
    levels: [
      { size: 82858, method: 0, encodeMs: 4.93, decodeMs: 0.0, lossless: true },
      { size: 56224, method: 2, encodeMs: 11.68, decodeMs: 20.3, lossless: true },
      { size: 56224, method: 2, encodeMs: 24.61, decodeMs: 20.68, lossless: true },
      { size: 56224, method: 2, encodeMs: 132.94, decodeMs: 20.3, lossless: true },
      { size: 56224, method: 2, encodeMs: 807.84, decodeMs: 21.05, lossless: true },
      { size: 36679, method: 4, encodeMs: 816.58, decodeMs: 14.17, lossless: true },
    ],
  },
  {
    file: "test_yogun_tekrar.csv",
    label: "Yoğun tekrar",
    original: 82833,
    levels: [
      { size: 68835, method: 1, encodeMs: 6.52, decodeMs: 5.48, lossless: true },
      { size: 41530, method: 2, encodeMs: 17.28, decodeMs: 26.51, lossless: true },
      { size: 41530, method: 2, encodeMs: 34.77, decodeMs: 26.26, lossless: true },
      { size: 41530, method: 2, encodeMs: 165.9, decodeMs: 25.64, lossless: true },
      { size: 41530, method: 2, encodeMs: 1108.18, decodeMs: 27.28, lossless: true },
      { size: 7061, method: 4, encodeMs: 1156.42, decodeMs: 5.11, lossless: true },
    ],
  },
];

/* ═══════════════════════════════════════════════════════════════
   3. SUNUCU API'Sİ (app.py)
     compress(file, level 1–6, signal) → Promise<Blob>    .izkod arşivinin baytları
     decompress(file, signal)          → Promise<Blob>    özgün CSV'nin baytları
     compare(file, signal)             → Promise<object>  { file, original, levels: [...] }
   Sunucu, algoritmanın süresini yanıt başlığında gönderir (X-Sikistirma-Ms,
   X-Acma-Ms); bu değer dönen Blob'un serverMs alanına konur.
   Sunucu hatasında ApiError (sunucunun "hata" mesajıyla), iptalde AbortError fırlatır.
   ═══════════════════════════════════════════════════════════════ */

class ApiError extends Error {}

const api = {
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

function startsWith(bytes, magic) {
  return magic.every((value, index) => bytes[index] === value);
}

// Arşiv başlığını algorithms/izkod/api.py ile aynı kurallarla denetler.
// Döndürür: { version: 1 | 2, method, originalSize (IZK1'de null) }.
// CRC32 yalnızca geri açılan veriyle doğrulanabilir; onu sunucu denetler.
async function readArchiveHeader(blob) {
  const bytes = new Uint8Array(await blob.slice(0, IZK2_HEADER_SIZE).arrayBuffer());
  const invalid = new ApiError("Bu dosya geçerli bir İzKod arşivi değil.");

  if (startsWith(bytes, IZK1_MAGIC)) {
    if (bytes.length < IZK1_HEADER_SIZE || !(bytes[4] in METHODS)) throw invalid;
    return { version: 1, method: bytes[4], originalSize: null };
  }
  if (!startsWith(bytes, IZK2_MAGIC)) throw invalid;
  if (bytes.length < IZK2_HEADER_SIZE) throw new ApiError("Arşiv başlığı eksik; dosya bozuk olabilir.");

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const method = view.getUint8(4);
  const originalSize = view.getBigUint64(5); // big-endian
  const payloadSize = view.getBigUint64(13);
  if (!(method in METHODS) || originalSize > BigInt(MAX_CSV_BYTES)) {
    throw new ApiError("Arşiv başlığı geçersiz.");
  }
  if (payloadSize !== BigInt(blob.size - IZK2_HEADER_SIZE)) {
    throw new ApiError("Arşiv uzunluğu başlıkla uyuşmuyor; dosya eksik ya da bozuk olabilir.");
  }
  return { version: 2, method, originalSize: Number(originalSize) };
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

function clearDownload(link) {
  if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href);
  link.removeAttribute("href");
}

function replaceDownload(link, blob, filename) {
  clearDownload(link);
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
  archive: null, // { blob, name, source } — yalnızca kayıpsızlığı doğrulanmış arşiv
  archiveFile: null, // { blob, name, header }
  originalFile: null,
  chartSample: SAMPLES[0].file,
  userResult: null, // /compare yanıtı (yüklenen dosya için)
  busy: false,
  compressJob: null, // çalışan sıkıştırma ya da karşılaştırma
  decompressJob: null, // çalışan geri açma
  csvRequest: null, // yüklenmekte olan örnek veri
  archiveRequest: null, // başlığı okunmakta olan arşiv
};

/* ─── Çalışan işlemler ─────────────────────────────────────── */

// İşlem sürerken girdisi (CSV, arşiv ya da özgün dosya) değişirse sonucu artık
// ekrandaki dosyaya ait değildir. İşlem durdurulur; karşılaştırmada sunucu da
// kalan düzeyleri hesaplamayı bırakır. Kullanıcı iptal etmediği için
// "iptal edildi" mesajı gösterilmez, sonuç sessizce atılır.
function newJob() {
  return { controller: new AbortController(), superseded: false };
}

function supersede(job) {
  if (!job) return;
  job.superseded = true;
  job.controller.abort();
}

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
  state.csvRequest = null; // son seçim geçerlidir; yüklenmekte olan örnek veri atılır
  const error = file ? validateCsv(file, count) : "";
  showMessage($("#csv-error"), error);
  if (error) return;

  supersede(state.compressJob);
  resetCompressResults();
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

// Önceki dosyanın sonuçları, indirme bağlantısı ve karşılaştırması yeni
// dosyaya aitmiş gibi görünmesin.
function resetCompressResults() {
  const root = $("#run-result");
  state.archive = null;
  clearDownload($("[data-download]", root));
  root.hidden = true;
  $("#run-empty").hidden = false;
  showMessage($("#compress-error"), "");

  if (state.userResult) {
    state.userResult = null;
    $("#user-dataset").hidden = true;
    if (state.chartSample === USER_RESULT) state.chartSample = SAMPLES[0].file;
    renderChart();
  }
}

async function loadSample(sample, button) {
  const request = {};
  state.csvRequest = request;
  button.disabled = true;
  showMessage($("#csv-error"), "");
  try {
    const response = await fetch(`/ornek-veri/${sample.file}`);
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    // Bu arada başka bir dosya ya da örnek seçildiyse o geçerlidir.
    if (state.csvRequest !== request) return;
    setCsvFile(new File([blob], sample.file, { type: "text/csv" }), { sample: sample.file });
  } catch {
    if (state.csvRequest !== request) return;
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
  const tooBigToCompare = Boolean(file) && file.size > MAX_COMPARE_BYTES;
  $("#compare-button").disabled = !file || state.busy || tooBigToCompare;
  $("#compress-hint").textContent = file
    ? `${levelLabel(state.level)} ile sıkıştırılacak.`
    : "Önce bir CSV dosyası seçin.";

  // Karşılaştırma düğmesinin neden kapalı olduğunu açıkla.
  let compareHint = "";
  if (tooBigToCompare) {
    const minutes = Math.ceil(LEVELS.reduce((sum, { level }) => sum + estimateSeconds(level, file.size), 0) / 60);
    compareHint =
      `6 düzey karşılaştırması en fazla ${formatSize(MAX_COMPARE_BYTES)} dosyalarda yapılabilir. ` +
      `Altı düzey sırayla çalıştığı için bu dosyada yaklaşık ${minutes} dakika sürerdi. ` +
      "Tek bir düzeyle sıkıştırmayı kullanabilirsiniz.";
  }
  showMessage($("#compare-hint"), compareHint);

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

  const job = newJob();
  const { signal } = job.controller;
  state.compressJob = job;
  state.busy = true;
  updateCompressControls();
  showMessage($("#compress-error"), "");
  const stop = startProgress(
    $("#compress-progress"),
    "Sıkıştırılıyor…",
    estimateSeconds(level, file.size),
    () => job.controller.abort(),
  );

  try {
    let started = performance.now();
    const archive = await api.compress(file, level, signal);
    // Sunucunun ölçtüğü algoritma süresi; başlık yoksa tarayıcıdaki toplam süre.
    const encodeMs = archive.serverMs ?? performance.now() - started;

    // Kayıpsızlık denetimi: arşivi hemen geri açıp özgün dosyayla karşılaştır.
    started = performance.now();
    const restored = await api.decompress(archive, signal);
    const decodeMs = restored.serverMs ?? performance.now() - started;
    const lossless = await sameBytes(file, restored);
    const header = await readArchiveHeader(archive);
    signal.throwIfAborted();

    // Doğrulanamayan arşiv indirilemez ve geri açma sekmesine aktarılamaz.
    const name = `${baseName(file.name, ".csv")}.izkod`;
    state.archive = lossless ? { blob: archive, name, source: file } : null;
    renderRunResult({ file, archive, level, encodeMs, decodeMs, lossless, header });
  } catch (error) {
    if (job.superseded) return;
    const message =
      error.name === "AbortError" ? "Sıkıştırma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#compress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    if (state.compressJob === job) state.compressJob = null;
    stop();
    state.busy = false;
    updateCompressControls();
  }
}

async function runCompare() {
  const file = state.csvFile;
  if (!file || state.busy) return;

  const job = newJob();
  const { signal } = job.controller;
  state.compressJob = job;
  state.busy = true;
  updateCompressControls();
  showMessage($("#compress-error"), "");
  const estimate = LEVELS.reduce((sum, { level }) => sum + estimateSeconds(level, file.size), 0);
  const stop = startProgress(
    $("#compress-progress"),
    "Altı düzey ölçülüyor…",
    estimate,
    () => job.controller.abort(),
  );

  try {
    const result = await api.compare(file, signal);
    signal.throwIfAborted();
    state.userResult = result;
    $("#user-dataset").hidden = false;
    setChartSample(USER_RESULT);
    $(".comparison").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    if (job.superseded) return;
    const message =
      error.name === "AbortError" ? "Karşılaştırma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#compress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    if (state.compressJob === job) state.compressJob = null;
    stop();
    state.busy = false;
    updateCompressControls();
  }
}

function renderRunResult({ file, archive, level, encodeMs, decodeMs, lossless, header }) {
  const root = $("#run-result");
  const stat = (key) => $(`[data-stat="${key}"]`, root);

  showSize(stat("original"), file.size);
  showSize(stat("archive"), archive.size);
  stat("change").textContent = formatChange(archive.size, file.size);
  stat("encode").textContent = formatDuration(encodeMs);
  stat("decode").textContent = formatDuration(decodeMs);
  stat("method").replaceChildren(
    METHODS[header.method],
    Object.assign(document.createElement("small"), {
      textContent: `${levelLabel(level)} · IZK${header.version}`,
    }),
  );

  setStatus(
    $("[data-verify]", root),
    lossless ? "good" : "critical",
    lossless ? "Kayıpsız doğrulandı" : "Geri açılan veri özgün dosyayla eşleşmiyor",
  );

  const download = $("[data-download]", root);
  if (lossless) replaceDownload(download, archive, state.archive.name);
  else clearDownload(download);
  $("[data-actions]", root).hidden = !lossless;
  $("[data-blocked]", root).hidden = lossless;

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

// Yeni arşiv ya da özgün dosya seçilince önceki geri açma sonucu ve indirme
// bağlantısı geçersiz olur.
function resetDecompressResults() {
  const root = $("#decompress-result");
  clearDownload($("[data-download]", root));
  root.hidden = true;
  showMessage($("#decompress-error"), "");
}

async function setArchiveFile(blob, name) {
  const request = {};
  state.archiveRequest = request;
  supersede(state.decompressJob);
  showMessage($("#archive-error"), "");
  resetDecompressResults();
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
    const header = await readArchiveHeader(blob);
    if (state.archiveRequest !== request) return; // bu arada başka arşiv seçildi
    state.archiveFile = { blob, name, header };
    const details = [formatSize(blob.size), `IZK${header.version}`, `yöntem: ${METHODS[header.method]}`];
    if (header.originalSize !== null) details.push(`açılınca ${formatSize(header.originalSize)}`);
    else details.push("eski biçim");
    $("[data-meta]", chip).textContent = details.join(" · ");
  } catch (error) {
    if (state.archiveRequest !== request) return;
    showMessage($("#archive-error"), error.message);
  }
  updateDecompressControls();
}

function setOriginalFile(file) {
  supersede(state.decompressJob);
  resetDecompressResults();
  state.originalFile = file;
  $("#original-name").textContent = file ? `${file.name} · ${formatSize(file.size)}` : "";
}

function updateDecompressControls() {
  $("#decompress-button").disabled = !state.archiveFile || state.busy;
}

async function runDecompress() {
  const archive = state.archiveFile;
  if (!archive || state.busy) return;
  const original = state.originalFile;

  const job = newJob();
  const { signal } = job.controller;
  state.decompressJob = job;
  state.busy = true;
  updateDecompressControls();
  showMessage($("#decompress-error"), "");
  $("#decompress-result").hidden = true;
  const stop = startProgress($("#decompress-progress"), "Geri açılıyor…", 0.5, () => job.controller.abort());

  try {
    const started = performance.now();
    const restored = await api.decompress(archive.blob, signal);
    const decodeMs = restored.serverMs ?? performance.now() - started;
    const lossless = original ? await sameBytes(original, restored) : null;
    signal.throwIfAborted();

    const root = $("#decompress-result");
    const stat = (key) => $(`[data-stat="${key}"]`, root);
    showSize(stat("archive"), archive.blob.size);
    showSize(stat("restored"), restored.size);
    stat("decode").textContent = formatDuration(decodeMs);
    stat("method").textContent = `${METHODS[archive.header.method]} · IZK${archive.header.version}`;

    const verify = $("[data-verify]", root);
    if (lossless === null) {
      setStatus(verify, "neutral", "Karşılaştırma için özgün CSV seçilmedi");
    } else {
      setStatus(
        verify,
        lossless ? "good" : "critical",
        lossless ? "Kayıpsız doğrulandı" : "Özgün CSV ile eşleşmiyor",
      );
    }

    replaceDownload($("[data-download]", root), restored, `${baseName(archive.name, ".izkod")}.csv`);
    root.hidden = false;
  } catch (error) {
    if (job.superseded) return;
    const message =
      error.name === "AbortError" ? "Geri açma iptal edildi." : error.message || "Beklenmeyen bir hata oluştu.";
    showMessage($("#decompress-error"), message);
    if (!(error instanceof ApiError) && error.name !== "AbortError") console.error(error);
  } finally {
    if (state.decompressJob === job) state.decompressJob = null;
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
  const sample = isUser ? state.userResult : SAMPLES.find((item) => item.file === state.chartSample);
  document.querySelectorAll("#chart-datasets button").forEach((button) => {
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
    for (const [value, className] of [
      [levelLabel(level), ""],
      [integerFormat.format(result.size), "num"],
      [change, "num"],
      [METHODS[result.method], ""],
      [formatDuration(result.encodeMs), "num"],
      [formatDuration(result.decodeMs), "num"],
      [losslessLabel(result.lossless), losslessClass(result.lossless)],
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      if (className) td.className = className;
      tr.append(td);
    }
    table.append(tr);
  });
}

// Simge ve metin birlikte: durum yalnızca renkle anlatılmaz.
function losslessLabel(lossless) {
  if (lossless === true) return "✓ Evet";
  if (lossless === false) return "✕ Hayır";
  return "—";
}

function losslessClass(lossless) {
  if (lossless === true) return "cell-good";
  if (lossless === false) return "cell-bad";
  return "";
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
      ["Kayıpsızlık", losslessLabel(result.lossless)],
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

initTheme();
initTabs();
initCsvPicker();
initLevels();
initCompress();
initDecompress();
initChart();
updateCompressControls();
