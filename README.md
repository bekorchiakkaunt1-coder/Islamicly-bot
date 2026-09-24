# Islamicly-bot — Halal Stock Screener (Telegram + Google Apps Script)

Telegram bot: foydalanuvchi `#TSLA#` yuboradi, bot shu xabarga javob qaytaradi:

```
📌 Agar aksiya halolligiga shubhangiz bo‘lsa, islamicly.com web sayti bilan solishtirib ko‘rishingiz mumkin.

$tsla ✅ Halal
```

- Shaxsiy chatda **va guruhlarda** ishlaydi
- Bir nechta ticker: `#TSLA, AAPL, TM#` (20 tagacha), `$TSLA`, `/check TSLA AAPL`
- **Mini App**: qidiruv, avto-taklif, oxirgi qidiruvlar
- Server kerak emas: hammasi **Google Apps Script** + **Google Sheet** da
- Admin: CSV orqali bazani yangilash, `/update` bilan hammaga xabar, `/stats`, `/broadcast`

## Qanday ishlaydi

```
Telegram ─webhook─> Apps Script doPost ─> parseTickers ─> CacheService (indeks) ─> sendMessage
Mini App ─────────> Apps Script doGet  ─> MiniApp.html ─ google.script.run.checkText()
Google Sheet: Stocks (Ticker | Status | Company | UpdatedAt), Users (ChatId | Type | ... | Status)
```

Tezlik uchun butun baza siqilgan holda **CacheService**'da saqlanadi (`TSLA=H,AAPL=N,…`),
shuning uchun har bir xabarda Google Sheet o‘qilmaydi. Kesh har 4 soatda trigger orqali yangilanadi.

| Fayl | Vazifasi |
|---|---|
| `src/Main.gs` | `doPost` (webhook), `doGet` (Mini App), dublikat update’larni filtrlash |
| `src/Parser.gs` | Matndan tickerlarni ajratish, statuslarni normallashtirish (toza funksiyalar) |
| `src/Data.gs` | Sheet → kesh indeksi, qidiruv, Mini App funksiyalari |
| `src/Handlers.gs` | Xabarlar, buyruqlar, guruh mantiqi, foydalanuvchilarni yozish |
| `src/Admin.gs` | `/stats`, `/reload`, `/update`, `/broadcast`, CSV import |
| `src/Telegram.gs` | Bot API wrapper |
| `src/Setup.gs` | Bir martalik sozlash funksiyalari |
| `src/Config.gs` | Sozlamalar va bot matnlari |
| `src/MiniApp.html` | Mini App interfeysi |

## O‘rnatish

### 1. Bot yaratish (@BotFather)
1. `/newbot` → token oling.
2. `/setprivacy` → botni tanlang → **Disable**. Busiz bot guruhdagi `#TSLA#` xabarlarini ko‘rmaydi
   (yoki botni guruhda admin qiling).
3. O‘z Telegram ID’ingizni bilish uchun: botni ishga tushirgandan keyin `/id` yuboring
   (yoki @userinfobot).

### 2. Apps Script loyihasi
**A variant (brauzerda):** [script.google.com](https://script.google.com) → New project →
`src/` ichidagi har bir faylni xuddi shu nom bilan yarating (`.gs` → Script, `MiniApp` → HTML).
Project Settings → "Show appsscript.json" ni yoqib, `src/appsscript.json` mazmunini qo‘ying.

**B variant (clasp):**
```bash
npm i -g @google/clasp && clasp login
clasp create --type standalone --title "HSS bot" --rootDir src
clasp push
```

### 3. Script Properties
Project Settings → Script Properties:

| Kalit | Qiymat |
|---|---|
| `BOT_TOKEN` | BotFather bergan token |
| `ADMIN_IDS` | Admin ID’lari, vergul bilan: `123456789,987654321` |
| `SHEET_ID` | (ixtiyoriy) mavjud jadval ID’si. Bo‘sh bo‘lsa `setup()` yangisini yaratadi |

### 4. Ishga tushirish
1. Editorda `setup` funksiyasini tanlab **Run** bosing (ruxsatlarni bering). Logda jadval havolasi chiqadi.
2. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone* → Deploy.
   `…/exec` bilan tugaydigan URL’ni `WEBAPP_URL` sifatida Script Properties’ga yozing.
3. `setWebhook` → Run. Logda `"ok":true` va `getWebhookInfo` chiqadi.
4. `setBotUi` → Run (buyruqlar ro‘yxati va “Tekshirish” Mini App tugmasi).
5. `installTriggers` → Run (kesh har 4 soatda yangilanadi).

> Kodni o‘zgartirgandan keyin: **Deploy → Manage deployments → Edit → Version: New version**.
> Shunda URL o‘zgarmaydi va webhookni qayta o‘rnatish shart emas.

### 5. Bazani to‘ldirish
**1-usul:** jadvalning `Stocks` varag‘iga ma’lumot qo‘ying (File → Import → CSV), keyin botga `/reload`.

**2-usul:** botga shaxsiy chatda `.csv` fayl yuboring (faqat admin). Birinchi qatorda sarlavhalar:
`Ticker` (yoki `Symbol`) va `Status` (yoki `Compliance`), ixtiyoriy `Company`.
Namuna: [`examples/stocks.csv`](examples/stocks.csv).

Status qiymatlari moslashuvchan: `Halal`, `Compliant`, `✅` → Halal; `Not Halal`, `Non-compliant`,
`Haram` → Not Halal; `Doubtful`, `Questionable` → Shubhali.

Keyin `/update` — kesh yangilanadi va barcha foydalanuvchilarga
"Update complete! … total number of Halal stocks found is N" xabari yuboriladi.

### 6. Guruhga qo‘shish
Botni guruhga qo‘shing. Bot faqat ticker formatidagi xabarlarga javob beradi, oddiy suhbatga aralashmaydi.

## Buyruqlar

| Buyruq | Kim | Tavsif |
|---|---|---|
| `#TSLA#`, `#TSLA, AAPL, TM#`, `$TSLA` | hamma | Tekshirish |
| `/check TSLA AAPL` | hamma | Tekshirish (buyruq ko‘rinishida) |
| `/start`, `/help` | hamma | Yo‘riqnoma + Mini App tugmasi |
| `/id` | hamma | User ID va Chat ID |
| `/stats` | admin | Baza va foydalanuvchilar statistikasi |
| `/reload` | admin | Keshni Sheet’dan qayta qurish |
| `/update` | admin | `/reload` + hammaga “Update complete” xabari |
| `/broadcast matn` | admin | Hammaga xabar (HTML mumkin). Avval sizga namuna keladi |
| `/cancel` | admin | Yuborishni to‘xtatish |
| `.csv` fayl | admin | Bazani to‘liq almashtirish |

## Test
```bash
node tests/parser.test.js
```
Apps Script editorda: `testLookup` — keshni quradi va bir nechta tickerni tekshiradi.

## Eslatmalar
- Apps Script webhookka 302 qaytaradi; Telegram ba’zan update’ni qayta yuboradi. `update_id` 10 daqiqa
  keshda saqlanadi, shuning uchun takroriy javob bo‘lmaydi.
- Apps Script header o‘qiy olmaydi, shuning uchun webhook maxfiy kaliti URL’da (`?secret=`) tekshiriladi.
- Mini App Google iframe ichida ochiladi, shuning uchun Telegram mavzusi o‘rniga tizim (light/dark) mavzusi ishlatiladi.
- Yanada tezroq javob kerak bo‘lsa: Cloudflare Worker orqali webhookni proxy qilib, Telegram’ga darhol 200 qaytarish mumkin.
