# Joiz Tekshiruv (@Islamiclybot) — Ticker joizlik boti (Telegram + Google Apps Script)

Foydalanuvchi aksiya tickerini yuboradi, bot uni **Islamicly ro‘yxatidan** tekshiradi:

```
✅ TTD — JOIZ
Trade Desk Inc
```

Baza — Islamicly aksiyalar sahifasining to‘liq nusxasi (`.txt`, Google Drive’da): ~8800 ticker,
Compliant → **JOIZ**, Non Compliant → **NOJOIZ**. Ro‘yxatda umuman yo‘q ticker — "RO‘YXATDA YO‘Q"
(bu nojoiz degani emas).

Ikkinchi fayl — **savdo ro‘yxati** (`.csv`, tozalangan): faqat savdo qilsa bo‘ladigan va Yahoo’dan tekshirilgan
joiz aksiyalar (~2000+). Joiz, lekin shu ro‘yxatda yo‘q ticker **baribir JOIZ** deb javob beriladi, ammo ogohlantirish qo‘shiladi:
```
✅ XYZ — JOIZ
Company Inc

⚠️ Islamicly bo‘yicha joiz, lekin savdo qilinadigan aksiyalar ro‘yxatiga kirmagan (Yahoo tekshiruvidan o‘tmagan).
Likvidlik yoki savdo imkoniyati cheklangan bo‘lishi mumkin. Sotib olishdan oldin o‘zingiz tekshiring.
```
Bir nechta ticker yuborilsa, shunday tickerning yoniga ⚠️ qo‘yiladi va pastda bitta izoh chiqadi. Savdo ro‘yxati
ulanmagan bo‘lsa ogohlantirish umuman chiqmaydi. Nojoiz va "ro‘yxatda yo‘q" javoblariga ta’sir qilmaydi.
Chart, narx, signal va boshqa trading funksiyalari yo‘q.

## Input va javoblar

### Qaysi xabarga javob beriladi

| Yuborilgan xabar | Shaxsiy chat | Guruh |
|---|---|---|
| `TTD`, `ttd`, `TTD, AAPL, MSFT` | ✅ | ✅ faqat ro‘yxatda topilsa |
| `$TTD`, `#TTD`, `#TTD#`, `$nvda $ttd` | ✅ | ✅ |
| `TTD halolmi?`, `$nvda joizmi`, `TTD?` | ✅ | ✅ |
| `@Islamiclybot TTD`, botga reply, `/check TTD` | ✅ | ✅ |
| `Sen $ttd olasanmi`, `U #rmix# ni olmadi` (suhbat) | ✅ | — (jim) |
| `Men ttd olaman`, `olma`, `aka`, `ha` | ❌ Ticker topilmadi | — (jim) |

**Guruh qoidasi:** bot suhbatga qo‘shilmaydi. Xabar faqat tickerlardan (`$`/`#` bilan yoki belgisiz)
va savol so‘zlaridan (`halol(mi)`, `joiz(mi)`, `harom(mi)`, `tekshir`, `?`) iborat bo‘lsagina javob beradi.
Boshqa har qanday so‘z bo‘lsa — jim. Belgisiz oddiy `TTD` ga faqat ticker ro‘yxatda bo‘lsa javob beriladi.

- Kichik harf katta harfga aylantiriladi (`ttd` → `TTD`), takrorlar bir marta tekshiriladi.
- Bir xabarda ko‘pi bilan **10** ta ticker; xabarning faqat birinchi 300 belgisi o‘qiladi.
- Guruhda bot javobni foydalanuvchi xabariga reply qilib yuboradi.

