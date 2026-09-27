// Run: node tests/parser.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'Parser.gs'), 'utf8');
const api = vm.runInNewContext(
  code + '\n;({ parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, parseIslamiclyDump, looksLikeIslamiclyDump, diffIndexes, STATUS })',
);
const { parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, parseIslamiclyDump, looksLikeIslamiclyDump, diffIndexes, STATUS } = api;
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
  ['group: only $TTD and #TTD# are answered', () => {
    assert.deepEqual(grp('$TTD'), ok('TTD'));
    assert.deepEqual(grp('#TTD#'), ok('TTD'));
    assert.deepEqual(grp('#ttd, aapl#'), ok('TTD', 'AAPL'));
    assert.deepEqual(grp('@HSSbot #ttd#'), ok('TTD'));
    assert.deepEqual(grp('bugun $ttd oldim'), ok('TTD'));
  }],
  ['group: plain tickers and a single hashtag are soft (answered only if found)', () => {
    const soft = (...tickers) => ({ tickers, soft: true });
    assert.deepEqual(grp('TTD'), soft('TTD'));
    assert.deepEqual(grp('ttd'), soft('TTD'));
    assert.deepEqual(grp('Dow'), soft('DOW'));
    assert.deepEqual(grp('TTD AAPL'), soft('TTD', 'AAPL'));
    assert.deepEqual(grp('#TTD'), soft('TTD'));
    assert.deepEqual(grp('Sen Nimaga #uamy aksiyani olmadi'), soft('UAMY'));
    assert.deepEqual(grp('bugun #news bor'), soft('NEWS')); // dropped by the caller unless NEWS is listed
    assert.deepEqual(grp('TTD olma'), soft('TTD'));
  }],
  ['group: normal chatter is ignored', () => {
    assert.equal(grp('salom hammaga'), null);
    assert.equal(grp('men bugun uyga boraman'), null);
    assert.equal(grp('narxi $5 edi'), null);
    assert.equal(grp('/start'), null);
    assert.equal(grp('#reklama'), null);
    assert.equal(grp('ha'), null);
    assert.equal(grp('olma'), null);
    assert.equal(grp('aka rost'), null);
    assert.equal(grp('ok'), null);
    assert.equal(grp('A'), null);
    assert.equal(grp('A B C D E F G H I J K'), null);
  }],
  ['group: explicit format without a valid ticker -> error none', () => {
    assert.deepEqual(grp('#123#'), { error: 'none' });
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
  }],
  ['parseStocksCsv: with Status column, no ticker column', () => {
    const r = plain(parseStocksCsv([['Symbol', 'Compliance'], ['TSLA', 'Halal'], ['AHTE', 'Not Halal'], ['X', '?']]));
    assert.deepEqual(r.rows, [['TSLA', 'HALAL', '', ''], ['AHTE', 'NOT_HALAL', '', '']]);
    assert.equal(r.skipped, 1);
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
