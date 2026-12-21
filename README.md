# İzKod

CSV dosyalarını altı düzeyde kayıpsız sıkıştıran web uygulaması (RLE, Huffman, Greedy/DP blok bölme, sütun sözlüğü).

## Kurulum

Python 3.10 veya üstü gerekir.

```
python -m venv .venv
.venv\Scripts\activate          # Windows (MSYS2 Python'da: .venv\bin\activate)
pip install -r requirements.txt
```

## Çalıştırma

```
python app.py
```

Tarayıcıda `http://127.0.0.1:5000` adresini açın. Sunucu varsayılan olarak debug modu **kapalı** çalışır.
Geliştirme sırasında debug modunu (otomatik yeniden başlatma, ayrıntılı hata sayfası) açmak için:

```
$env:FLASK_DEBUG = "1"; python app.py     # PowerShell
FLASK_DEBUG=1 python app.py               # Linux / macOS
```

## Sunucu uç noktaları

| Adres | Görev |
| --- | --- |
| `POST /compress` | `file` (CSV, en fazla 25 MB) + `level` (1–6) → `.izkod` arşivi. Süre: `X-Sikistirma-Ms` başlığı |
| `POST /decompress` | `file` (IZK1 veya IZK2 arşivi) → CSV. Süre: `X-Acma-Ms` başlığı |
| `POST /compare` | `file` (CSV, en fazla 2 MB) + isteğe bağlı `job` → altı düzeyin boyut ve süreleri (JSON) |
| `POST /compare/<job>/iptal` | Çalışan karşılaştırmayı durdurur; kalan düzeyler hesaplanmaz |

Bütün hatalar `{"hata": "<mesaj>"}` biçiminde JSON döner. Süreler sunucuda yalnızca algoritma çağrısı için ölçülür (ağ hariç).

## Testler

```
pytest
```

- `tests/test_roundtrip.py`: her test CSV'si her düzeyde bayt bayt aynı geri açılıyor mu
- `tests/test_bozulma.py`: bozuk arşivler (CRC32, boyut sınırları) yakalanıyor mu
- `tests/test_flask.py`, `tests/test_sunucu.py`: hatalı istekler, 25 MB sınırı, süre başlıkları, debug modu
- `tests/test_compare.py`: karşılaştırma sonuçları, hata yönetimi ve iptal
- `tests/test_greedy_dp.py`: örnek dosyada DP'nin Greedy'den daha küçük arşiv ürettiği
