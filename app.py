"""İzKod web uygulaması.

`web/` klasöründeki arayüzü sunar ve algorithms/izkod/api.py'yi HTTP üzerinden
kullanıma açar. Proje kökünden çalıştırın:

    python app.py
"""

import io
import time
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory

from algorithms.izkod import api

ROOT = Path(__file__).resolve().parent
SAMPLE_DIR = ROOT / "algorithms" / "kontrol_test_verileri"

# web/app.js içindeki MAX_CSV_BYTES ile aynı tutulmalıdır.
MAX_UPLOAD_BYTES = 25 * 1024 * 1024

# web/app.js içindeki MAX_COMPARE_BYTES ile aynı tutulmalıdır.
# Karşılaştırma tüm düzeyleri sırayla çalıştırdığı için yavaştır (~45 sn/MB).
MAX_COMPARE_BYTES = 2 * 1024 * 1024

app = Flask(__name__, static_folder=str(ROOT / "web"), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_BYTES


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/ornek-veri/<name>")
def sample_csv(name: str):
    """Arayüzdeki "Örnek veri" düğmeleri için test CSV dosyalarını sunar."""
    if not name.endswith(".csv"):
        abort(404)
    return send_from_directory(SAMPLE_DIR, name, mimetype="text/csv")


@app.post("/compress")
def compress():
    """CSV'yi seçilen düzeyde sıkıştırır.

    İstek:  multipart/form-data, alanlar `file` (CSV) ve `level` (1–6).
    Yanıt:  200, application/octet-stream, gövde .izkod arşivinin baytları.
    Hata:   400 veya 413, JSON {"hata": "<mesaj>"}.
    """
    dosya = request.files.get("file")
    if dosya is None:
        return jsonify(hata="Dosya seçilmedi."), 400
    if not dosya.filename.lower().endswith(".csv"):
        return jsonify(hata="Yalnızca .csv uzantılı dosyalar kabul edilir."), 400

    try:
        level = int(request.form.get("level", ""))
    except ValueError:
        return jsonify(hata="Sıkıştırma düzeyi bir sayı olmalıdır."), 400
    if not 1 <= level <= 6:
        return jsonify(hata="Sıkıştırma düzeyi 1 ile 6 arasında olmalıdır."), 400

    data = dosya.read()
    if not data:
        return jsonify(hata="Dosya boş."), 400

    try:
        archive = api.compress(data, level)
    except Exception:
        app.logger.exception("Sıkıştırma hatası")
        return jsonify(hata="Sıkıştırma sırasında beklenmeyen bir hata oluştu."), 500

    return send_file(
        io.BytesIO(archive),
        mimetype="application/octet-stream",
        as_attachment=True,
        download_name=Path(dosya.filename).stem + ".izkod",
    )


@app.post("/decompress")
def decompress():
    """İzKod arşivini geri açar.

    İstek:  multipart/form-data, alan `file` (.izkod arşivi).
    Yanıt:  200, text/csv, gövde özgün CSV'nin baytları.
    Hata:   400 veya 413, JSON {"hata": "<mesaj>"}.
    """
    dosya = request.files.get("file")
    if dosya is None:
        return jsonify(hata="Arşiv dosyası seçilmedi."), 400
    # Uzantıya bakılmaz: arayüz doğrulama sırasında arşivi "blob" adıyla gönderir.

    archive = dosya.read()
    if not archive:
        return jsonify(hata="Arşiv dosyası boş."), 400

    try:
        data = api.decompress(archive)
    except Exception:
        return jsonify(hata="Bu dosya bozuk veya geçerli bir İzKod arşivi değil."), 400

    return send_file(
        io.BytesIO(data),
        mimetype="text/csv",
        as_attachment=True,
        download_name="geri_acilan.csv",
    )


@app.post("/compare")
def compare():
    """Yüklenen CSV'yi altı düzeyin hepsinde sıkıştırıp ölçer.

    İstek:  multipart/form-data, alan `file` (CSV, en fazla MAX_COMPARE_BYTES).
    Yanıt:  200, JSON; web/app.js'teki SAMPLES öğeleriyle aynı biçimde:
            {"file", "original", "levels": [{"size", "method", "encodeMs", "decodeMs", "lossless"}, ...]}
    Hata:   400 veya 413, JSON {"hata": "<mesaj>"}.
    """
    dosya = request.files.get("file")
    if dosya is None:
        return jsonify(hata="Dosya seçilmedi."), 400
    if not dosya.filename.lower().endswith(".csv"):
        return jsonify(hata="Yalnızca .csv uzantılı dosyalar kabul edilir."), 400

    data = dosya.read()
    if not data:
        return jsonify(hata="Dosya boş."), 400
    if len(data) > MAX_COMPARE_BYTES:
        limit_mb = MAX_COMPARE_BYTES // (1024 * 1024)
        return jsonify(hata=f"Karşılaştırma için dosya en fazla {limit_mb} MB olabilir."), 400

    levels = []
    for level in range(1, 7):
        start = time.perf_counter()
        archive = api.compress(data, level)
        encode_ms = (time.perf_counter() - start) * 1000

        start = time.perf_counter()
        restored = api.decompress(archive)
        decode_ms = (time.perf_counter() - start) * 1000

        levels.append({
            "size": len(archive),
            "method": archive[4],  # arşivin 5. baytı: 0 ham, 1 RLE, 2 Huffman, 3 bloklar, 4 sözlük
            "encodeMs": round(encode_ms, 2),
            "decodeMs": round(decode_ms, 2),
            "lossless": restored == data,
        })

    return jsonify(file=dosya.filename, original=len(data), levels=levels)


@app.errorhandler(413)
def too_large(_error):
    limit_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
    return jsonify(hata=f"Dosya çok büyük. En fazla {limit_mb} MB yüklenebilir."), 413


if __name__ == "__main__":
    app.run(debug=True)