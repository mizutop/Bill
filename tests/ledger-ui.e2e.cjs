const assert = require('node:assert/strict');
const {resolve, join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.BILL_PLAYWRIGHT || 'playwright');
const Ledger = require('../ledger-web.js');

const url = process.env.BILL_TEST_URL || pathToFileURL(resolve(__dirname, '../index.html')).href;
const book = Ledger.fresh('normal', '2026-12');
book.months['2026-12'] = {...Ledger.record(), expenses:[
  {amount:500000, category:'餐饮', sub:'正餐', note:'', time:'2026-12-07 18:45'},
  {amount:2000, category:'燕云十六声', sub:'月卡', note:'旧月卡', time:'2026-12-07 18:00', tagIds:['game-month-pass']},
]};
book.accounts = [{id:'wallet', name:'钱包', kind:'cash', currency:'CNY', opening:0}];
book.cashEntries = [{id:'salary', kind:'income', accountId:'wallet', category:'工资', sub:'加班费',
  amount:3600, note:'', time:'2026-12-07 18:00'}];

async function expectLayout(dialog) {
  const layout = await dialog.evaluate(async element => {
    await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
    const controls = element.querySelector('.category-toolbar').getBoundingClientRect();
    const list = element.querySelector('.category-workbench');
    const listRect = list.getBoundingClientRect();
    const footer = element.querySelector('.category-editor-footer').getBoundingClientRect();
    return {
      searchBottom:controls.bottom, listTop:listRect.top, listBottom:listRect.bottom,
      footerTop:footer.top, footerBottom:footer.bottom, height:innerHeight,
      listScrollable:list.scrollHeight > list.clientHeight,
    };
  });
  assert.ok(layout.listTop >= layout.searchBottom - 1 && layout.listBottom <= layout.footerTop + 1 &&
    layout.footerBottom <= layout.height + 1 && layout.listScrollable, JSON.stringify(layout));
}

