const LedgerTheme = (() => {
  const defaults = {color:'#4d7b64', mode:'light'};
  const valid = value => value && /^#[0-9a-f]{6}$/i.test(value.color) && ['light','dark'].includes(value.mode);
  let activeReveal;
  let activeFade;
  let revision = 0;

  function overrides(value) {
    const result = {};
    for (const role of ['page','ink','icon']) {
      const color = value?.[role];
      if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) result[role] = color.toLowerCase();
    }
    return result;
  }

  function read(raw) {
    try {
      const value = JSON.parse(raw);
      if (valid(value)) return {color:value.color.toLowerCase(), mode:value.mode, ...overrides(value),
        ...(Number.isInteger(value.strength) && value.strength >= 0 && value.strength <= 100 ? {strength:value.strength} : {})};
    } catch { /* An invalid preference uses the default palette. */ }
    return null;
  }

  function channels(color) {
    return [1,3,5].map(start => parseInt(color.slice(start, start + 2), 16));
  }

  function mix(base, tint, strength) {
    const target = channels(tint);
    return '#' + channels(base).map((value, i) =>
      Math.min(255, Math.max(0,Math.round(value + (target[i] - value) * strength))).toString(16).padStart(2,'0')).join('');
  }

  function luminance(color) {
    const linear = channels(color).map(channel => {
      const value = channel / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  }

  function contrast(a, b) {
    const first = luminance(a);
    const second = luminance(b);
    return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
  }

  function accessible(color, ink, surfaces) {
    for (let step = 0; step < 20; step++) {
      const candidate = mix(color, ink, step / 20);
      if (surfaces.every(surface => contrast(candidate, surface) >= 4.5)) return candidate;
    }
    return ink;
  }

  function palette(preference) {
    const {color:original, mode, strength = 50} = valid(preference) ? preference : defaults;
    const color = strength === 50 ? original : mix('#808080', original, .4 + strength * .012);
    const dark = mode === 'dark';
    const baseInk = dark ? '#faf8f6' : '#242220';
    const manual = overrides(preference);
    const basePage = mix(dark ? '#161819' : '#f5f3ee', color, dark ? .10 : .06);
    // Keep the background in the selected light/dark family.
    const page = manual.page ? accessible(manual.page, basePage, [baseInk]) : basePage;
    const panel = mix(dark ? '#222526' : '#fffefa', color, dark ? .13 : .03);
    const field = mix(dark ? '#2c3031' : '#eeece6', color, dark ? .15 : .09);
    const selection = mix(field, color, .16);
    const surfaces = [page,panel,field,selection];
    const ink = manual.ink ? accessible(manual.ink, baseInk, surfaces) : baseInk;
    const icon = accessible(manual.icon ?? mix(baseInk, panel, .36), baseInk, surfaces);
    const accent = accessible(color, baseInk, [...surfaces, dark ? '#101112' : '#ffffff']);
    return {
      page, panel, field, selection, ink, icon, accent,
      line:mix(field, ink, dark ? .22 : .14),
      muted:accessible(mix(ink, panel, .36), baseInk, surfaces),
      hover:mix(accent, baseInk, .18),
      fill:mix(panel, accent, .20),
      swatch:color,
    };
  }

  function paint(element, colors) {
    for (const [token, color] of Object.entries(colors)) element.style.setProperty('--palette-' + token, color);
  }

  function clear(element) {
    for (const token of Object.keys(palette(defaults))) element.style.removeProperty('--palette-' + token);
  }

  function stopReveal() {
    revision++;
    activeReveal?.skipTransition();
    activeReveal = null;
    activeFade?.remove();
    activeFade = null;
    const root = document.documentElement;
    root.removeAttribute('data-theme-reveal');
    root.removeAttribute('data-theme-fade');
    root.style.removeProperty('--theme-reveal-origin');
    root.style.removeProperty('--theme-reveal-start');
    root.style.removeProperty('--theme-reveal-radius');
  }

  function reveal(origin, update, previousPaper) {
    stopReveal();
    const root = document.documentElement;
    if (!origin || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      update();
      return;
    }

    if (previousPaper) {
      const fade = document.createElement('div');
      fade.className = 'theme-fade';
      fade.setAttribute('aria-hidden', 'true');
      fade.style.setProperty('--theme-fade-paper', previousPaper);
      activeFade = fade;
      fade.addEventListener('animationend', () => {
        if (activeFade === fade) stopReveal();
      }, {once:true});
      root.setAttribute('data-theme-fade', '');
      document.body.append(fade);
      update();
      return;
    }

    if (typeof document.startViewTransition !== 'function' || !CSS.supports('clip-path', 'circle(1px)')) {
      update();
      return;
    }

    const bounds = origin.getBoundingClientRect();
    const x = Math.max(0, Math.min(innerWidth, bounds.left + bounds.width / 2));
    const y = Math.max(0, Math.min(innerHeight, bounds.top + bounds.height / 2));
    const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)));
    root.style.setProperty('--theme-reveal-origin', x + 'px ' + y + 'px');
    root.style.setProperty('--theme-reveal-start', Math.min(bounds.width, bounds.height) / 2 + 'px');
    root.style.setProperty('--theme-reveal-radius', radius + 'px');
    root.setAttribute('data-theme-reveal', '');
    const request = revision;
    try {
      activeReveal = document.startViewTransition(() => {
        if (revision === request) update();
      });
    } catch {
      stopReveal();
      update();
      return;
    }
    // Skipping a transition rejects its readiness promise before its update can run.
    activeReveal.ready.catch(() => {});
    const completed = () => { if (revision === request) stopReveal(); };
    activeReveal.finished.then(completed, completed);
  }

  return {defaults, read, palette, paint, clear, contrast, reveal, stopReveal,
    revealing:() => Boolean(activeReveal)};
})();

if (typeof module !== 'undefined') module.exports = LedgerTheme;
