// Parcel "Add items": extra food after the customer paid; only the balance is collected.
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
const token=Buffer.from(JSON.stringify({id:1,role:'admin',companyDatabase:'tenant_test',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Alfaham Full',price:390,category:'BBQ',available:true,components:[]},{id:2,name:'Lime Juice',price:50,category:'Juice',available:true,components:[]}];
const line=(menuId,qty,batchNo,price)=>({menuId,qty,note:'',itemStatus:'new',handoffStatus:'pending',batchNo,price,portion:''});
const paid={id:61,orderType:'parcel',status:'new',paymentStatus:'paid',paymentMethod:'Cash',guestName:'Ravi Kumar',customerPhone:'',billNumber:8,items:[line(1,1,1,390)],parcelCharges:0,total:390,createdAt:new Date().toISOString()};
const partPaid={id:62,orderType:'parcel',status:'ready',paymentStatus:'unpaid',priorPayment:{batch:1,parts:[{method:'Cash',amount:390}]},guestName:'Meena',customerPhone:'',billNumber:9,items:[{...line(1,1,1,390),itemStatus:'ready'},{...line(2,2,2,50),itemStatus:'ready'}],parcelCharges:0,createdAt:new Date().toISOString()};
const state={...structuredClone(initialData),companyDatabase:'tenant_test',settings:{...initialData.settings,hotelName:'Add Test',showLogoOnBill:false},bookings:[],users:[],kitchenStaff:[],menu,orders:[paid,partPaid]};
const ctx=await browser.newContext({viewport:{width:1440,height:900}});const posts=[];const errors=[];
await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()==='POST'){posts.push({path:u.pathname,body:JSON.parse(r.request().postData()||'{}')});return r.fulfill({status:201,json:{id:61,batchNo:2,paidEarlier:390,balanceDue:100,bill:{total:490}}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{}})});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(([t])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify({id:1,name:'Admin',role:'admin',companyDatabase:'tenant_test',modules:{}}));sessionStorage.setItem('knockout-access-token',t);window.WebSocket=class{close(){}}},[token]);
await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await p.getByRole('button',{name:'Parcel Orders',exact:true}).filter({visible:true}).first().click();
// 1) Paid parcel → Add items → 2 Lime Juice → balance ₹100.
const card=p.locator('.parcel-card').filter({hasText:'Ravi Kumar'});
assert.equal((await card.locator('.parcel-customer-name').innerText()).trim(),'Ravi Kumar','name highlighted on the card');
await card.getByRole('button',{name:/Add items/}).click();
const m=p.locator('.modal').filter({hasText:'Add items · Bill #8'});await m.waitFor();
assert.equal(await m.getByLabel('Customer name (optional)').count(),0,'no new-customer fields');
await m.getByRole('button',{name:/Lime Juice/}).first().click();await m.getByRole('button',{name:/Lime Juice/}).first().click();
const text=await m.innerText();
assert.match(text,/Bill so far\s*₹390/);assert.match(text,/New bill total\s*₹490/);assert.match(text,/Paid earlier\s*₹390/);assert.match(text,/Balance to collect\s*₹100/);
await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/add-items.png'});
await m.getByRole('button',{name:/Add to parcel & send to kitchen/}).click();
for(let i=0;i<30&&!posts.length;i++)await p.waitForTimeout(100);
assert.deepEqual(posts[0],{path:'/api/parcels/61/items',body:{items:[{menuId:2,qty:2,note:''}]}});
await p.locator('.toast').filter({hasText:'collect the balance ₹100'}).first().waitFor();
// 2) Part-paid parcel: card shows the balance; handoff asks only for the balance.
const c2=p.locator('.parcel-card').filter({hasText:'Meena'});
assert.match(await c2.locator('.parcel-balance-note').innerText(),/Paid earlier\s*₹390[\s\S]*Balance to collect\s*₹100/);
await c2.getByRole('button',{name:/Complete parcel handoff/}).click();
await p.getByText('Record ₹100 cash and complete').waitFor();
// Printed bill shows the earlier payment and the balance.
const receipt=await p.locator('.modal .thermal-receipt').innerText();
assert.match(receipt,/Paid earlier · Cash\s*390\.00/);assert.match(receipt,/BALANCE DUE\s*₹100\.00/);
await p.getByRole('button',{name:/^Cash received/}).click();
assert.match(await p.locator('.cash-change-modal').innerText(),/Bill amount\s*₹100/);
await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/balance-handoff.png'});
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('parcel add items + balance: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