### Javoblar
Joiz / nojoiz:
```
✅ TTD — JOIZ          ❌ JPM — NOJOIZ
Trade Desk Inc         JPMorgan Chase & Co
```
Ro‘yxatda yo‘q:
```
⚠️ XYZ — RO‘YXATDA YO‘Q

Bu ticker Islamicly ro‘yxatida topilmadi.
Bu uning nojoiz ekanini anglatmaydi — islamicly.com’da alohida tekshiring.
```
Bitta ticker ikki xil kompaniyada (ro‘yxatda 9 ta shunday, masalan DOW):
```
⚠️ DOW — 2 XIL KOMPANIYA
✅ Dow Chemical Co — JOIZ
❌ Dow Inc — NOJOIZ

Bu ticker ro‘yxatda ikki kompaniyada uchraydi. Sizga keraklisini kompaniya nomi bo‘yicha aniqlang.
```
Bir nechta ticker:
```
📋 NATIJA

✅ TTD — JOIZ · Trade Desk Inc
❌ JPM — NOJOIZ · JPMorgan Chase & Co
⚠️ XYZ — RO‘YXATDA YO‘Q

⚠️ Ro‘yxatda yo‘q ticker nojoiz degani emas — islamicly.com’da alohida tekshiring.
```
Ticker aniqlanmasa — `❌ Ticker topilmadi. Masalan: …`; 10 tadan ko‘p — `⚠️ Bir xabarda ko‘pi bilan 10 ta ticker yuboring.`;
texnik xato — `⚠️ Vaqtinchalik xatolik…` (tafsilot faqat Apps Script Executions logida).


## Buyruqlar

| Buyruq | Kim | Tavsif |
|---|---|---|
| `/start`, `/help` | hamma | Yo‘riqnoma + Mini App tugmasi |
| `/check TTD` | hamma | Tekshirish |
| `/id` | hamma | User ID va Chat ID (ADMIN_ID ni bilish uchun) |
| `/privacy` | hamma | Bot nima saqlashi |
| `/admin` | admin | **Admin sahifa**: userlar, guruhlar, xabar yuborish, tizim (pastda batafsil) |
| `/user Ali`, `/user @nom`, `/user 123` | admin | Foydalanuvchi kartasi |
| `/reload` | admin | `CSV_FILE_ID` (+ `TRADABLE_FILE_ID`) dagi fayllarni qayta o‘qish + oldingi ro‘yxatga nisbatan o‘zgarishlar |
| `/health` | admin | Bot, CSV fayl va baza holati |
| `/stats` | admin | Joiz tickerlar, jami so‘rovlar, tekshirilgan tickerlar, foydalanuvchilar |
| `/update` | admin | `/reload` + hammaga (va kanalga) haftalik o‘zgarishlar. Ikki fayl sanasi mos bo‘lmasa yoki 300 tadan ko‘p status o‘zgarsa yuborilmaydi (`/update baribir` — 300 cheklovisiz) |
| `/broadcast matn` | admin | Hammaga xabar (avval sizga namuna keladi) |
| `/cancel` | admin | Yuborishni to‘xtatish |
| `.txt` / `.csv` fayl | admin | Drive’siz bazani almashtirish |

Admin buyruqlari faqat bot bilan **shaxsiy chatda** ishlaydi (guruhda userlar ismi ko‘rinib qolmasin).

Qo‘shimcha: **Mini App** — Tekshirish, Portfel, Kuzatuv, O‘zgarishlar (pastda batafsil).

## Qanday ishlaydi

```
Telegram ─webhook─> Apps Script doPost (?key=WEBHOOK_SECRET) ─> parseTickers ─> CacheService ─> sendMessage
/reload ─> Drive: TXT (CSV_FILE_ID) + CSV (TRADABLE_FILE_ID) ─> Stocks varag‘i ─> CacheService (A, B, C… harflar bo‘yicha)
Mini App ─> doGet ─> MiniApp.html ─ google.script.run ─> MiniApi.gs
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
| `src/AdminApi.gs` | Ruxsatlar (`requireOwner_`, admin sessiyasi, Mini App imzosi) va admin sahifa API’si |
| `src/AdminPage.html` | Admin sahifa |
| `src/Users.gs` | `Users` varag‘i: kim, qachon, qayerdan, nechta so‘rov; segmentlar |
| `src/Config.gs` | Barcha matnlar va sozlamalar |
| `src/Setup.gs` | Bir martalik sozlash funksiyalari |
| `src/Telegram.gs` | Bot API wrapper |
| `src/MiniApp.html` | Mini App |
| `src/MiniApi.gs` | Mini App chaqiradigan ochiq funksiyalar |
| `tools/onest.css` | Onest shrifti (OFL), build paytida sahifalar ichiga joylanadi |

## O‘rnatish (Mac)

### 1. Bot (@BotFather)
1. `/newbot` → token.
2. `/setprivacy` → botni tanlang → **Disable** (busiz bot guruhdagi `$TTD`, `#TTD#` xabarlarini ko‘rmaydi).

