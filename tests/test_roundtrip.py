"""Bayt bayt kontrol: her CSV her düzeyde sıkıştırılıp açılır ve orijinalle karşılaştırılır."""

from pathlib import Path

import pytest

from algorithms.izkod import api

KOK = Path(__file__).resolve().parent.parent
DOSYALAR = sorted(
    list((KOK / "tests" / "data").glob("*.csv"))
    + list((KOK / "algorithms" / "kontrol_test_verileri").glob("*.csv"))
)


def test_test_verisi_var():
    assert DOSYALAR, "Test CSV'si bulunamadı. Önce 'python tests/make_test_data.py' çalıştırın."


@pytest.mark.parametrize("duzey", range(1, 7))
@pytest.mark.parametrize("yol", DOSYALAR, ids=lambda p: p.name)
def test_gidis_donus(yol, duzey):
    orijinal = yol.read_bytes()
    arsiv = api.compress(orijinal, duzey)
    geri = api.decompress(arsiv)
    assert geri == orijinal, f"{yol.name} düzey {duzey}: açılan dosya orijinalle aynı değil"


@pytest.mark.parametrize("yol", DOSYALAR, ids=lambda p: p.name)
def test_yuksek_duzey_daha_buyuk_degil(yol):
    """Her düzey alt düzeyleri de denediği için arşiv düzey arttıkça büyümemeli."""
    veri = yol.read_bytes()
    boyutlar = [len(archive) for archive in api.compress_all(veri)]
    assert boyutlar == sorted(boyutlar, reverse=True), f"Boyutlar: {boyutlar}"


@pytest.mark.parametrize("duzey", range(1, 7))
def test_arsiv_imzasi(duzey):
    assert api.compress(b"a,b\n1,2\n", duzey).startswith(b"IZK2")
