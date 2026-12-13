const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');
const {chromium} = require(process.env.BILL_PLAYWRIGHT || 'playwright');
const Ledger = require('../ledger-web.js');
const url = pathToFileURL(resolve(process.argv[2] || 'index.html')).href;

function fixture(size) {
  const b = Ledger.fresh('normal','2026-12');
  b.accounts = ['cash','bank','wallet'].map((kind,i)=>({id:'a'+i,kind,currency:'CNY',opening:500000,name:['现金','工资卡','微信钱包'][i]}));
  b.tags = [{id:'work',name:'工作',color:'jade'}];
  for (let i=0;i<size;i++) {
    const month = (2025+i%2)+'-'+String(Math.floor(i/2)%12+1).padStart(2,'0');
    const rec = b.months[month] ??= Ledger.record();
    const time = month+'-'+String(1+Math.floor(i/24)%28).padStart(2,'0')+' 10:15';
    const common = {time,amount:100+i%1500,accountId:'a'+i%3,note:'日常账目 '+i};
    if (i%5===0) {
      const entry = i%10 ? {kind:'income',category:'工资',sub:'加班费'} : {kind:'transfer',toAccountId:'a'+(i+1)%3};
      b.cashEntries.push({...common,id:'c'+i,...entry});
    } else {
      const group=b.categories[i%b.categories.length];
      rec.expenses.push({...common,category:group.name,sub:group.subs[0],...(i%4 ? {} : {tagIds:['work']})});
    }
  }
  return Ledger.read(b,'normal',true);
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const n of (process.env.BILL_SIZES || "3000,9999,15000,30000").split(",").map(Number)) {
      const p=await browser.newPage({viewport:{width:390,height:820},locale:'zh-CN',reducedMotion:'reduce',timezoneId:'Asia/Shanghai'});
      p.setDefaultTimeout(8000);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      // Freeze civil time without replacing performance.now() or navigation timing.
      await p.addInitScript(()=>{
        const Native=Date;
        const at=Native.parse('2026-12-28T12:00:00+08:00');
        window.Date=class extends Native {
          constructor(...args){super(...(args.length?args:[at]))}
          static now(){return at}
        };
      });
      const appURL='https://appassets.androidplatform.net/assets/index.html';
      if (process.env.BILL_APP_ORIGIN) {
        await p.route(appURL,route=>route.fulfill({path:resolve(process.argv[2]),contentType:'text/html'}));
      }
      await p.goto(process.env.BILL_APP_ORIGIN ? appURL : url);
      const data=JSON.stringify(fixture(n));
      await p.evaluate(raw=>localStorage.setItem('heng-ledger-v1-normal',raw),data);
      await p.reload();
      await p.waitForFunction(()=>!document.documentElement.matches('[data-opening],[data-storage-retry]'));
      const results=await p.evaluate(()=>{
        const out={load: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)};
        function measure(label,fn) {
          const start=performance.now();
          fn();
          document.body.getBoundingClientRect();
          out[label]=Math.round((performance.now()-start)*10)/10;
        }
        const click=selector=>document.querySelector(selector).click();
        for (const name of ['accounts','summary','ledger']) measure(name,()=>click('[data-view='+name+']'));
        measure('day',()=>click('[data-date="2026-12-27"]'));
        measure('history',()=>click('#expense-more'));
        const input=document.querySelector('#expense-search');
        for(const term of ['9','99','999']) measure('search'+term,()=>{
          input.value=term;
          input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        out.rows=document.querySelectorAll('#expenses-body tr').length;
        input.value='';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        click('#expense-more');
        click('.mobile-add');
        const amount=document.querySelector('#amount');
        amount.value='10.00';
        amount.dispatchEvent(new Event('input',{bubbles:true}));
        measure('save',()=>click('#submit-expense'));
        const raw=localStorage.getItem('heng-ledger-v1-normal');
        out.stored=raw.length;
        const saved=(Ledger.decodeLocal || JSON.parse)(raw);
        out.count=saved.cashEntries.length+Object.values(saved.months).reduce((sum,m)=>sum+m.expenses.length,0);
        return out;
      });
      console.log(JSON.stringify({n,chars:data.length,...results}));
      assert.equal(results.count,n+1);
      assert.ok(results.rows>0 && results.rows<=100);
      assert.deepEqual(errors,[]);
      await p.reload();
      await p.waitForFunction(()=>!document.documentElement.matches('[data-opening],[data-storage-retry]'));
      const status=await p.evaluate(()=>{
        const current=localStorage.getItem(bookKey);
        let error='';
        try {Ledger.read((Ledger.decodeLocal || JSON.parse)(current),'normal',true)} catch(e){error=e.message}
        return {count:book.cashEntries.length+Object.values(book.months).reduce((n,m)=>n+m.expenses.length,0),
          error,badBook,memoryOnly,loaded:rawBook?.length,current:current?.length};
      });
      assert.equal(status.count,n+1,JSON.stringify(status));
      assert.ok(!status.badBook && !status.memoryOnly && !status.error);
      if (process.env.BILL_BASELINE) {await p.close(); continue;}
      const rollback = await p.evaluate(()=>{
        const prior = book;
        const snapshot = JSON.stringify(book);
        const set = Storage.prototype.setItem;
        try {
          Storage.prototype.setItem = () => {throw new DOMException('Full','QuotaExceededError')};
          document.querySelector('.mobile-add').click();
          const input = document.querySelector('#amount');
          input.value='20.00';
          input.dispatchEvent(new Event('input',{bubbles:true}));
          document.querySelector('#submit-expense').click();
          return book === prior && JSON.stringify(book) === snapshot && document.querySelector('#entry-sheet').open &&
            document.querySelector('#feedback').textContent.includes('未保存');
        } finally {Storage.prototype.setItem = set}
      });
      assert.ok(rollback, 'Failed saves must leave the previous book intact and the entry editable');
      assert.deepEqual(errors,[]);
      await p.close();
    }
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
