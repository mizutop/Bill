/* Locale preferences are independent of ledger data and backup files. */
const LedgerI18n = (() => {
  const catalogs = typeof module !== 'undefined' ? {
    en:require('./ledger-en.js'), 'zh-TW':require('./ledger-zh-tw.js'), ja:require('./ledger-ja.js'),
    es:require('./ledger-es.js'), fr:require('./ledger-fr.js'),
  } : {en:LedgerEnglish, 'zh-TW':LedgerTraditionalChinese, ja:LedgerJapanese, es:LedgerSpanish, fr:LedgerFrench};
  const extras = typeof module !== 'undefined' ? require('./ledger-locale-extras.js') : LedgerLocaleExtras;
  const extraColumns = ['en','zh-TW','ja','es','fr'];
  const storageKey = 'heng-ledger-language';
  const profiles = [
    ['zh-CN','zh-CN','简体中文','CN'], ['zh-TW','zh-TW','繁體中文','TW'], ['zh-HK','zh-TW','繁體中文','HK'],
    ['en','en','English'], ['en-US','en','English','US'], ['en-GB','en','English','GB'], ['en-AU','en','English','AU'],
    ['en-CA','en','English','CA'], ['ja-JP','ja','日本語','JP'],
    ['es-ES','es','Español','ES'], ['es-MX','es','Español','MX'], ['es-AR','es','Español','AR'],
    ['fr-FR','fr','Français','FR'], ['fr-CA','fr','Français','CA'],
  ];
  const supported = new Map(profiles.map(profile => [profile[0], profile]));
  const preferred = value => supported.has(value) ? value : 'auto';
  const systemLanguage = () => typeof navigator === 'undefined' ? [] :
    navigator.languages?.length ? navigator.languages : [navigator.language];

  function matchLanguage(value) {
    const normalized = value?.toLowerCase().replaceAll('_', '-') ?? '';
    const base = normalized.split('-')[0];
    if (base === 'en') return 'en';
    const exact = profiles.find(([tag]) => tag.toLowerCase() === normalized);
    if (exact) return exact[0];
    if (base === 'zh' && /-(?:hk|mo)(?:-|$)/.test(normalized)) return 'zh-HK';
    if (base === 'zh') return /^zh-(?:hant|tw)(?:-|$)/.test(normalized) ? 'zh-TW' : 'zh-CN';
    return profiles.find(([, family]) => family === base)?.[0];
  }

  function resolve(languages) {
    for (const tag of languages) {
      const matched = matchLanguage(tag);
      if (matched) return matched;
    }
    return 'zh-CN';
  }

  let selection = 'auto';
  try { selection = preferred(localStorage.getItem(storageKey)); } catch { /* Session preference only. */ }
  let active = selection === 'auto' ? resolve(systemLanguage()) : selection;
  let currentRegion = regionFor(locale());
  const formatters = new Map();
  const languageFamily = () => supported.get(active)[1];

  function setPreference(value) {
    selection = preferred(value);
    active = selection === 'auto' ? resolve(systemLanguage()) : selection;
    currentRegion = regionFor(locale());
    try { localStorage.setItem(storageKey, selection); } catch { /* Session preference only. */ }
  }

  function deviceLocale(matched) {
    const deviceRegion = systemLanguage().find(tag => matchLanguage(tag) === matched);
    return deviceRegion?.replaceAll('_','-') || (matched === 'en' ? 'en-US' : matched);
  }

  function locale() {
    return active === 'en' || selection === 'auto' ? deviceLocale(active) : active;
  }

  const regionalWords = {
    'zh-TW-HK':{'打车':'的士','公交地铁':'巴士與港鐵','设置':'設定','账户':'戶口','添加账户':'新增戶口','银行账户':'銀行戶口','全部账户':'所有戶口'},
    'en-GB':{'公交地铁':'Public transport','例如 工资卡、微信零钱':'e.g. Current account, Mobile wallet'},
    'en-AU':{'公交地铁':'Public transport','例如 工资卡、微信零钱':'e.g. Everyday account, Mobile wallet'},
    'en-CA':{'例如 工资卡、微信零钱':'e.g. Chequing, Mobile wallet'},
    'fr-CA':{'电子钱包':'Portefeuilles électroniques','设置':'Réglages','转账':'Transfert'},
    'es-MX':{'记一笔':'Agregar movimiento','添加账户':'Agregar cuenta','电子钱包':'Carteras digitales'},
    'es-AR':{'记一笔':'Registrar movimiento','添加账户':'Agregar cuenta','公交地铁':'Colectivo y subte'},
  };
  function firstWeekday() {
    const tag = locale();
    if (typeof Intl.Locale === 'function') {
      const info = new Intl.Locale(tag);
      const week = info.getWeekInfo?.() ?? info.weekInfo;
      if (week) return week.firstDay % 7;
    }
    return /-(US|CA|JP|TW|HK|MO|MX|PH|IN|BR)(-|$)/i.test(tag) ? 0 : 1;
  }

  function regionFor(tag) {
    return tag.match(/-([a-z]{2})(?:-|$)/i)?.[1].toUpperCase();
  }

  function regionalText(family, message, fallback) {
    const words = regionalWords[family + '-' + currentRegion];
    if (words && Object.prototype.hasOwnProperty.call(words,message)) return words[message];
    if (family === 'en' && ['GB','AU','CA','NZ','IE'].includes(currentRegion) && typeof fallback === 'string') {
      return fallback.replace(/\b([Cc])olor(s?)\b/g, '$1olour$2');
    }
    return fallback;
  }

  function t(message, ...values) {
    const family = languageFamily();
    const messages = catalogs[family];
    const extra = Object.prototype.hasOwnProperty.call(extras, message) ? extras[message][extraColumns.indexOf(family)] : undefined;
    const base = extra ?? (messages && Object.prototype.hasOwnProperty.call(messages, message) ? messages[message] : message);
    const translated = regionalText(family, message, base);
    const singular = Array.isArray(translated) && formatter(Intl.PluralRules).select(Number(values[0])) === 'one';
    const template = Array.isArray(translated) ? translated[singular ? 0 : 1] : translated;
    return values.length ? template.replace(/\{(\d+)\}/g, (placeholder, index) => values[index] ?? placeholder) : template;
  }

  function formatter(Factory, options, current = locale()) {
    const key = JSON.stringify([Factory.name, current, options]);
    if (!formatters.has(key)) formatters.set(key, new Factory(current, options));
    return formatters.get(key);
  }

  function date(value, options) {
    if (!value || !/^\d{4}(?:-\d{2}(?:-\d{2}(?:[ T]\d{2}:\d{2})?)?)?$/.test(value)) return value;
    const [day, hour = '00:00'] = value.split(/[ T]/);
    const iso = day.length === 4 ? day + '-01-01' : day.length === 7 ? day + '-01' : day;
    const parsed = new Date(iso + 'T' + hour + ':00Z');
    if (!Number.isFinite(parsed.valueOf()) || !parsed.toISOString().startsWith(iso)) return value;
    return formatter(Intl.DateTimeFormat, {...options, timeZone:'UTC', calendar:'gregory'}).format(parsed);
  }

  function clockDateTime(now, options) {
    return formatter(Intl.DateTimeFormat, {...options, calendar:'gregory'}).format(now);
  }

  function number(value, options) {
    return formatter(Intl.NumberFormat, options).format(value);
  }

  function currency(cents, code, digits) {
    return number(cents / 100, {style:'currency', currency:code, currencyDisplay:'narrowSymbol',
      minimumFractionDigits:digits, maximumFractionDigits:digits});
  }

  function symbol(code) {
    const options = {style:'currency', currency:code, currencyDisplay:'narrowSymbol'};
    return formatter(Intl.NumberFormat, options).formatToParts(0).find(part => part.type === 'currency')?.value ?? code;
  }

  function displayName(code, type, current = locale()) {
    if (typeof Intl.DisplayNames !== 'function') return code;
    return formatter(Intl.DisplayNames, {type}, current).of(code) ?? code;
  }

  function regionName(region) {
    if (region === 'HK') return t('中国香港');
    if (region === 'TW') return t('中国台湾');
    return displayName(region, 'region');
  }

  function regionTerms(region) {
    const terms = [region, regionName(region), displayName(region, 'region', 'en')];
    if (region === 'HK') terms.push('中国香港', '中國香港', 'Hong Kong, China');
    return terms;
  }

  function profileSample(key) {
    const tag = key === 'en' ? deviceLocale('en') : key;
    const date = formatter(Intl.DateTimeFormat,{year:'numeric',month:'2-digit',day:'2-digit',
      hour:'numeric',minute:'2-digit',timeZone:'UTC',calendar:'gregory'},tag).format(new Date('2026-12-18T17:30:00Z'));
    const amount = formatter(Intl.NumberFormat,{minimumFractionDigits:2},tag).format(12345.6);
    return date + '  ·  ' + amount;
  }

  function languageOptions(onlyKey) {
    const systemLocale = deviceLocale(resolve(systemLanguage()));
    const systemHongKong = systemLocale.match(/^([a-z]+(?:-[a-z]{4})?)-HK(?:-|$)/i);
    const systemDetail = systemHongKong
      ? [displayName(systemHongKong[1], 'language'), regionName('HK')].join(' · ')
      : displayName(systemLocale, 'language');
    return [{key:'auto', label:t('跟随系统'), detail:systemDetail},
      ...profiles.filter(([key]) => !onlyKey || key === onlyKey).map(([key, family, label, region]) => {
        const languageTag = family === 'zh-TW' ? 'zh-Hant' : family === 'zh-CN' ? 'zh-Hans' : family;
        const sample = catalogs[family];
        const example = ['记一笔','账户'].map(word => sample?.[word] ?? word).join(' · ');
        return {key, label, family, example, sample:onlyKey ? '' : profileSample(key), lang:key,
          detail:region ? regionName(region) : t('跟随系统地区'),
          terms:[displayName(languageTag, 'language'), displayName(languageTag, 'language', 'en'),
            ...(region ? [...regionTerms(region), displayName(region, 'region', key)] : []),
            ...(region === 'GB' ? ['UK','Britain'] : region === 'US' ? ['USA','America'] : [])]};
      })];
  }

  function normalizeDecimal(value) {
    const clean = value.trim();
    const mark = formatter(Intl.NumberFormat).formatToParts(1.1).find(part => part.type === 'decimal')?.value;
    return mark && mark !== '.' ? clean.replace(mark, '.') : clean;
  }

  function amountInput(cents, digits = 2) {
    return number(cents / 100, {useGrouping:false, minimumFractionDigits:digits, maximumFractionDigits:digits});
  }

  function bind(root) {
    const text = [...root.querySelectorAll('[data-i18n-text]')].flatMap(element => {
      const child = [...element.childNodes].find(node => node.nodeType === 3 && node.textContent.trim());
      if (!child) return [];
      const [, before, message, after] = child.data.match(/^(\s*)([\s\S]*?)(\s*)$/);
      return [{child, before, message, after}];
    });
    const attrs = [...root.querySelectorAll('[data-i18n-attrs]')].flatMap(element =>
      element.dataset.i18nAttrs.split(' ').map(name => ({element, name, message:element.getAttribute(name)})));
    return () => {
      for (const {child, before, message, after} of text) child.data = before + t(message) + after;
      for (const {element, name, message} of attrs) element.setAttribute(name, t(message));
    };
  }

  return {t, bind, date, clockDateTime, number, currency, symbol, displayName, regionTerms, resolve, setPreference, locale,
    languageFamily, languageOptions, firstWeekday, normalizeDecimal, amountInput,
    language:() => active, preference:() => selection};
})();

if (typeof module !== 'undefined') module.exports = LedgerI18n;
