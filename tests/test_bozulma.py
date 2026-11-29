"""Bozuk arşiv testleri — Ahmet'in algoritma tarafında düzeltilmesi gerekenler.

Bu testler ŞU AN BEKLENEN ŞEKİLDE BAŞARISIZ olur (xfail). Arşive sağlama (CRC32) ve
orijinal boyut bilgisi eklendiğinde geçmeye başlarlar; pytest bunu "XPASS" diye gösterir.
O zaman @pytest.mark.xfail satırlarını silebilirsiniz.
"""

import pytest

from algorithms.izkod.api import compress, decompress

VERI = ("id,şehir,durum\n" + "".join(f"{i},Ankara,aktif\n" for i in range(2000))).encode()


def bir_bayti_boz(arsiv: bytes, konum: int) -> bytes:
    bozuk = bytearray(arsiv)
    bozuk[konum] ^= 0xFF
    return bytes(bozuk)


@pytest.mark.xfail(reason="Arşivde sağlama yok: bozulma fark edilmeden yanlış CSV dönebiliyor", strict=False)
@pytest.mark.parametrize("duzey", range(1, 7))
def test_bozuk_arsiv_hata_vermeli(duzey):
    arsiv = compress(VERI, duzey)
    bozuk = bir_bayti_boz(arsiv, len(arsiv) - 1)   # son baytı boz
    with pytest.raises(ValueError):
        decompress(bozuk)


@pytest.mark.xfail(reason="Arşivin sonuna eklenen fazla baytlar fark edilmiyor", strict=False)
def test_sona_eklenen_cop_fark_edilmeli():
    arsiv = compress(VERI, 2)
    with pytest.raises(ValueError):
        decompress(arsiv + b"fazladan")