### 2. Baza fayli
1. Islamicly’da aksiyalar ro‘yxati sahifasini (**Universe**, filtrsiz) oxirigacha oching.
2. Butun sahifani nusxalab (`⌘A`, `⌘C`) oddiy `.txt` faylga saqlang, masalan `27.09.2026_all_mixed.txt`.
   Hech narsani filtrlash shart emas — bot o‘zi o‘qiydi:
   - `BRK A` → `BRK.A`, 5 harfli tickerlar (GOOGL, NSRGY…) saqlanadi;
   - `AZNADR`, `CYn` kabi ticker bo‘lmagan yozuvlar tashlanadi (`/reload` javobida soni ko‘rinadi);
   - sahifadagi `Universe (8839)` soni bilan solishtiriladi — nusxa chala bo‘lsa, import rad etiladi va eski baza qoladi.
3. Faylni Google Drive’ga yuklang (Google Docs’ga **aylantirmang**).
   File ID — havoladagi `/d/` va `/view` orasidagi qism.

CSV ham qabul qilinadi: `Ticker,Company,Sector[,Status]` (Status bo‘lmasa — hammasi JOIZ).

### 3. Apps Script loyihasi
```bash
npm i -g @google/clasp && clasp login
clasp create --type standalone --title "Ticker joizlik bot" --rootDir src
clasp push
```
**Mavjud botni yangilash (Mac, bitta buyruq):** `bash tools/install-mac.sh SCRIPT_ID`. Skript eski kodni
`~/joiz-bot-zaxira` ga saqlaydi, yangisini yuklaydi, ruxsat berishingizni kutadi va mavjud deploy’ni yangilaydi (URL o‘zgarmaydi).
Node.js bo‘lmasa, skript o‘zi oladi. [Apps Script API: On](https://script.google.com/home/usersettings) kerak.

**Yoki clasp’siz (brauzerda):** `dist/` dagi 4 ta faylni nusxalang — `Code.gs` (hamma kod bitta faylda),
`MiniApp.html` va `AdminPage.html` (Files → + → HTML, nomlari aynan `MiniApp` va `AdminPage`) hamda `appsscript.json`
(Project Settings → "Show appsscript.json" ni yoqing). `dist/` ni `node tools/build.js` yaratadi —
`src/` o‘zgarsa qayta ishga tushiring.

### 4. Script Properties
Project Settings → Script Properties:

| Kalit | Qiymat |
|---|---|
| `BOT_TOKEN` | BotFather bergan token |
| `CSV_FILE_ID` | Drive’dagi asosiy baza fayli — Islamicly sahifasi nusxasi (`.txt`) ID’si. ID o‘zgarmaydi, har hafta ichi almashadi |
| `TRADABLE_FILE_ID` | Drive’dagi savdo ro‘yxati (tozalangan `.csv`) ID’si. Ixtiyoriy: yo‘q bo‘lsa ogohlantirish o‘chiq |
| `ADMIN_ID` | Sizning raqamli Telegram ID’ingiz (bir nechta bo‘lsa vergul bilan) |
| `DATABASE_DATE` | Baza sanasi. Import paytida `CSV_FILE_ID` fayl nomidagi sanadan (`29.09.2026.txt`) o‘zi yoziladi; qo‘lda qiymat faqat zaxira |
| `WEB_APP_URL` | 6-qadamdan keyin yoziladi |
| `WEBHOOK_SECRET` | yozish shart emas — `setup()` 64 belgili kalit yaratadi |

`BOT_TOKEN` va `WEBHOOK_SECRET` kodda yozilmaydi va hech kimga ko‘rsatilmaydi.

### 5. Sinov (editorda Run)
1. `setup` — jadval, maxfiy kalit, bot nomi (ruxsatlarni bering).
2. `importFromDrive` — logda `3470 joiz, 5239 nojoiz, 9 ikki xil, 45 o‘tkazildi` kabi natija.
3. `testLookup` — `TTD AAPL MSFT XYZ` natijasi logda.

### 6. Deploy va webhook
1. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*.
2. `…/exec` URL’ni `WEB_APP_URL` ga yozing.
3. `setupWebhook` → Run, keyin `getWebhookInfo` — xato bo‘lmasligi kerak (kalit logda `***` bo‘lib ko‘rinadi).
4. `setBotUi` (buyruqlar ro‘yxati + Mini App tugmasi), `installTriggers` (kesh har 4 soatda + webhook nazoratchisi har 15 daqiqada).
5. Telegram’da: `/start`, `TTD`, `JPM`, `DOW`, `XYZQ`, `TTD, AAPL, MSFT`; guruhda `$TTD` va oddiy xabar (bot jim turishi kerak).

> `doPost` ni editordan qo‘lda ishga tushirmang — u faqat Telegram uchun.
> Kodni o‘zgartirgandan keyin: **Deploy → Manage deployments → Edit → Version: New version** (URL o‘zgarmaydi).

### Har hafta bazani yangilash
1. Islamicly sahifasini boshidan oxirigacha nusxalab `.txt` qiling (`Universe (N)` sarlavhasi bilan — bot to‘liqligini shu bilan tekshiradi).
2. Tozalangan savdo ro‘yxatini `.csv` qiling.
3. Drive’da ikkala eski faylni o‘ng tugma → *Manage versions* → *Upload new version* bilan almashtiring
   (ID’lar o‘zgarmaydi, Script Properties ga tegmaysiz).
4. **Ikkala fayl nomini ham bir xil yangi sanaga o‘zgartiring:** `06.10.2026.txt` va `06.10.2026 toza baza.csv`.
   Bot sanani shu nomdan oladi va `DATABASE_DATE` ni o‘zi yozadi. (Versiya yuklaganda nom o‘zgarmaydi — o‘zingiz qayta nomlang.)
5. Botga `/reload` — nimalar o‘zgarganini ko‘rasiz. Hammaga xabar yuborish uchun `/update`.
   Ikki fayl sanasi mos bo‘lmasa, bot ogohlantiradi va `/update` hammaga xabar yubormaydi.
   Admin hisobotida: savdo ro‘yxati soni, ⚠️ belgilanadigan joiz tickerlar soni va savdo ro‘yxatida bor, lekin asosiy ro‘yxatda joiz bo‘lmagan tickerlar.

`.csv` faylni botga to‘g‘ridan-to‘g‘ri yubormang: Status ustuni yo‘q CSV asosiy baza bo‘la olmaydi (bot rad etadi).

## Test
```bash
node tests/parser.test.js
node tests/bot.test.js
node tests/watchdog.test.js
node tests/admin.test.js  # ruxsatlar, userlar hisobi, admin sahifa API’si
node tests/flow.test.js   # dist/Code.gs: to‘liq oqimlar, Apps Script xizmatlari soxta
```

## Eslatmalar
- `ContentService` javobi 302 redirect bo‘ladi va Telegram uni xato deb, update’ni har ~10 daqiqada qayta yuboradi
  (foydalanuvchiga bir xil javob qayta-qayta keladi). Shuning uchun `doPost` `HtmlService` bilan 200 qaytaradi;
  qo‘shimcha himoya — oxirgi 200 ta `update_id` Script Properties’da (`SEEN_UPDATES`) saqlanadi.
- Chat ichidagi Mini App tugmasi matni: `MENU_BUTTON_TEXT` (standart `Open`), o‘zgartirgandan keyin `setBotUi` ni ishga tushiring.
- Apps Script header o‘qiy olmaydi, shuning uchun webhook kaliti URL’da (`?key=`) tekshiriladi.
- Mini App Google iframe ichida ochiladi, shuning uchun Telegram mavzusi o‘rniga tizim (light/dark) mavzusi ishlatiladi.

## Yangi imkoniyatlar (16.11.2026)

### 🔔 Kuzatuv ro‘yxati
- `/watch TTD AAPL` — kuzatuvga qo‘shish (30 tagacha), `/unwatch TTD` yoki `/unwatch all`, `/mylist` — ro‘yxat (har tickerda ❌ tugma).
- Shaxsiy chatda bitta ticker javobi ostida **🔔 Kuzatish / 🔕 Kuzatuvdan olish** tugmasi.
- Baza yangilanganda (`/reload`, `/update`, faylni botga yuborish) kuzatuvdagi tickerning statusi o‘zgarsa,
  har bir foydalanuvchiga **bitta xabar** keladi: `❌ TTD: JOIZ → NOJOIZ`. Admin hisobotida nechta ticker o‘zgargani ko‘rinadi.
- Ma’lumot `Users` varag‘ining `Watch` ustunida (`TTD,AAPL`). Faqat shaxsiy chatda ishlaydi.

### 💬 Inline rejim
- Istalgan chatda: `@Islamiclybot TTD`, `@Islamiclybot TTD AAPL` (yuqorida “Hammasi” bandi), `@Islamiclybot apple`, `@Islamiclybot NVD`.
- **Bir marta yoqish kerak:** @BotFather → `/setinline` → botni tanlang → placeholder: `TTD yoki Apple`.

### 🔎 Kompaniya nomi bilan qidirish
- Shaxsiy chatda: `apple`, `trade desk`, `nvidia`, `/search berkshire`. Ticker topilmasa nom bo‘yicha qidiriladi.
- Inline va Mini App’da ham ishlaydi. Guruhda ishlamaydi (suhbatga aralashmaslik uchun).

### 🔥 /top (admin)
- Bu hafta, o‘tgan hafta va barcha vaqt bo‘yicha eng ko‘p so‘ralgan tickerlar + “ro‘yxatda yo‘q, lekin so‘ralgan”.
- Hisob 16.11.2026 dan boshlangan (`TOP_WEEK`, `TOP_PREV`, `TOP_ALL` Script Properties).

### 🇷🇺 Rus tili
- `/lang` (tugmalar) yoki `/lang ru`, `/lang uz`. Yangi foydalanuvchi Telegram tili ruscha bo‘lsa — ruscha boshlanadi.
- Guruh tilini faqat guruh adminlari o‘zgartiradi. Umumiy xabarlar (`/update`) har kimga o‘z tilida boradi.
- Buyruqlar menyusi va bot tavsifi ham ikki tilda (`setBotUi`). Mini App’da UZ | RU tugmasi.
- Matnlar: `src/I18n.gs`. Rus tilida: JOIZ → ХАЛЯЛЬ, NOJOIZ → НЕ ХАЛЯЛЬ, RO‘YXATDA YO‘Q → НЕТ В СПИСКЕ.

### Deploydan keyin bir marta
1. `setup` — `Users` varag‘iga `Lang` va `Watch` ustunlari.
2. `setupWebhook` — webhook endi `inline_query` va `callback_query` ham oladi (nazoratchi buni o‘zi ham tuzatadi).
3. `setBotUi` — ikki tilli menyu va tavsif.
4. @BotFather’da `/setinline`.

## Yangi imkoniyatlar (16.11.2026, 2-qism)

### 📜 Status tarixi
- Har import o‘zgargan tickerlarni `History` varag‘iga yozadi (Date | Ticker | Old | New | ImportedAt).
- `/history TTD` (`/tarix`) — tickerning tarixi. Bitta ticker javobida: `📅 13.11.2026 dan beri JOIZ`.
- Tarix birinchi importdan (`HISTORY_START`) boshlab yuritiladi; admin hisobotida "📜 Tarixga yozildi: N".

### 💼 Portfel
- `/portfolio TTD AAPL …` (`/portfel`) yoki shaxsiy chatda 10 tadan ko‘p ticker — 50 tagacha.
- Javob: har status soni, joiz ulushi (soni bo‘yicha), nojoizlar kompaniya nomi bilan, joizlar qisqa (⚠️ = savdo ro‘yxatida yo‘q).

### 📤 Ulashish
- Shaxsiy chatdagi javob ostida: bitta tickerda 🔔 + 📤, bir nechtasida 📤. Inline orqali istalgan chatga yuboradi.

### ▶️ Botga a’zo qilish
- Botni ishga tushirmagan odam guruhda ticker so‘rasa yoki inline ishlatsa, natija o‘rniga "▶️ Botni ishga tushirish"
  tugmasi chiqadi (`t.me/Islamiclybot?start=TTD_BRK-B`). Start bosilganda bot natijani shaxsiy chatda yuboradi.
- Guruhda bitta odamga 6 soatda bir marta; qolgan so‘rovlariga jim.

### ⏳ Spamdan himoya
- Bir foydalanuvchi daqiqasiga 20 ta xabar (inline — 60 ta). Oshsa bir marta ogohlantiriladi, keyin jim. Admin cheklanmaydi.

### 📊 Statistika va hisobotlar (admin)
- `/top kun · kecha · hafta · oy · hammasi` — yangi va faol foydalanuvchilar, so‘rovlar, eng ko‘p so‘ralgan tickerlar,
  "ro‘yxatda yo‘q, lekin so‘ralgan", eng faol foydalanuvchilar, kuzatuv, baza sanasi.
- Har kuni 09:00 (Seul) — kechagi hisobot; dushanba — o‘tgan hafta; oyning 1-kuni — o‘tgan oy (`dailyReport` trigger).
- Baza 8 kundan eskirsa, ertalabki hisobot boshida eslatma. `/report` — hisobotni hozir olish.
- Deploydan keyin bir marta: `installTriggers`, `setBotUi`.

## Admin sahifa va foydalanuvchilar (24.12.2026)

### 🛠 Admin sahifa
Botga `/admin` yozing va tugmani bosing. Tugma 15 daqiqa, ochilgan sahifa 2 soat ishlaydi.

- **Umumiy** — jami, yangi, faol va bloklagan userlar, 30 kunlik grafik, top tickerlar, userlar qayerdan kelgani.
- **Userlar** — qidiruv (ism, @username, ID, izoh), filtrlar, saralash. Kartada: kirgan vaqti, so‘rovlar soni, oxirgi 10 ticker,
  kuzatuvi, **izohingiz** va bot nomidan shaxsiy xabar. User xabarga reply qilsa, javobi sizga keladi.
- **Guruhlar** — a’zolar soni, kim qo‘shgani, faolligi.
- **Xabar** — tanlangan guruhga (til, faol, jim va hokazo): avval o‘zingizga namuna, keyin tasdiqlash.
- **Tizim** — holat, bazani yangilash, yangi user xabarini yoqish/o‘chirish, eski profillarni yangilash.

### 🆕 Yangi user xabari va manbalar
- Yangi odam kirsa bot sizga yozadi: ism, @username, til, manba (kuniga 30 tagacha; o‘chirish — Tizim bo‘limida).
- Har bir reklama joyiga alohida havola: `t.me/Islamiclybot?start=src-instagram` → manba `instagram`.

### Nima saqlanadi
- `Users` varag‘i: `Requests`, `Recent` (oxirgi 10 ticker), `Source`, `Premium`, `Note` ustunlari. `Requests` shu versiyadan boshlab sanaydi.
- `Daily` varag‘i: har kuni 09:00 da kechagi so‘rovlar, faol va yangi userlar.
- Xabarlar matni va to‘liq so‘rovlar tarixi **saqlanmaydi**. Telefon raqamini Telegram bermaydi.
- Mini App so‘rovi Telegram imzosi (`initData`) bilan userga yoziladi; imzo kelmasa javob beriladi, lekin userga yozilmaydi.

### 🔐 Xavfsizlik
Web App hammaga ochiq va sizning nomingizdan ishlaydi, shuning uchun nomi `_` bilan tugamagan **har bir** funksiyani begona odam ham
brauzerdan chaqira oladi. Texnik funksiyalar (`setup`, `deleteWebhook`, `importFromDrive`…) endi `requireOwner_` bilan himoyalangan:
faqat muharrirdagi ega va loyiha triggerlari ishga tushiradi. Yangi ochiq funksiya qo‘shsangiz, `tests/admin.test.js` ogohlantiradi.

### Bu versiyaga o‘tish (tartib muhim)
1. `dist/` dagi 4 ta faylni qo‘ying (`AdminPage` — yangi HTML fayl).
2. `setup` ni ishga tushiring va yangi ruxsatni (email manzilini ko‘rish) tasdiqlang. **Deploydan oldin**: ruxsatsiz bot to‘xtab qoladi.
3. Deploy → Manage deployments → Edit → **New version**.
4. `setBotUi` va `installTriggers` ni ishga tushiring, botga `/admin` yozing.
5. Tizim → **Profillarni yangilash** (eski userlar uchun bir marta).

## Joiz muqobil va haftalik o‘zgarishlar (24.12.2026)

### 🔄 Shu sektordagi joizlar
- Shaxsiy chatda bitta NOJOIZ ticker javobi ostidagi tugma: shu sektordan 8 tagacha joiz aksiya.
- Avval botda ko‘p so‘ralganlar, keyin taniqli yirik kompaniyalar (`WELL_KNOWN_`, `Data.gs`; faqat tartib uchun, status bazadan).
  Savdo ro‘yxatida yo‘qlari ko‘rsatilmaydi. Tugma bazada sektori bor tickerlarda chiqadi.

### 📣 Haftalik xabar va kanal
- `/update` hammaga shu baza sanasidagi NOJOIZ → JOIZ va JOIZ → NOJOIZ o‘zgarishlarini yuboradi (har biridan 10 tagacha).
  Ma’lumot `History` varag‘idan olinadi, shuning uchun avval `/reload` qilsangiz ham yo‘qolmaydi. **Fayl nomidagi sana har hafta yangi bo‘lishi shart.**
- Kanal: botni kanalga admin qiling, keyin `/admin` → Tizim → Kanal → `@kanal`. Bitta sana uchun bitta post chiqadi.

## Mini App (24.12.2026)

- **Tekshirish:** hukm sakkiz qirrali yulduz (khatam) muhri bilan chiqadi: JOIZ to‘liq, NOJOIZ ochiq, ro‘yxatda yo‘q uzuq chiziqli.
  NOJOIZ’da shu sektordagi joizlar ko‘rinadi.
- **Portfel:** 50 tagacha ticker, joiz ulushi. Ro‘yxat telefonda qoladi, userning qatoriga yozilmaydi.
- **Kuzatuv:** `/mylist` bilan bitta ro‘yxat. Faqat Telegram imzosi (`initData`) bilan ochiladi; imzo kelmasa botga yo‘naltiradi.
- **O‘zgarishlar:** joriy baza sanasidagi joiz bo‘lgan va joizlikdan chiqqanlar.
- **Tezlik:** birinchi harf yozilganda shu harfdagi tickerlar olinadi, hukm telefonning o‘zida chiqadi; server sanani va hisobni qo‘shadi.
- Ranglar va shrift: `src/MiniApp.html` boshidagi o‘zgaruvchilar (`AdminPage.html` da ham shu ranglar). `src/` ni clasp bilan to‘g‘ridan-to‘g‘ri
  yuklasangiz shrift bo‘lmaydi (telefon shrifti ishlaydi), shuning uchun `dist/` ni yuklang.

## Webhook nazoratchisi (watchdog)

2026-yil 20-oktabr atrofida webhook tashqaridan o‘chirildi (`getWebhookInfo` → `url: ""`): Telegram xabarlarni
botga yubormay qo‘ydi, Mini App esa ishlayverdi, shuning uchun hech kim payqamadi. Endi `checkWebhook`
har 15 daqiqada tekshiradi: webhook yo‘q yoki boshqa manzilga o‘zgargan bo‘lsa, qayta o‘rnatadi (kutilayotgan
xabarlar saqlanadi) va adminga xabar yuboradi. Telegram yetkazib berishdagi xatolar ham adminga boradi
(bir xil muammo bo‘yicha 6 soatda bir marta). Token ishlamay qolsa, trigger xato bilan tugaydi va Google
egasiga e-mail yuboradi. `/health` webhook holatini ham ko‘rsatadi.

**Bot tokenini boshqa servisga (bot-konstruktor, n8n, Python skript) ulamang** — ular webhook’ni o‘chiradi.
