## QR Yoklama (Bitirme Projesi)

Bu proje **Node.js + MySQL** ile çalışan QR tabanlı yoklama sistemidir. Öğretmen panelinden QR oluşturulur; öğrenci QR’ı okutup giriş yapar, konum + kamera doğrulaması ile yoklamaya katılır.

### Gereksinimler
- **XAMPP** (sadece **MySQL** yeterli)
- **Node.js** (kurulu olmalı)
- (Opsiyonel) **cloudflared** (dış cihazlardan erişim için)

### İlk kurulum
1. XAMPP’ten **MySQL**’i başlat.
2. Veritabanını kur:
   - `scripts/qr_yoklama.sql` dosyasını phpMyAdmin’den içeri aktar (import) veya çalıştır.
2. Proje klasöründe bağımlılıkları kur:

```bash
npm install
```

3. Ortam değişkenleri:
- `.env.example` dosyasını kopyalayıp aynı klasöre `.env` olarak kaydet.
- İçini doldur.

### Çalıştırma (önerilen)
1. XAMPP → **MySQL ON**
2. `QR_BASLAT.bat` çalıştır.
   - Cloudflare URL otomatik bulunur.
   - Node sunucu `BASE_URL` ile başlar.

Alternatif olarak sadece lokal çalıştırmak için:

```bash
npm run dev
```

### Giriş adresleri
- **Öğretmen**: `http://localhost:3000/admin-giris`
- **Öğrenci**: öğretmen panelinde oluşan QR’ı okutup bağlanır.

### Önemli ayarlar
- **QR süresi**: `QR_TTL_SECONDS` (varsayılan 60 sn)
- **Session secret**: `SESSION_SECRET` (mutlaka değiştirin)
- **Mail** (opsiyonel): `MAIL_ADRES`, `MAIL_SIFRE`
  - Gmail için “App Password” kullanın.

### Notlar
- Veritabanı şema kontrolleri uygulama açılışında yapılır (foto/IP kolonları).
- Beklenmeyen hatalarda sunucunun tamamen çökmesini azaltmak için global hata yakalama eklenmiştir.

