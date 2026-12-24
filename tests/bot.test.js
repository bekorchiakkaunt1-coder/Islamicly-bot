// Run: node tests/bot.test.js
// Loads Parser + Config + Data + Handlers (Apps Script services are never called) and
// checks the answer texts and the cache format, including the tradable-list warning.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const code = ['Parser.gs', 'Config.gs', 'I18n.gs', 'Data.gs', 'Users.gs', 'Handlers.gs', 'Watch.gs', 'History.gs', 'Stats.gs'].map(read).join('\n');
const api = vm.runInNewContext(code + '\n;({ formatResults_: (r, l, h) => formatResults_(r, l || "uz", h), resolveEntry_, packLetter_, unpackLetter_, ' +
  'notTradable_, TEXTS, STATUS_WORDS, STATUS, formatWatchAlert_, toggleKeyboard_, normalizeLang_, defaultLang_ })');
const {
  formatResults_, resolveEntry_, packLetter_, unpackLetter_, notTradable_, TEXTS, STATUS_WORDS, STATUS,
  formatWatchAlert_, toggleKeyboard_, normalizeLang_, defaultLang_,
} = api;
const TEXT = TEXTS.uz;
const plain = (x) => JSON.parse(JSON.stringify(x));

const res = (ticker, status, company, tradable) => {
  const r = { ticker, status, company, variants: [{ status, company }] };
  if (tradable !== undefined) r.tradable = tradable;
  return r;
};

