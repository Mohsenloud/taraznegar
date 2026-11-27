# ترازنگار — راهنمای پوش در گیت‌هاب و نصب روی VPS (در کنار سایر پروژه‌ها)

این پروژه به‌گونه‌ای پیکربندی شده که روی سروری که هم‌اکنون برنامه‌های دیگر در مسیرهای `/var/www/karkardyar` و `/var/www/app` با Docker در حال اجرا هستند، **بدون هیچ تداخل پورت، شبکه، دیتابیس یا نام کانتینر** در مسیر مستقل `/var/www/taraznegar` نصب و اجرا شود.

### مشخصات ایزوله‌سازی داکر
- **مسیر پروژه**: `/var/www/taraznegar`
- **نام پروژه Docker Compose**: `taraznegar`
- **کانتینرها**: `taraznegar-app` و `taraznegar-db`
- **دیتابیس**: **PostgreSQL 16** (کانتینر اختصاصی `taraznegar-db`، ساخت خودکار جداول و ایندکس‌ها در اولین اجرا)
- **شبکه داخلی مستقل**: `taraznegar_net` (پورت `5432` دیتابیس روی هاست باز نمی‌شود تا با دیتابیس‌های دیگر تداخل نکند)
- **والیوم مستقل دیتابیس**: `taraznegar_pgdata`
- **پورت داخلی هاست (فقط Localhost)**: `127.0.0.1:3095` (قابل تغییر از فایل `.env`؛ اسکریپت نصب در صورت پر بودن پورت، به‌طور خودکار اولین پورت آزاد بعدی را انتخاب می‌کند)

---

## گام ۱: پوش کردن پروژه روی گیت‌هاب (GitHub)

فایل `.gitignore` طوری تنظیم شده که فایل‌های حساس (`.env`، `firebase-applet-config.json`، بکاپ‌ها و `node_modules`) هرگز به گیت‌هاب ارسال نشوند.

در پوشه پروژه روی سیستم خود (یا پس از دانلود سورس) دستورات زیر را اجرا کنید:

```bash
git init
git branch -M main
git add .
git status   # مطمئن شوید فایل .env در لیست نیست
git commit -m "Initial production release of Taraznegar"
git remote add origin https://github.com/YOUR_USERNAME/taraznegar.git
git push -u origin main
```

---

## گام ۲: کلون و نصب روی VPS (در کنار karkardyar و app)

به سرور متصل شوید و قبل از شروع، پورت‌های در حال استفاده را بررسی کنید (تا از آزاد بودن پورت `3095` مطمئن شوید):

```bash
ss -tlnp | grep -E ':(3000|3080|3095|5432|80|443)'
```

سپس پروژه را در مسیر جدید `/var/www/taraznegar` کلون کنید:

```bash
cd /var/www
git clone https://github.com/YOUR_USERNAME/taraznegar.git taraznegar
cd /var/www/taraznegar
```

### ساخت فایل `.env` و اجرای اسکریپت نصب ایمن

بار اول اسکریپت زیر را اجرا کنید تا فایل `.env` همراه با رمز دیتابیس و کلید نشست تصادفی (`SESSION_SECRET`) ساخته شود:

```bash
bash deploy/setup-vps.sh
```

سپس فایل `.env` را باز کنید و حداقل این مقادیر را تنظیم نمایید:

```bash
nano /var/www/taraznegar/.env
```

- `INIT_ADMIN_USERNAME`: نام کاربری مدیر اولیه (مثلاً `admin`)
- `INIT_ADMIN_PASSWORD`: رمز عبور قوی مدیر اولیه (حداقل ۶ کاراکتر)
- `APP_URL`: دامنه یا ساب‌دامین شما (مثلاً `https://taraz.example.com`)
- `APP_PORT`: پیش‌فرض `3095` (در صورت پر بودن، اسکریپت نصب خودکار پورت آزاد بعدی را انتخاب می‌کند)

