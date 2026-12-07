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
  const formatters = new Map();
  const languageFamily = () => supported.get(active)[1];

  function setPreference(value) {
    selection = preferred(value);
    active = selection === 'auto' ? resolve(systemLanguage()) : selection;
    try { localStorage.setItem(storageKey, selection); } catch { /* Session preference only. */ }
  }

  function deviceLocale(matched) {
    const deviceRegion = systemLanguage().find(tag => matchLanguage(tag) === matched);
    return deviceRegion?.replaceAll('_','-') || (matched === 'en' ? 'en-US' : matched);
  }

  function locale() {
    return active === 'en' || selection === 'auto' ? deviceLocale(active) : active;
  }

  function t(message, ...values) {
    const family = languageFamily();
    const messages = catalogs[family];
    const extra = Object.prototype.hasOwnProperty.call(extras, message) ? extras[message][extraColumns.indexOf(family)] : undefined;
    const translated = extra ?? (messages && Object.prototype.hasOwnProperty.call(messages, message) ? messages[message] : message);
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

  function languageOptions() {
    const systemLocale = deviceLocale(resolve(systemLanguage()));
    const systemHongKong = systemLocale.match(/^([a-z]+(?:-[a-z]{4})?)-HK(?:-|$)/i);
    const systemDetail = systemHongKong
      ? [displayName(systemHongKong[1], 'language'), regionName('HK')].join(' · ')
      : displayName(systemLocale, 'language');
    return [{key:'auto', label:t('跟随系统'), detail:systemDetail},
      ...profiles.map(([key, family, label, region]) => {
        const languageTag = family === 'zh-TW' ? 'zh-Hant' : family === 'zh-CN' ? 'zh-Hans' : family;
        return {key, label, lang:key, detail:region ? regionName(region) : t('跟随系统地区'),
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
    languageFamily, languageOptions, normalizeDecimal, amountInput,
    language:() => active, preference:() => selection};
})();

if (typeof module !== 'undefined') module.exports = LedgerI18n;
