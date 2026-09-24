# Islamicly-bot — Ticker joizlik boti (Telegram + Google Apps Script)

Foydalanuvchi aksiya tickerini yuboradi, bot uni **joiz aksiyalar ro‘yxatidan** tekshiradi:

```
✅ TTD — JOIZ
```

Ro‘yxat — Islamicly ma’lumotlaridan olingan Compliant kompaniyalar (CSV, Google Drive’da).
Ro‘yxatda yo‘q ticker **nojoiz degani emas**, bot uni "MA’LUMOT TOPILMADI" deydi.
Chart, narx, signal va boshqa trading funksiyalari yo‘q.

## Input va javoblar

### Qaysi xabarga javob beriladi

| Yuborilgan xabar | Shaxsiy chat | Guruh |
|---|---|---|
| `TTD`, `ttd` | ✅ | — (jim) |
| `TTD, AAPL, MSFT` yoki `TTD AAPL MSFT` | ✅ | — (jim) |
| `$TTD` (matn ichida ham) | ✅ | ✅ |
| `#TTD#`, `#TTD, AAPL#` | ✅ | ✅ |
| `/check TTD` | ✅ | ✅ |
| `#TTD` (bitta #) | ✅ | — (jim) |
| `salom qalaysan` | ❌ Ticker aniqlanmadi | — (jim) |

- Kichik harf katta harfga aylantiriladi (`ttd` → `TTD`), takrorlar bir marta tekshiriladi.
- Bir xabarda ko‘pi bilan **10** ta ticker; xabarning faqat birinchi 300 belgisi o‘qiladi.
- Guruhda bot javobni foydalanuvchi xabariga reply qilib yuboradi.

### Javoblar
Joiz:
```
✅ TTD — JOIZ
```
Ro‘yxatda yo‘q:
```
⚠️ XYZ — MA’LUMOT TOPILMADI

Bu ticker joriy joiz aksiyalar ro‘yxatida mavjud emas.
Bu natija tickerning nojoizligini anglatmaydi.
```
Bir nechta ticker:
```
📋 TEKSHIRUV NATIJASI

✅ TTD — JOIZ
✅ AAPL — JOIZ
⚠️ XYZ — MA’LUMOT TOPILMADI

⚠️ MA’LUMOT TOPILMADI — ticker joriy joiz aksiyalar ro‘yxatida mavjud emas. Bu natija tickerning nojoizligini anglatmaydi.
```
Ticker aniqlanmasa — `❌ Ticker aniqlanmadi` + misollar; 10 tadan ko‘p — `⚠️ Bir xabarda ko‘pi bilan 10 ta ticker yuboring.`;
texnik xato — `⚠️ Vaqtinchalik xatolik…` (tafsilot faqat Apps Script Executions logida).

`❌ XYZ — NOJOIZ` faqat CSV’da `Status` ustuni bo‘lib, ticker aniq "Non Compliant" deb belgilangan bo‘lsa chiqadi
(kelajakdagi alohida nojoiz baza uchun). Hozirgi CSV’da bunday ustun yo‘q.

## Buyruqlar

| Buyruq | Kim | Tavsif |
|---|---|---|
| `/start`, `/help` | hamma | Yo‘riqnoma + Mini App tugmasi |
| `/check TTD` | hamma | Tekshirish |
| `/id` | hamma | User ID va Chat ID (ADMIN_ID ni bilish uchun) |
| `/reload` | admin | `CSV_FILE_ID` dagi CSV’ni qayta o‘qish |
| `/health` | admin | Bot, CSV fayl va baza holati |
| `/stats` | admin | Joiz tickerlar, jami so‘rovlar, tekshirilgan tickerlar, foydalanuvchilar |
| `/update` | admin | `/reload` + hammaga "✅ Baza yangilandi" xabari |
| `/broadcast matn` | admin | Hammaga xabar (avval sizga namuna keladi) |
| `/cancel` | admin | Yuborishni to‘xtatish |
| `.csv` fayl | admin | Drive’siz bazani almashtirish |

Qo‘shimcha: **Mini App** (ticker qidiruv, takliflar, oxirgi qidiruvlar) — xuddi shu qoidalar bilan.

## Qanday ishlaydi

```
Telegram ─webhook─> Apps Script doPost (?key=WEBHOOK_SECRET) ─> parseTickers ─> CacheService ─> sendMessage
/reload ─> Drive CSV (CSV_FILE_ID) ─> Stocks varag‘i ─> CacheService (A, B, C… harflar bo‘yicha)
Mini App ─> doGet ─> MiniApp.html ─ google.script.run.checkText()
```

Har bir xabarda faqat kerakli harf bo‘lagi keshdan o‘qiladi (Sheet ham, Drive ham o‘qilmaydi).
Kesh yo‘qolsa avtomatik qayta quriladi; trigger uni har 4 soatda yangilaydi.

| Fayl | Vazifasi |
|---|---|
| `src/Main.gs` | `doPost` (webhook, kalit tekshiruvi, takroriy update filtri), `doGet` (Mini App) |
| `src/Parser.gs` | Input qoidalari, CSV parser (toza funksiyalar, Node’da testlanadi) |
| `src/Data.gs` | Drive CSV → Sheet → kesh, qidiruv |
| `src/Handlers.gs` | Javoblar, guruh qoidalari, statistika |
| `src/Admin.gs` | Admin buyruqlari, CSV yuklash, broadcast |
| `src/Config.gs` | Barcha matnlar va sozlamalar |
| `src/Setup.gs` | Bir martalik sozlash funksiyalari |
| `src/Telegram.gs` | Bot API wrapper |
| `src/MiniApp.html` | Mini App |

## O‘rnatish (Mac)

### 1. Bot (@BotFather)
1. `/newbot` → token.
2. `/setprivacy` → botni tanlang → **Disable** (busiz bot guruhdagi `$TTD`, `#TTD#` xabarlarini ko‘rmaydi).

### 2. CSV
CSV’ni Google Drive’ga yuklang. Format:
```
Ticker,Company,Sector
TTD,Trade Desk Inc,Technology
AAPL,Apple Inc,Technology
```
File ID — havoladagi `/d/` va `/view` orasidagi qism:
`https://drive.google.com/file/d/`**`1MKKfu…EIaZ`**`/view`

### 3. Apps Script loyihasi
```bash
npm i -g @google/clasp && clasp login
clasp create --type standalone --title "Ticker joizlik bot" --rootDir src
clasp push
```
(yoki script.google.com’da `src/` dagi har bir faylni xuddi shu nom bilan yarating;
`appsscript.json` uchun Project Settings → "Show appsscript.json").

### 4. Script Properties
Project Settings → Script Properties:

| Kalit | Qiymat |
|---|---|
| `BOT_TOKEN` | BotFather bergan token |
| `CSV_FILE_ID` | Drive’dagi CSV ID’si |
| `ADMIN_ID` | Sizning raqamli Telegram ID’ingiz (bir nechta bo‘lsa vergul bilan) |
| `DATABASE_DATE` | Baza sanasi, masalan `16.09.2026` |
| `WEB_APP_URL` | 6-qadamdan keyin yoziladi |
| `WEBHOOK_SECRET` | yozish shart emas — `setup()` 64 belgili kalit yaratadi |

`BOT_TOKEN` va `WEBHOOK_SECRET` kodda yozilmaydi va hech kimga ko‘rsatilmaydi.

### 5. Sinov (editorda Run)
1. `setup` — jadval, maxfiy kalit, bot nomi (ruxsatlarni bering).
2. `importFromDrive` — logda `… ta joiz`.
3. `testLookup` — `TTD AAPL MSFT XYZ` natijasi logda.

### 6. Deploy va webhook
1. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*.
2. `…/exec` URL’ni `WEB_APP_URL` ga yozing.
3. `setupWebhook` → Run, keyin `getWebhookInfo` — xato bo‘lmasligi kerak (kalit logda `***` bo‘lib ko‘rinadi).
4. `setBotUi` (buyruqlar ro‘yxati + Mini App tugmasi), `installTriggers` (kesh har 4 soatda).
5. Telegram’da: `/start`, `TTD`, `XYZ`, `TTD, AAPL, MSFT`; guruhda `$TTD` va oddiy xabar (bot jim turishi kerak).

> `doPost` ni editordan qo‘lda ishga tushirmang — u faqat Telegram uchun.
> Kodni o‘zgartirgandan keyin: **Deploy → Manage deployments → Edit → Version: New version** (URL o‘zgarmaydi).

### Har hafta bazani yangilash
1. Yangi CSV’ni Drive’ga yuklang, ID’sini `CSV_FILE_ID` ga, sanasini `DATABASE_DATE` ga yozing.
2. Botga `/reload` (jim) yoki `/update` (hammaga xabar).

## Test
```bash
node tests/parser.test.js
```

## Eslatmalar
- Apps Script webhookka 302 qaytaradi, Telegram update’ni qayta yuborishi mumkin; `update_id` 10 daqiqa eslab qolinadi.
- Apps Script header o‘qiy olmaydi, shuning uchun webhook kaliti URL’da (`?key=`) tekshiriladi.
- Mini App Google iframe ichida ochiladi, shuning uchun Telegram mavzusi o‘rniga tizim (light/dark) mavzusi ishlatiladi.
