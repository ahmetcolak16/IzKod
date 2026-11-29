"""Flask testleri: arayüzün yaptığı istekleri tarayıcı açmadan taklit eder."""

import io
import struct

import pytest

import app as izkod_app
from algorithms.izkod import api

ORNEK = "id,şehir\n1,Ankara\n2,Ankara\n3,İzmir\n".encode()


@pytest.fixture
def istemci():
    izkod_app.app.config["TESTING"] = True
    return izkod_app.app.test_client()


def sikistir(istemci, veri=ORNEK, ad="ornek.csv", duzey="3", dosya_gonder=True):
    form = {"level": duzey}
    if dosya_gonder:
        form["file"] = (io.BytesIO(veri), ad)
    return istemci.post("/compress", data=form, content_type="multipart/form-data")


def ac(istemci, arsiv, ad="blob"):
    # Arayüz doğrulama sırasında arşivi "blob" adıyla gönderir; varsayılan bu.
    return istemci.post(
        "/decompress",
        data={"file": (io.BytesIO(arsiv), ad)},
        content_type="multipart/form-data",
    )


# ---------------------------------------------------------------- Sayfalar
def test_ana_sayfa(istemci):
    assert istemci.get("/").status_code == 200


def test_ornek_veri(istemci):
    cevap = istemci.get("/ornek-veri/test_az_tekrar.csv")
    assert cevap.status_code == 200
    assert len(cevap.data) > 0


def test_olmayan_ornek_veri(istemci):
    assert istemci.get("/ornek-veri/yok.csv").status_code == 404
    assert istemci.get("/ornek-veri/app.py").status_code == 404


# ---------------------------------------------------------------- Doğru akış
@pytest.mark.parametrize("duzey", range(1, 7))
def test_uctan_uca(istemci, duzey):
    """Dosya seç → sıkıştır → arşivi geri aç → aynı CSV."""
    cevap = sikistir(istemci, duzey=str(duzey))
    assert cevap.status_code == 200
    assert cevap.data.startswith(b"IZK1")
    assert "ornek.izkod" in cevap.headers["Content-Disposition"]

    acilan = ac(istemci, cevap.data)
    assert acilan.status_code == 200
    assert acilan.data == ORNEK


def test_izkod_adiyla_acma(istemci):
    arsiv = sikistir(istemci).data
    assert ac(istemci, arsiv, ad="ornek.izkod").data == ORNEK


def test_buyuk_harf_uzanti(istemci):
    assert sikistir(istemci, ad="VERI.CSV").status_code == 200


# ---------------------------------------------------------------- Sıkıştırma hataları
@pytest.mark.parametrize(
    "aciklama, ayarlar",
    [
        ("dosya yok", {"dosya_gonder": False}),
        ("boş dosya", {"veri": b""}),
        ("yanlış uzantı", {"ad": "resim.png"}),
        ("uzantısız", {"ad": "dosya"}),
        ("düzey 0", {"duzey": "0"}),
        ("düzey 7", {"duzey": "7"}),
        ("düzey harf", {"duzey": "abc"}),
        ("düzey boş", {"duzey": ""}),
        ("düzey ondalık", {"duzey": "2.5"}),
    ],
)
def test_sikistirma_hatalari(istemci, aciklama, ayarlar):
    cevap = sikistir(istemci, **ayarlar)
    assert cevap.status_code == 400, aciklama
    assert "hata" in cevap.get_json(), aciklama


def test_cok_buyuk_dosya(istemci, monkeypatch):
    monkeypatch.setitem(izkod_app.app.config, "MAX_CONTENT_LENGTH", 1024)
    cevap = sikistir(istemci, veri=b"a,b\n" * 1000)
    assert cevap.status_code == 413
    assert "hata" in cevap.get_json()


# ---------------------------------------------------------------- Açma hataları
def test_dosyasiz_acma(istemci):
    cevap = istemci.post("/decompress", data={}, content_type="multipart/form-data")
    assert cevap.status_code == 400


def test_bos_arsiv(istemci):
    assert ac(istemci, b"").status_code == 400


def test_imzasiz_dosya(istemci):
    cevap = ac(istemci, b"id,sehir\n1,Ankara\n")
    assert cevap.status_code == 400
    assert "hata" in cevap.get_json()


def test_bilinmeyen_yontem(istemci):
    assert ac(istemci, b"IZK1\x09abc").status_code == 400


def test_yarisi_kesik_arsiv(istemci):
    arsiv = api.compress(ORNEK * 500, 3)
    # Sunucu çökmemeli (500 olmamalı).
    assert ac(istemci, arsiv[: len(arsiv) // 2]).status_code != 500


def test_asiri_buyuk_veri_ureten_arsiv(istemci):
    """20 baytlık sahte arşiv '10^12 tane A' diyor. Sunucu çökmemeli."""
    sahte = b"IZK1\x02" + struct.pack(">H", 1) + struct.pack(">BQ", 65, 10**12)
    assert ac(istemci, sahte).status_code == 400
