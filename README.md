<p align="center"><img src="icons/logo.svg" width="96" alt=""></p>

<h1 align="center">Başvuru İstatistik</h1>

<p align="center">LinkedIn’de yaptığın başvuruların kaçına gerçekten bakıldı? Bu Chrome eklentisi sayar.</p>

<p align="center"><a href="https://boracomet.github.io/linkedin-basvuru-takip/"><b>Kurulum sayfası ve tanıtım videosu</b></a></p>

[![Tarama panelini gösteren tanıtım videosundan bir kare](site/img/video.jpg)](https://boracomet.github.io/linkedin-basvuru-takip/)

> [!IMPORTANT]
> **Sayılar her şeyi göstermez.** Yalnızca LinkedIn’deki görüntülenmeleri ve CV indirmelerini kapsar. Firmalar 3. parti hizmetler kullanıyor, sana e-postayla dönüyor veya sana bildirim gitmeden CV’ni indiriyor olabilir. “Görüntülenmedi” yazması, başvuruna kimsenin bakmadığını kanıtlamaz.

## Ne yapar

- **Başvuruldu** listeni okur ve toplam başvuruyu, görüntülenenleri, CV’nin indirildiği başvuruları ve bakılmadan yeniden yayınlanan ilanları sayar.
- Sonuçları LinkedIn’in içinde **Sonuçlarım** ekranında açar: aylara göre dağılım, en çok bakan ve hiç bakmayan firmalar, aranabilir arşiv. HTML ve PDF olarak indirebilirsin.
- İş ilanlarında daha önce başvurduklarını yeşil, başka bir ilanına başvurduğun firmaları sarı etiketle işaretler.
- 1 Aralık – 10 Ocak arasında yılbaşı ağacını kurar. Mavi Noel Baba dahil.

## Kurulum

### Terminalle

Mac (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/boracomet/linkedin-basvuru-takip/main/kur/mac.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/boracomet/linkedin-basvuru-takip/main/kur/windows.ps1 | iex
```

Komut, dosyaları ev klasöründeki `Basvuru-Istatistik` klasörüne açar. Chrome mağaza dışındaki eklentiyi kendiliğinden kurdurmaz, bu yüzden aşağıdaki 2-4. adımları sen yaparsın.

### Elle

1. [ZIP dosyasını indir](https://github.com/boracomet/linkedin-basvuru-takip/archive/refs/heads/main.zip), aç ve klasörü silmeyeceğin bir yere taşı.
2. Chrome’da `chrome://extensions` adresini aç.
3. Sağ üstten **Geliştirici modu**nu aç.
4. **Paketlenmemiş öğe yükle**ye bas ve içinde `manifest.json` olan klasörü seç.

### Kurmadan, konsoldan

1. [Başvuruldu sayfanı](https://www.linkedin.com/jobs-tracker/?stage=applied) aç.
2. Geliştirici konsolunu aç (Mac: Cmd + Option + J, Windows: Ctrl + Shift + J).
3. [`kur/konsol.js`](kur/konsol.js) dosyasının içeriğini yapıştır ve sağdaki panelden **Başlat**’a bas.

Sonuç HTML dosyası olarak iner. Bu sürümde ilan etiketleri ve kayıtlı sonuçlar yoktur.

> [!WARNING]
> Konsola yapıştırılan kod, açık LinkedIn hesabına erişebilir. Yalnızca bu depodaki dosyayı kullan.

### Güncelleme

Terminal komutunu yeniden çalıştır veya yeni ZIP’i aynı klasörün üzerine aç. Sonra `chrome://extensions` sayfasında eklentinin yenile (↻) düğmesine bas ve LinkedIn sekmesini yenile. Klasörün yeri değişmezse kayıtlı sonuçların kalır.

## Kullanım

1. LinkedIn’e giriş yap, eklenti simgesinden **Tarama aracını aç**a bas.
2. Zaman aralığını seç, **Başlat**’a bas ve bitene kadar sekmeyi açık tut.
3. Sonuçlar kendiliğinden açılır. Sonradan bakmak için **Sonuçlarım** düğmesini kullan.

## Durumlar ne demek

| Durum | Anlamı |
| --- | --- |
| CV indirildi | LinkedIn, CV’nin indirildiğini yazmış. |
| Görüntülendi | LinkedIn, başvuruna bakıldığını yazmış. |
| Görüntülenmeden yeniden yayınlandı | İlan sen başvurduktan sonra yeniden yayınlanmış, başvurunda görüntülenme yok. |
| Görüntülenmedi | Yukarıdakilerin hiçbiri yok. |

## Nasıl çalışır

LinkedIn başvuru listesini tek parça vermez. Eklenti önce sayfanın kendi liste isteğini senin açık oturumunla yineleyip hızlı okumayı dener. Bu olmazsa listeyi ekrandan sayfa sayfa okur. Şifre istemez, işe alım uzmanının ekranını görmez.

Sorun olursa eklentiyi ve LinkedIn sekmesini yenile. Hızlı okuma çalışmıyorsa eklenti menüsündeki **Hızlı tarama raporunu kopyala** nedenini verir. Raporda başvurduğun birkaç ilanın ve firmanın adı yer alabilir, paylaşmadan önce göz at.

## Sorumluluk reddi

- Bu proje bağımsızdır. LinkedIn ile bağlantısı yoktur, LinkedIn tarafından onaylanmamıştır. LinkedIn adı ve markası sahibine aittir.
- LinkedIn’in kullanım koşulları otomatik araçları kısıtlar. Hesabının kısıtlanma riski sıfır değildir, eklentiyi kullanmak senin sorumluluğundadır. Listeyi arka arkaya taramaktan kaçın.
- LinkedIn sayfasını değiştirirse tarama eksik kalabilir veya durabilir. Sonuçların eksiksiz olduğu garanti edilmez.
- Sonuçlar bir firma veya işe alım uzmanı hakkında kesin kanıt değildir.
- Veriler tarayıcında kalır, geliştiriciye veya başka bir sunucuya gönderilmez.
- Videodaki ve görsellerdeki firmalar, sayılar ve sayfalar uydurmadır.

## Geliştirme

Derleme adımı yok, depo klasörü doğrudan eklentidir.

- Testler: `node --test tests/*.test.js`
- Eklenti dosyaları değişince konsol sürümünü yenile: `node kur/konsol-olustur.mjs`
- `main` dalına her gönderimde GitHub Actions testleri çalıştırır ve [site/](site/) klasöründeki sayfayı yayınlar.

Geliştiren: [Bora Ata Türkoğlu](https://boraturkoglu.com). Projenin çıkış noktası olan LinkedIn gönderisi: [Son 1 yılda başvurduğum iş ilanları](https://www.linkedin.com/feed/update/urn:li:activity:7507938457974104065/). Yazı tipi Inter Tight, [OFL-1.1](fonts/OFL.txt) lisanslıdır.
