const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const test = require('node:test');
const {runInNewContext} = require('node:vm');

const modulePath = require.resolve('../ledger-i18n.js');
const source = readFileSync(modulePath, 'utf8');

function openLedger(languages, storage) {
  const module = {exports:{}};
  runInNewContext(source, {module, navigator:{languages}, localStorage:storage, require:createRequire(modulePath)});
  return module.exports;
}

test('language follows the first supported browser preference and remembers an override', () => {
  const values = new Map();
  const storage = {getItem:key => values.get(key), setItem:(key, value) => values.set(key, value)};
  const first = openLedger(['it-IT','en-GB','zh-CN'], storage);
  assert.equal(first.language(), 'en');
  assert.equal(first.locale(), 'en-GB');
  first.setPreference('zh-CN');
  assert.equal(openLedger(['en-GB'], storage).language(), 'zh-CN');

  first.setPreference('auto');
  assert.equal(openLedger(['en-GB'], storage).language(), 'en');
  assert.equal(openLedger(['it-IT'], storage).language(), 'zh-CN');
});

test('language and regional number formats can be selected independently of the device region', () => {
  const i18n = openLedger(['en-AU'], {});
  const labels = [['en-GB','Salary'], ['zh-HK','薪資'], ['ja-JP','給与'], ['es-MX','Sueldo'], ['fr-CA','Salaire']];
  for (const [tag, salary] of labels) {
    i18n.setPreference(tag);
    assert.equal(i18n.locale(), tag);
    assert.equal(i18n.t('工资'), salary);
    assert.ok(i18n.languageOptions().some(option => option.key === tag && option.detail));
  }
  assert.match(i18n.currency(123450, 'CAD', 2), /1[\u00a0\u202f]234,50/);
  assert.equal(i18n.normalizeDecimal('12,50'), '12.50');
  assert.equal(i18n.normalizeDecimal('12.50'), '12.50');
  assert.equal(i18n.amountInput(123450), '1234,50');
  assert.equal(i18n.resolve(['zh-Hant-HK']), 'zh-HK');
  assert.equal(i18n.resolve(['ja']), 'ja-JP');
});

test('each bundled language covers the English message catalog and income presets', () => {
  const english = require('../ledger-en.js');
  for (const file of ['ledger-zh-tw','ledger-ja','ledger-es','ledger-fr']) {
    const catalog = require('../' + file + '.js');
    const missing = Object.keys(english).filter(key => !Object.hasOwn(catalog, key));
    assert.deepEqual(missing, [], file);
  }
});

test('Hong Kong has a consistent localized region name and remains a Hong Kong locale', () => {
  const i18n = openLedger(['zh-Hant-HK'], {});
  assert.equal(i18n.locale(), 'zh-Hant-HK');
  assert.match(i18n.languageOptions()[0].detail, / · 中國香港$/);
  for (const [profile, name] of [
    ['zh-CN', '中国香港'], ['zh-HK', '中國香港'], ['en-US', 'Hong Kong, China'],
    ['ja-JP', '中国香港'], ['es-ES', 'Hong Kong, China'], ['fr-FR', 'Hong Kong, Chine'],
  ]) {
    i18n.setPreference(profile);
    const hongKong = i18n.languageOptions().find(option => option.key === 'zh-HK');
    assert.equal(hongKong.detail, name);
    assert.equal(hongKong.lang, 'zh-HK');
    for (const alias of ['HK', '中国香港', '中國香港', 'Hong Kong, China']) {
      assert.ok(hongKong.terms.includes(alias), alias);
    }
  }
  assert.equal(openLedger(['zh-Hant-MO'], {}).locale(), 'zh-Hant-MO');
});

test('locale affects visible dates and counts, with a session preference when storage is blocked', () => {
  const blocked = () => { throw Error('storage blocked'); };
  const i18n = openLedger(['zh-CN'], {getItem:blocked, setItem:blocked});
  const date = {year:'numeric', month:'long', day:'numeric'};
  assert.equal(i18n.date('2026-12-08', date), '2026年12月8日');
  assert.equal(i18n.t('{0} 笔', 2), '2 笔');
  i18n.setPreference('en');
  assert.equal(i18n.date('2026-12-08', date), 'December 8, 2026');
  assert.equal(i18n.date('2026-02-30', date), '2026-02-30');
  assert.equal(i18n.t('{0} 笔', 1), '1 entry');
  assert.equal(i18n.t('{0} 笔', 2), '2 entries');
  assert.equal(i18n.t('语言'), 'Language');
  assert.equal(i18n.t('跟随系统'), 'Follow system');
  assert.equal(i18n.t('已添加{0}', '自定义名字'), 'Added 自定义名字');
  assert.match(i18n.currency(1200, 'CNY'), /12\.00$/);
  assert.doesNotMatch(i18n.currency(1200, 'JPY'), /\.00$/);
});

test('language examples and regional formats stay distinct without changing currency', () => {
  const ui = openLedger(['zh-CN'],{});
  const options = ui.languageOptions();
  assert.equal(new Set(options.filter(x=>x.family).map(x=>x.example)).size,6);
  ui.setPreference('en-US');
  assert.equal(ui.firstWeekday(),0);
  assert.equal(ui.t('颜色'),'Color');
  assert.match(ui.date('2026-12-18 17:30',{hour:'numeric',minute:'2-digit'}),/PM/);
  ui.setPreference('en-GB');
  assert.equal(ui.firstWeekday(),1);
  assert.equal(ui.t('颜色'),'Colour');
  assert.equal(ui.date('2026-12-18 17:30',{hour:'numeric',minute:'2-digit'}),'17:30');
  assert.match(ui.currency(12345,'CNY'),/123\.45/);
  ui.setPreference('zh-HK');
  assert.equal(ui.t('打车'),'的士');
  assert.equal(openLedger(['en-HK'],{}).t('打车'),'Taxis & rides');
  ui.setPreference('fr-CA');
  assert.equal(ui.t('转账'),'Transfert');
  ui.setPreference('es-AR');
  assert.equal(ui.t('公交地铁'),'Colectivo y subte');
});
