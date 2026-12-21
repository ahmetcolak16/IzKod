"""İzKod web uygulaması.

Proje kökünden çalıştırın:
    python app.py                      # normal çalışma (debug kapalı)
    $env:FLASK_DEBUG = "1"; python app.py   # geliştirme (PowerShell, debug açık)

`web/` klasöründeki arayüzü sunar ve istekleri algorithms/izkod/api.py'ye iletir.
"""

import io
import os
import re
import threading
import time
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory
from werkzeug.exceptions import HTTPException

from algorithms.izkod import api
from algorithms.izkod.limits import MAX_OUTPUT

ROOT = Path(__file__).resolve().parent
SAMPLE_DIR = ROOT / "algorithms" / "kontrol_test_verileri"

# Yüklenebilecek en büyük dosya. Algoritmanın sınırıyla (limits.MAX_OUTPUT) aynıdır;
# web/app.js içindeki MAX_CSV_BYTES de bu değerle aynı tutulmalıdır.
MAX_UPLOAD_BYTES = MAX_OUTPUT

# Küçülmeyen bir dosya ham saklanır; arşiv o zaman dosyadan IZK2 başlığı (25 bayt)
# kadar büyük olur. Bu pay olmazsa tam 25 MB'lık bir dosyanın arşivi geri açılamaz.
MAX_ARCHIVE_BYTES = MAX_UPLOAD_BYTES + api.HEADER.size

# İsteğin tamamı dosyadan biraz büyüktür: multipart sınırları, alan adları ve `level`
# alanı da gövdeye girer. Bu pay olmazsa tam 25 MB'lık bir dosya 413 hatası alır.
FORM_OVERHEAD_BYTES = 1024 * 1024

# web/app.js içindeki MAX_COMPARE_BYTES ile aynı tutulmalıdır.
# Karşılaştırma tüm düzeyleri sırayla çalıştırdığı için yavaştır (~45 sn/MB).
MAX_COMPARE_BYTES = 2 * 1024 * 1024

