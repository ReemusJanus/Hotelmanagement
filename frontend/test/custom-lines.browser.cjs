// Per-line Customize (portion + price) and the 6-hour login that survives closing the tab.
// Browser fixtures only; no live customer API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
// A token signed by the server carries {exp}; the client only reads it.
const token=exp=>Buffer.from(JSON.stringify({id:1,role:'admin',companyDatabase:'tenant_test',exp})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Broasted Chicken (Half)',price:200,category:'Broasted Chicken',available:true},{id:2,name:'Alfaham (Full)',price:450,category:'Alfaham BBQ',available:true}];
const state={...structuredClone(initialData),companyDatabase:'tenant_test',settings:{...initialData.settings,hotelName:'Custom Test Hotel',showLogoOnBill:false},bookings:[],users:[],kitchenStaff:[],orders:[],menu,tables:[]};
const admin={id:1,name:'Admin One',role:'admin',companyDatabase:'tenant_test',modules:{}};
const ctx=await browser.newContext({viewport:{width:1440,height:900}});
let posted=null;
await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(u.pathname.endsWith('/parcels')&&r.request().method()==='POST'){posted=JSON.parse(r.request().postData());return r.fulfill({status:201,json:{id:9,paymentStatus:'unpaid',bill:{total:0}}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{modules:{}}})});
const errors=[];
// 1) Signed in an hour ago: closing the tab and opening a new one keeps the login.
const first=await ctx.newPage();first.on('pageerror',e=>errors.push(e.message));
await first.addInitScript(([u,t])=>{if(!localStorage.getItem('seeded')){localStorage.setItem('seeded','1');sessionStorage.setItem('knockout-portal-user',JSON.stringify(u));sessionStorage.setItem('knockout-access-token',t);}window.WebSocket=class{close(){}}},[admin,token(Date.now()+5*3600e3)]);
await first.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await first.getByRole('button',{name:'Parcel Orders',exact:true}).first().waitFor();
assert.ok(await first.evaluate(()=>localStorage.getItem('knockout-portal-session')),'login kept for the 6 hours');
await first.close();
const second=await ctx.newPage();second.on('pageerror',e=>errors.push(e.message));await second.addInitScript(()=>{window.WebSocket=class{close(){}}});
await second.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await second.getByRole('button',{name:'Parcel Orders',exact:true}).first().waitFor({timeout:15000});
assert.equal(await second.evaluate(()=>sessionStorage.getItem('knockout-access-token')!==null),true,'new tab restored the login');

// 2) Customize: Broasted Chicken "1 piece" at ₹100, sent to the server and totalled.
const p=second;
await p.getByRole('button',{name:'Parcel Orders',exact:true}).first().click();
await p.getByRole('button',{name:/New parcel order/}).first().click();
const modal=p.locator('.modal').filter({hasText:'Take a parcel order'});
await modal.getByRole('button',{name:/Broasted Chicken \(Half\)/}).first().click();
await modal.getByRole('button',{name:/^Customize$/}).click();
await modal.getByRole('button',{name:'1 piece',exact:true}).click();
const price=modal.getByLabel('Price per item for Broasted Chicken (Half)');
await price.fill('-5');assert.equal(await modal.getByText('Enter ₹0 or more, with up to 2 decimals.').count(),1,'bad price is flagged');
await price.fill('100');
const cart=modal.locator('.cart-lines');
assert.match(await cart.innerText(),/₹100(\.00)? each \(menu ₹200/,'line shows the custom price and the menu price');
await modal.getByRole('button',{name:/Broasted Chicken \(Half\)/}).first().click(); // qty 2
assert.match(await modal.innerText(),/₹200(\.00)?/,'2 × ₹100');
// The customer name is required: sending without it shows an error and sends nothing.
await modal.getByRole('button',{name:/Send parcel to kitchen/}).click();
await modal.getByText('Enter the customer name before sending the parcel.').waitFor();
await p.waitForTimeout(300);assert.equal(posted,null,'no parcel without a customer name');
await modal.getByLabel('Customer name').fill('  Ravi  ');
await modal.getByRole('button',{name:/Send parcel to kitchen/}).click();
await p.waitForFunction(()=>true);for(let i=0;i<30&&!posted;i++)await p.waitForTimeout(200);
assert.deepEqual(posted.items,[{menuId:1,qty:2,note:'',portion:'1 piece',customPrice:100}]);assert.equal(posted.customerName,'Ravi');

// 3) The 6 hours ran out while the tab was open: signed out with a clear message.
await p.evaluate(t=>{sessionStorage.setItem('knockout-access-token',t)},token(Date.now()+1500));
await p.reload({waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Parcel Orders',exact:true}).first().waitFor();
await p.waitForTimeout(2500);await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
await p.getByText('Your 6-hour login has ended. Please sign in again.').waitFor({timeout:10000});
assert.equal(await p.evaluate(()=>localStorage.getItem('knockout-portal-session')),null,'expired login is not restored');
assert.deepEqual(errors,[],JSON.stringify(errors));
console.log('custom lines + 6-hour login: ok');
await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
