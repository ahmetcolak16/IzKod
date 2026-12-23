from random import Random

import pytest

from algorithms.izkod.adaptive_blocks import prepare_cost
from algorithms.izkod.fixed_blocks import encode_block


@pytest.mark.parametrize("data", [
    b"A" * 1024,
    b"A" * 255 + b"B" * 256 + b"A" * 513,
    bytes(range(256)) * 4,
    Random(317).randbytes(1024),
    b"abaaaabb" * 128,
])
def test_predicted_size_matches_actual_block(data):
    points = [0, 1, 2, 254, 255, 256, 257, 510, 511, 512, 1024]
    cost = prepare_cost(data, [[0], points[1:-1], [len(data)]])
    for start in points:
        for end in points:
            if start < end:
                actual = encode_block(data[start:end], allow_raw=True)
                assert cost(start, end) == len(actual)
