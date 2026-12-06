# ادبیات جان‌پرور | بستهٔ انتشار ایستا

🌐 **[ورود به وب‌سایت زندهٔ ادبیات جان‌پرور](https://adabiyat-janparvar.pages.dev)**

این پوشه نسخهٔ آمادهٔ میزبانی وب‌سایت «ادبیات جان‌پرور» است. پوشهٔ اصلی توسعه در مسیر site نگهداری می‌شود و این پوشه فقط نسخهٔ انتشار است.

## تنظیمات Cloudflare Pages

- روش انتشار: اتصال GitHub (Git integration)
- مخزن: hemoglobin6/janparvar
- شاخهٔ انتشار: main
- Framework preset: None
- Build command: خالی (بدون فرایند build)
- Build output directory: ریشهٔ مخزن (/ یا .)

## داده‌ها

- کاتالوگ اصلی در data/catalog.json قرار دارد.
- داده‌های بزرگ با قالب *.json.gz نگهداری می‌شوند و بارگذارهای سایت آن‌ها را با DecompressionStream باز می‌کنند.
- فایل‌های Base64/GZIP با پسوند .txt از بستهٔ انتشار حذف شده‌اند: ۴۹۴ مورد کپیِ محتواییِ داده‌های فشرده بودند و ۴۷ مورد شاخص واژگانی قدیمی با sourceCommit ناسازگار داشتند. دادهٔ معتبر در فایل‌های .json.gz حفظ شده است.
- کاتالوگ ۲۴۹ رکورد دارد؛ ۲۴۸ منبع در شاخص جست‌وجو حاضرند. رکورد کتاب‌شناختی «عطار تونی ـ لسان‌الغیب» متن منظومه را در این بسته بازنشر نمی‌کند و در جست‌وجوی شعر وارد نشده است.

## محدودیت‌های میزبانی ایستا

این بسته به‌تنهایی سرویس backend اجرا نمی‌کند. قابلیت‌هایی که به API، احراز هویت، حساب کاربری یا ذخیره‌سازی سمت سرور نیاز دارند، تا زمان اتصال سرویس مربوط فعال نخواهند بود. در تنظیمات فعلی، نشانی API تحلیل خالی است و مسیر هم‌مبدأ /api/v1 روی Pages پیاده‌سازی نشده است.

## کنترل پس از انتشار

پس از اتصال مخزن، یک بار بارگذاری صفحهٔ اصلی، بازکردن مدخل شاعر، بارگذاری فایل خوانش .json.gz و بازکردن میز پژوهش را در محیط آنلاین بررسی کنید. سپس خطاهای Network و Console مرورگر را کنترل کنید.


## Static search performance

This release includes a versioned, source-commit-validated cache for 22 frequent unfiltered one-word AND queries under `data/full/search-cache/`. These queries use their precomputed top 5,000 results rather than fetching all poet shards. Filtered, multiword, phrase, proximity, poem-wide, semantic, and uncached searches continue to use the full static index. Poet shards are cached by immutable versioned URLs, requested with device-memory-aware concurrency, and only retained results receive KWIC formatting. No local-only API or persistent Node worker is required by Cloudflare Pages.