async function capture(page, name, selector) {
  if (process.env.BILL_SCREENSHOTS) {
    await page.locator(selector).screenshot({path:join(process.env.BILL_SCREENSHOTS, name + '.png'), animations:'disabled'});
  }
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const errors = [];
    for (const [width, height, motion] of [[1370,900,'no-preference'], [390,780,'no-preference'], [320,256,'reduce']]) {
      const context = await browser.newContext({viewport:{width,height}, hasTouch:width === 390, reducedMotion:motion, locale:'zh-CN', timezoneId:'Asia/Shanghai'});
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror', error => errors.push(error.stack));
      await page.clock.setFixedTime(new Date('2026-12-08T02:00:00+08:00'));
      await page.goto(url + (motion === 'reduce' ? '?motion=off' : ''));
      await page.evaluate(data => {
        localStorage.setItem('heng-ledger-v1-normal', JSON.stringify(data));
        localStorage.setItem('heng-ledger-display', 'list');
      }, book);
      await page.reload();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-opening'));
      const navigate = view => page.locator('[data-view="' + view + '"]').click();
      if (width === 390) {
        await page.locator('[data-display=calendar]').click();
        const swipe = async (dx,dy) => page.locator('#calendar-days').evaluate((target,[x,y])=>{
          const point = (clientX,clientY) => new Touch({identifier:1,target,clientX,clientY});
          target.dispatchEvent(new TouchEvent('touchstart',{touches:[point(180,120)]}));
          target.dispatchEvent(new TouchEvent('touchend',{changedTouches:[point(180+x,120+y)]}));
        },[dx,dy]);
        await swipe(95,5);
        assert.equal(await page.locator('#calendar-month').getAttribute('data-period'),'2026-11');
        await swipe(-75,110);
        assert.equal(await page.locator('#calendar-month').getAttribute('data-period'),'2026-11');
        await swipe(-95,5);
        assert.equal(await page.locator('#calendar-month').getAttribute('data-period'),'2026-12');
        const total = await page.locator('#period-net').innerText();
        assert.match(total, /4,?984\.00/);
        await page.locator('[data-date="2026-12-07"]').click();
        assert.equal(await page.locator('#period-net').innerText(), total);
        await capture(page, 'calendar-mobile', '#main');
        assert.equal(await page.locator('#ledger-tools').isVisible(), false);
        await page.locator('#toggle-filters').click();
        await page.locator('#expense-search').fill('旧月卡');
        assert.equal(await page.locator('#expenses-body tr').count(), 1);
        await page.locator('#expense-search').fill('');
        await page.locator('#toggle-filters').click();
        await page.locator('#calendar-add').click();
        assert.equal(await page.locator('#expense-date').inputValue(), '2026-12-07T12:00');
        await page.locator('#cancel-edit').click();
        await page.locator('[data-date="2026-12-09"]').click();
        assert.equal(await page.locator('#calendar-add').isVisible(), false);
        await page.locator('button[data-period=month]').click();
        await page.locator('[data-display=list]').click();
      }
      await navigate('settings');
      const dialog = page.locator('#dialog');
      await page.locator('#manage-categories').click();
      await expectLayout(dialog);
      if (width === 390) {
        assert.equal(await page.evaluate(() => document.activeElement.id), 'dialog-close');
        await capture(page, 'categories-mobile', '#dialog');
      }
      const search = dialog.getByRole('searchbox');
      await search.fill('正餐');
      await search.press('Enter');
      assert.equal(await dialog.locator('.category-branch:visible').count(), 1);
      await dialog.getByRole('button', {name:/^餐饮/}).click();
      assert.equal(await dialog.locator('.category-edit-panel:visible').count(), 1);
      await search.fill('测试无匹配');
      assert.equal(await dialog.getByText('没有匹配的分类').isVisible(), true);
      await dialog.getByRole('button', {name:'收入', exact:true}).click();
      await dialog.getByRole('searchbox').fill('加班费');
      assert.equal(await dialog.locator('.category-branch:visible').count(), 1);
      await page.locator('#dialog-close').click();

      assert.equal(await page.locator('.workspace-top, .mobile-brand').count(), 0);
      for (const view of ['summary', 'accounts', 'ledger', 'settings']) {
        await navigate(view);
        assert.equal(await page.locator('#main').getAttribute('data-active-view'), view);
      }
      if (width > 690) {
        const toggle = page.locator('#app-sidebar #sidebar-toggle');
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        await toggle.press('Enter');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      }
      const organization = page.locator('.settings-organization');
      assert.equal(await organization.locator('h2').innerText(), '分类与语言');
      await organization.locator('#language-pick').click();
      const picker = page.locator('#option-picker');
      assert.equal(await picker.locator('[data-family=en]').count(),1);
      assert.equal(await picker.locator('[data-region=en-US]').count(),0);
      await picker.locator('[data-family=en]').click();
      assert.match(await picker.locator('[data-region=en-US]').innerText(),/12\/18\/2026/);
      assert.match(await picker.locator('[data-region=en-GB]').innerText(),/18\/12\/2026/);
      await picker.getByRole('searchbox').fill('United States');
      await picker.getByRole('button', {name:/English.*美国/}).click();
      assert.equal(await organization.locator('h2').innerText(), 'Categories and language');
      if (width === 390) {
        await navigate('ledger');
        await page.locator('button[data-display=calendar]').click();
        assert.equal(await page.locator('#calendar-weekdays span').first().innerText(),'Sun');
        assert.equal(await page.locator('#calendar-days button').first().getAttribute('data-date'),'2026-11-29');
        await navigate('settings');
        await organization.locator('#language-pick').click();
        await picker.locator('[data-family=en]').click();
        await picker.locator('[data-region=en-GB]').click();
        await navigate('ledger');
        assert.equal(await page.locator('#calendar-weekdays span').first().innerText(),'Mon');
        assert.equal(await page.locator('#calendar-days button').first().getAttribute('data-date'),'2026-11-30');
        await page.locator('button[data-display=list]').click();
        await navigate('settings');
      }
      await organization.locator('#language-pick').click();
      await picker.getByRole('searchbox').fill('简体中文');
      await picker.getByRole('button', {name:/简体中文.*China/}).click();

      if (width === 390) {
        await organization.locator('#language-pick').click();
        for (const query of ['香港', '中国香港', 'Hong Kong']) {
          await picker.getByRole('searchbox').fill(query);
          assert.equal(await picker.getByRole('button', {name:/繁體中文.*中国香港/}).count(), 1);
        }
        await picker.getByRole('button', {name:/繁體中文.*中国香港/}).click();
        assert.match(await organization.locator('#language-current').innerText(), /中國香港$/);
        assert.equal(await page.locator('html').getAttribute('lang'), 'zh-HK');
        await organization.locator('#language-pick').click();
        await picker.getByRole('searchbox').fill('简体中文');
        await picker.getByRole('button', {name:/简体中文.*中國/}).click();

        await navigate('accounts');
        await page.locator('#add-account').click();
        await dialog.locator('.account-currency-picker .picker-trigger').click();
        for (const query of ['香港', '中国香港', '中國香港', 'Hong Kong']) {
          await picker.getByRole('searchbox').fill(query);
          assert.equal(await picker.getByRole('button', {name:/港币.*HKD/}).count(), 1);
        }
        await page.locator('#option-picker-close').click();
        await page.locator('#dialog-close').click();
        await navigate('settings');
      }

      await page.locator('#theme-library > summary').click();
      assert.equal(await page.locator('#palette-light').isVisible(),true);
      await page.locator('#theme-dark-label').click();
      assert.equal(await page.locator('#palette-light').isVisible(),false);
      assert.equal(await page.locator('#palette-dark').isVisible(),true);
      const theme = id => page.locator('[data-theme-choice="' + id + '"]');
      const root = page.locator('html');
      const waitForTheme = id => page.waitForFunction(value => document.documentElement.dataset.theme === value, id);
      assert.equal(await page.locator('[data-palette-group=light] button').count(), 12);
      assert.equal(await page.locator('[data-palette-group=dark] button').count(), 12);
      if (width === 390) {
        const transition = await theme('denim').evaluate(swatch => {
          const root = document.documentElement;
          const previousPaper = document.querySelector('#theme-color').content;
          swatch.click();
          const overlay = document.querySelector('.theme-fade');
          return {
            applied:root.dataset.theme,
            selected:swatch.getAttribute('aria-pressed'),
            snapshot:root.hasAttribute('data-theme-reveal'),
            usesPreviousColor:overlay?.style.getPropertyValue('--theme-fade-paper') === previousPaper,
            animatedProperties:overlay?.getAnimations()[0]?.effect.getKeyframes().map(frame => frame.opacity),
            workspaceTransition:getComputedStyle(document.querySelector('.workspace')).transitionProperty,
          };
        });
        assert.equal(transition.applied, 'denim');
        assert.equal(transition.selected, 'true');
        assert.equal(transition.snapshot, false);
        assert.equal(transition.usesPreviousColor, true);
        assert.deepEqual(transition.animatedProperties, ['0.16', '0']);
        assert.equal(transition.workspaceTransition, 'all');

        const rapidSwitch = await page.evaluate(() => {
          for (const id of ['blush', 'pine', 'denim']) document.querySelector('[data-theme-choice="' + id + '"]').click();
          return [document.documentElement.dataset.theme, document.querySelectorAll('.theme-fade').length];
        });
        assert.deepEqual(rapidSwitch, ['denim', 1]);
        await page.locator('.theme-fade').waitFor({state:'detached'});
      } else {
        await theme('denim').focus();
        await theme('denim').press('Enter');
        await waitForTheme('denim');
        assert.equal(await theme('denim').getAttribute('aria-pressed'), 'true');
        if (motion === 'reduce') {
          assert.equal(await root.getAttribute('data-theme-reveal'), null);
          assert.equal(await page.locator('.theme-fade').count(), 0);
        } else {
          assert.equal(await root.getAttribute('data-theme-reveal'), '');
          await page.evaluate(() => {
            for (const id of ['blush', 'pine', 'cream']) document.querySelector('[data-theme-choice="' + id + '"]').click();
          });
          await waitForTheme('cream');
          await page.waitForFunction(() => !document.documentElement.hasAttribute('data-theme-reveal'));
          assert.equal(await theme('cream').getAttribute('aria-pressed'), 'true');
        }
      }
      assert.equal(await page.locator('[data-theme-choice][aria-pressed=true]').count(), 1);
      if (width === 1370) await capture(page, 'theme-desktop', '#settings-view');
      if (width === 390) await capture(page, 'theme-mobile-dark', '.settings-theme');
      await page.locator('#custom-theme-toggle').click();
      await page.locator('#custom-theme-color').fill('#b84d79');
      await page.locator('#custom-theme-mode').selectOption('dark');
      await page.locator('.theme-roles summary').click();
      await page.locator('#theme-page').fill('#181828');
      await page.locator('#theme-icon').fill('#ffcc88');
      await page.locator('#theme-ink').fill('#ffffee');
      await page.locator('#custom-theme-form button[type=submit]').click();
      await waitForTheme('custom');
      await page.locator('.theme-fade').waitFor({state:'detached'});
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-theme-reveal'));
      assert.equal(await page.locator('[data-theme-choice][aria-pressed=true]').count(), 0);
      assert.equal(await page.locator('#custom-theme').getAttribute('data-active'), '');
      await page.reload();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-opening'));
      assert.equal(await root.getAttribute('data-theme'), 'custom');
      for (const [role,color] of Object.entries({page:'#181828',icon:'#ffcc88',ink:'#ffffee'})) {
        assert.equal(await root.evaluate((el,key) => el.style.getPropertyValue('--palette-' + key), role),color);
      }

      await navigate('ledger');
      await page.locator('button[data-period=month]').click();
      const dining = page.locator('#expenses-body tr').filter({hasText:'正餐'});
      assert.equal(await dining.locator('.tag-chip[data-kind=subcategory]').innerText(), '正餐');
      assert.notEqual(await dining.locator('.tag-chip[data-kind=subcategory]').getAttribute('data-color'), 'gray');
      assert.equal(await dining.locator('.tag-chip[data-kind=state]').innerText(), '大额');
      assert.equal(await dining.locator('.expense-amount').evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      }), 1);
      assert.equal(await page.locator('#expenses-body tr').filter({hasText:'旧月卡'}).locator('.tag-chip', {hasText:'月卡'}).count(), 1);
      assert.equal(await page.locator('#ledger-income-rows .tag-chip[data-kind=subcategory]').innerText(), '加班费');
      if (width === 390) await capture(page, 'bill-tags-mobile', '#expenses-table');
      await dining.getByRole('button', {name:/编辑/}).click();
      const child = page.locator('#entry-subcategories').getByRole('button', {name:'正餐'});
      assert.equal(await child.getAttribute('aria-pressed'), 'true');
      assert.equal(await child.getAttribute('data-color'), await dining.locator('.tag-chip[data-kind=subcategory]').getAttribute('data-color'));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      console.log('PASS category layout, navigation, language, tags and palette at ' + width + 'x' + height);
      await context.close();
    }

    const native = await browser.newPage({viewport:{width:1024,height:620}, reducedMotion:'no-preference'});
    native.on('pageerror', error => errors.push(error.stack));
    await native.addInitScript(() => {
      window.BillFiles = {setPaperColor(color) { window.nativePaper = color; }};
    });
    await native.goto(url);
    await native.waitForFunction(() => !document.documentElement.hasAttribute('data-opening'));
    await native.locator('[data-view=settings]').click();
    await native.locator('#theme-library > summary').click();
    await native.locator('#theme-dark-label').click();
    const nativeSwitch = await native.locator('[data-theme-choice=graphite]').evaluate(swatch => {
      swatch.click();
      return {
        finePointer:matchMedia('(pointer:fine)').matches,
        theme:document.documentElement.dataset.theme,
        fade:Boolean(document.querySelector('.theme-fade')),
        paperSynced:window.nativePaper === document.querySelector('#theme-color').content,
      };
    });
    assert.deepEqual(nativeSwitch, {finePointer:true, theme:'graphite', fade:true, paperSynced:true});
    await native.evaluate(data => {
      localStorage.setItem('heng-ledger-v1-normal', JSON.stringify(data));
      sessionStorage.setItem('heng-ledger-v1-normal-present','yes');
      sessionStorage.setItem('simulate-miss','once');
    },book);
    await native.addInitScript(()=>{
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function(key){
        if (this === localStorage && key === 'heng-ledger-v1-normal' && sessionStorage.getItem('simulate-miss')) {
          if (sessionStorage.getItem('simulate-miss') === 'once') sessionStorage.removeItem('simulate-miss');
          return null;
        }
        return get.call(this,key);
      };
    });
    await native.reload();
    await native.waitForFunction(()=>!document.documentElement.hasAttribute('data-storage-retry') && !badBook);
    assert.equal(await native.evaluate(()=>book.accounts[0].id),'wallet');
    await native.evaluate(()=>sessionStorage.setItem('simulate-miss','always'));
    await native.reload();
    await native.waitForFunction(()=>!document.documentElement.hasAttribute('data-storage-retry') && badBook);
    assert.equal(await native.evaluate(()=>{
      try {persist(book);return false} catch {return true}
    }),true);
    console.log('PASS missing storage retry and protection against overwriting the previous book');
    await native.close();
    console.log('PASS Android theme path with a desktop-sized viewport');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
