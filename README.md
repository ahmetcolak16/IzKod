# İzKod

İzKod, CSV dosyalarını **kayıpsız** sıkıştıran bir Python projesidir. Altı sıkıştırma düzeyi sunar; her düzey, altındaki düzeylerin sonuçlarını da dener ve en küçük arşivi seçer. Bu yüzden yüksek düzey hiçbir zaman daha büyük dosya üretmez. Geri açılan dosya, özgün CSV ile bayt bayt aynıdır.

Proje iki parçadan oluşur:

- **Sıkıştırma motoru** (`algorithms/`): RLE, Huffman, blok tabanlı sıkıştırma ve sütun sözlüğü.
- **Web arayüzü** (`app.py` + `web/`): CSV yükleyip sıkıştırma, arşivi geri açma ve düzeyleri karşılaştırma.

## Sıkıştırma düzeyleri

| Düzey | Ad | Yöntem |
|---|---|---|
| 1 | Çok Hafif | Tüm dosyada RLE; küçülmezse ham saklar |
| 2 | Hafif | RLE'ye ek olarak tüm dosyada Huffman kodlaması |
| 3 | Orta | Dosyayı 16 KB bloklara böler, her bloğa en iyi yöntemi seçer |
| 4 | Yüksek (Greedy) | Blok sınırlarını CSV satır sonlarında açgözlü seçimle belirler |
| 5 | Çok Yüksek (DP) | Blok sınırlarını dinamik programlamayla en küçük toplama göre seçer |
| 6 | Maksimum | Tekrar eden sütun değerlerini sözlükle kodlar |

Örnek sonuç (`test_verisi.csv`, 81.948 bayt): düzey 2 ile 43.423 bayt (−47%), düzey 6 ile 19.958 bayt (−75,65%).

### Blok seçimi nasıl hızlandı?

Greedy ve DP aynı kesim noktalarını değerlendirir. Eskiden her aday blok için hem RLE hem Huffman çıktısı üretiliyordu. Artık her kesim noktasına kadar baytların kaç kez görüldüğü saklanıyor. İki sayımın farkı aradaki bloğu verir.

- Huffman ağacında birleştirilen iki grubun toplamı kadar bit eklenir. Bu toplamı bayta yuvarlayıp frekans tablosunu ekleyince gerçek boyut bulunur.
- RLE her tekrar grubu için iki bayt kullanır. Bayt değişimlerinden bulunan alt sınır bile mevcut en iyi boyuta ulaşıyorsa RLE denenmez. Aksi halde gerçek RLE boyutu hesaplanır.
- Seçilen bloklar eski biçimde yazılır. Ara sayımlar işlem boyunca ek bellek kullanır.

### Süreleri okuma

Sıkıştırma süresi seçilen düzeyin tüm aday denemelerini kapsar. Geri açma süresi arşivi sunucuda çözme süresidir. Tarayıcının ölçtüğü toplam süre bu ikisini, veri aktarımını ve özgün CSV ile karşılaştırmayı içerir. Bu üç değeri birbirine eklemeyin. Karşılaştırma grafiği yalnızca seçili dosya için altı düzey ölçüldüğünde görünür.

## Arşiv biçimi

Sıkıştırılan dosyalar `.izkod` uzantılıdır ve **IZK2** biçimindedir: 25 baytlık başlık (imza, yöntem, özgün boyut, veri boyutu, CRC32) ve ardından sıkıştırılmış veri. CRC32 sayesinde bozuk arşivler reddedilir. Eski **IZK1** arşivleri de açılabilir. Ayrıntılar: [`algorithms/IZK2.md`](algorithms/IZK2.md).

## Gereksinimler

- Python 3.10 veya üstü
- `pip`

## Windows’ta ZIP ile başlatma

ZIP dosyasını ayrı bir klasöre çıkarın. Önceki sunucuyu Ctrl+C ile kapatın. Python 3.10 veya üstü kuruluysa `Baslat.cmd` dosyasına çift tıklayın. İlk çalıştırmada paketler için internet gerekir. Tarayıcıda http://127.0.0.1:5000 adresini açın. Eski sayfa açıksa Ctrl+F5 ile yenileyin.

## Kurulum

```bash
git clone https://github.com/ahmetcolak16/IzKod.git
cd IzKod

python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate  (MSYS2 Python: .venv\bin\activate)

pip install -r requirements.txt
```

Debian/Ubuntu'da `python3 -m venv` "ensurepip is not available" hatası verirse önce sanal ortam paketini kurun (sürüm numarasını kendi Python sürümünüze göre değiştirin):

```bash
sudo apt install python3.14-venv
```

## Çalıştırma

### Web arayüzü

Proje kökünde:

```bash
python app.py
```

