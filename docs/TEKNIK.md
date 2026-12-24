# Teknik sözleşme

Bu dosya, kodun bugünkü hâlini anlatır. Bir karar değişirse önce burası değişir, sonra kod.
Kod, tanımlayıcılar ve README İngilizce; sayfa Türkçe ve İngilizce; plan dosyaları Türkçe.

Ölçülen sayılar ve hedefle karşılaştırması [OLCUMLER.md](OLCUMLER.md) dosyasındadır. İlk plandan bilerek ayrıldığım
yerler en sonda, T19'da.

---

## T1 Klasörler ve katman kuralı

```
src/base      rastgele sayı, yığın, WebAssembly yazıcısı
src/machine   makine: sade model (ref.js), hızlı model (fast.js), aygıtlar, çevirici
src/soz       Söz dili: okuma, türler, yorumlayıcı, ara biçim, iyileştirme, kod üretimi
src/avlu      işletim sistemi ve sekiz program (*.soz)
src/record    kayıt ve geri sarma
src/why       Neden motoru
src/tel       Tel dili: okuma, sade ve hızlı benzetici
src/chip      işlemci (cpu.tel), çevresindeki kart, bitmiş çip (zerre.chip)
src/cells     üretim kuralları, hücre çizimleri, kural denetimi, geri okuma
src/spice     voltaj benzeticisi ve gecikme ölçümü (timing.json)
src/synth     AND çizgesi, hücreye çevirme, SAT, ispat denetçisi, kapı benzeticisi
src/layout    yerleştirme, saat ağacı, kablolama, zamanlama, sıkıştırma
src/descent   bir anın bütün katlarda hesaplanması
src/fault     kesik teller
src/view      WebGL 2 çizici, renkler
src/page      sayfa: arayüz, yazılar, ses, gezdirme
tools  test  dist  docs  experiments
```

- Kimin kimi kullanabileceği `tools/check-layers.mjs` içindeki `MAY` tablosudur. Sınamalar bu denetimi de çalıştırır.
- npm paketi yok. Node 22 ya da üstü (ölçümler 26.12.1 ile).
- `Math.random`, `Date`, `crypto` yalnızca `page` ve `tools` içinde. Süre ölçen dört dosya ayrıca sayılmıştır.

## T2 Zaman ve belirlilik

- Tek zaman birimi **tick**. Her komut 1 tick, tuzağa giriş 1 tick, beklerken de tick sayılır.
- 1 saniye = 15.000.000 tick. Monitör ekranı 250.000 tick'te bir okur.
- Girdi, damgalandığı tick'in komutundan önce makineye girer. Makinede başka değişim kaynağı yoktur.
- Sayfa yetişemezse makine yavaşlar, kayıt bozulmaz.

## T3 Makine

