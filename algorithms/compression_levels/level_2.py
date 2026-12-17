"""İzKod seviye 2: tüm dosyada ham saklama, RLE veya Huffman."""

from algorithms.izkod.limits import MAX_OUTPUT, check_size

from algorithms.codecs.huffman import huffman
from algorithms.compression_levels import level_1

HUFFMAN_HEADER = level_1.MAGIC + b"\x02"


def encode(data: bytes, *, best_archive: bytes | None = None) -> bytes:
    if best_archive is None:
        best_archive = level_1.encode(data)
    compressed = huffman.encode(data)

    if len(HUFFMAN_HEADER) + len(compressed) < len(best_archive):
        return HUFFMAN_HEADER + compressed
    return best_archive


def decode(archive: bytes, *, max_output: int = MAX_OUTPUT) -> bytes:
    if archive.startswith(HUFFMAN_HEADER):
        payload = archive[len(HUFFMAN_HEADER):]
        if not payload:
            raise ValueError("İzKod arşivinde Huffman verisi eksik.")
        return huffman.decode(payload, max_output=max_output)

    return level_1.decode(archive, max_output=max_output)
