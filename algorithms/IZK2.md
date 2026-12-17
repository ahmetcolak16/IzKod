# IZK2 arşiv biçimi

`algorithms.izkod.api.compress(data, level)` IZK2 üretir; `decompress(archive)` IZK1 ve IZK2 okur. İç codec gösterimleri IZK1 olarak kalır.

Başlık: `>4sBQQI` (25 bayt, big-endian). İmza IZK2, yöntem (0–4), orijinal boyut, payload boyutu, orijinal baytların CRC32 değeri. Ardından payload gelir. CRC32 kazara bozulmayı tespit eder, kriptografik doğrulama değildir. IZK1 arşivlerinde CRC32 yoktur.

Girdi ve geri açılan çıktı sınırı 25 MiB. Sözlük ara gösterimi için ayrı sınırlı bütçe kullanılır.

`compress_all(data)` alt düzeyleri tekrar kullanarak altı arşivi döndürür. Bağımsız düzey süreleri ölçülürken `compress` ayrı ayrı çağrılmalıdır. Flask karşılaştırma uç noktası bu değişiklikte değiştirilmedi.

`test_greedy_dp.csv`: sentetik, seed 0; 56.424 bayt. IZK2 düzey 4: 29.535, düzey 5: 29.031 bayt.
