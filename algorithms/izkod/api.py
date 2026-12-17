"""Flask ve diğer istemciler için İzKod sıkıştırma arayüzü."""

from struct import Struct
from zlib import crc32

from algorithms.izkod.limits import MAX_OUTPUT
from algorithms.compression_levels import level_1, level_2, level_3, level_4, level_5, level_6

HEADER = Struct(">4sBQQI")

_ENCODERS = (
    level_1.encode,
    level_2.encode,
    level_3.encode,
    level_4.encode,
    level_5.encode,
    level_6.encode,
)


def compress(csv_bytes: bytes, level: int) -> bytes:
    """CSV baytlarını seçilen düzeyde sıkıştırıp .izkod arşivini döndürür."""
    if not isinstance(csv_bytes, bytes):
        raise TypeError("CSV içeriği bytes türünde olmalıdır.")
    if type(level) is not int or not 1 <= level <= len(_ENCODERS):
        raise ValueError("Sıkıştırma düzeyi 1 ile 6 arasında bir tam sayı olmalıdır.")

    if len(csv_bytes) > MAX_OUTPUT:
        raise ValueError("CSV boyut sınırı aşıldı.")
    legacy = _ENCODERS[level - 1](csv_bytes)
    return _wrap(csv_bytes, legacy)


def _wrap(csv_bytes: bytes, legacy: bytes) -> bytes:
    payload = legacy[5:]
    return HEADER.pack(b"IZK2", legacy[4], len(csv_bytes), len(payload), crc32(csv_bytes)) + payload


def decompress(archive_bytes: bytes) -> bytes:
    """Arşiv başlığından saklama yöntemini belirleyip orijinal CSV'yi döndürür."""
    if not isinstance(archive_bytes, bytes):
        raise TypeError("Arşiv içeriği bytes türünde olmalıdır.")

    # Maksimum düzeyinin çözücüsü alt düzeylerin ürettiği arşivleri de açar.
    if archive_bytes.startswith(b"IZK1"):
        return level_6.decode(archive_bytes)
    if len(archive_bytes) < HEADER.size:
        raise ValueError("Arşiv başlığı eksik.")
    magic, method, original_size, payload_size, checksum = HEADER.unpack_from(archive_bytes)
    if magic != b"IZK2" or method > 4 or original_size > MAX_OUTPUT:
        raise ValueError("Geçersiz arşiv başlığı.")
    if payload_size != len(archive_bytes) - HEADER.size:
        raise ValueError("Arşiv uzunluğu geçersiz.")
    result = level_6.decode(b"IZK1" + bytes([method]) + archive_bytes[HEADER.size:], max_output=original_size)
    if len(result) != original_size or crc32(result) != checksum:
        raise ValueError("Arşiv bütünlük kontrolü başarısız.")
    return result


def compress_all(csv_bytes: bytes) -> tuple[bytes, ...]:
    """Toplu karşılaştırma için ortak alt düzey sonuçlarını tekrar kullanır.

    Bağımsız süre ölçümleri için compress() kullanılmalıdır.
    """
    if not isinstance(csv_bytes, bytes):
        raise TypeError("CSV içeriği bytes türünde olmalıdır.")
    if len(csv_bytes) > MAX_OUTPUT:
        raise ValueError("CSV boyut sınırı aşıldı.")
    a = level_1.encode(csv_bytes)
    b = level_2.encode(csv_bytes, best_archive=a)
    c = level_3.encode(csv_bytes, best_archive=b)
    d = level_4.encode(csv_bytes, best_archive=c)
    e = level_5.encode(csv_bytes, best_archive=c)
    f = level_6.encode(csv_bytes, best_archive=e)
    return tuple(_wrap(csv_bytes, archive) for archive in (a, b, c, d, e, f))
