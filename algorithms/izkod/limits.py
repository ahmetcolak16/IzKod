"""Ortak açma boyutu sınırı (25 MiB)."""
MAX_OUTPUT = 25 * 1024 * 1024

def check_size(size: int, limit: int) -> None:
    if size > limit:
        raise ValueError("Açılan veri boyut sınırını aşıyor.")
