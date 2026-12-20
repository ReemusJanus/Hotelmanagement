// Waiter adds food after the bill was sent to Admin (not paid): the order goes to the kitchen.
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
const token=Buffer.from(JSON.stringify({id:1,role:'waiter',companyDatabase:'t',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Chicken Fried Rice',price:150,category:'Rice',available:true,components:[]},{id:2,name:'Lime Juice',price:30,category:'Juice',available:true,components:[]}];
const state={...structuredClone(initialData),companyDatabase:'t',settings:{...initialData.settings,hotelName:'Reopen'},bookings:[],users:[],kitchenStaff:[],menu};
const t=state.tables[0];t.status='occupied';t.orderId=81;t.guestName='Walk-in Guest';
state.orders=[{id:81,tableId:t.id,orderType:'dine_in',status:'billing_requested',paymentStatus:'unpaid',guestName:'Walk-in Guest',guestCount:2,waiter:'Waiter',billNumber:25,items:[{menuId:1,qty:1,note:'',itemStatus:'ready',handoffStatus:'received',batchNo:1,price:150,portion:''}],createdAt:new Date().toISOString()}];
const ctx=await browser.newContext({viewport:{width:1440,height:900}});const posts=[];const errors=[];
await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()==='POST'){posts.push({path:u.pathname,body:JSON.parse(r.request().postData()||'{}')});return r.fulfill({status:201,json:{id:81,batchNo:2,reopened:true,bill:{total:210}}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{}})});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(([tk])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify({id:1,name:'Waiter',role:'waiter',companyDatabase:'t',modules:{}}));sessionStorage.setItem('knockout-access-token',tk);window.WebSocket=class{close(){}}},[token]);
await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await p.locator('nav').getByRole('button',{name:'Tables',exact:true}).filter({visible:true}).first().click({force:true}).catch(()=>{});
await p.getByText('T'+String(t.number).padStart(2,'0'),{exact:true}).first().click({force:true});
await p.waitForTimeout(800);
await p.getByRole('button',{name:'Add new order',exact:true}).click({timeout:8000});
await p.getByRole('button',{name:'Add Lime Juice'}).click();await p.getByRole('button',{name:'Add Lime Juice'}).click();
await p.getByRole('button',{name:/^Send to kitchen/}).filter({visible:true}).first().click();
for(let i=0;i<30&&!posts.length;i++)await p.waitForTimeout(100);
assert.equal(posts[0].path,'/api/orders/81/items');assert.equal(posts[0].body.batchNo,2);assert.deepEqual(posts[0].body.items,[{menuId:2,qty:2,note:''}]);
await p.locator('.toast').filter({hasText:'bill reopened'}).first().waitFor();
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('add food after bill request: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
