/* Shared, searchable list for languages and account currencies. */
const LedgerPicker = (() => {
  const sheet = document.getElementById('option-picker');
  const title = document.getElementById('option-picker-title');
  const search = document.getElementById('option-picker-search');
  const items = document.getElementById('option-picker-items');
  const empty = document.getElementById('option-picker-empty');
  const close = document.getElementById('option-picker-close');
  let choice;
  let opener;
  const normalize = text => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{Mark}/gu, '');

  function draw(resetScroll = false) {
    const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const visible = choice.options.filter(option =>
      terms.every(term => normalize([option.label, option.detail, option.key, ...(option.terms ?? [])].join(' ')).includes(term)));
    items.replaceChildren(...visible.map(option => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'picker-option';
      row.setAttribute('aria-pressed', String(option.key === choice.value));
      const label = document.createElement('span');
      label.className = 'picker-option-label';
      if (option.lang) label.lang = option.lang;
      label.textContent = option.label;
      row.append(label);
      if (option.detail) {
        const detail = document.createElement('small');
        detail.textContent = option.detail;
        row.append(detail);
      }
      row.append(document.getElementById('picker-check').content.cloneNode(true));
      row.addEventListener('click', () => {
        const onSelect = choice.onSelect;
        sheet.close();
        onSelect(option.key);
      });
      return row;
    }));
    empty.hidden = visible.length > 0;
    if (resetScroll) items.scrollTop = 0;
  }

  function open(configuration, trigger) {
    if (sheet.open) return;
    choice = configuration;
    opener = trigger;
    title.textContent = choice.title;
    search.value = '';
    search.placeholder = choice.placeholder;
    search.setAttribute('aria-label', choice.placeholder);
    empty.textContent = choice.empty;
    close.setAttribute('aria-label', choice.close);
    draw(true);
    sheet.showModal();
    if (matchMedia('(pointer:fine)').matches) search.focus({preventScroll:true});
    else close.focus({preventScroll:true});
    const selected = items.querySelector('[aria-pressed="true"]');
    if (selected) items.scrollTop = Math.max(0, selected.offsetTop - items.clientHeight / 3);
  }

  close.addEventListener('click', () => sheet.close());
  search.addEventListener('input', () => draw(true));
  sheet.addEventListener('close', () => {
    if (!sheet.open && opener?.isConnected) opener.focus({preventScroll:true});
  });
  sheet.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const rows = [...items.querySelectorAll('button')];
    if (event.key === 'Enter' && event.target === search && rows.length === 1) {
      event.preventDefault();
      rows[0].click();
      return;
    }
    if (!['ArrowDown','ArrowUp'].includes(event.key) || !rows.length) return;
    const index = rows.indexOf(event.target);
    if (event.target !== search && index < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' && index === 0) search.focus();
    else {
      const next = index < 0 && event.key === 'ArrowUp' ? rows.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1);
      rows[Math.max(0, Math.min(rows.length - 1, next))].focus();
    }
  });

  return {open};
})();
