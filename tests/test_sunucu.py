"""Sunucu ayarları: 25 MB sınırı, süre başlıkları, JSON hata biçimi ve debug modu."""

import io

import pytest

import app as izkod_app
from algorithms.izkod import api

ORNEK = "id,şehir\n1,Ankara\n2,Ankara\n3,İzmir\n".encode()


@pytest.fixture
def istemci():
    izkod_app.app.config["TESTING"] = True
    return izkod_app.app.test_client()


def sikistir(istemci, veri, ad="ornek.csv", duzey="1"):
    return istemci.post(
        "/compress",
        data={"file": (io.BytesIO(veri), ad), "level": duzey},
        content_type="multipart/form-data",
    )


# ---------------------------------------------------------------- 25 MB sınırı
@pytest.fixture
def hizli_sikistirma(monkeypatch):
    """Sınır testlerinde 25 MB'ı gerçekten sıkıştırmamak için algoritmanın yerine geçer."""
    monkeypatch.setattr(izkod_app.api, "compress", lambda veri, duzey: b"IZK2" + bytes([0]) + b"x")


def test_tam_25_mb_kabul_edilir(istemci, hizli_sikistirma):
    """Eski hata: istek gövdesi dosyadan biraz büyük olduğu için tam 25 MB 413 alıyordu."""
    cevap = sikistir(istemci, b"a" * izkod_app.MAX_UPLOAD_BYTES)
    assert cevap.status_code == 200


def test_25_mb_ustu_reddedilir(istemci, hizli_sikistirma):
    cevap = sikistir(istemci, b"a" * (izkod_app.MAX_UPLOAD_BYTES + 1))
    assert cevap.status_code == 413
    assert "25 MB" in cevap.get_json()["hata"]


def test_cok_buyuk_istek_json_413(istemci):
    cevap = sikistir(istemci, b"a" * (izkod_app.app.config["MAX_CONTENT_LENGTH"] + 10))
    assert cevap.status_code == 413
    assert "hata" in cevap.get_json()


def test_tam_25_mb_arsivi_geri_acilir(istemci, monkeypatch):
    """Eski hata: küçülmeyen 25 MB dosyanın arşivi (25 MB + başlık) açılırken 413 alıyordu."""
    veri = b"a" * izkod_app.MAX_UPLOAD_BYTES
    arsiv = api.HEADER.pack(b"IZK2", 0, len(veri), len(veri), 0) + veri  # ham saklama biçimi
    assert len(arsiv) > izkod_app.MAX_UPLOAD_BYTES
    monkeypatch.setattr(izkod_app.api, "decompress", lambda a: veri)
    cevap = istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(arsiv), "blob")},
        content_type="multipart/form-data",
    )
    assert cevap.status_code == 200


def test_arsiv_siniri_asilirsa_413(istemci):
    arsiv = b"I" * (izkod_app.MAX_ARCHIVE_BYTES + 1)
    cevap = istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(arsiv), "blob")},
        content_type="multipart/form-data",
    )
    assert cevap.status_code == 413


def test_sinir_algoritmayla_ayni():
    from algorithms.izkod.limits import MAX_OUTPUT

    assert izkod_app.MAX_UPLOAD_BYTES == MAX_OUTPUT == 25 * 1024 * 1024


# ---------------------------------------------------------------- Süre başlıkları
def test_sikistirma_suresi_basligi(istemci):
    cevap = sikistir(istemci, ORNEK, duzey="3")
    assert cevap.status_code == 200
    assert float(cevap.headers["X-Sikistirma-Ms"]) >= 0


def test_acma_suresi_basligi(istemci):
    cevap = istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(api.compress(ORNEK, 3)), "blob")},
        content_type="multipart/form-data",
    )
    assert cevap.status_code == 200
    assert cevap.data == ORNEK
    assert float(cevap.headers["X-Acma-Ms"]) >= 0


# ---------------------------------------------------------------- IZK1 ve IZK2
def test_eski_izk1_arsivi_de_acilir(istemci):
    from algorithms.compression_levels import level_2

    cevap = istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(level_2.encode(ORNEK)), "eski.izkod")},
        content_type="multipart/form-data",
    )
    assert cevap.status_code == 200
    assert cevap.data == ORNEK


def test_bozuk_izk2_arsivi_400(istemci):
    arsiv = bytearray(api.compress(ORNEK * 50, 2))
    arsiv[-1] ^= 0xFF
    cevap = istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(bytes(arsiv)), "blob")},
        content_type="multipart/form-data",
    )
    assert cevap.status_code == 400
    assert "hata" in cevap.get_json()


# ---------------------------------------------------------------- JSON hata biçimi
def test_yanlis_yontem_json_405(istemci):
    cevap = istemci.post("/")  # ana sayfa sadece GET kabul eder
    assert cevap.status_code == 405
    assert "hata" in cevap.get_json()


def test_olmayan_api_adresi_json_404(istemci):
    cevap = istemci.post("/olmayan-adres")
    assert cevap.status_code in (404, 405)
    assert "hata" in cevap.get_json()


def test_sikistirmada_beklenmeyen_hata(istemci, monkeypatch):
    def bozuk(_veri, _duzey):
        raise RuntimeError("deneme")

    monkeypatch.setattr(izkod_app.api, "compress", bozuk)
    cevap = sikistir(istemci, ORNEK)
    assert cevap.status_code == 500
    assert "hata" in cevap.get_json()


# ---------------------------------------------------------------- Debug modu
def test_debug_varsayilan_kapali(monkeypatch):
    monkeypatch.delenv("FLASK_DEBUG", raising=False)
    assert izkod_app.debug_modu() is False


@pytest.mark.parametrize("deger, beklenen", [("1", True), ("0", False), ("true", False)])
def test_debug_ortam_degiskeniyle(monkeypatch, deger, beklenen):
    monkeypatch.setenv("FLASK_DEBUG", deger)
    assert izkod_app.debug_modu() is beklenen