- RV32IM + Zicsr. M ve U kipleri. Sıkıştırılmış, atomik ve kayan nokta komutu yok.
- Bellek koruması: iki sınır yazmacı (4 KB'lık sayfa numarası). U kipi yalnızca bu aralığa dokunabilir; aygıtlara
  hiç dokunamaz. Hizasız erişim tuzak üretir.

| Adres | Ne |
|---|---|
| `0x10000000` | Yazı çıkışı ve durdurma |
| `0x10001000` | Saat: `mtime`, `mtimecmp` |
| `0x10002000` | Girdi kuyruğu |
| `0x10003000` | Ekran adresi, açılış saati |
| `0x10004000` | Disk: sektör no ve 512 baytlık pencere, 4 MB |
| `0x10005000` | Ses: 4 kanal; frekans, biçim, şiddet |
| `0x80000000` | Ana bellek, 8 MB |

- Ekran 480 × 270, nokta başına 1 bayt. 256 renk sabittir (`src/view/palette.js`).
- Açılış belleği yok; ana bellek çekirdek görüntüsüyle dolu başlar.
- `mip`, `mie`, `mstatus` içinde yalnızca kullanılan bitler vardır.

## T4 Kayıt ve geri sarma

- Yarım saniyede bir görüntü. Değişen 256 baytlık bloklar bir öncekine göre saklanır.
- Bir ana dönmek: en yakın görüntü + en çok 7,5M tick yeniden yürütme.
- `lastWrite(yer, an)`: bloğun değişmediği parçalar atlanır, değiştiği parça yazma günlüğüyle yürütülür.
- Geçmişten devam edilince o andan sonrası silinir ve yeni geçmiş yazılır.

## T5 Söz

```
struct Apple { x: i32, y: i32 }

fn place(g: *Game) {
  //? tr: Elma {x}, {y} karesine kondu
  //? en: The apple landed on square {x}, {y}
  let x = rand(g.w)
  let y = rand(g.h)
  g.apple = Apple{ x: x, y: y }
}
```

- Türler: `i8 i16 i32 u8 u16 u32 bool`, `*T`, `[N]T`, `[]T`, `struct`, `enum`. Örtük dönüşüm yok.
- Deyimler: `let var if while for match break continue return`. `if` bir değer değildir.
- Taşma sarar. Sıfıra bölme ve dizi dışına çıkma programı satır bilgisiyle durdurur.
- Yol: okuma → türler → üç adresli ara biçim → iyileştirme → doğrusal taramayla yazmaç dağıtımı → RV32.
- İz bilgisi: her komut için dosya, satır ve gömme zinciri; değişkenlerin yeri; `//?` notları.
- Bir komutun kendi notu yoksa, üstündeki açık blokların son notu kullanılır.
- Sınama ikizi: `interp.js`, türleri denetlenmiş ağacı doğrudan yürütür.
- İçerideki yazı ISO 8859-9: harf başına bir bayt, tam Türkçe.

## T6 Avlu

- Çekirdek M kipinde, programlar U kipinde. Zaman paylaşımı saat kesmesiyle.
- Program yuvaları: `0x80100000 + yuva * 0x80000`. Yığın yuvanın başındadır; taşarsa korumaya çarpar.
- Pencerenin noktaları programın kendi belleğindedir. Program değişen dikdörtgeni bildirir, çekirdek onu kopyalar.
- Dosya sistemi: 1 KB blok, yazmadan önce kopyalama. Tek bir sektör yazması yeni dosyayı geçerli yapar; elektrik
  hangi anda giderse gitsin dosya ya eskisi ya yenisidir.
- Yılan, ilk ok tuşuna kadar kendi kendine oynar.

## T7 Neden motoru

1. Noktanın baytına son yazan komut bulunur.
2. Geriye yürünür. Bağ türleri: veri, adres, karar (hangi dal bu komutu çalıştırdı), çağrı.
3. Her bağın bir ağırlığı vardır; en güçlü bağ önce izlenir. Değiştirmeden kopyalama ağırlık yitirmez.
4. Uçlar: girdi, sabit, açılış, saat, rastgelelik. En çok 5.000 düğüm ya da 1,5 saniye; süre dolarsa sayfa bunu yazar.
5. Yol, notlardan en çok altı kartta anlatılır.
6. Uçta girdi varsa aynı geçmiş o girdi olmadan yeniden yürütülür ve noktanın değişip değişmediğine bakılır.

Yürütülen her adım gerçekten olmuştur. "En güçlü bağ" ise bir seçimdir; tek olası anlatım değildir.

## T8 Tel ve işlemci

- Tek saat, tek sıfırlama. Genişlikler tutmalı, her tel her yolda sürülmeli, döngü yok.
- Benzeticiler: `slow.js` sade, `fast.js` bir vuruşu tek WebAssembly işlevi yapar.
- İşlemci sıralı: FETCH (2 vuruş), EXEC, gerekirse MEM (2) ya da çarpma/bölme (komut en çok 38 vuruş).
- Kart (`board.js`) belleği ve aygıtları bacaklara bağlar; bellek bir vuruş sonra yanıtlar.
- Makine durumu komut sınırında işlemciye yüklenip geri okunabilir. İniş ve Boz buna dayanır.
- Yazmaç dosyası sabit dizilmiş `RBIT` hücreleridir. `x0` için bellek yoktur; oraya yazılan kaybolur.

## T9 Hücrelere çevirme ve ispat

- Devre bitlere ayrılır, AND çizgesine çevrilir, kesitlerle hücrelere kaplanır. Flip-floplar bire bir korunur.
- **İspat:** 765 çıkışın (bacaklar ve bir sonraki durumun bitleri) hepsi için hücre devresi ile kaynağın en sade
  okunuşu aynı çizgeye konur. Rastgele durumlar eşit olabilecek telleri önerir, SAT çözücü girişten çıkışa kanıtlar.
- **Denetçi** (`check.js`) çözücüyle kod paylaşmaz; her adımı zorunlu değerlerle yeniden türetir.
- `rules.js`: her programda geçerli yedi kural ve bacaklar hakkında iki söz, tümevarımla ispatlı.

## T10 Hücreler ve üretim kuralları

Uydurma ama gerçekçi, 0,18 µm sınıfı bir süreç. Bir fabrikanın süreci değildir. Kurallar `src/cells/tech.js` içinde.

- Besleme 1,8 V. Izgara adımı 0,6 µm, hücre yüksekliği 9 iz. Beş metal katı; M2–M5 işaret taşır.
- 26 hücre: evirici ve sürücüler, NAND/NOR/AOI/OAI, XOR/XNOR, seçici, flip-flop, yazmaç biti.
- Her hücre çizimden geri okunur ve istenen transistörlerle karşılaştırılır.

## T11 Voltaj

- EKV türü model: zayıf ve güçlü evirme arasında sürekli. Newton yöntemi, uyarlanır adım.
- Hücre gecikmeleri bu benzeticiyle ölçülüp `timing.json` dosyasına yazılır: gecikme = d + r · yük + s · giriş eğimi.
- İnişte seçilen kapı gerçek kablo yüküyle çözülür. Sonuç hem kapının değeriyle hem çizelgeyle kıyaslanır.

## T12 Yerleştirme, kablolama, denetim

- Yerleştirme: yay kuvvetleri + yayma, satırlara oturtma, komşu değiş tokuşu.
- Güçlendirme: büyük hücre, tampon, saat ağacı.
- Kablolama: dört katta uzlaşmalı yol arama; paylaşılan yer her turda pahalılaşır.
- Denetim: bütün dikdörtgenlerde kural denetimi, çizimden devreyi geri okuma, zamanlama, eşitlik ispatı.
- Çip dosyası sayı sütunlarından oluşur ve tarayıcının kendi `deflate`'iyle açılır.

## T13 İniş

1. `(nokta, an)` → o baytı yazan komut.
2. Makine o ana getirilir; durum hem Tel modeline hem hücrelere yüklenir.
3. Komutun her vuruşunda flip-floplar, bacaklar ve makine karşılaştırılır.
4. İlgili tel ve vuruş seçilir. O vuruş, gecikmeleriyle olay olay yürütülür ve en son varan yol bulunur.
5. Yoldan bir kapı seçilir, voltajları çözülür.
6. Bir karşılaştırma tutmazsa kat bunu gizlemez, yazar.

## T14 Boz

- Bozukluk: bir tel 0'a ya da 1'e takılı. `#boz=<tel>.<değer>`; virgülle birden çok olabilir.
- Hasarın ulaşabildiği hücreler tek tek, geri kalanı işlemcinin kaynağından hesaplanır. Kaynağın hücrelere eşit olduğu
  ispatlı olduğu için sonuç bütün hücreleri hesaplamakla aynıdır.
- **Beklemeyi atlama:** işlemci beklerken saatin değişen bitleri "herhangi bir değer" sayılır ve hasarın ulaştığı her
  tel için olası (sağlam, bozuk) çiftleri çıkarılır. Durumun değişmediği kesinse saat, zile kadar ileri alınır.
- `rested`: işlemcinin son boş kaldığı an. "Hiç dinlenmeden çalışıyor" yazısı buna, "ağır çekim" yazısı hıza bakar.
- "Rastgele kes", çeyrek saniyelik gizli bir denemeyle iz bırakmayan ve kilitlenen kesikleri atlar, sayısını yazar.

## T15 Görüntüleyici

- WebGL 2, örneklenmiş dikdörtgenler. Dikdörtgenler bir kez yüklenir; tellerin değeri 1024 × 64'lük bir dokudadır.
- Gölgelendirici, bir ekran noktasından küçük şekilleri soldurur.
- 1 sarı, 0 mavi; değişmekte olan parlar.

## T16 Sayfa

- `tools/build.mjs` bütün modülleri ve kaynakları tek dosyada toplar. Aynı kaynaktan her zaman aynı bayt çıkar.
- Yazı tipi, bilgisayarın kendi 5 × 7 harflerinden üretilir (`tools/webfont.mjs`).
- İçerik kuralı (CSP) bütün bağlantıları yasaklar.
- Avlu her açılışta sayfanın içinde derlenir.

## T17 Sınama

- `node tools/test.mjs`: bütün sınamalar, altı işçi yan yana. `deep`: büyük rastgele sayılar.
- `node tools/measure.mjs <bölüm>`: belgelerdeki sayıları ölçer.
- Rastgele sınamaların tohumu sabittir; hata her zaman yeniden üretilebilir.

## T18 Bilinen eksikler

- Resmî RISC-V sınama takımı kullanılmadı.
- Gerçek telefonda ve Chromium dışındaki tarayıcılarda denenmedi.
- Disk, sayfa kapanınca saklanmaz; her açılış yeni bir bilgisayardır.
- Ekran tek tamponludur; hızlı değişen pencerede yırtılma görülebilir.

## T19 İlk plandan ayrılan kararlar

| Plan | Şimdi | Neden |
|---|---|---|
| Önce küçük bir toplayıcıyla ince kule | Doğrudan gerçek katlar | Kapılarda durulmadı, ara örnek gerekmedi |
| 4 koruma girdisi, ortak pencere belleği | Tek aralık, pencere programın içinde | Daha az kapı, daha sade çekirdek |
| Çift tampon, yazılabilir renk tablosu | Tek tampon, sabit renkler | Neden zinciri kısaldı |
| Ekran denetleyicisi ve girdi kuyruğu da kapılardan | Yalnızca işlemci, koruma, saat ve kesme | Çip 15.749 hücrede kaldı |
| Birim başına bozuk işlev | Hasarın ulaştığı bütün hücreler | Bütün teller için aynı yol |
| DRAT dosyası | Adımlar bellekte denetlenir | Aynı güvence, daha az kod |
| En çok 4 dal | Tek dal | Arayüz sade kaldı |
| Verilog çıktısı | Yok | Hiçbir kat kullanmadı |
| Disk IndexedDB'de | Saklanmıyor | Sayfa ziyaretçide iz bırakmıyor |
