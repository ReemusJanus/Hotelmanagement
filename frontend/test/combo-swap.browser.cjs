// Changing what is inside a combo for one order (Alfaham + 2 rice instead of 10 parotta).
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214',shots=process.env.SHOT_DIR||'.';
const token=role=>Buffer.from(JSON.stringify({id:1,role,companyDatabase:'t',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Full BBQ',price:420,category:'BBQ',available:true,components:[]},{id:2,name:'Parotta',price:15,category:'Parotta',available:true,components:[]},{id:3,name:'Chicken Fried Rice',price:150,category:'Rice',available:true,components:[]},
 {id:9,name:'Combo 1 · Alfaham + 10 Parotta',price:499,category:'Combo Offers',isCombo:true,available:true,components:[{menuId:1,name:'Full BBQ',quantity:1},{menuId:2,name:'Parotta',quantity:10}]}];
const errors=[];
async function open(role,orders=[]){const state={...structuredClone(initialData),companyDatabase:'t',settings:{...initialData.settings,hotelName:'Combo Swap',showLogoOnBill:false},bookings:[],users:[],kitchenStaff:[],menu,orders};
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});const posts=[];
 await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()==='POST'){posts.push(JSON.parse(r.request().postData()||'{}'));return r.fulfill({status:201,json:{id:70,paymentStatus:'unpaid',bill:{total:499}}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{}})});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(([u,t])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify(u));sessionStorage.setItem('knockout-access-token',t);window.WebSocket=class{close(){}}},[{id:1,name:role,role,companyDatabase:'t',modules:{}},token(role)]);
 await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});return{p,ctx,posts}}
// 1) Admin parcel: Combo 1 with 2 fried rice instead of 10 parotta.
{const{p,ctx,posts}=await open('admin');
 await p.getByRole('button',{name:'Parcel Orders',exact:true}).filter({visible:true}).first().click();
 await p.getByRole('button',{name:/New parcel order/}).first().click();
 const m=p.locator('.modal').filter({hasText:'Take a parcel order'});
 await m.getByLabel('Customer name').fill('Ravi');
 await m.getByRole('button',{name:/Combo 1 · Alfaham/}).first().click();
 await m.getByRole('button',{name:/^Customize$/}).click();
 const ed=m.locator('.combo-editor');await ed.waitFor();
 assert.match(await ed.innerText(),/Full BBQ[\s\S]*1[\s\S]*Parotta[\s\S]*10/);
 for(let i=0;i<10;i++)await ed.getByRole('button',{name:'Fewer Parotta'}).click();
 assert.doesNotMatch(await ed.locator('ul').innerText(),/Parotta/,'parotta removed');
 await ed.getByLabel(/Add an item to/).selectOption({label:'Chicken Fried Rice'});await ed.getByRole('button',{name:/Add$/}).click();
 await ed.getByRole('button',{name:'More Chicken Fried Rice'}).click();
 assert.match(await ed.innerText(),/CHANGED FOR THIS ORDER/);
 await p.screenshot({path:shots+'/combo-swap-edit.png'});
 await m.getByRole('button',{name:/Send parcel to kitchen/}).click();
 for(let i=0;i<30&&!posts.length;i++)await p.waitForTimeout(100);
 assert.deepEqual(posts[0].items,[{menuId:9,qty:1,note:'',comboItems:[{menuId:1,quantity:1},{menuId:3,quantity:2}]}]);
 await ctx.close()}
// 2) Chef sees the changed contents, marked CHANGED; a standard combo shows its normal contents.
{const line=(combo)=>({menuId:9,qty:1,note:'',itemStatus:'new',handoffStatus:'pending',batchNo:1,price:499,portion:'',comboItems:combo});
 const order={id:71,orderType:'parcel',status:'new',paymentStatus:'unpaid',guestName:'Ravi',billNumber:12,items:[line([{menuId:1,name:'Full BBQ',quantity:1},{menuId:3,name:'Chicken Fried Rice',quantity:2}]),line(null)],createdAt:new Date().toISOString()};
 const{p,ctx}=await open('chef',[order]);
 await p.getByRole('button',{name:/^Parcel Queue/}).filter({visible:true}).first().click();
 const t=p.locator('.kds-items');await t.first().waitFor();
 const text=await t.first().innerText();
 assert.match(text,/CHANGED\s*1× Full BBQ \+ 2× Chicken Fried Rice/);assert.match(text,/1× Full BBQ \+ 10× Parotta/);
 await p.waitForTimeout(400);await p.screenshot({path:shots+'/combo-swap-chef.png'});await ctx.close()}
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('combo swap per order: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
