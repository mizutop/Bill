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
    const rows = [];
    const families = new Map();
    for (const item of visible) {
      if (!item.family) continue;
      if (!families.has(item.family)) families.set(item.family, []);
      families.get(item.family).push(item);
    }
    for (const option of visible) {
      if (option.family) {
        const members = families.get(option.family);
        if (members[0] !== option) continue;
        if (members.length > 1) {
          const expanded = expandedFamily === option.family;
          const heading = document.createElement('button');
          heading.type = 'button';
          heading.className = 'language-heading';
          heading.dataset.family = option.family;
          heading.setAttribute('aria-expanded', String(expanded));
          const current = members.find(item => item.key === choice.value);
          const name = document.createElement('strong');
          name.lang = option.lang;
          name.textContent = option.label;
          const example = document.createElement('small');
          example.lang = option.lang;
          example.textContent = option.example;
          heading.append(name, example);
          if (current) {
            heading.setAttribute('aria-current','true');
            const region = document.createElement('span');
            region.textContent = current.detail;
            heading.append(region);
          }
          heading.addEventListener('click', () => {
            expandedFamily = expanded ? null : option.family;
            draw();
            const button = items.querySelector('[data-family="' + option.family + '"]');
            button.focus({preventScroll:true});
            button.scrollIntoView({block:'nearest'});
            if (!expanded) {
              const last = items.querySelector('[data-region="' + members[members.length-1].key + '"]');
              if (last.offsetTop + last.offsetHeight > items.scrollTop + items.clientHeight)
                items.scrollTop = button.offsetTop;
            }
          });
          rows.push(heading);
          if (expanded) for (const member of members) rows.push(optionRow(member,true));
          continue;
        }
      }
      rows.push(optionRow(option,false));
    }
    items.replaceChildren(...rows);
    empty.hidden = visible.length > 0;
    if (resetScroll) items.scrollTop = 0;
  }

  let expandedFamily;
  function optionRow(option, regional) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'picker-option';
    row.setAttribute('aria-pressed', String(option.key === choice.value));
    const label = document.createElement('span');
    label.className = 'picker-option-label';
    if (option.lang && !regional) label.lang = option.lang;
    label.textContent = regional ? option.detail : option.label;
    row.append(label);
    if (option.family) {
      row.classList.add('language-choice');
      row.dataset.region = option.key;
      if (regional) {
        row.classList.add('region-choice');
        row.setAttribute('aria-label', option.label + ' · ' + option.detail + ' · ' + option.sample);
      }
      const sample = document.createElement('small');
      sample.lang = option.lang;
      sample.className = 'format-example';
      sample.textContent = regional || search.value.trim() ? option.sample : option.example;
      row.append(sample);
    }
    if (option.detail && !regional) {
      const detail = document.createElement('small');
      detail.className = 'picker-detail';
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
  }

  function open(configuration, trigger) {
    if (sheet.open) return;
    choice = configuration;
    expandedFamily = null;
    sheet.classList.toggle('language-sheet', choice.options.some(item => item.family));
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
  search.addEventListener('input', () => {
    const term = normalize(search.value.trim());
    expandedFamily = term ? choice.options.find(item => item.family &&
      [item.label,item.key,...item.terms].some(name => normalize(name).includes(term)))?.family : null;
    draw(true);
  });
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
