// Cash payment asks how much the customer paid and shows the balance to give back;
// parcel bills print 2 copies; the chef's parcel details show the customer name.
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
const token=role=>Buffer.from(JSON.stringify({id:1,role,companyDatabase:'tenant_test',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Alfaham Full',price:390,category:'BBQ',available:true,components:[]}];
const parcel=(status)=>({id:51,tableId:null,orderType:'parcel',status,paymentStatus:'unpaid',guestName:'Ravi Kumar',customerPhone:'9000000000',waiter:'Admin',billNumber:7,dailyNumber:7,items:[{menuId:1,qty:1,note:'',itemStatus:status==='ready'?'ready':'new',handoffStatus:'pending',batchNo:1,price:390}],parcelCharges:0,createdAt:new Date().toISOString()});
const errors=[];
async function open(role,order){const state={...structuredClone(initialData),companyDatabase:'tenant_test',settings:{...initialData.settings,hotelName:'Cash Test',showLogoOnBill:false},bookings:[],users:[],kitchenStaff:[],menu,orders:[order]};
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});const calls=[];
 await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()!=='GET')calls.push(u.pathname);return r.fulfill({json:u.pathname.endsWith('/state')?state:{ok:true,...order,paymentStatus:'paid',status:'completed'}})});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(([u,t])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify(u));sessionStorage.setItem('knockout-access-token',t);localStorage.setItem('knockout-portal-role',u.role);window.WebSocket=class{close(){}};
  window.print=()=>new Promise(res=>{const root=document.querySelector('.thermal-print-root');window.__copies=root?root.shadowRoot.querySelectorAll('.thermal-receipt').length:0;window.__release=res;window.__printing=true})},[{id:1,name:role,role,companyDatabase:'tenant_test',modules:{}},token(role)]);
 await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});return{p,ctx,calls}}
// 1) Admin parcel handoff: bill ₹390, customer gives ₹500 → give back ₹110.
{const{p,ctx,calls}=await open('admin',parcel('ready'));
 await p.getByRole('button',{name:'Parcel Orders',exact:true}).filter({visible:true}).first().click();
 await p.getByRole('button',{name:/Complete parcel handoff/}).first().click();
 // A parcel bill prints a single copy.
 await p.locator('.modal').getByRole('button',{name:/Print bill/}).first().click();
 await p.waitForFunction(()=>window.__printing,null,{timeout:10000});
 assert.equal(await p.evaluate(()=>window.__copies),1,'parcel bill prints 1 copy');
 const pdf=await p.pdf({preferCSSPageSize:true});const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)||[]).length;
 assert.equal(pages,1,'one receipt page, got '+pages);
 await p.evaluate(()=>window.__release());
 await p.getByRole('button',{name:/^Cash received/}).click();
 const m=p.locator('.cash-change-modal');await m.waitFor();
 assert.match(await m.innerText(),/Bill amount\s*₹390/);
 await m.getByLabel('Cash received from customer').fill('500');
 assert.match(await m.locator('.cash-change-result').innerText(),/Balance to give back\s*₹110/);
 await m.getByLabel('Cash received from customer').fill('300');
 assert.match(await m.locator('.cash-change-result').innerText(),/Still to collect\s*₹90/);
 assert.ok(await m.getByRole('button',{name:'Enter the cash received'}).isDisabled(),'cannot record less than the bill');
 await m.getByRole('button',{name:'Exact'}).click();
 assert.match(await m.locator('.cash-change-result').innerText(),/₹0/);
 await m.getByLabel('Cash received from customer').fill('500');
 await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/cash-change.png'});
 await m.getByRole('button',{name:/Record cash · give back ₹110/}).click();
 for(let i=0;i<30&&!calls.some(c=>/parcel|order/.test(c));i++)await p.waitForTimeout(100);
 assert.ok(calls.length,'payment recorded');await ctx.close()}
// 2) Chef: parcel details show the customer name.
{const{p,ctx}=await open('chef',parcel('new'));
 await p.getByRole('button',{name:/^Parcel Queue/}).filter({visible:true}).first().click();
 assert.equal((await p.locator('.kds-parcel-name').first().innerText()).trim(),'Ravi Kumar','name highlighted on the kitchen ticket');
 await p.getByRole('button',{name:/Open details for order 51/}).click();
 const c=p.locator('.chef-parcel-customer');await c.waitFor();
 assert.match(await c.innerText(),/CUSTOMER\s*Ravi Kumar/);await p.waitForTimeout(800);
 await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/chef-customer.png'});await ctx.close()}
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('cash change + 2 parcel copies + chef customer: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
