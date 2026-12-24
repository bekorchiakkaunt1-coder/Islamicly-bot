/**
 * User-facing texts in Uzbek (uz, default) and Russian (ru).
 * Admin-only messages stay in Uzbek (Admin.gs).
 *
 * Language of a chat: the Lang column of the Users sheet (/lang changes it).
 * A new private chat starts with the Telegram app language (ru/uk/be/kk -> ru,
 * everything else -> uz); a group starts with uz.
 */

const LANGS = Object.freeze(['uz', 'ru']);

const STATUS_WORDS = Object.freeze({
  uz: Object.freeze({
    HALAL: 'JOIZ',
    NOT_HALAL: 'NOJOIZ',
    DOUBTFUL: 'SHUBHALI',
    NOT_FOUND: 'RO‘YXATDA YO‘Q',
    CONFLICT: '2 XIL KOMPANIYA',
  }),
  ru: Object.freeze({
    HALAL: 'ХАЛЯЛЬ',
    NOT_HALAL: 'НЕ ХАЛЯЛЬ',
    DOUBTFUL: 'СОМНИТЕЛЬНО',
    NOT_FOUND: 'НЕТ В СПИСКЕ',
    CONFLICT: '2 РАЗНЫЕ КОМПАНИИ',
  }),
});

const TEXTS = Object.freeze({
  uz: Object.freeze({
    START: (bot) =>
      'Assalomu alaykum! Joiz Tekshiruv botiga xush kelibsiz 🕌\n\n' +
      'Ticker yoki kompaniya nomini yozing — Islamicly ro‘yxati bo‘yicha joiz yoki nojoizligini darhol aytaman.\n\n' +
      'Yozish usullari:\nTTD\n$TTD\n#TTD#\n/check TTD\nApple — kompaniya nomi\n\n' +
      'Bir nechta ticker (10 tagacha):\nTTD, AAPL, MSFT\n\n' +
      '🔔 Kuzatuv: /watch TTD — status o‘zgarsa xabar beraman. Ro‘yxatingiz: /mylist\n' +
      '💼 Portfel: /portfolio TTD AAPL MSFT … (50 tagacha)\n' +
      '📜 Status tarixi: /history TTD\n' +
      (bot ? `💬 Istalgan chatda: @${bot} TTD\n` : '') +
      '🌐 Til / Язык: /lang',
    NOT_FOUND_NOTE:
      'Bu ticker Islamicly ro‘yxatida topilmadi.\n' +
      'Bu uning nojoiz ekanini anglatmaydi — islamicly.com’da alohida tekshiring.',
    NOT_FOUND_NOTE_MANY:
      '⚠️ Ro‘yxatda yo‘q ticker nojoiz degani emas — islamicly.com’da alohida tekshiring.',
    CONFLICT_NOTE: 'Bu ticker ro‘yxatda ikki kompaniyada uchraydi. Sizga keraklisini kompaniya nomi bo‘yicha aniqlang.',
    TRADE_WARN:
      '⚠️ Islamicly bo‘yicha joiz, lekin savdo qilinadigan aksiyalar ro‘yxatiga kirmagan (Yahoo tekshiruvidan o‘tmagan). ' +
      'Likvidlik yoki savdo imkoniyati cheklangan bo‘lishi mumkin. Sotib olishdan oldin o‘zingiz tekshiring.',
    TRADE_WARN_MANY:
      '⚠️ Joiz, lekin savdo qilinadigan aksiyalar ro‘yxatida yo‘q — savdo imkoniyati cheklangan bo‘lishi mumkin. ' +
      'Sotib olishdan oldin o‘zingiz tekshiring.',
    TRADE_SHORT: '⚠️ savdo ro‘yxatida yo‘q',
    RESULT_HEADER: '📋 NATIJA',
    NAME_HEADER: '🔎 Nom bo‘yicha topildi:',
    NO_TICKER: '❌ Ticker topilmadi. Masalan: TTD, $TTD, /check TTD yoki kompaniya nomi: Apple',
    TOO_MANY: () => `⚠️ Bir xabarda ko‘pi bilan ${INPUT.MAX_TICKERS} ta ticker yuboring.`,
    TEMP_ERROR: '⚠️ Vaqtinchalik xatolik. Birozdan keyin qayta urinib ko‘ring.',
    MINI_APP_BUTTON: '🔎 Ilovani ochish',
    DB_UPDATED: (meta) => '✅ Ro‘yxat yangilandi\n' + `📅 Sana: ${databaseDate_(meta)}`,
    DIGEST_UP: (n) => `🟢 Joiz bo‘ldi (${n})`,
    DIGEST_DOWN: (n) => `🔴 Joizlikdan chiqdi (${n})`,
    DIGEST_MORE: (n) => ` … yana ${n} ta`,
    DIGEST_FOOTER: 'Status o‘zgarganda xabar olish: /watch TTD',
    ALT_BTN: '🔄 Shu sektordagi joizlar',
    ALT_HEADER: (t, sector) => `🔄 ${t} bilan bir sektordagi joiz aksiyalar (${sector}):`,
    ALT_FOOTER: 'ℹ️ Faqat sektori bir xil. Bu sotib olish tavsiyasi emas.',
    ALT_NONE: (t) => `${t} sektoridan taniqli joiz aksiya topilmadi.`,
    SEARCH_USAGE: 'Kompaniya nomini yozing: /search apple',
    SEARCH_NONE: '❌ Bu nom bo‘yicha kompaniya topilmadi.',

    WATCH_BTN: '🔔 Kuzatish',
    UNWATCH_BTN: '🔕 Kuzatuvdan olish',
    WATCH_USAGE: 'Kuzatuvga qo‘shish: /watch TTD AAPL\nOlib tashlash: /unwatch TTD\nRo‘yxat: /mylist',
    WATCH_ADDED: (list, n, max) =>
      `🔔 Kuzatuvga qo‘shildi: ${list}\nJami: ${n}/${max}. Status o‘zgarsa, sizga xabar beraman.`,
    WATCH_NOTHING_NEW: 'Bu tickerlar allaqachon ro‘yxatingizda. Ro‘yxat: /mylist',
    WATCH_FULL: (max) => `⚠️ Kuzatuv ro‘yxati to‘ldi (${max} ta). Avval /unwatch bilan ba’zilarini olib tashlang.`,
    WATCH_REMOVED: (list, n) => `🔕 Olib tashlandi: ${list}\nQoldi: ${n}`,
    WATCH_NOT_IN: 'Bu tickerlar ro‘yxatingizda yo‘q. Ro‘yxat: /mylist',
    WATCH_EMPTY: 'Kuzatuv ro‘yxatingiz bo‘sh.\nQo‘shish: /watch TTD — status o‘zgarsa xabar beraman.',
    WATCH_LIST_HEADER: (n, max, date) => `🔔 Kuzatuv ro‘yxatingiz (${n}/${max})\n📅 Baza: ${date}`,
    WATCH_LIST_FOOTER: 'Olib tashlash uchun pastdagi tugmani bosing yoki /unwatch TTD yozing.',
    WATCH_PRIVATE_ONLY: 'Kuzatuv faqat bot bilan shaxsiy chatda ishlaydi.',
    WATCH_ALERT_HEADER: (date) => `🔔 Kuzatuvingizdagi aksiyalar statusi o‘zgardi\n📅 Baza: ${date}`,
    WATCH_ALERT_FOOTER: 'Ro‘yxatingiz: /mylist',
    CB_ADDED: (t) => `🔔 ${t} kuzatuvga qo‘shildi`,
    CB_REMOVED: (t) => `🔕 ${t} kuzatuvdan olindi`,
    CB_ALREADY: (t) => `${t} allaqachon kuzatuvda`,

    LANG_PROMPT: '🌐 Tilni tanlang / Выберите язык:',
    LANG_SET: '✅ Til: o‘zbekcha',
    LANG_GROUP_ADMIN: 'Guruh tilini faqat guruh adminlari o‘zgartira oladi.',

    SHARE_BTN: '📤 Ulashish',
    SINCE: (word, date) => `📅 ${date} dan beri ${word}`,
    HISTORY_USAGE: 'Ticker status tarixi: /history TTD',
    HISTORY_HEADER: (t) => `📜 ${t} — status tarixi`,
    HISTORY_NOW: (line) => `Hozir: ${line}`,
    HISTORY_NONE: (start) => `O‘zgarish qayd etilmagan. Tarix ${start} dan yuritiladi.`,
    PORTFOLIO_USAGE:
      'Portfelingizdagi tickerlarni yuboring (50 tagacha):\n/portfolio TTD AAPL MSFT NVDA\n\n' +
      'Yoki shunchaki 10 tadan ko‘p tickerni bitta xabarda yozing.',
    PORTFOLIO_TOO_MANY: () => `⚠️ Portfel tekshiruvida ko‘pi bilan ${INPUT.MAX_PORTFOLIO} ta ticker.`,
    PORTFOLIO_HEADER: (n) => `💼 PORTFEL TAHLILI (${n} ta)`,
    PORTFOLIO_SHARE: (pct) => `Joiz ulushi (soni bo‘yicha): ${pct}%`,
    PORTFOLIO_NOT_TRADABLE: 'Joiz, lekin savdo ro‘yxatida yo‘q',
    RATE_LIMIT: '⏳ Juda ko‘p so‘rov. Bir daqiqadan keyin qayta urinib ko‘ring.',
    GATE_TEXT: (list) =>
      `🔒 ${list} natijasini ko‘rish uchun botni ishga tushiring — Start bosishingiz bilan natijani shaxsiy chatda yuboraman.`,
    GATE_BUTTON: '▶️ Botni ishga tushirish',
    INLINE_GATE: '▶️ Natija uchun botni ishga tushiring',

    PRIVACY:
      '🔐 Maxfiylik\n\n' +
      'Bot siz haqingizda saqlaydi: Telegram ID, ism, @username, til, Premium belgisi, birinchi va oxirgi foydalanish vaqti, ' +
      'qayerdan kelganingiz, so‘rovlar soni, oxirgi 10 ta tekshirilgan ticker, kuzatuv ro‘yxatingiz va adminning izohi.\n\n' +
      'Saqlanmaydi: xabarlaringiz matni, to‘liq so‘rovlar tarixi, telefon raqamingiz.\n\n' +
      'Bu ma’lumotni faqat bot admini ko‘radi. U botni yaxshilash va siz bilan bog‘lanish uchun kerak.',
    ADMIN_MESSAGE: (html) => `✉️ Bot adminidan xabar\n\n${html}\n\nJavob berish uchun shu xabarga reply qiling.`,
    ADMIN_REPLY_SENT: '✅ Javobingiz adminga yuborildi.',

    INLINE_BUTTON: 'Botni ochish',
    INLINE_ALL: (n) => `📋 Hammasi (${n} ta)`,

    COMMANDS: [
      ['start', 'Botni ishga tushirish'],
      ['check', 'Tickerni tekshirish: /check TTD'],
      ['search', 'Kompaniya nomi bilan qidirish'],
      ['watch', 'Kuzatuvga qo‘shish: /watch TTD'],
      ['unwatch', 'Kuzatuvdan olib tashlash'],
      ['mylist', 'Kuzatuv ro‘yxatim'],
      ['portfolio', 'Portfelni tekshirish (50 tagacha)'],
      ['history', 'Ticker status tarixi: /history TTD'],
      ['lang', 'Til / Язык'],
      ['privacy', 'Qanday ma’lumot saqlanadi'],
      ['help', 'Qanday ishlatish'],
    ],
    DESCRIPTION:
      '🕌 Joiz Tekshiruv — AQSh aksiyalarining joizligini Islamicly ro‘yxati bo‘yicha tekshiradi.\n\n' +
      'Ticker yoki kompaniya nomini yozing: TTD, $TTD, Apple',
    SHORT_DESCRIPTION: 'AQSh aksiyalari joizligini Islamicly ro‘yxati bo‘yicha tekshirish',
  }),

  ru: Object.freeze({
    START: (bot) =>
      'Ассаламу алейкум! Добро пожаловать в бот Joiz Tekshiruv 🕌\n\n' +
      'Напишите тикер или название компании — сразу скажу, халяль ли акция по списку Islamicly.\n\n' +
      'Способы:\nTTD\n$TTD\n#TTD#\n/check TTD\nApple — название компании\n\n' +
      'Несколько тикеров (до 10):\nTTD, AAPL, MSFT\n\n' +
      '🔔 Отслеживание: /watch TTD — сообщу, если статус изменится. Ваш список: /mylist\n' +
      '💼 Портфель: /portfolio TTD AAPL MSFT … (до 50)\n' +
      '📜 История статуса: /history TTD\n' +
      (bot ? `💬 В любом чате: @${bot} TTD\n` : '') +
      '🌐 Til / Язык: /lang',
    NOT_FOUND_NOTE:
      'Этого тикера нет в списке Islamicly.\n' +
      'Это не значит, что акция не халяль — проверьте отдельно на islamicly.com.',
    NOT_FOUND_NOTE_MANY:
      '⚠️ Отсутствие в списке не значит «не халяль» — проверьте отдельно на islamicly.com.',
    CONFLICT_NOTE: 'Этот тикер встречается в списке у двух компаний. Определите нужную по названию компании.',
    TRADE_WARN:
      '⚠️ По Islamicly — халяль, но акция не входит в список торгуемых (не прошла проверку Yahoo). ' +
      'Ликвидность или возможность торговли могут быть ограничены. Проверьте сами перед покупкой.',
    TRADE_WARN_MANY:
      '⚠️ Халяль, но нет в списке торгуемых акций — возможность торговли может быть ограничена. ' +
      'Проверьте сами перед покупкой.',
    TRADE_SHORT: '⚠️ нет в списке торгуемых',
    RESULT_HEADER: '📋 РЕЗУЛЬТАТ',
    NAME_HEADER: '🔎 Найдено по названию:',
    NO_TICKER: '❌ Тикер не найден. Например: TTD, $TTD, /check TTD или название компании: Apple',
    TOO_MANY: () => `⚠️ Отправляйте не больше ${INPUT.MAX_TICKERS} тикеров в одном сообщении.`,
    TEMP_ERROR: '⚠️ Временная ошибка. Попробуйте чуть позже.',
    MINI_APP_BUTTON: '🔎 Открыть приложение',
    DB_UPDATED: (meta) => '✅ Список обновлён\n' + `📅 Дата: ${databaseDate_(meta)}`,
    DIGEST_UP: (n) => `🟢 Стали халяль (${n})`,
    DIGEST_DOWN: (n) => `🔴 Перестали быть халяль (${n})`,
    DIGEST_MORE: (n) => ` … ещё ${n}`,
    DIGEST_FOOTER: 'Получать сообщение при смене статуса: /watch TTD',
    ALT_BTN: '🔄 Халяль из этого сектора',
    ALT_HEADER: (t, sector) => `🔄 Халяль акции из того же сектора, что ${t} (${sector}):`,
    ALT_FOOTER: 'ℹ️ Совпадает только сектор. Это не рекомендация к покупке.',
    ALT_NONE: (t) => `Известных халяль акций из сектора ${t} не нашлось.`,
    SEARCH_USAGE: 'Напишите название компании: /search apple',
    SEARCH_NONE: '❌ Компания с таким названием не найдена.',

    WATCH_BTN: '🔔 Отслеживать',
    UNWATCH_BTN: '🔕 Не отслеживать',
    WATCH_USAGE: 'Добавить: /watch TTD AAPL\nУдалить: /unwatch TTD\nСписок: /mylist',
    WATCH_ADDED: (list, n, max) =>
      `🔔 Добавлено в отслеживание: ${list}\nВсего: ${n}/${max}. Если статус изменится, я сообщу.`,
    WATCH_NOTHING_NEW: 'Эти тикеры уже в вашем списке. Список: /mylist',
    WATCH_FULL: (max) => `⚠️ Список отслеживания заполнен (${max}). Сначала удалите часть через /unwatch.`,
    WATCH_REMOVED: (list, n) => `🔕 Удалено: ${list}\nОсталось: ${n}`,
    WATCH_NOT_IN: 'Этих тикеров нет в вашем списке. Список: /mylist',
    WATCH_EMPTY: 'Ваш список отслеживания пуст.\nДобавить: /watch TTD — сообщу, если статус изменится.',
    WATCH_LIST_HEADER: (n, max, date) => `🔔 Ваш список отслеживания (${n}/${max})\n📅 База: ${date}`,
    WATCH_LIST_FOOTER: 'Чтобы удалить, нажмите кнопку ниже или напишите /unwatch TTD.',
    WATCH_PRIVATE_ONLY: 'Отслеживание работает только в личном чате с ботом.',
    WATCH_ALERT_HEADER: (date) => `🔔 Изменился статус акций из вашего списка\n📅 База: ${date}`,
    WATCH_ALERT_FOOTER: 'Ваш список: /mylist',
    CB_ADDED: (t) => `🔔 ${t} добавлен в отслеживание`,
    CB_REMOVED: (t) => `🔕 ${t} удалён из отслеживания`,
    CB_ALREADY: (t) => `${t} уже отслеживается`,

    LANG_PROMPT: '🌐 Tilni tanlang / Выберите язык:',
    LANG_SET: '✅ Язык: русский',
    LANG_GROUP_ADMIN: 'Язык группы могут менять только админы группы.',

    SHARE_BTN: '📤 Поделиться',
    SINCE: (word, date) => `📅 ${word} с ${date}`,
    HISTORY_USAGE: 'История статуса тикера: /history TTD',
    HISTORY_HEADER: (t) => `📜 ${t} — история статуса`,
    HISTORY_NOW: (line) => `Сейчас: ${line}`,
    HISTORY_NONE: (start) => `Изменений не было. История ведётся с ${start}.`,
    PORTFOLIO_USAGE:
      'Отправьте тикеры из вашего портфеля (до 50):\n/portfolio TTD AAPL MSFT NVDA\n\n' +
      'Или просто напишите больше 10 тикеров в одном сообщении.',
    PORTFOLIO_TOO_MANY: () => `⚠️ В проверке портфеля не больше ${INPUT.MAX_PORTFOLIO} тикеров.`,
    PORTFOLIO_HEADER: (n) => `💼 АНАЛИЗ ПОРТФЕЛЯ (${n})`,
    PORTFOLIO_SHARE: (pct) => `Доля халяль (по количеству): ${pct}%`,
    PORTFOLIO_NOT_TRADABLE: 'Халяль, но нет в списке торгуемых',
    RATE_LIMIT: '⏳ Слишком много запросов. Попробуйте через минуту.',
    GATE_TEXT: (list) =>
      `🔒 Чтобы увидеть результат по ${list}, запустите бота — после нажатия «Start» пришлю результат в личный чат.`,
    GATE_BUTTON: '▶️ Запустить бота',
    INLINE_GATE: '▶️ Запустите бота, чтобы увидеть результат',

    PRIVACY:
      '🔐 Конфиденциальность\n\n' +
      'Бот хранит о вас: Telegram ID, имя, @username, язык, отметку Premium, время первого и последнего использования, ' +
      'откуда вы пришли, количество запросов, последние 10 проверенных тикеров, список отслеживания и заметку админа.\n\n' +
      'Не хранится: текст сообщений, полная история запросов, номер телефона.\n\n' +
      'Эти данные видит только админ бота. Они нужны, чтобы улучшать бота и связываться с вами.',
    ADMIN_MESSAGE: (html) => `✉️ Сообщение от админа бота\n\n${html}\n\nЧтобы ответить, сделайте reply на это сообщение.`,
    ADMIN_REPLY_SENT: '✅ Ваш ответ отправлен админу.',

    INLINE_BUTTON: 'Открыть бота',
    INLINE_ALL: (n) => `📋 Все (${n})`,

    COMMANDS: [
      ['start', 'Запустить бота'],
      ['check', 'Проверить тикер: /check TTD'],
      ['search', 'Поиск по названию компании'],
      ['watch', 'Отслеживать: /watch TTD'],
      ['unwatch', 'Убрать из отслеживания'],
      ['mylist', 'Мой список отслеживания'],
      ['portfolio', 'Проверить портфель (до 50)'],
      ['history', 'История статуса: /history TTD'],
      ['lang', 'Til / Язык'],
      ['privacy', 'Какие данные хранятся'],
      ['help', 'Как пользоваться'],
    ],
    DESCRIPTION:
      '🕌 Joiz Tekshiruv — проверяет, халяль ли акции США, по списку Islamicly.\n\n' +
      'Напишите тикер или название компании: TTD, $TTD, Apple',
    SHORT_DESCRIPTION: 'Проверка акций США на халяль по списку Islamicly',
  }),
});

function tx_(lang) {
  return TEXTS[lang] || TEXTS.uz;
}

function statusWord_(status, lang) {
  return (STATUS_WORDS[lang] || STATUS_WORDS.uz)[status];
}

/** Telegram app language -> bot language. */
function defaultLang_(languageCode) {
  return /^(ru|uk|be|kk)/i.test(String(languageCode || '')) ? 'ru' : 'uz';
}

function normalizeLang_(s) {
  const l = String(s || '').toLowerCase().trim();
  if (/^(ru|рус|rus)/.test(l)) return 'ru';
  if (/^(uz|o‘z|o'z|oz|uzb|ўз)/.test(l)) return 'uz';
  return null;
}