Ardından tarayıcıda **http://127.0.0.1:5000** adresini açın. Sunucu varsayılan olarak debug modu **kapalı** çalışır. Geliştirme sırasında debug modunu (otomatik yeniden başlatma, ayrıntılı hata sayfası) açmak için:

```bash
FLASK_DEBUG=1 python app.py               # Linux / macOS
$env:FLASK_DEBUG = "1"; python app.py     # PowerShell
```

Arayüzde şunları yapabilirsiniz:

- CSV dosyasını sürükleyip bırakmak ya da seçmek (en fazla 25 MiB) veya hazır örnek verilerden birini yüklemek
- Altı düzeyden birini seçip sıkıştırmak ve `.izkod` arşivini indirmek. Arşiv, indirilmeden önce geri açılıp özgün dosyayla karşılaştırılır; eşleşmezse indirme engellenir.
- Bir arşivi geri açıp CSV'yi indirmek, isteğe bağlı olarak özgün dosyayla karşılaştırmak
- Yüklenen dosyayı altı düzeyin hepsinde ölçmek (en fazla 2 MiB) ve sonuçları grafik ile tabloda görmek; karşılaştırma iptal edilirse sunucu kalan düzeyleri hesaplamaz
- İşlem sürerken dosya değiştirilirse işlem durdurulur; eski dosyanın sonucu yeni dosyanınmış gibi ekrana gelmez

### Komut satırından karşılaştırma

Bir CSV dosyasında tüm düzeyleri ve referans yöntemleri ölçer:

```bash
python -m algorithms.compare_codecs algorithms/kontrol_test_verileri/test_verisi.csv
```

Bu betik düzeyleri iç (IZK1) gösterimle ölçer; bu yüzden gösterdiği boyutlar, web arayüzünün ve `api.compress`'in ürettiği IZK2 arşivlerinden 20 bayt küçüktür.

### Python'dan kullanım

```python
from algorithms.izkod import api

csv_bytes = open("veri.csv", "rb").read()
archive = api.compress(csv_bytes, 6)       # düzey 1–6
restored = api.decompress(archive)         # IZK1 ve IZK2 arşivlerini açar
assert restored == csv_bytes
```

## Testler

```bash
pytest
```

- `tests/test_roundtrip.py`: her test CSV'si her düzeyde bayt bayt aynı geri açılıyor mu
- `tests/test_bozulma.py`: bozuk arşivler (CRC32, boyut sınırları) yakalanıyor mu
- `tests/test_flask.py`, `tests/test_sunucu.py`: hatalı istekler, 25 MiB sınırı, süre başlıkları, debug modu
- `tests/test_compare.py`: karşılaştırma sonuçları, hata yönetimi ve iptal
- `tests/test_greedy_dp.py`: örnek dosyada DP'nin Greedy'den daha küçük arşiv ürettiği

Uç durum CSV'leri `tests/data/` klasöründedir ve `tests/make_test_data.py` ile yeniden üretilebilir.

## HTTP uç noktaları

| Yöntem | Yol | İstek | Yanıt |
|---|---|---|---|
| `POST` | `/compress` | `file` (CSV, en fazla 25 MiB), `level` (1–6) | `.izkod` arşivi; süre `X-Sikistirma-Ms` başlığında |
| `POST` | `/decompress` | `file` (IZK1 veya IZK2 arşivi) | Özgün CSV; süre `X-Acma-Ms` başlığında |
| `POST` | `/compare` | `file` (CSV, en fazla 2 MiB), isteğe bağlı `job` | Altı düzeyin boyut ve süreleri (JSON) |
| `POST` | `/compare/<job>/iptal` | — | Çalışan karşılaştırmayı durdurur; kalan düzeyler hesaplanmaz |
| `GET` | `/ornek-veri/<ad>` | — | `kontrol_test_verileri` içindeki örnek CSV |

İstekler `multipart/form-data` biçimindedir. Bütün hatalar `{"hata": "<mesaj>"}` biçiminde JSON olarak döner. Süreler sunucuda yalnızca algoritma çağrısı için ölçülür (ağ hariç).

## Proje yapısı

```
IzKod/
├── app.py                      Flask uygulaması
├── requirements.txt
├── pytest.ini
├── web/                        Arayüz (HTML, CSS, JavaScript; derleme adımı yok)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── algorithms/
│   ├── IZK2.md                 Arşiv biçimi
│   ├── compare_codecs.py       Komut satırı karşılaştırması
│   ├── codecs/                 RLE ve Huffman
│   ├── compression_levels/     level_1.py … level_6.py
│   ├── izkod/                  api.py, blok sıkıştırma, boyut sınırları
│   └── kontrol_test_verileri/  Örnek CSV'ler
└── tests/                      pytest testleri ve test verileri
```
