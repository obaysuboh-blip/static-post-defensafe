# Post Command on your own server (PHP + MySQL) — setup, about 30 minutes

You need: the cPanel (or hosting) login for sp.defensafe.com, phpMyAdmin, FTP, PHP **8.0 or higher**, and an empty MySQL database.
**Type every password yourself. Never send gp-config.php, the database password or the setup token in chat or WhatsApp.**

## 1. Create the tables (once)
1. phpMyAdmin → click the database (hqsystem_sp) → **Import** → choose `database/schema.mysql.sql` → Go.
   (or open the **SQL** tab and paste the whole file.)
2. It must end green, with no red error. Run it only **once**. If you see a red error, copy the error text and send it to me.

**No phpMyAdmin? Use the install page instead** (do step 2 and 3 first so the config file exists, and upload the site):
open `https://sp.defensafe.com/api/install.php`, enter the setup token, press the button, then **delete `api/install.php`** (it also deletes the schema file by itself and closes once the tables exist).

## 2. Create the config file
1. Copy `gp-config.sample.php` and rename it **gp-config.php**.
2. Put it in the account's **home folder** (the folder that CONTAINS public_html, e.g. `/home/youruser/`), NOT inside any web folder.
   If the host will not allow that, put it as `api/config.php` inside the upload (a rule in `api/.htaccess` blocks it from the web).
3. Open it and fill in: `db_name`, `db_user`, `db_pass` (the database password), and `setup_token` (invent 20+ random characters).

## 3. Upload the website
Upload everything inside `upload-to-public-folder/` into the public folder of **sp.defensafe.com**, keeping the folders (`api/`).
Turn on **"show hidden files"** in the FTP program: the two `.htaccess` files must go up too (one in the main folder, one in `api/`).

**If the server runs NGINX (not Apache):** the `.htaccess` files do nothing there. Your IT must paste the lines from `nginx.example.conf` into the server block of sp.defensafe.com and reload nginx. (Ask him: "is it Apache or nginx?")

## 4. Create the first admin
1. Open `https://sp.defensafe.com/api/setup.php`
2. Enter the setup token, your name, email and a strong password (12+ characters).
3. **Delete `api/setup.php` from the server afterwards.** (It also closes itself once an admin exists.)
4. Sign in at `https://sp.defensafe.com`. Add the rest of the people from the **Users** page.

## 5. Check it
On any computer with Node:
```
node verify-php.js https://sp.defensafe.com
```
Every line must say `ok`.

## Rules to keep
- Ask for a **daily database backup** (cPanel Backup, or a cron job with mysqldump). Without it, a mistake cannot be undone.
- The site stays hidden from search engines (noindex). Leave it.
- Passwords are 12+ characters; admins create all accounts. Anyone idle for 30 minutes (guards: 8 hours) is signed out by the server.
- Selfies are deleted from the database after 30 days automatically; the check-in record stays.
- Because the passwords were sent over WhatsApp, **change the database and FTP passwords** once everything works.

---

# بالعربي (للـ IT)

المطلوب: PHP نسخة 8.0 أو أعلى، قاعدة MySQL فاضية، phpMyAdmin، و FTP.

1. **الجداول:** phpMyAdmin ← اختار قاعدة البيانات ← Import ← الملف `database/schema.mysql.sql` ← Go. مرة وحدة بس. إذا طلع خطأ أحمر ابعتلي نصو.
2. **ملف الإعدادات:** انسخ `gp-config.sample.php` وسمّيه `gp-config.php` وحطو بالـ home (الفولدر اللي فيه public_html) مو جوا أي فولدر ظاهر على النت. عبّي اسم القاعدة واليوزر والباسورد، وبـ `setup_token` اكتب نص عشوائي طويل (20 حرف+). الباسورد بتكتبو أنت بإيدك.
3. **رفع الموقع:** ارفع كل شي جوا `upload-to-public-folder` لفولدر sp.defensafe.com بنفس الفولدرات. فعّل إظهار الملفات المخفية لأنه في ملفين `.htaccess` لازم يتحملوا.
4. **أول أدمن:** افتح `https://sp.defensafe.com/api/setup.php` وسجّل الأدمن، وبعدها **احذف الملف setup.php** من السيرفر.
4b. **إذا السيرفر nginx** (مو Apache) ملفات `.htaccess` ما بتشتغل، حط محتوى `nginx.example.conf` داخل server block الخاص بالموقع وسوّي reload.
5. **النسخ الاحتياطي:** فعّل نسخة احتياطية يومية للقاعدة.
6. **الأمان:** بدّل باسوردات الـ FTP والقاعدة بعد ما يشتغل كل شي لأنها انبعتت على واتساب.


## Updating a live site (shift start and end, 2026-11-23)
1. Upload the new files (`bash upload-ftp.sh`; it asks for the passwords again and prints a new setup token).
2. Immediately open `https://sp.defensafe.com/api/upgrade.php`, type the token, press the button. It adds six columns to `checkins`; no data is touched. The page deletes itself.
3. Run `bash upload-ftp.sh cleanup` to be sure upgrade.php is gone.

Until step 2 is done the site shows errors, so do the two steps back to back.
