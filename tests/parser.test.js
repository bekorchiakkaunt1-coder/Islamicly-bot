// Run: node tests/parser.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'Parser.gs'), 'utf8');
const api = vm.runInNewContext(
  code + '\n;({ parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, STATUS })',
);
const { parseTickers, normalizeTicker, normalizeStatus, parseStocksCsv, STATUS } = api;
const plain = (x) => JSON.parse(JSON.stringify(x));

const tickers = (text) => {
  const r = parseTickers(text);
  return r && Array.from(r.tickers);
};

const cases = [
  ['formats from the screenshots', () => {
    assert.deepEqual(tickers('#derm#'), ['DERM']);
    assert.deepEqual(tickers('#spcx#'), ['SPCX']);
    assert.deepEqual(tickers('#TSLA, AAPL, TM#'), ['TSLA', 'AAPL', 'TM']);
    assert.deepEqual(tickers('#wing\nUamy\nTtd\n#'), ['WING', 'UAMY', 'TTD']);
    assert.deepEqual(tickers('$vnda'), ['VNDA']);
    assert.deepEqual(tickers('#TSLA'), ['TSLA']);
  }],
  ['plain words and commands are not requests', () => {
    assert.equal(parseTickers('Wing'), null);
    assert.equal(parseTickers('Vnda'), null);
    assert.equal(parseTickers('/start'), null);
    assert.equal(parseTickers(''), null);
    assert.equal(parseTickers('narxi $5 edi'), null);
    assert.equal(parseTickers('###'), null);
  }],
  ['strict flag', () => {
    assert.equal(parseTickers('#derm#').strict, true);
    assert.equal(parseTickers('$derm').strict, true);
    assert.equal(parseTickers('#derm').strict, true);
    assert.equal(parseTickers('bugun #news bor').strict, false);
    assert.equal(parseTickers('@HSSbot #tsla#').strict, true);
  }],
  ['single hashtag takes one word only', () => {
    assert.deepEqual(tickers('bugun #news bor'), ['NEWS']);
  }],
  ['dedupe, normalize, limit', () => {
    assert.deepEqual(tickers('#tsla tsla $TSLA#'), ['TSLA']);
    assert.deepEqual(tickers('#brk-b, brk/a#'), ['BRK.B', 'BRK.A']);
    const many = '#' + Array.from({ length: 25 }, (_, i) => 'A' + i).join(',') + '#';
    const r = parseTickers(many, 20);
    assert.equal(r.tickers.length, 20);
    assert.equal(r.truncated, true);
  }],
  ['normalizeTicker', () => {
    assert.equal(normalizeTicker(' tsla. '), 'TSLA');
    assert.equal(normalizeTicker('123'), null);
    assert.equal(normalizeTicker('TOOLONGTICKER'), null);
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