app = Flask(__name__, static_folder=str(ROOT / "web"), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_BYTES + FORM_OVERHEAD_BYTES


def hata(mesaj: str, kod: int = 400):
    """Arayüzün gösterdiği hata biçimi: {"hata": "<mesaj>"}"""
    return jsonify(hata=mesaj), kod


def boyut_hatasi():
    limit_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
    return hata(f"Dosya çok büyük. En fazla {limit_mb} MB yüklenebilir.", 413)


def olc(fonksiyon, *argumanlar):
    """Fonksiyonu çalıştırır, sonucunu ve süresini (ms) döndürür.

    Bütün uç noktalar süreyi bu tek fonksiyonla ölçer: sadece algoritma çağrısı,
    ağ ve Flask'ın kendi işleri hariç. Böylece /compress, /decompress ve /compare
    süreleri birbiriyle karşılaştırılabilir.
    """
    baslangic = time.perf_counter()
    sonuc = fonksiyon(*argumanlar)
    return sonuc, (time.perf_counter() - baslangic) * 1000


def sure_basligi(cevap, ad: str, ms: float):
    cevap.headers[ad] = f"{ms:.2f}"
    return cevap


# ---------------------------------------------------------------- İptal kaydı
# Arayüz her karşılaştırmaya bir iş kimliği verir. Kullanıcı iptal edince
# POST /compare/<kimlik>/iptal gelir; çalışan karşılaştırma her düzeyden önce
# bu kayda bakar ve iptal edildiyse kalan düzeyleri hesaplamadan durur.
IS_KIMLIGI = re.compile(r"^[A-Za-z0-9-]{1,64}$")
IPTAL_SURESI_SN = 10 * 60
_iptaller: dict[str, float] = {}
_iptal_kilidi = threading.Lock()


def iptal_et(kimlik: str) -> None:
    simdi = time.monotonic()
    with _iptal_kilidi:
        # Eski kayıtları temizle; sözlük sınırsız büyümesin.
        for eski in [k for k, zaman in _iptaller.items() if simdi - zaman > IPTAL_SURESI_SN]:
            del _iptaller[eski]
        _iptaller[kimlik] = simdi


def iptal_edildi_mi(kimlik: str | None) -> bool:
    if kimlik is None:
        return False
    with _iptal_kilidi:
        return kimlik in _iptaller


def iptali_unut(kimlik: str | None) -> None:
    if kimlik is not None:
        with _iptal_kilidi:
            _iptaller.pop(kimlik, None)


class Iptal(Exception):
    """Karşılaştırma kullanıcı tarafından iptal edildi."""


# ---------------------------------------------------------------- Sayfalar
@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/favicon.ico")
def favicon():
    # Arayüzün sekme simgesi yok; tarayıcının isteği konsolda 404 hatası bırakmasın.
    return "", 204


@app.get("/ornek-veri/<name>")
def sample_csv(name: str):
    """Arayüzdeki "Örnek veri" düğmeleri için test CSV dosyalarını sunar."""
    if not name.endswith(".csv"):
        abort(404)
    return send_from_directory(SAMPLE_DIR, name, mimetype="text/csv")


# ---------------------------------------------------------------- Sıkıştırma
@app.post("/compress")
def compress():
    """CSV'yi seçilen düzeyde sıkıştırır.

    İstek:  multipart/form-data, alanlar `file` (CSV) ve `level` (1–6).
    Yanıt:  200, application/octet-stream, gövde .izkod arşivinin baytları.
            X-Sikistirma-Ms başlığı: sunucuda ölçülen sıkıştırma süresi.
    Hata:   400, 413 veya 500, JSON {"hata": "<mesaj>"}.
    """
    dosya = request.files.get("file")
    if dosya is None:
        return hata("Dosya seçilmedi.")
    if not dosya.filename.lower().endswith(".csv"):
        return hata("Yalnızca .csv uzantılı dosyalar kabul edilir.")

    try:
        level = int(request.form.get("level", ""))
    except ValueError:
        return hata("Sıkıştırma düzeyi bir sayı olmalıdır.")
    if not 1 <= level <= 6:
        return hata("Sıkıştırma düzeyi 1 ile 6 arasında olmalıdır.")

    data = dosya.read()
    if not data:
        return hata("Dosya boş.")
    if len(data) > MAX_UPLOAD_BYTES:
        return boyut_hatasi()

    try:
        archive, ms = olc(api.compress, data, level)
    except MemoryError:
        return hata("Sunucuda yeterli bellek yok. Daha küçük bir dosya deneyin.", 500)
    except Exception:
        app.logger.exception("Sıkıştırma hatası")
        return hata("Sıkıştırma sırasında beklenmeyen bir hata oluştu.", 500)

    cevap = send_file(
        io.BytesIO(archive),
        mimetype="application/octet-stream",
        as_attachment=True,
        download_name=Path(dosya.filename).stem + ".izkod",
    )
    return sure_basligi(cevap, "X-Sikistirma-Ms", ms)


# ---------------------------------------------------------------- Geri açma
@app.post("/decompress")
def decompress():
    """İzKod arşivini (IZK1 veya IZK2) geri açar.

    İstek:  multipart/form-data, alan `file` (.izkod arşivi).
    Yanıt:  200, text/csv, gövde özgün CSV'nin baytları.
            X-Acma-Ms başlığı: sunucuda ölçülen geri açma süresi.
    Hata:   400, 413 veya 500, JSON {"hata": "<mesaj>"}.
    """
    dosya = request.files.get("file")
    if dosya is None:
        return hata("Arşiv dosyası seçilmedi.")
    # Uzantıya bakılmaz: arayüz doğrulama sırasında arşivi "blob" adıyla gönderir.

    archive = dosya.read()
    if not archive:
        return hata("Arşiv dosyası boş.")
    if len(archive) > MAX_ARCHIVE_BYTES:
        return boyut_hatasi()

    try:
        data, ms = olc(api.decompress, archive)
    except MemoryError:
        return hata("Sunucuda yeterli bellek yok.", 500)
    except Exception:
        # ValueError: bozuk arşiv, CRC32 uyuşmazlığı, boyut sınırı aşımı...
        return hata("Bu dosya bozuk veya geçerli bir İzKod arşivi değil.")

    cevap = send_file(
        io.BytesIO(data),
        mimetype="text/csv",
        as_attachment=True,
        download_name="geri_acilan.csv",
    )
    return sure_basligi(cevap, "X-Acma-Ms", ms)


# ---------------------------------------------------------------- Karşılaştırma
@app.post("/compare")
def compare():
    """Yüklenen CSV'yi altı düzeyin hepsinde sıkıştırıp ölçer.

    İstek:  multipart/form-data, alanlar `file` (CSV, en fazla MAX_COMPARE_BYTES)
            ve isteğe bağlı `job` (iptal için iş kimliği).
    Yanıt:  200, JSON; web/app.js'teki SAMPLES öğeleriyle aynı biçimde:
            {"file", "original", "levels": [{"size", "method", "encodeMs", "decodeMs", "lossless"}, ...]}
    Hata:   400, 409 (iptal edildi), 413 veya 500, JSON {"hata": "<mesaj>"}.

    Süreler bağımsız ölçülsün diye her düzey api.compress ile ayrı çağrılır
    (api.compress_all alt düzeyleri tekrar kullandığı için süreleri çarpıtır).
    """
    kimlik = request.form.get("job") or None
    if kimlik is not None and not IS_KIMLIGI.match(kimlik):
        return hata("Geçersiz iş kimliği.")

    dosya = request.files.get("file")
    if dosya is None:
        return hata("Dosya seçilmedi.")
    if not dosya.filename.lower().endswith(".csv"):
        return hata("Yalnızca .csv uzantılı dosyalar kabul edilir.")

    data = dosya.read()
    if not data:
        return hata("Dosya boş.")
    if len(data) > MAX_COMPARE_BYTES:
        limit_mb = MAX_COMPARE_BYTES // (1024 * 1024)
        return hata(f"Karşılaştırma için dosya en fazla {limit_mb} MB olabilir.")

    levels = []
    try:
        for level in range(1, 7):
            if iptal_edildi_mi(kimlik):
                raise Iptal
            archive, encode_ms = olc(api.compress, data, level)

            if iptal_edildi_mi(kimlik):
                raise Iptal
            try:
                restored, decode_ms = olc(api.decompress, archive)
                lossless = restored == data
            except ValueError:
                restored, decode_ms, lossless = None, 0.0, False

            if not lossless:
                app.logger.error("Karşılaştırma: düzey %s kayıpsız geri açılamadı (%s)", level, dosya.filename)

            levels.append({
                "level": level,
                "size": len(archive),
                "method": archive[4],  # IZK1 ve IZK2'de 5. bayt: 0 ham, 1 RLE, 2 Huffman, 3 bloklar, 4 sözlük
                "encodeMs": round(encode_ms, 2),
                "decodeMs": round(decode_ms, 2),
                "lossless": lossless,
            })
    except Iptal:
        app.logger.info("Karşılaştırma iptal edildi (%s düzey tamamlanmıştı).", len(levels))
        return hata("Karşılaştırma iptal edildi.", 409)
    except MemoryError:
        return hata("Sunucuda yeterli bellek yok. Daha küçük bir dosya deneyin.", 500)
    except ValueError as hata_nesnesi:
        # Algoritmanın reddettiği girdi (ör. boyut sınırı): kullanıcıya anlaşılır mesaj.
        return hata(f"Düzey {len(levels) + 1} sıkıştırılamadı: {hata_nesnesi}")
    except Exception:
        app.logger.exception("Karşılaştırma hatası (düzey %s)", len(levels) + 1)
        return hata(f"Düzey {len(levels) + 1} sırasında beklenmeyen bir hata oluştu.", 500)
    finally:
        iptali_unut(kimlik)

    return jsonify(file=dosya.filename, original=len(data), levels=levels)


@app.post("/compare/<kimlik>/iptal")
def compare_iptal(kimlik: str):
    """Çalışan bir karşılaştırmayı iptal eder. Kalan düzeyler hesaplanmaz.

    Not: O anda çalışmakta olan tek düzey yarıda kesilemez; iptal o düzey
    bittiğinde devreye girer (en uzun düzey birkaç saniye sürer).
    """
    if not IS_KIMLIGI.match(kimlik):
        return hata("Geçersiz iş kimliği.")
    iptal_et(kimlik)
    return "", 204


# ---------------------------------------------------------------- Genel hatalar
@app.errorhandler(413)
def too_large(_error):
    return boyut_hatasi()


HTTP_MESAJLARI = {
    400: "İstek okunamadı.",
    404: "İstenen adres bulunamadı.",
    405: "Bu adres bu istek türünü kabul etmiyor.",
}


@app.errorhandler(HTTPException)
def http_hatasi(hata_nesnesi: HTTPException):
    """404, 405 gibi hataları da arayüzün anladığı JSON biçiminde döndürür."""
    kod = hata_nesnesi.code or 500
    return hata(HTTP_MESAJLARI.get(kod, hata_nesnesi.name), kod)


@app.errorhandler(Exception)
def beklenmeyen_hata(_hata_nesnesi: Exception):
    app.logger.exception("Beklenmeyen sunucu hatası")
    return hata("Sunucuda beklenmeyen bir hata oluştu.", 500)


def debug_modu() -> bool:
    """Debug yalnızca FLASK_DEBUG=1 ortam değişkeniyle açılır (geliştirme ortamı)."""
    return os.environ.get("FLASK_DEBUG") == "1"


if __name__ == "__main__":
    app.run(debug=debug_modu())
