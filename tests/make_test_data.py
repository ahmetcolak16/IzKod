"""tests/data/ klasörüne test CSV'lerini üretir.

Çalıştırmak için (deponun ana klasöründe):  python tests/make_test_data.py
Her çalıştırmada aynı dosyalar üretilir (rastgelelik sabit tohumla başlar).
"""

import random
from pathlib import Path

KLASOR = Path(__file__).parent / "data"
SEHIRLER = ["Ankara", "İzmir", "İstanbul", "Karabük", "Safranbolu", "Çanakkale", "Şanlıurfa"]


def satirlar(adet: int, rastgele: random.Random) -> list[str]:
    sonuc = ["id,ad,şehir,durum,puan"]
    for i in range(1, adet + 1):
        sonuc.append(
            f"{i},Kişi{i},{rastgele.choice(SEHIRLER)},"
            f"{'aktif' if i % 3 else 'pasif'},{rastgele.randint(0, 100)}"
        )
    return sonuc


def main():
    KLASOR.mkdir(exist_ok=True)
    r = random.Random(42)
    dosyalar: dict[str, bytes] = {
        # Basit / sınır durumlar
        "01_tek_satir.csv": b"a,b,c",
        "02_sadece_baslik.csv": "id,ad,şehir\n".encode(),
        "03_tek_karakter.csv": b"x",
        # CSV yazım kuralları
        "04_tirnak_icinde_virgul.csv": 'ad,adres\nAli,"Kızılay, Ankara"\nAyşe,"Alsancak, İzmir"\n'.encode(),
        "05_tirnak_icinde_satir_sonu.csv": 'ad,not\nAli,"birinci satır\nikinci satır"\nAyşe,kısa\n'.encode(),
        "06_kacisli_tirnak.csv": 'ad,soz\nAli,"O ""merhaba"" dedi"\n'.encode(),
        "07_bos_alanlar.csv": b"a,b,c\n,,\n1,,3\n,2,\n",
        "08_farkli_sutun_sayisi.csv": b"a,b,c\n1,2\n1,2,3,4\n",
        # Karakter kodlaması ve satır sonları
        "09_turkce_karakter.csv": "şehir,ilçe\nİzmir,Karşıyaka\nŞanlıurfa,Eyyübiye\nÇanakkale,Gökçeada\n".encode(),
        "10_utf8_bom.csv": "﻿ad,şehir\nAli,Ankara\n".encode("utf-8"),
        "11_windows_satir_sonu.csv": "\r\n".join(satirlar(50, r)).encode() + b"\r\n",
        "12_linux_satir_sonu.csv": "\n".join(satirlar(50, r)).encode() + b"\n",
        "13_sonda_satir_sonu_yok.csv": "\n".join(satirlar(50, r)).encode(),
        "14_windows_1254.csv": "şehir,ilçe\nİzmir,Karşıyaka\n".encode("cp1254"),
        # Sıkıştırma davranışı
        "15_cok_tekrarli.csv": ("şehir\n" + "Ankara\n" * 3000).encode(),
        "16_tekrarsiz.csv": "\n".join(
            ",".join(f"{r.getrandbits(64):016x}" for _ in range(4)) for _ in range(300)
        ).encode(),
        "17_uzun_ayni_karakter.csv": b"a\n" + b"A" * 2000 + b"\n",
        # Bloklara bölünecek büyüklükte dosyalar (> 16 KiB)
        "18_orta_boy.csv": "\n".join(satirlar(1500, r)).encode() + b"\n",
        "19_buyuk.csv": "\r\n".join(satirlar(4000, r)).encode() + b"\r\n",
    }
    for ad, icerik in dosyalar.items():
        (KLASOR / ad).write_bytes(icerik)
        print(f"{ad:35} {len(icerik):>8} bayt")


if __name__ == "__main__":
    main()
