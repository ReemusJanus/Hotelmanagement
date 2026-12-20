// Combo "Mark completed": Admin and Head Chef can complete a combo; the Waiter no longer sees it.
// Browser fixtures only; no live API writes. Run from repository root.
const assert=require('node:assert/strict');const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
(async()=>{const{initialData}=await import(require('node:url').pathToFileURL(require('node:path').resolve('backend/src/store.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const url=process.env.TEST_URL||'http://127.0.0.1:5214';
const token=role=>Buffer.from(JSON.stringify({id:1,role,companyDatabase:'tenant_test',exp:Date.now()+3600e3})).toString('base64url')+'.sig';
const menu=[{id:1,name:'Chicken Fried Rice',price:150,category:'Rice',available:true,components:[]},
 {id:2,name:'Combo Open',price:499,category:'Combo',isCombo:true,available:true,components:[{menuId:1,name:'Chicken Fried Rice',quantity:2}]},
 {id:3,name:'Combo Done',price:499,category:'Combo',isCombo:true,available:false,components:[{menuId:1,name:'Chicken Fried Rice',quantity:1}]}];
const state={...structuredClone(initialData),companyDatabase:'tenant_test',settings:{...initialData.settings,hotelName:'Combo Test'},bookings:[],users:[],kitchenStaff:[],orders:[],menu};
const errors=[];
async function open(role,name){const ctx=await browser.newContext({viewport:{width:1440,height:900}});const patches=[];
 await ctx.route('**/api/**',r=>{const u=new URL(r.request().url());if(r.request().method()==='PATCH'&&/\/menu\/\d+\/availability$/.test(u.pathname)){patches.push({id:Number(u.pathname.split('/')[3]),...JSON.parse(r.request().postData())});return r.fulfill({json:{ok:true}})}if(/\/tables\/\d+\/sessions$/.test(u.pathname)){state.orders=[{id:41,tableId:state.tables[0].id,orderType:'dine-in',status:'new',paymentStatus:'unpaid',guestCount:2,guestName:'',waiter:'Waiter',items:[],createdAt:new Date().toISOString()}];return r.fulfill({status:201,json:{id:41}})}return r.fulfill({json:u.pathname.endsWith('/state')?state:{}})});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(([u,t])=>{sessionStorage.setItem('knockout-portal-user',JSON.stringify(u));sessionStorage.setItem('knockout-access-token',t);localStorage.setItem('knockout-portal-role',u.role);window.WebSocket=class{close(){}}},[{id:1,name,role,companyDatabase:'tenant_test',modules:{}},token(role)]);
 await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});return{p,patches,ctx}}
// Admin: Food & Photos → Combo Offers shows Mark completed / Make available.
{const{p,patches,ctx}=await open('admin','Admin');
 await p.getByRole('button',{name:'Food & Photos',exact:true}).filter({visible:true}).first().click({timeout:15000}).catch(async e=>{await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/fail.png'});console.log((await p.locator('body').innerText()).slice(0,400));throw e});await p.getByRole('button',{name:/^Combo Offers/}).click();
 await p.getByRole('button',{name:'Mark completed Combo Open'}).click();
 await p.getByRole('button',{name:'Make available Combo Done'}).waitFor();
 for(let i=0;i<20&&!patches.length;i++)await p.waitForTimeout(100);
 assert.deepEqual(patches,[{id:2,available:false}],'admin completes the combo');await ctx.close()}
// Head Chef: Dishes page lists combos with the same control.
{const{p,patches,ctx}=await open('chef','Chef');
 await p.getByRole('button',{name:'Dishes',exact:true}).first().click();
 const section=p.locator('.chef-dish-card').filter({hasText:'Combo Open'});await section.waitFor();
 await section.getByRole('button',{name:/Mark completed/}).click();
 assert.equal(await p.locator('.chef-dish-card').filter({hasText:'Combo Done'}).getByRole('button',{name:'Make available'}).count(),1);
 for(let i=0;i<20&&!patches.length;i++)await p.waitForTimeout(100);
 assert.deepEqual(patches,[{id:2,available:false}],'chef completes the combo');await ctx.close()}
// Waiter: the completed combo is not on the ordering screen; the open one is.
{const{p,ctx}=await open('waiter','Waiter');
 const t=state.tables[0];const label=t.number??t.tableNumber;
 await p.locator('nav').getByRole('button',{name:'Tables',exact:true}).filter({visible:true}).first().click({force:true}).catch(()=>{});
 await p.getByText('T'+String(label).padStart(2,'0'),{exact:true}).first().click({force:true});
 const g=p.getByRole('button',{name:/^2( guests)?$/}).first();if(await g.isVisible({timeout:3000}).catch(()=>false))await g.click();
 await p.getByRole('button',{name:'Add Combo Open'}).waitFor({timeout:15000}).catch(async e=>{await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/wfail.png'});throw e});
 assert.equal(await p.getByRole('button',{name:'Add Combo Done'}).count(),0,'completed combo hidden from waiter');
 await p.screenshot({path:(process.env.SHOT_DIR||'.')+'/waiter-combo.png'});await ctx.close()}
assert.deepEqual(errors,[],JSON.stringify(errors));console.log('combo mark completed: ok');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
