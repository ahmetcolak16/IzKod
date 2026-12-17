"""Arşiv bütünlük testleri."""

import pytest

from algorithms.izkod.api import compress, decompress

VERI = ("id,şehir,durum\n" + "".join(f"{i},Ankara,aktif\n" for i in range(2000))).encode()


def bir_bayti_boz(arsiv: bytes, konum: int) -> bytes:
    bozuk = bytearray(arsiv)
    bozuk[konum] ^= 0xFF
    return bytes(bozuk)


@pytest.mark.parametrize("duzey", range(1, 7))
def test_bozuk_arsiv_hata_vermeli(duzey):
    arsiv = compress(VERI, duzey)
    bozuk = bir_bayti_boz(arsiv, len(arsiv) - 1)   # son baytı boz
    with pytest.raises(ValueError):
        decompress(bozuk)


def test_sona_eklenen_cop_fark_edilmeli():
    arsiv = compress(VERI, 2)
    with pytest.raises(ValueError):
        decompress(arsiv + b"fazladan")

@pytest.mark.parametrize('level', range(1, 7))
def test_legacy_and_header(level):
    from algorithms.izkod.api import HEADER, _ENCODERS
    from zlib import crc32
    old = _ENCODERS[level - 1](VERI)
    assert decompress(old) == VERI
    new = compress(VERI, level)
    assert HEADER.unpack_from(new) == (b'IZK2', old[4], len(VERI), len(old)-5, crc32(VERI))
    assert new[25:] == old[5:]
    for offset in (0, 5, 13, 21):
        with pytest.raises(ValueError):
            decompress(bir_bayti_boz(new, offset))
    with pytest.raises(ValueError):
        decompress(new[:-1])


def test_output_limits():
    from struct import pack
    from algorithms.izkod.api import HEADER
    from algorithms.izkod.limits import MAX_OUTPUT
    with pytest.raises(ValueError):
        decompress(b'IZK1\x02' + pack('>HBQ', 1, 65, 10**12))
    with pytest.raises(ValueError):
        decompress(HEADER.pack(b'IZK2', 0, MAX_OUTPUT+1, 0, 0))
    with pytest.raises(ValueError):
        decompress(HEADER.pack(b'IZK2', 1, 1, 2, 0) + b'\xffA')


def test_batch():
    from algorithms.izkod.api import compress_all
    assert compress_all(VERI) == tuple(compress(VERI, level) for level in range(1, 7))
