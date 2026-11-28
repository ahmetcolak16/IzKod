"""İzKod web uygulaması.

Proje kökünden çalıştırın:
    python app.py

`web/` klasöründeki arayüzü sunar. /compress ve /decompress şimdilik yer
tutucudur; algorithms/izkod/api.py'ye daha sonra bağlanacaktır. Arayüz bu
sırada tarayıcıdaki örnek katmanla (web/app.js, USE_MOCK) çalışır.
"""

from pathlib import Path

from flask import Flask, abort, jsonify, send_from_directory

ROOT = Path(__file__).resolve().parent
SAMPLE_DIR = ROOT / "algorithms" / "kontrol_test_verileri"

# web/app.js içindeki MAX_CSV_BYTES ile aynı tutulmalıdır.
MAX_UPLOAD_BYTES = 25 * 1024 * 1024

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
    """Yer tutucu.

    İstek:  multipart/form-data, alanlar `file` (CSV) ve `level` (1–6).
    Yanıt:  200, application/octet-stream, gövde .izkod arşivinin baytları.
    Hata:   400 veya 413, JSON {"hata": "<mesaj>"}.

    Bağlanınca: api.compress(request.files["file"].read(), int(request.form["level"]))
    """
    return jsonify(hata="Sıkıştırma uç noktası henüz bağlanmadı."), 501


@app.post("/decompress")
def decompress():
    """Yer tutucu.

    İstek:  multipart/form-data, alan `file` (.izkod arşivi).
    Yanıt:  200, text/csv, gövde özgün CSV'nin baytları.
    Hata:   400 veya 413, JSON {"hata": "<mesaj>"}.

    Bağlanınca: api.decompress(request.files["file"].read())
    """
    return jsonify(hata="Geri açma uç noktası henüz bağlanmadı."), 501


@app.errorhandler(413)
def too_large(_error):
    limit_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
    return jsonify(hata=f"Dosya çok büyük. En fazla {limit_mb} MB yüklenebilir."), 413


if __name__ == "__main__":
    app.run(debug=True)
