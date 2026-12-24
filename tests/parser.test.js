// Run: node tests/parser.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'Parser.gs'), 'utf8');
const api = vm.runInNewContext(
  code + '\n;({ parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, parseIslamiclyDump, looksLikeIslamiclyDump, diffIndexes, applyTradable, tradableExtras, extractFileDate, csvLatestDate, nameScore, nameQueryLength, ' +
  'bumpCounts, topCounts, isoWeek, watchChanges, changesOfDate, STATUS })',
);
const {
  parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, parseIslamiclyDump, looksLikeIslamiclyDump,
  diffIndexes, applyTradable, tradableExtras, extractFileDate, csvLatestDate, nameScore, nameQueryLength,
  bumpCounts, topCounts, isoWeek, watchChanges, changesOfDate, STATUS,
} = api;
const plain = (x) => JSON.parse(JSON.stringify(x));

const priv = (text) => plain(parseTickers(text, 'private'));
const grp = (text) => plain(parseTickers(text, 'group'));
const ok = (...tickers) => ({ tickers });

const cases = [
  ['private chat: every documented format', () => {
    assert.deepEqual(priv('TTD'), ok('TTD'));
    assert.deepEqual(priv('ttd'), ok('TTD'));
    assert.deepEqual(priv('$TTD'), ok('TTD'));
    assert.deepEqual(priv('#TTD#'), ok('TTD'));
    assert.deepEqual(priv('#ttd'), ok('TTD'));
    assert.deepEqual(priv('TTD, AAPL, MSFT'), ok('TTD', 'AAPL', 'MSFT'));
    assert.deepEqual(priv('TTD AAPL MSFT'), ok('TTD', 'AAPL', 'MSFT'));
    assert.deepEqual(priv('#TTD, AAPL#'), ok('TTD', 'AAPL'));
    assert.deepEqual(priv('#wing\nUamy\nTtd\n#'), ok('WING', 'UAMY', 'TTD'));
    assert.deepEqual(priv('$ttd $aapl'), ok('TTD', 'AAPL'));
    assert.deepEqual(priv('brk-b'), ok('BRK.B'));
  }],
  ['private chat: duplicates are checked once', () => {
    assert.deepEqual(priv('ttd TTD $ttd'), ok('TTD'));
    assert.deepEqual(priv('#TTD, ttd, AAPL#'), ok('TTD', 'AAPL'));
  }],
  ['private chat: no ticker -> error none', () => {
    assert.deepEqual(priv('salom qalaysan'), { error: 'none' });
    assert.deepEqual(priv('narxi $5 edi'), { error: 'none' });
    assert.deepEqual(priv('###'), { error: 'none' });
    assert.deepEqual(priv('123'), { error: 'none' });
    assert.deepEqual(priv('?'), { error: 'none' });
  }],
  ['private chat: a plain word that looks like a ticker is checked', () => {
    assert.deepEqual(priv('salom'), ok('SALOM'));
  }],
  ['more than 10 unique tickers -> error too_many', () => {
    const eleven = 'A B C D E F G H I J K';
    assert.deepEqual(priv(eleven), { error: 'too_many' });
    assert.deepEqual(priv('#' + eleven + '#'), { error: 'too_many' });
    assert.deepEqual(priv('A B C D E F G H I J'), ok('A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'));
    assert.deepEqual(priv('A A A A A A A A A A A A B'), ok('A', 'B'));
  }],
  ['text is cut at 300 characters', () => {
    const r = priv('#TTD ' + ' '.repeat(400) + 'AAPL#');
    assert.deepEqual(r, ok('TTD')); // closing '#' is cut, falls back to the hashtag rule
  }],
  ['group: ticker-only messages are answered', () => {
    assert.deepEqual(grp('$TTD'), ok('TTD'));
    assert.deepEqual(grp('$ttd'), ok('TTD'));
    assert.deepEqual(grp('#TTD#'), ok('TTD'));
    assert.deepEqual(grp('#TTD'), ok('TTD'));
    assert.deepEqual(grp('#ttd, aapl#'), ok('TTD', 'AAPL'));
    assert.deepEqual(grp('$nvda $ttd'), ok('NVDA', 'TTD'));
    assert.deepEqual(grp('$OLMA'), ok('OLMA')); // marked: everyday word is still checked
  }],
  ['group: question words make it a request', () => {
    assert.deepEqual(grp('TTD halolmi?'), ok('TTD'));
    assert.deepEqual(grp('$nvda joizmi'), ok('NVDA'));
    assert.deepEqual(grp('joizmi AAPL'), ok('AAPL'));
    assert.deepEqual(grp('RMIX halolmi'), ok('RMIX'));
    assert.deepEqual(grp('TTD?'), ok('TTD'));
    assert.deepEqual(grp('xyzq joiz?'), ok('XYZQ'));
  }],
  ['group: plain tickers are soft (answered only if found)', () => {
    const soft = (...tickers) => ({ tickers, soft: true });
    assert.deepEqual(grp('Ttd'), soft('TTD'));
    assert.deepEqual(grp('Dow'), soft('DOW'));
    assert.deepEqual(grp('TTD AAPL'), soft('TTD', 'AAPL'));
    assert.deepEqual(grp('TTD, AAPL, MSFT'), soft('TTD', 'AAPL', 'MSFT'));
  }],
  ['group: conversation is ignored, even with $ or #', () => {
    assert.equal(grp('Sen $ttd olasanmi'), null);
    assert.equal(grp('$nvda kotariladimi'), null);
    assert.equal(grp('U #rmix# ni olmadi you okalar Nima sabab bunga'), null);
    assert.equal(grp('Sen Nimaga #uamy aksiyani olmadi'), null);
    assert.equal(grp('Boshqa hamma jamoalar ertaga $AZI aksiyasini oladimi'), null);
    assert.equal(grp('Men ttd olaman'), null);
    assert.equal(grp('Nimaga nvda olmadi'), null);
    assert.equal(grp('Nvda kotariladimi'), null);
    assert.equal(grp('men bugun $ttd oldim'), null);
    assert.equal(grp('TTD olma'), null);
    assert.equal(grp('ha TTD'), null);
    assert.equal(grp('salom hammaga'), null);
    assert.equal(grp('narxi $5 edi'), null);
    assert.equal(grp('bugun #news bor'), null);
    assert.equal(grp('#reklama'), null);
    assert.equal(grp('olma'), null);
    assert.equal(grp('aka rost'), null);
    assert.equal(grp('ok'), null);
    assert.equal(grp('A'), null);
    assert.equal(grp('?'), null);
    assert.equal(grp('halolmi?'), null);
    assert.equal(grp('/start'), null);
    assert.equal(grp('#123#'), null);
  }],
  ['group: more than 10 tickers -> error too_many', () => {
    assert.deepEqual(grp('$A $B $C $D $E $F $G $H $I $J $K'), { error: 'too_many' });
  }],
  ['private: question words are allowed', () => {
    assert.deepEqual(priv('TTD halolmi?'), ok('TTD'));
    assert.deepEqual(priv('joizmi nvda'), ok('NVDA'));
    assert.deepEqual(priv('halolmi'), { error: 'none' });
  }],
  ['normalizeTicker', () => {
    assert.equal(normalizeTicker(' ttd. '), 'TTD');
    assert.equal(normalizeTicker('$ttd'), 'TTD');
    assert.equal(normalizeTicker('123'), null);
    assert.equal(normalizeTicker('TOOLONG'), null);
    assert.equal(normalizeTicker('A1'), null);
  }],
  ['normalizeStatus', () => {
    assert.equal(normalizeStatus('Halal'), STATUS.HALAL);
    assert.equal(normalizeStatus('COMPLIANT'), STATUS.HALAL);
    assert.equal(normalizeStatus('✅'), STATUS.HALAL);
    assert.equal(normalizeStatus('Not Halal'), STATUS.NOT_HALAL);
    assert.equal(normalizeStatus('NOT_HALAL'), STATUS.NOT_HALAL);
    assert.equal(normalizeStatus('Non-Compliant'), STATUS.NOT_HALAL);
    assert.equal(normalizeStatus('halol emas'), STATUS.NOT_HALAL);
    assert.equal(normalizeStatus('Doubtful'), STATUS.DOUBTFUL);
    assert.equal(normalizeStatus('Questionable'), STATUS.DOUBTFUL);
    assert.equal(normalizeStatus(''), null);
    assert.equal(normalizeStatus('n/a'), null);
  }],
  ['parseStocksCsv: halal list without Status column', () => {
    // Same shape as stocks_cleaned_22.09.csv (rows parsed like Utilities.parseCsv).
    const r = plain(parseStocksCsv([
      ['Ticker', 'Company', 'Sector'],
      ['NVDA', 'NVIDIA Corp', 'Technology'],
      ['GILD', 'Gilead Sciences, Inc', 'Healthcare'],
      ['brk-b', 'Berkshire', 'Financial'],
      ['NVDA', 'NVIDIA Corp dup', 'Technology'],
      ['', '', ''],
      ['123', 'bad', 'x'],
    ]));
    assert.deepEqual(r.rows, [
      ['NVDA', 'HALAL', 'NVIDIA Corp dup', 'Technology'],
      ['GILD', 'HALAL', 'Gilead Sciences, Inc', 'Healthcare'],
      ['BRK.B', 'HALAL', 'Berkshire', 'Financial'],
    ]);
    assert.equal(r.skipped, 1);
    assert.equal(r.hasStatus, false);
  }],
  ['parseStocksCsv: with Status column, no ticker column', () => {
    const r = plain(parseStocksCsv([['Symbol', 'Compliance'], ['TSLA', 'Halal'], ['AHTE', 'Not Halal'], ['X', '?']]));
    assert.deepEqual(r.rows, [['TSLA', 'HALAL', '', ''], ['AHTE', 'NOT_HALAL', '', '']]);
    assert.equal(r.skipped, 1);
    assert.equal(r.hasStatus, true);
    assert.equal(parseStocksCsv([['Company', 'Sector']]), null);
  }],
  ['parseIslamiclyDump: real page copy (tests/fixtures/islamicly_sample.txt)', () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'islamicly_sample.txt'), 'utf8');
    assert.equal(looksLikeIslamiclyDump(text), true);
    const r = plain(parseIslamiclyDump(text));
    assert.equal(r.declared, 15);
    assert.equal(r.found, 15);
    assert.equal(r.skipped, 2); // CYn, AZNADR
    const by = {};
    r.rows.forEach(([t, s, c]) => (by[t] = (by[t] || []).concat([[s, c]])));
    assert.deepEqual(by.NVDA, [['HALAL', 'NVIDIA Corp']]);
    assert.deepEqual(by.DUO, [['NOT_HALAL', 'Fangdd Network Group Ltd (ADR)']]); // after a watchlist line
    assert.deepEqual(by.JPM, [['NOT_HALAL', 'JPMorgan Chase & Co']]);
    assert.deepEqual(by.GOOGL, [['HALAL', 'Alphabet Inc']]); // 5 letters are kept
    assert.equal(by['BRK.A'][0][0], 'NOT_HALAL'); // "BRK A"
    assert.equal(by['EVAC.U'][0][0], 'HALAL'); // "EVAC U"
    assert.deepEqual(by.DOW.map((v) => v[0]).sort(), ['HALAL', 'NOT_HALAL']); // two companies
    assert.equal(by.CRBG.length, 1); // listed twice with the same status
    assert.equal(by.CYN, undefined);
    assert.equal(by.AZNADR, undefined);
  }],
  ['looksLikeIslamiclyDump: CSV is not a dump', () => {
    assert.equal(looksLikeIslamiclyDump('Ticker,Company,Sector\nTTD,Trade Desk Inc,Technology\n'), false);
  }],
  ['extractFileDate: date from the file name', () => {
    assert.equal(extractFileDate('29.09.2026.txt'), '29.09.2026');
    assert.equal(extractFileDate('29.09.2026 toza baza.csv'), '29.09.2026');
    assert.equal(extractFileDate('stocks_cleaned_6.10.2026.csv'), '06.10.2026');
    assert.equal(extractFileDate('2026-09-29 baza.csv'), '29.09.2026');
    assert.equal(extractFileDate('baza.csv'), null);
    assert.equal(extractFileDate('29.092026.txt'), null);
    assert.equal(extractFileDate('31.13.2026.txt'), null);
    assert.equal(extractFileDate(''), null);
  }],
  ['csvLatestDate: newest Last_Updated value', () => {
    assert.equal(csvLatestDate([
      ['Ticker', 'Company', 'Sector', 'Last_Updated'],
      ['NVDA', 'NVIDIA', 'Tech', '2026-09-28 04:51'],
      ['AAPL', 'Apple', 'Tech', '2026-09-29 04:51'],
    ]), '29.09.2026');
    assert.equal(csvLatestDate([['Ticker', 'Company'], ['NVDA', 'NVIDIA']]), null);
    assert.equal(csvLatestDate([['Ticker', 'Last_Updated']]), null);
  }],
  ['applyTradable: flags only halal tickers, only when the list is known', () => {
    const rows = [['NVDA', 'HALAL', 'a', 's'], ['XYZ', 'HALAL', 'b', 's'], ['JPM', 'NOT_HALAL', 'c', 's']];
    assert.deepEqual(plain(applyTradable(rows, { NVDA: true, JPM: true })), [
      ['NVDA', 'HALAL', 'a', 's', 'Y'], ['XYZ', 'HALAL', 'b', 's', 'N'], ['JPM', 'NOT_HALAL', 'c', 's', ''],
    ]);
    assert.deepEqual(plain(applyTradable(rows, null)).map((r) => r[4]), ['', '', '']);
  }],
  ['tradableExtras: tradable tickers that are not halal in the main list', () => {
    const rows = [['NVDA', 'HALAL', '', ''], ['JPM', 'NOT_HALAL', '', '']];
    assert.deepEqual(plain(tradableExtras(rows, ['NVDA', 'JPM', 'ZZZ'])), ['JPM', 'ZZZ']);
    assert.deepEqual(plain(tradableExtras(rows, ['NVDA'])), []);
  }],
  ['nameScore: company names', () => {
    assert.equal(nameScore('apple', 'Apple Inc'), 100);
    assert.equal(nameScore('Apple', 'Apple Hospitality REIT Inc'), 90);
    assert.equal(nameScore('trade desk', 'The Trade Desk Inc'), 100);
    assert.equal(nameScore('nvid', 'NVIDIA Corp'), 80);
    assert.equal(nameScore('meta', 'Meta Platforms Inc'), 90);
    assert.equal(nameScore('berkshire hathaway', 'Berkshire Hathaway Inc'), 100);
    assert.equal(nameScore('johnson', 'Johnson & Johnson'), 90);
    assert.equal(nameScore('desk', 'The Trade Desk Inc'), 50);
    assert.equal(nameScore('xyz', 'Apple Inc'), 0);
    assert.equal(nameScore('inc', 'Apple Inc'), 0); // noise words alone match nothing
    assert.equal(nameQueryLength('the inc'), 0);
    assert.equal(nameQueryLength('ai'), 2);
  }],
  ['bumpCounts / topCounts: counting and the size cap', () => {
    let m = bumpCounts({}, ['TTD', 'AAPL', 'TTD'], 0);
    assert.deepEqual(plain(m), { TTD: 2, AAPL: 1 });
    m = bumpCounts(m, ['TTD'], 0);
    assert.deepEqual(plain(topCounts(m, 1)), [['TTD', 3]]);
    const many = {};
    for (let i = 0; i < 12; i++) many['T' + i] = i + 1;
    const capped = bumpCounts(many, ['T11'], 10);
    assert.equal(Object.keys(capped).length, 8);
    assert.equal(capped.T11, 13);
    assert.ok(!('T0' in capped));
  }],
  ['isoWeek', () => {
    assert.equal(isoWeek(new Date(2026, 10, 16)), '2026-W47');
    assert.equal(isoWeek(new Date(2026, 0, 1)), '2026-W01');
    assert.equal(isoWeek(new Date(2027, 0, 1)), '2026-W53');
  }],
  ['watchChanges: only watched tickers whose status changed', () => {
    const before = { TTD: 'NOT_HALAL', AAPL: 'HALAL', XYZ: 'HALAL' };
    const after = { TTD: 'HALAL', AAPL: 'HALAL', NEW: 'HALAL' };
    assert.deepEqual(plain(watchChanges(before, after, ['TTD', 'AAPL', 'XYZ', 'NEW', 'NONE'])),
      { TTD: ['N', 'H'], XYZ: ['H', 'X'], NEW: ['X', 'H'] });
  }],
  ['changesOfDate: net JOIZ <-> NOJOIZ of one date only', () => {
    const H = 'HALAL';
    const N = 'NOT_HALAL';
    const rows = [
      ['06.10.2026', 'OLD', H, N], // another week
      ['13.10.2026', 'UP', N, H], ['13.10.2026', 'DOWN', H, N],
      ['13.10.2026', 'GONE', H, 'NOT_FOUND'], ['13.10.2026', 'NEW', 'NOT_FOUND', H], ['13.10.2026', 'TWO', H, 'CONFLICT'],
      ['13.10.2026', 'FIX', H, N], ['13.10.2026', 'FIX', N, H], // corrected the same day
    ];
    assert.deepEqual(plain(changesOfDate(rows, '13.10.2026')), { up: ['UP'], down: ['DOWN'] });
    assert.deepEqual(plain(changesOfDate([], 'x')), { up: [], down: [] });
  }],
  ['diffIndexes', () => {
    const d = plain(diffIndexes(
      { A: 'HALAL', B: 'NOT_HALAL', C: 'HALAL', D: 'HALAL' },
      { A: 'HALAL', B: 'HALAL', C: 'CONFLICT', E: 'NOT_HALAL' },
    ));
    assert.deepEqual(d, { nowHalal: ['B'], noLongerHalal: ['C'], added: ['E'], removed: ['D'] });
  }],
];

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
