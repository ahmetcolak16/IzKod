"""/compare uç noktası: altı düzey karşılaştırması, hata yönetimi ve iptal."""

import io

import pytest

import app as izkod_app
from algorithms.izkod import api

GERCEK_COMPRESS = api.compress  # sahte fonksiyonlar gerçeğini buradan çağırır

ORNEK = ("id,şehir,durum\n" + "".join(f"{i},Ankara,aktif\n" for i in range(300))).encode()


@pytest.fixture
def istemci():
    izkod_app.app.config["TESTING"] = True
    return izkod_app.app.test_client()


def karsilastir(istemci, veri=ORNEK, ad="ornek.csv", job=None, dosya_gonder=True):
    form = {}
    if dosya_gonder:
        form["file"] = (io.BytesIO(veri), ad)
    if job is not None:
        form["job"] = job
    return istemci.post("/compare", data=form, content_type="multipart/form-data")


# ---------------------------------------------------------------- Doğru sonuç
def test_alti_duzey_doner(istemci):
    cevap = karsilastir(istemci)
    assert cevap.status_code == 200
    sonuc = cevap.get_json()
    assert sonuc["file"] == "ornek.csv"
    assert sonuc["original"] == len(ORNEK)
    assert [d["level"] for d in sonuc["levels"]] == [1, 2, 3, 4, 5, 6]


def test_boyutlar_tek_tek_sikistirmayla_ayni(istemci):
    """Karşılaştırmadaki her boyut, o düzeyde tek başına sıkıştırmayla bayt bayt aynı olmalı."""
    sonuc = karsilastir(istemci).get_json()
    for duzey in sonuc["levels"]:
        arsiv = api.compress(ORNEK, duzey["level"])
        assert duzey["size"] == len(arsiv)
        assert duzey["method"] == arsiv[4]


def test_hepsi_kayipsiz_ve_sureler_olculmus(istemci):
    for duzey in karsilastir(istemci).get_json()["levels"]:
        assert duzey["lossless"] is True
        assert duzey["encodeMs"] >= 0
        assert duzey["decodeMs"] >= 0


def test_yuksek_duzey_daha_buyuk_degil(istemci):
    boyutlar = [d["size"] for d in karsilastir(istemci).get_json()["levels"]]
    assert boyutlar == sorted(boyutlar, reverse=True)


# ---------------------------------------------------------------- Girdi hataları
@pytest.mark.parametrize(
    "aciklama, ayarlar",
    [
        ("dosya yok", {"dosya_gonder": False}),
        ("boş dosya", {"veri": b""}),
        ("yanlış uzantı", {"ad": "resim.png"}),
        ("geçersiz iş kimliği", {"job": "../../kotu"}),
        ("çok uzun iş kimliği", {"job": "a" * 65}),
    ],
)
def test_girdi_hatalari(istemci, aciklama, ayarlar):
    cevap = karsilastir(istemci, **ayarlar)
    assert cevap.status_code == 400, aciklama
    assert "hata" in cevap.get_json(), aciklama


def test_karsilastirma_boyut_siniri(istemci, monkeypatch):
    monkeypatch.setattr(izkod_app, "MAX_COMPARE_BYTES", 100)
    cevap = karsilastir(istemci)
    assert cevap.status_code == 400
    assert "en fazla" in cevap.get_json()["hata"]


# ---------------------------------------------------------------- Algoritma hataları
def test_beklenmeyen_hata_500_ve_json(istemci, monkeypatch):
    def bozuk(_veri, duzey):
        if duzey == 3:
            raise RuntimeError("deneme hatası")
        return GERCEK_COMPRESS(_veri, duzey)

    monkeypatch.setattr(izkod_app.api, "compress", bozuk)
    cevap = karsilastir(istemci)
    assert cevap.status_code == 500
    assert "Düzey 3" in cevap.get_json()["hata"]


def test_bellek_yetersiz(istemci, monkeypatch):
    def bellek(_veri, _duzey):
        raise MemoryError

    monkeypatch.setattr(izkod_app.api, "compress", bellek)
    cevap = karsilastir(istemci)
    assert cevap.status_code == 500
    assert "bellek" in cevap.get_json()["hata"]


def test_algoritmanin_reddettigi_girdi_400(istemci, monkeypatch):
    def reddet(_veri, _duzey):
        raise ValueError("CSV boyut sınırı aşıldı.")

    monkeypatch.setattr(izkod_app.api, "compress", reddet)
    cevap = karsilastir(istemci)
    assert cevap.status_code == 400
    assert "Düzey 1" in cevap.get_json()["hata"]


def test_acilamayan_duzey_kayipsiz_degil_olarak_raporlanir(istemci, monkeypatch):
    gercek = api.decompress

    def bozuk_acma(arsiv):
        if arsiv[4] == 2:  # Huffman arşivleri
            raise ValueError("Arşiv bütünlük kontrolü başarısız.")
        return gercek(arsiv)

    monkeypatch.setattr(izkod_app.api, "decompress", bozuk_acma)
    cevap = karsilastir(istemci)
    assert cevap.status_code == 200
    for duzey in cevap.get_json()["levels"]:
        assert duzey["lossless"] is (duzey["method"] != 2)


# ---------------------------------------------------------------- İptal
def test_once_iptal_edilen_is_hic_hesaplanmaz(istemci, monkeypatch):
    cagrilar = []
    monkeypatch.setattr(izkod_app.api, "compress", lambda v, d: cagrilar.append(d) or GERCEK_COMPRESS(v, d))

    assert istemci.post("/compare/is-1/iptal").status_code == 204
    cevap = karsilastir(istemci, job="is-1")
    assert cevap.status_code == 409
    assert cagrilar == []


def test_calisirken_iptal_kalan_duzeyleri_durdurur(istemci, monkeypatch):
    """2. düzey bitince iptal gelirse 3–6 hiç çalışmamalı."""
    cagrilar = []

    def sayan(veri, duzey):
        cagrilar.append(duzey)
        if duzey == 2:
            izkod_app.iptal_et("is-2")  # arayüzün iptal isteğini taklit eder
        return GERCEK_COMPRESS(veri, duzey)

    monkeypatch.setattr(izkod_app.api, "compress", sayan)
    cevap = karsilastir(istemci, job="is-2")
    assert cevap.status_code == 409
    assert "iptal" in cevap.get_json()["hata"]
    assert cagrilar == [1, 2]


def test_iptal_kaydi_is_bitince_temizlenir(istemci):
    istemci.post("/compare/is-3/iptal")
    assert karsilastir(istemci, job="is-3").status_code == 409
    # Aynı kimlik tekrar kullanılırsa eski iptal etkilememeli.
    assert karsilastir(istemci, job="is-3").status_code == 200


def test_baska_isin_iptali_etkilemez(istemci):
    istemci.post("/compare/baska-is/iptal")
    assert karsilastir(istemci, job="benim-isim").status_code == 200


def test_kimliksiz_istek_de_calisir(istemci):
    assert karsilastir(istemci).status_code == 200


def test_gecersiz_kimlikle_iptal(istemci):
    assert istemci.post("/compare/kotu!kimlik/iptal").status_code == 400