حالا دوباره اسکریپت را اجرا کنید تا کانتینرهای ترازنگار (اپلیکیشن + دیتابیس PostgreSQL 16) ساخته و اجرا شوند:

```bash
bash deploy/setup-vps.sh
```

پس از پایان، خروجی `SUCCESS: Taraznegar is up and healthy on http://127.0.0.1:3095` را مشاهده خواهید کرد.
برای بررسی لاگ‌ها:

```bash
docker compose logs -f app
```

---

## گام ۳: اتصال دامنه با Nginx و گواهی SSL رایگان

تنظیمات Nginx آماده در مسیر `deploy/nginx-taraznegar.conf` قرار دارد و هیچ تغییری در کانفیگ سایت‌های قبلی ایجاد نمی‌کند:

```bash
sudo cp /var/www/taraznegar/deploy/nginx-taraznegar.conf /etc/nginx/sites-available/taraznegar
sudo nano /etc/nginx/sites-available/taraznegar
```

در فایل بازشده، عبارت `taraz.example.com` را با دامنه/ساب‌دامین خود جایگزین کنید (و اگر `APP_PORT` را تغییر داده‌اید، عدد `3095` را نیز مطابق آن تغییر دهید). سپس فعال‌سازی کنید:

```bash
sudo ln -s /etc/nginx/sites-available/taraznegar /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

برای فعال‌سازی HTTPS با Certbot:

```bash
sudo certbot --nginx -d taraz.example.com
```

---

## گام ۴: به‌روزرسانی‌های بعدی (Deploy Update)

هر زمان تغییرات جدیدی به گیت‌هاب پوش کردید، روی VPS فقط این دستورات را اجرا کنید:

```bash
cd /var/www/taraznegar
git pull origin main
bash deploy/setup-vps.sh
```

---

## گام ۵: پشتیبان‌گیری خودکار روزانه از دیتابیس

برای تست دستی بکاپ:

```bash
bash /var/www/taraznegar/deploy/backup-db.sh
```

برای زمان‌بندی خودکار هر شب ساعت ۳:۳۰ بامداد (`crontab -e`):

```cron
30 3 * * * /var/www/taraznegar/deploy/backup-db.sh >> /var/www/taraznegar/backups/cron.log 2>&1
```

بکاپ‌ها با فرمت `.sql.gz` در `/var/www/taraznegar/backups/` ذخیره شده و فایل‌های قدیمی‌تر از ۱۴ روز به‌طور خودکار پاک می‌شوند.

---

## گام ۶ (اختیاری): فعال‌سازی ورود با حساب گوگل روی VPS

به‌صورت پیش‌فرض، سامانه روی VPS با **نام کاربری و رمز عبور** (تعریف‌شده در `.env` و بخش مدیریت کاربران) کار می‌کند. اگر می‌خواهید دکمه **ورود با حساب گوگل** نیز روی سرور شخصی شما فعال شود، این ۳ کار را انجام دهید:

1. در فایل `/var/www/taraznegar/.env` مقادیر پروژه Firebase خود را وارد کنید:
   ```env
   PRIMARY_ADMIN_EMAIL=your-admin@gmail.com
   FIREBASE_PROJECT_ID=your-firebase-project-id
   VITE_FIREBASE_API_KEY=your-firebase-web-api-key
   VITE_FIREBASE_AUTH_DOMAIN=your-firebase-project-id.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
   VITE_FIREBASE_APP_ID=your-firebase-web-app-id
   ```
2. در پنل **Firebase Console → Authentication → Settings → Authorized domains** دامنه VPS خود (مثلاً `taraz.example.com`) را اضافه کنید.
3. کانتینر را دوباره بیلد و اجرا کنید (چون متغیرهای `VITE_*` هنگام بیلد فرانت‌اند تزریق می‌شوند):
   ```bash
   cd /var/www/taraznegar
   bash deploy/setup-vps.sh
   ```

