from pathlib import Path
from algorithms.izkod.api import compress_all, decompress


def test_greedy_dp_difference():
    data = (Path(__file__).resolve().parents[1] / 'algorithms/kontrol_test_verileri/test_greedy_dp.csv').read_bytes()
    archives = compress_all(data)
    assert len(archives[4]) < len(archives[3])
    assert all(decompress(archive) == data for archive in archives)
