// Dine-in parcel item + combo delete, end to end against a local seeded backend (test database only).
// TEST_URL=http://localhost:5200 API_URL=http://127.0.0.1:5100 HOTEL=1234 PIN_ADMIN=111111 PIN_WAITER=111112 PIN_CHEF=111113 PGURL=postgres://postgres:x@127.0.0.1:55432/knockout_e2e [OUT=dir] node frontend/test/dinein-parcel.browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
const pg=require(require.resolve('pg',{paths:[__dirname+'/../../backend',__dirname+'/../../node_modules']}));
const E=process.env,U=E.TEST_URL,S='knockout',shot=(p,n)=>E.OUT?p.screenshot({path:`${E.OUT}/${n}.png`}):null;
(async()=>{const db=new pg.Client(E.PGURL);await db.connect();const q=async(s,v)=>(await db.query(s,v)).rows;
 const browser=await chromium.launch({executablePath:E.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 async function session(pin,width=1440){const ctx=await browser.newContext({viewport:{width,height:width<500?844:900}}),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(U+'/login',{waitUntil:'domcontentloaded'});await page.locator('.hotel-id-field input').fill(E.HOTEL);await page.keyboard.press('Tab');await page.keyboard.type(pin);await page.locator('.shell').first().waitFor({timeout:20000});return{page,ctx,errors}}
 const modal=page=>page.locator('.modal:not(.mobile-navigation-drawer)').last();
 try{
  await q(`UPDATE ${S}.orders SET status='cancelled',cancelled_at=NOW() WHERE table_id=2 AND status NOT IN ('completed','cancelled')`);
  await q(`UPDATE ${S}.restaurant_tables SET status='available',order_id=NULL,active_booking_id=NULL,guest_name='',booking_time='' WHERE id=2`);
  const [A,B]=await q(`SELECT id,name,price FROM ${S}.menu_items WHERE available AND NOT is_combo AND archived_at IS NULL AND category NOT ILIKE '%juice%' ORDER BY id LIMIT 2`);
  // 1. Waiter: one dish to eat here, one packed to take away.
  for(const width of [390,1440]){
   const w=await session(E.PIN_WAITER,width),p=w.page;
   await p.locator('nav').getByRole('button',{name:'Tables',exact:true}).filter({visible:true}).first().click({force:true});await p.getByText('T02',{exact:true}).first().waitFor();await p.waitForTimeout(600);await p.getByText('T02',{exact:true}).first().click({force:true});
   await modal(p).getByRole('button',{name:'2 guests',exact:true}).click();
   await modal(p).getByPlaceholder('Search menu items…').waitFor();
   await modal(p).getByRole('button',{name:`Add ${A.name}`}).click();await modal(p).getByRole('button',{name:`Add ${B.name}`}).click();
   const line=modal(p).locator('.cart-lines>div').filter({hasText:B.name});
   if(!(await line.isVisible())){const open=modal(p).getByRole('button',{name:/view order|cart|items/i}).first();if(await open.isVisible().catch(()=>false))await open.click()}
   await line.getByRole('button',{name:/Dine-in/}).click();
   assert.equal(await line.getByRole('button',{name:/Parcel/}).getAttribute('aria-pressed'),'true');
   await shot(p,`waiter-cart-${width}`);
   if(width===390){await w.ctx.close();await q(`UPDATE ${S}.orders SET status='cancelled',cancelled_at=NOW() WHERE table_id=2 AND status NOT IN ('completed','cancelled')`);await q(`UPDATE ${S}.restaurant_tables SET status='available',order_id=NULL,guest_name='' WHERE id=2`);continue}
   await modal(p).getByRole('button',{name:/^(Submit this order|Send to kitchen)/}).filter({visible:true}).first().click();
   await p.locator('.toast').filter({hasText:/sent to kitchen/}).first().waitFor({timeout:15000});
   assert.deepEqual(w.errors,[]);await w.ctx.close();
  }
  const [order]=await q(`SELECT id FROM ${S}.orders WHERE table_id=2 AND status NOT IN ('completed','cancelled') ORDER BY id DESC LIMIT 1`);
  const lines=await q(`SELECT menu_id,takeaway FROM ${S}.order_items WHERE order_id=$1 ORDER BY id`,[order.id]);
  assert.deepEqual(lines.map(l=>[Number(l.menu_id),l.takeaway]),[[Number(A.id),false],[Number(B.id),true]]);
  // 2. Kitchen sees the PARCEL tag on that line only.
  const c=await session(E.PIN_CHEF);await c.page.getByRole('button',{name:'Open table orders'}).click().catch(()=>{});
  const ticket=c.page.locator('.kds-ticket').filter({hasText:`#${order.id}`}).first();await ticket.waitFor({timeout:15000});
  assert.equal(await ticket.locator('.parcel-tag').count(),1);assert.match(await ticket.locator('li').filter({has:c.page.locator('.parcel-tag')}).innerText(),new RegExp(B.name));
  await c.page.waitForTimeout(800);await shot(c.page,'chef-ticket');assert.deepEqual(c.errors,[]);await c.ctx.close();
  // 3. Waiter asks for the bill; the admin adds a packing charge and is paid.
  // Service itself is covered by other tests: mark the food as served so the bill can be asked for.
  await q(`UPDATE ${S}.order_items SET production_status='ready',handoff_status='received' WHERE order_id=$1`,[order.id]);await q(`UPDATE ${S}.orders SET status='served' WHERE id=$1`,[order.id]);
  const login=await (await fetch(E.API_URL+'/api/public/resolve-login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({hotelId:E.HOTEL,pin:E.PIN_WAITER})})).json();
  const rb=await fetch(`${E.API_URL}/api/orders/${order.id}/request-bill`,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+login.accessToken,'x-portal-role':'waiter'},body:'{}'});assert(rb.ok,'request bill '+rb.status);
  const a=await session(E.PIN_ADMIN),ap=a.page;
  await ap.locator('nav').getByRole('button',{name:'Tables',exact:true}).first().click({force:true});
  const field=ap.locator('.parcel-charge-field input');await field.waitFor({timeout:20000});
  assert.match(await ap.locator('.parcel-charge-field').innerText(),/1 item packed to take away/);
  await field.fill('15');await ap.waitForTimeout(300);
  const food=Number(A.price)+Number(B.price);assert.match(await ap.locator('.payment-panel h2.bill-amount').innerText(),new RegExp((food+15).toLocaleString('en-IN')));
  assert(await ap.locator('.modal').getByText(new RegExp(`${B.name} \\(Parcel\\)`)).first().isVisible(),'receipt marks the parcel line');
  await shot(ap,'admin-bill');
  await ap.getByRole('button',{name:/^Cash/}).click();await ap.locator('.toast').filter({hasText:/payment completed/}).first().waitFor({timeout:15000});
  const [paid]=await q(`SELECT total,parcel_charge FROM ${S}.orders WHERE id=$1`,[order.id]);assert.equal(Number(paid.parcel_charge),15);assert.equal(Number(paid.total),food+15);
  // 4. Admin deletes a combo from the menu.
  await q(`DELETE FROM ${S}.combo_components WHERE combo_id IN (SELECT id FROM ${S}.menu_items WHERE name='UI Combo')`);await q(`DELETE FROM ${S}.menu_items WHERE name='UI Combo'`);
  const [combo]=await q(`INSERT INTO ${S}.menu_items (name,category,description,price,icon,available,is_combo) VALUES ('UI Combo','Combo Offers','',199,'🎁',TRUE,TRUE) RETURNING id`);
  await q(`INSERT INTO ${S}.combo_components (combo_id,menu_id,quantity) VALUES ($1,$2,1)`,[combo.id,A.id]);
  await ap.reload();await ap.locator('.shell').first().waitFor();
  const nav=ap.getByRole('button',{name:/^Menu$|Menu & Combos|^Menu management/}).first();await nav.click();
  await ap.getByRole('button',{name:/^Combo Offers/}).click();
  const card=ap.locator('.food-card').filter({hasText:'UI Combo'});await card.waitFor();await shot(ap,'admin-combos');
  await card.getByRole('button',{name:'Delete combo UI Combo'}).click();
  await ap.getByRole('button',{name:'Delete combo',exact:true}).click();
  await ap.locator('.toast').filter({hasText:/UI Combo deleted/}).first().waitFor({timeout:15000});
  assert.equal(await ap.locator('.food-card').filter({hasText:'UI Combo'}).count(),0);
  assert.equal((await q(`SELECT COUNT(*)::int n FROM ${S}.menu_items WHERE id=$1`,[combo.id]))[0].n,0);
  assert.deepEqual(a.errors,[]);await a.ctx.close();
  console.log('dine-in parcel + combo delete: all checks passed');
 }finally{await browser.close();await db.end()}
})().catch(e=>{console.error(e);process.exit(1)});
