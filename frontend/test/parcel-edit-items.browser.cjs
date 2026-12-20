// Parcel "Edit items": reduce/remove items the customer no longer wants; refund shown on paid parcels.
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
const token=Buffer.from(JSON.stringify({id:1,role:'admin',companyDatabase:'t',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Broasted Chicken (Half)',price:200,category:'Broasted',available:true,components:[]},{id:2,name:'Lime Juice',price:30,category:'Juice',available:true,components:[]},{id:3,name:'Parotta',price:15,category:'Parotta',available:true,components:[]}];
const L=(lineId,menuId,qty,price,extra={})=>({lineId,menuId,qty,price,note:'',itemStatus:'new',handoffStatus:'pending',batchNo:1,portion:'',...extra});
const paid={id:91,orderType:'parcel',status:'preparing',paymentStatus:'paid',paymentMethod:'Cash',guestName:'Ravi',billNumber:14,total:290,items:[L(1,1,1,200,{itemStatus:'preparing'}),L(2,2,3,30)],parcelCharges:0,createdAt:new Date().toISOString()};
const unpaid={id:92,orderType:'parcel',status:'new',paymentStatus:'unpaid',guestName:'Meena',billNumber:15,items:[L(3,3,10,15),L(4,2,1,30)],parcelCharges:0,createdAt:new Date().toISOString()};
const state={...structuredClone(initialData),companyDatabase:'t',settings:{...initialData.settings,hotelName:'Edit'},bookings:[],users:[],kitchenStaff:[],menu,orders:[paid,unpaid]};
const ctx=await browser.newContext({viewport:{width:1440,height:900}});const puts=[];const errors=[];
await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()==='PUT'){const b=JSON.parse(r.request().postData());puts.push({path:u.pathname,body:b});return r.fulfill({json:u.pathname.includes('/91/')?{refund:60,balanceDue:0,bill:{total:230}}:{refund:0,balanceDue:120,bill:{total:120}}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{}})});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(([tk])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify({id:1,name:'Admin',role:'admin',companyDatabase:'t',modules:{}}));sessionStorage.setItem('knockout-access-token',tk);window.WebSocket=class{close(){}}},[token]);
await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await p.getByRole('button',{name:'Parcel Orders',exact:true}).filter({visible:true}).first().click();
// 1) Unpaid: 10 parotta → 8, juice removed.
await p.locator('.parcel-card').filter({hasText:'Meena'}).getByRole('button',{name:/Edit items/}).click();
let m=p.locator('.parcel-edit-modal');await m.waitFor();
await m.getByRole('button',{name:'Fewer Parotta'}).click();await m.getByRole('button',{name:'Fewer Parotta'}).click();
await m.getByRole('button',{name:'Remove Lime Juice'}).click();
assert.match(await m.innerText(),/New bill total\s*₹120/);
await m.getByLabel(/Reason/).fill('Customer does not want the juice');
await m.getByRole('button',{name:'Save changes'}).click();
for(let i=0;i<30&&!puts.length;i++)await p.waitForTimeout(100);
assert.deepEqual(puts[0],{path:'/api/parcels/92/items',body:{items:[{lineId:3,qty:8},{lineId:4,qty:0}],reason:'Customer does not want the juice'}});
// 2) Paid: started item locked; removing 2 juices shows give back ₹60.
await p.locator('.parcel-card').filter({hasText:'Ravi'}).getByRole('button',{name:/Edit items/}).click();
m=p.locator('.parcel-edit-modal');await m.waitFor();
assert.equal(await m.getByRole('button',{name:/Broasted/}).count(),0,'started item has no controls');
assert.match(await m.innerText(),/kitchen started/);
await m.getByRole('button',{name:'Fewer Lime Juice'}).click();await m.getByRole('button',{name:'Fewer Lime Juice'}).click();
assert.match(await m.innerText(),/Already paid\s*₹290[\s\S]*Give back to customer\s*₹60/);
await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/parcel-edit.png'});
await m.getByRole('button',{name:'Save changes'}).click();
await p.locator('.toast').filter({hasText:'give back ₹60'}).first().waitFor();
assert.deepEqual(puts[1].body.items,[{lineId:2,qty:1}]);
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('parcel edit items: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