const cases = [
  ['one halal + tradable ticker: plain answer, no warning', () => {
    assert.equal(formatResults_([res('NVDA', 'HALAL', 'NVIDIA Corp', true)]), '✅ NVDA — JOIZ\nNVIDIA Corp');
  }],
  ['one halal ticker, no tradable list known: plain answer', () => {
    assert.equal(formatResults_([res('NVDA', 'HALAL', 'NVIDIA Corp')]), '✅ NVDA — JOIZ\nNVIDIA Corp');
  }],
  ['one halal ticker missing from the tradable list: JOIZ + warning', () => {
    const t = formatResults_([res('XYZ', 'HALAL', 'Company Inc', false)]);
    assert.equal(t, '✅ XYZ — JOIZ\nCompany Inc\n\n' + TEXT.TRADE_WARN);
    assert.match(t, /Yahoo tekshiruvidan o‘tmagan/);
  }],
  ['nojoiz / not found are never given the tradable warning', () => {
    assert.equal(formatResults_([res('JPM', 'NOT_HALAL', 'JPMorgan', false)]), '❌ JPM — NOJOIZ\nJPMorgan');
    assert.ok(!formatResults_([res('QQQQ', 'NOT_FOUND', '')]).includes(TEXT.TRADE_WARN));
  }],
  ['several tickers: ⚠️ after the answer and one note at the end', () => {
    const t = formatResults_([
      res('TTD', 'HALAL', 'Trade Desk Inc', true),
      res('XYZ', 'HALAL', 'Company Inc', false),
      res('ABC', 'HALAL', 'Other Inc', false),
      res('JPM', 'NOT_HALAL', 'JPMorgan', undefined),
    ]);
    assert.equal(t, [
      TEXT.RESULT_HEADER, '',
      '✅ TTD — JOIZ · Trade Desk Inc',
      '✅ XYZ — JOIZ ⚠️ · Company Inc',
      '✅ ABC — JOIZ ⚠️ · Other Inc',
      '❌ JPM — NOJOIZ · JPMorgan', '',
      TEXT.TRADE_WARN_MANY,
    ].join('\n'));
  }],
  ['several tickers, both notes: not found first, then tradable', () => {
    const t = formatResults_([res('XYZ', 'HALAL', 'Company Inc', false), res('QQQQ', 'NOT_FOUND', '')]);
    assert.ok(t.indexOf(TEXT.NOT_FOUND_NOTE_MANY) < t.indexOf(TEXT.TRADE_WARN_MANY));
  }],
  ['several tickers without any missing one: no note', () => {
    const t = formatResults_([res('A', 'HALAL', 'a', true), res('B', 'HALAL', 'b', true)]);
    assert.ok(!t.includes('⚠️'));
  }],
  ['resolveEntry_ keeps tradable for one status, drops it for a conflict', () => {
    assert.equal(resolveEntry_([{ status: 'HALAL', company: 'x', tradable: false }]).tradable, false);
    assert.ok(!('tradable' in plain(resolveEntry_([{ status: 'HALAL', company: 'x' }]))));
    const c = resolveEntry_([{ status: 'HALAL', company: 'a', tradable: false }, { status: 'NOT_HALAL', company: 'b' }]);
    assert.equal(c.status, STATUS.CONFLICT);
    assert.equal(notTradable_(c), false);
  }],
  ['cache lines round-trip tradable true / false / unknown', () => {
    const map = {
      A: [{ status: 'HALAL', company: 'Alpha', tradable: true }],
      B: [{ status: 'HALAL', company: 'Beta', tradable: false }],
      C: [{ status: 'HALAL', company: 'Gamma' }],
      D: [{ status: 'NOT_HALAL', company: 'Delta' }, { status: 'HALAL', company: 'Delta Two', tradable: false }],
    };
    assert.deepEqual(plain(unpackLetter_(packLetter_(map))), plain(map));
    // Cache written before this change: 3 columns -> unknown, no warning.
    assert.deepEqual(plain(unpackLetter_('AAPL\tH\tApple Inc')), { AAPL: [{ status: 'HALAL', company: 'Apple Inc' }] });
  }],
  ['Russian answers use Russian words and notes', () => {
    assert.equal(formatResults_([res('NVDA', 'HALAL', 'NVIDIA Corp', true)], 'ru'), '✅ NVDA — ХАЛЯЛЬ\nNVIDIA Corp');
    assert.equal(formatResults_([res('XYZ', 'HALAL', 'Company Inc', false)], 'ru'),
      '✅ XYZ — ХАЛЯЛЬ\nCompany Inc\n\n' + TEXTS.ru.TRADE_WARN);
    assert.match(formatResults_([res('QQQQ', 'NOT_FOUND', '')], 'ru'), /НЕТ В СПИСКЕ[\s\S]*islamicly\.com/);
  }],
  ['name results always use the list layout with the given header', () => {
    const t = formatResults_([res('AAPL', 'HALAL', 'Apple Inc', true)], 'uz', TEXT.NAME_HEADER);
    assert.equal(t, TEXT.NAME_HEADER + '\n\n✅ AAPL — JOIZ · Apple Inc');
  }],
  ['every text key exists in both languages with the same kind', () => {
    const uz = TEXTS.uz;
    const ru = TEXTS.ru;
    assert.deepEqual(Object.keys(ru).sort(), Object.keys(uz).sort());
    Object.keys(uz).forEach((k) => assert.equal(typeof ru[k], typeof uz[k], k));
    assert.deepEqual(Object.keys(STATUS_WORDS.ru).sort(), Object.keys(STATUS_WORDS.uz).sort());
    assert.deepEqual(TEXTS.ru.COMMANDS.map((c) => c[0]), TEXTS.uz.COMMANDS.map((c) => c[0]));
    // Telegram: command descriptions 3..256 chars, commands lower-case a-z0-9_.
    LANGS_OK(TEXTS.uz.COMMANDS.concat(TEXTS.ru.COMMANDS));
    assert.ok(TEXTS.uz.SHORT_DESCRIPTION.length <= 120 && TEXTS.ru.SHORT_DESCRIPTION.length <= 120);
    assert.ok(TEXTS.uz.DESCRIPTION.length <= 512 && TEXTS.ru.DESCRIPTION.length <= 512);
  }],
  ['START mentions inline mode only when the bot username is known', () => {
    assert.match(TEXTS.uz.START('Islamiclybot'), /@Islamiclybot TTD/);
    assert.ok(!TEXTS.ru.START(null).includes('@'));
  }],
  ['language helpers', () => {
    assert.equal(defaultLang_('ru'), 'ru');
    assert.equal(defaultLang_('uk'), 'ru');
    assert.equal(defaultLang_('uz'), 'uz');
    assert.equal(defaultLang_('en'), 'uz');
    assert.equal(defaultLang_(undefined), 'uz');
    assert.equal(normalizeLang_('RU'), 'ru');
    assert.equal(normalizeLang_('русский'), 'ru');
    assert.equal(normalizeLang_('o‘zbek'), 'uz');
    assert.equal(normalizeLang_('uz'), 'uz');
    assert.equal(normalizeLang_('en'), null);
  }],
  ['watch alert lists only the user\'s changed tickers, in their language', () => {
    const changes = { TTD: ['N', 'H'], XYZ: ['H', 'X'], ZZZ: ['H', 'N'] };
    assert.equal(formatWatchAlert_(changes, ['TTD', 'XYZ', 'AAPL'], 'uz', '06.10.2026'),
      TEXT.WATCH_ALERT_HEADER('06.10.2026') + '\n\n✅ TTD: NOJOIZ → JOIZ\n⚠️ XYZ: JOIZ → RO‘YXATDA YO‘Q\n\n' + TEXT.WATCH_ALERT_FOOTER);
    assert.match(formatWatchAlert_(changes, ['ZZZ'], 'ru', '06.10.2026'), /❌ ZZZ: ХАЛЯЛЬ → НЕ ХАЛЯЛЬ/);
    assert.equal(formatWatchAlert_(changes, ['AAPL'], 'uz', 'x'), null);
  }],
  ['watch button toggles between add and remove', () => {
    assert.deepEqual(plain(toggleKeyboard_('TTD', false, 'uz')),
      [[{ text: TEXT.WATCH_BTN, callback_data: 'w:TTD' }, { text: TEXT.SHARE_BTN, switch_inline_query: 'TTD' }]]);
    assert.deepEqual(plain(toggleKeyboard_('BRK.B', true, 'ru')),
      [[{ text: TEXTS.ru.UNWATCH_BTN, callback_data: 'u:BRK.B' }, { text: TEXTS.ru.SHARE_BTN, switch_inline_query: 'BRK.B' }]]);
  }],
];

function LANGS_OK(cmds) {
  cmds.forEach(([c, d]) => {
    assert.match(c, /^[a-z0-9_]{1,32}$/);
    assert.ok(d.length >= 3 && d.length <= 256, d);
  });
}

let failed = 0;
for (const [name, fn] of cases) {
  try {
    fn();
    console.log('ok   ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + err.message);
  }
}
if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
