# Ölçümler

Planda her aşama için bir bitiş koşulu vardı. Bu tablo her koşulun sonucunu yazar. "Tutmadı" ve "yapılmadı" satırları
da burada, çünkü asıl işe yarayan onlar.

Ölçümler 24 Aralık 2026'da, Ryzen 5 5600G üzerinde, Node 26.12.1 ve masaüstü uygulamasının içindeki Chromium ile yapıldı.
Bir kısmı yan yana koşturuldu; tek başına biraz daha hızlı olurlar.

## Sonuçlar

| Koşul | Sonuç | Nasıl ölçülür |
|---|---|---|
| **Zemin.** İki üretim birebir aynı | Tuttu | `test/build.test.mjs` |
| Yanlış katman bağlantısı yakalanır | Tuttu | `test/build.test.mjs` |
| Sınamalar 10 saniyenin altında | **Tutmadı:** 45 saniye | `tools/test.mjs` |
| **İnce kule** (küçük toplayıcı) | **Yapılmadı:** doğrudan gerçek katlar kuruldu | |
| **Makine.** 10.000 rastgele program, iki model aynı | Tuttu | `tools/test.mjs deep machine` |
| Saniyede en az 60 milyon komut | Tuttu: Dehliz oynarken 179 milyon | `tools/measure.mjs speed` |
| **Söz.** 100.000 rastgele program | Tuttu: fark yok | `SHARD=0…4`, `tools/test.mjs deep soz` |
| İyileştirme 2 kat hızlandırır | **Tutmadı:** rastgele programlarda 1,45 kat, Yılan'da 1,37 kat | `tools/measure.mjs compiler` |
| 10.000 satır bir saniyede derlenir | Tuttu: 10.807 satır, 0,38 saniye | `tools/measure.mjs compiler` |
| Her komutun bir kaynak satırı var | Tuttu: 22.990 komutun hepsi | |
| **Avlu.** Sekiz program aynı anda açık | Tuttu | `test/avlu.test.mjs` |
| Kare başına 250.000 komut bütçesi | Tuttu: Yılan 3 bin, Dehliz 227 bin | `tools/measure.mjs speed` |
| Ekranı baştan çizmek 100.000 komut | **Tutmadı:** 341.000. Yalnız değişen yer çizildiği için seyrek olur | |
| Bir saatlik rastgele kullanım | Tuttu: 23.694 olay, çökme yok | `tools/measure.mjs use 1` … `4` |
| Yazarken elektrik kesilirse disk sağlam | Tuttu: örnekteki her disk yazmasından sonra denendi | `test/avlu.test.mjs` |
| **Neden.** On dakika 200 MB'tan az | Tuttu: 21 MB | `tools/measure.mjs history` |
| Geçmişe yarım saniyede dönüş | Tuttu: ortada 3 ms, en kötü 47 ms | `tools/measure.mjs history` |
| 1.000 noktanın hepsinde neden var | Tuttu | `tools/measure.mjs dots 1` … `8` |
| Yüzde 95'i bir saniyede | Tuttu: yüzde 96,1. Dehliz'de tek başına yüzde 73 | aynı |
| Tuşa varan zincir karşı deneyle doğrulanır | Tuttu: 84'te 84 | aynı |
| En çok altı kart | Tuttu | aynı |
| **Tel.** 20.000 rastgele devre | Tuttu: iki benzetici, bitlere ayrılmış hâl ve düz aritmetik aynı | `SHARD=0…4`, `tools/test.mjs deep tel` |
| Saniyede 500.000 vuruş | Tuttu: 4,2 milyon | `tools/measure.mjs speed` |
| **İşlemci.** 10 milyon rastgele komut | Tuttu: 15.000 program, 12 milyon komut | `tools/test.mjs deep chip` |
| Avlu işlemcide açılır, ekran aynı | Tuttu | `test/chip-avlu.test.mjs` |
| 1.000 rastgele an yüklenir, 100 komut doğru | Tuttu | `tools/measure.mjs moments` |
| Komut başına en çok 5 vuruş | Tuttu: 4,5–4,7 | `test/chip.test.mjs` |
| **Kapılar.** İspat eksiksiz, 10 dakikanın altında | Tuttu: 765 çıkış, 3 saniye | `tools/chip.mjs check` |
| Mantık 15.000 hücreyi geçmez | Tuttu: 14.725; yazmaçlarla 15.749. İlk tahmin 8.000'di | |
| Konan hatalar yakalanır | Tuttu | `test/synth.test.mjs` |
| **Hücreler.** Kural hatası yok, devre geri okunur | Tuttu: 26 hücre | `test/cells.test.mjs` |
| **Çip.** Kısa devre, kopuk tel, kural hatası yok | Tuttu: 1,68 milyon dikdörtgen, 0 hata | `tools/chip.mjs check` |
| Geri okunan devre aynı devre | Tuttu: 121.496 transistör | `tools/chip.mjs check` |
| En az 67 MHz | Tuttu: 74 MHz | `tools/chip.mjs check` |
| Üretim 15 dakikanın altında | Tuttu: yaklaşık 80 saniye. Saklanan çiple birebir aynı dosya çıkar | `tools/chip.mjs` |
| Çip dosyası 2 MB'ın altında | Tuttu: 0,6 MB | |
| **Asansör.** 1.000 rastgele iniş, bütün karşılaştırmalar tutar | Tuttu: iniş başına 44 ms | `tools/test.mjs deep descent` |
| Bütün çip ekrandayken 60 kare | Tuttu: 170 kare | tarayıcıda |
| **Boz.** 500 rastgele kesikte iki yol aynı | Tuttu | `tools/test.mjs deep fault` |
| Beklemeyi atlamak sonucu değiştirmez | Tuttu: 247 kesik | `SEED=11 CUTS=60`, `test/fault.test.mjs` |
| En az on hazır örnek | Tuttu: 12 | `test/fault.test.mjs` |
| **Sayfa.** Üç saniyede kullanılabilir | Tuttu: derleme yaklaşık 0,5 saniye | tarayıcıda |
| 5 MB'ın altında, dış istek yok | Tuttu: 1,4 MB, 0 istek | `test/build.test.mjs` |
| **Yayın** | GitHub'da, MIT lisansıyla | |
| **Halka, Gerçek çip** | İlk sürümün parçası değildi | |

## Büyüklük

Plan 75.000 satır tahmin ediyordu. Çıkan iş çok daha küçük: yaklaşık 9.200 satır ve 750 KB kaynak. Satırlar uzun olduğu
için satır sayısı tek başına iyi bir ölçü değil; alışılmış satır boyuyla yaklaşık 20.000 satır eder.

## Rastgele kesikler

`tools/faults.mjs 240 9`: 240 rastgele telden 105'i bir saniyelik oyunda iz bırakmadı, 98'inde bilgisayar hiç
dinlenmeden çalıştı ve geride kaldı, 23'ünde ekran bozuldu, 13'ünde bir program kapandı, 1'inde işlemci durdu.

## Bu denetimde bulunup düzeltilenler

- Bozuk çip, donanımda olmayan sıfır yazmacına yazılan değeri hatırlıyordu.
- Sayfa, yavaş hesaplanan kesikleri "kilitlendi" diye gösteriyordu.
- Kesik bilgisayara kesirli bir hedef an verildiği için hızın onda birinde kalıyordu.
- İki ekran farklı anlarda karşılaştırılıyordu; zararsız bir kesik bile "444 nokta farklı" diyordu.
- Çip üretiminin varsayılan ayarı, saklanan çipi vermiyordu.
