"""Greedy ve DP için ortak CSV sınırları ve blok maliyeti."""

import csv
from collections import Counter
from algorithms.codecs.huffman import huffman
from algorithms.codecs.rle import rle
from algorithms.izkod.fixed_blocks import BLOCK_HEADER
from bisect import bisect_left, bisect_right
from io import BytesIO, TextIOWrapper
from itertools import pairwise

from algorithms.compression_levels.level_3 import BLOCKS_HEADER
from algorithms.izkod.fixed_blocks import BLOCK_SIZE, encode_block

SEARCH_RADIUS = 4 * 1024
SAMPLE_INTERVAL = 1024


def csv_record_ends(data: bytes) -> list[int]:
    """CSV kayıtlarının dosya başından itibaren bayt konumlarını bulur."""
    offset = 0
    with TextIOWrapper(BytesIO(data), encoding="latin-1", newline="") as stream:
        def physical_lines():
            nonlocal offset
            for index, line in enumerate(stream):
                offset += len(line)
                # UTF-8 BOM ilk alanın tırnakla başlamasını gizleyebilir.
                yield line.removeprefix("\xef\xbb\xbf") if index == 0 else line

        record_ends = []
        for _ in csv.reader(physical_lines(), strict=True):
            record_ends.append(offset)

    return record_ends


def candidate_layers(data: bytes) -> list[list[int]] | None:
    """Her 16 KiB hedefi çevresinde en fazla dokuz aday sınır bulur."""
    size = len(data)
    if size <= BLOCK_SIZE:
        return None

    try:
        record_ends = csv_record_ends(data)
    except csv.Error:
        return None

    layers = [[0]]
    for target in range(BLOCK_SIZE, size, BLOCK_SIZE):
        first = bisect_left(record_ends, target - SEARCH_RADIUS)
        last = bisect_right(record_ends, min(size - 1, target + SEARCH_RADIUS))
        if first == last:
            layers.append([target])
            continue

        candidates = set()
        for sample in range(target - SEARCH_RADIUS, target + SEARCH_RADIUS + 1, SAMPLE_INTERVAL):
            index = bisect_left(record_ends, sample, first, last)
            nearby = record_ends[max(first, index - 1):min(last, index + 1)]
            candidates.add(min(nearby, key=lambda offset: abs(offset - sample)))

        layers.append(sorted(candidates))

    layers.append([size])
    return layers


def prepare_cost(data: bytes, layers: list[list[int]]):
    """Aday sınırlara kadar bayt sayılarını ve değer değişimlerini bir kez say."""
    frequencies = Counter()
    changes = 0
    totals = {}
    previous = 0
    for layer in layers:
        for end in layer:
            part = data[previous:end]
            frequencies.update(part)
            # Kesim noktasının iki yanındaki baytları da karşılaştır.
            segment = data[max(0, previous - 1):end]
            changes += sum(a != b for a, b in pairwise(segment))
            totals[end] = frequencies.copy(), changes
            previous = end

    def cost(start: int, end: int) -> int:
        before, left = totals[start]
        after, right = totals[end]
        # İki sınırın farkı yalnızca bu bloğun frekanslarını verir.
        size = min(end - start, huffman.encoded_size(after - before))
        # Her değişim en az bir RLE çifti gerektirir. 255 sınırı
        # ek çiftler gerektirebilir, bu yüzden yalnızca yarışıyorsa kodla.
        if 2 * (right - left) < size:
            size = min(size, len(rle.encode(data[start:end])))
        return BLOCK_HEADER.size + size

    return cost


def encode_archive(data: bytes, boundaries: list[int]) -> bytes:
    blocks = b"".join(
        encode_block(data[start:end], allow_raw=True)
        for start, end in pairwise(boundaries)
    )
    return BLOCKS_HEADER + blocks
