import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

test('dine-in parcel items and combo delete',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_dpc_${process.pid}`,port=56124,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
 const control=new pg.Client({...base,database:process.env.PGDATABASE||'postgres'});await control.connect();await control.query(`CREATE DATABASE "${db}"`);
 const env={...process.env,PORT:String(port),MASTER_SESSION_SECRET:'isolated-test-signing-key-not-for-deployment',PGDATABASE:db,DB_NAME:'knockout',MASTER_DB_NAME:'knockout_master',SEED_DEMO_DATA:'true',MASTER_BOOTSTRAP_PIN:'654321',MASTER_BOOTSTRAP_USERNAME:'master',MASTER_BOOTSTRAP_PASSWORD:'test-master-password-1',REDIS_URL:'',NOTIFICATION_WEBHOOK_URL:'',SMS_WEBHOOK_URL:'',EMAIL_WEBHOOK_URL:''};
 let child,logs='',client;
 const launch=async()=>{child=spawn(process.execPath,['--import','./test/fixtures/cancellation-loader.mjs','src/main.js'],{cwd:root,env});child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);for(let i=0;i<150;i++){try{if((await fetch(`http://127.0.0.1:${port}/api/health`)).ok)return}catch{}await new Promise(r=>setTimeout(r,200))}throw new Error(logs)};
 const stop=async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit')}};
 try{
  await launch();client=new pg.Client({...base,database:db});await client.connect();const q=async(s,v)=>(await client.query(s,v)).rows;
  await q("UPDATE knockout.users SET pin=lpad(id::text,6,'1')");await q("UPDATE knockout_master.company_users cu SET pin=u.pin FROM knockout.users u JOIN knockout_master.companies c ON c.database_name='knockout' WHERE cu.company_id=c.id AND cu.tenant_user_id=u.id");
  const pin=role=>q(`SELECT pin FROM knockout.users WHERE role='${role}' AND active LIMIT 1`).then(r=>r[0].pin);
  const login=async p=>(await (await fetch(`http://127.0.0.1:${port}/api/public/resolve-login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({hotelId:'1234',pin:p})})).json());
  const admin=await login(await pin('admin')),waiter=await login(await pin('waiter'));
  const call=async(u,path,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method,headers:{'content-type':'application/json',authorization:`Bearer ${u.accessToken}`,'x-portal-role':u.role},body:body===undefined?undefined:JSON.stringify(body)});return{code:r.status,body:await r.json().catch(()=>null)}};
  const dishes=await q("SELECT id,price FROM knockout.menu_items WHERE available AND NOT is_combo ORDER BY id LIMIT 2");
  const free=await q("SELECT t.id FROM knockout.restaurant_tables t WHERE t.active AND t.status='available' AND t.order_id IS NULL AND NOT EXISTS(SELECT 1 FROM knockout.orders o WHERE o.table_id=t.id AND o.status NOT IN ('completed','cancelled')) AND NOT EXISTS(SELECT 1 FROM knockout.bookings b WHERE b.table_id=t.id AND b.status IN ('confirmed','seated')) ORDER BY t.id LIMIT 6");
  const [A,B]=dishes;

  await t.test('waiter marks single items as parcel; they stay separate from dine-in lines',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[0].id,items:[{menuId:A.id,qty:2},{menuId:A.id,qty:1,takeaway:true}]});assert.equal(made.code,201,JSON.stringify(made.body));
   const more=await call(waiter,`/orders/${made.body.id}/items`,'POST',{items:[{menuId:B.id,qty:1,takeaway:true},{menuId:B.id,qty:1,takeaway:true}]});assert.equal(more.code,201,JSON.stringify(more.body));
   const lines=await q('SELECT menu_id,quantity,takeaway,batch_no FROM knockout.order_items WHERE order_id=$1 ORDER BY id',[made.body.id]);
   assert.deepEqual(lines.map(l=>[l.menu_id,l.quantity,l.takeaway,l.batch_no]),[[Number(A.id),2,false,1],[Number(A.id),1,true,1],[Number(B.id),2,true,2]]);
   const state=(await call(admin,'/state')).body;assert(state.orders.find(o=>o.id===made.body.id).items.some(i=>i.takeaway===true),'state exposes takeaway');
   const done=await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash',parcelCharge:20});assert.equal(done.code,200,JSON.stringify(done.body));
   const food=3*Number(A.price)+2*Number(B.price);assert.equal(done.body.bill.parcelCharges,20);assert.equal(done.body.bill.total,food+20);
   assert(done.body.bill.items.filter(i=>i.takeaway).length===2,'bill lines carry the parcel flag');
   assert.equal(Number((await q('SELECT total FROM knockout.orders WHERE id=$1',[made.body.id]))[0].total),food+20);
  });

  await t.test('a dine-in order without parcel items cannot take a parcel charge',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[1].id,items:[{menuId:A.id,qty:1}]});assert.equal(made.code,201);
   assert.equal((await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash',parcelCharge:10})).code,400);
   const ok=await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(ok.code,200);assert.equal(ok.body.bill.total,Number(A.price));
  });

  await t.test('an unused combo is deleted; only admin can delete',async()=>{
   const combo=await call(admin,'/combos','POST',{name:'Test Combo',price:150,components:[{menuId:A.id,quantity:1},{menuId:B.id,quantity:1}]});assert.equal(combo.code,201);
   assert.equal((await call(waiter,`/combos/${combo.body.id}`,'DELETE')).code,403);
   const del=await call(admin,`/combos/${combo.body.id}`,'DELETE');assert.equal(del.code,200);assert.equal(del.body.deleted,true);
   assert.equal((await q('SELECT COUNT(*)::int n FROM knockout.menu_items WHERE id=$1',[combo.body.id]))[0].n,0);
   assert.equal((await q('SELECT COUNT(*)::int n FROM knockout.combo_components WHERE combo_id=$1',[combo.body.id]))[0].n,0);
   assert.equal((await call(admin,`/combos/${combo.body.id}`,'DELETE')).code,404);
   assert.equal((await call(admin,`/combos/${A.id}`,'DELETE')).code,404,'a plain dish is not a combo');
  });

  await t.test('a combo on a past bill is archived, hidden and cannot be ordered or revived',async()=>{
   const combo=await call(admin,'/combos','POST',{name:'Used Combo',price:199,components:[{menuId:A.id,quantity:2}]});assert.equal(combo.code,201);
   const made=await call(waiter,'/orders','POST',{tableId:free[2].id,items:[{menuId:combo.body.id,qty:1}]});assert.equal(made.code,201);
   const del=await call(admin,`/combos/${combo.body.id}`,'DELETE');assert.equal(del.code,200);assert.equal(del.body.archived,true);
   const item=(await call(admin,'/state')).body.menu.find(m=>m.id===combo.body.id);assert(item.archivedAt,'still present for old bills');assert.equal(item.available,false);
   assert.equal((await call(waiter,`/orders/${made.body.id}/items`,'POST',{items:[{menuId:combo.body.id,qty:1}]})).code,400);
   assert.equal((await call(admin,`/menu/${combo.body.id}/availability`,'PATCH',{available:true})).code,404);
   assert.equal((await call(admin,`/combos/${combo.body.id}`,'PUT',{name:'Back',price:1,components:[{menuId:A.id,quantity:1}]})).code,404);
   const bill=await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(bill.code,200);assert.equal(bill.body.bill.items[0].name,'Used Combo');
  });

  const served=async id=>{await q("UPDATE knockout.order_items SET production_status='ready',handoff_status='received' WHERE order_id=$1",[id]);await q("UPDATE knockout.orders SET status='served' WHERE id=$1",[id])};
  await t.test('waiter answers "any parcel?" when asking for the bill; yes allows a packing charge',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[3].id,items:[{menuId:A.id,qty:1}]});assert.equal(made.code,201);await served(made.body.id);
   assert.equal((await call(waiter,`/orders/${made.body.id}/request-bill`,'POST',{parcel:true})).code,200);
   const st=(await call(admin,'/state')).body.orders.find(o=>o.id===made.body.id);assert.equal(st.parcelRequested,true);
   const done=await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash',parcelCharge:10});assert.equal(done.code,200,JSON.stringify(done.body));assert.equal(done.body.bill.total,Number(A.price)+10);
   const other=await call(waiter,'/orders','POST',{tableId:free[4].id,items:[{menuId:A.id,qty:1}]});await served(other.body.id);
   assert.equal((await call(waiter,`/orders/${other.body.id}/request-bill`,'POST',{parcel:false})).code,200);
   assert.equal((await q('SELECT takeaway_requested FROM knockout.orders WHERE id=$1',[other.body.id]))[0].takeaway_requested,false);
   assert.equal((await call(admin,`/orders/${other.body.id}/finalize`,'POST',{paymentMethod:'Cash',parcelCharge:10})).code,400,'no parcel → no packing charge');
   assert.equal((await call(admin,`/orders/${other.body.id}/finalize`,'POST',{paymentMethod:'Cash'})).code,200);
  });
  await t.test('admin deletes a group billed by mistake; its number is reused; paid bills stay',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[5].id,items:[{menuId:A.id,qty:1}]});await served(made.body.id);
   assert.equal((await call(waiter,`/orders/${made.body.id}/request-bill`,'POST',{parcel:false})).code,200);
   const number=(await call(admin,'/state')).body.orders.find(o=>o.id===made.body.id).dailyNumber;
   assert.equal((await call(waiter,`/orders/${made.body.id}/cancel`,'POST',{reason:'mistake',adminOverride:true})).code,409,'waiter cannot delete a billed group');
   assert.equal((await call(admin,`/orders/${made.body.id}/cancel`,'POST',{reason:'',adminOverride:true})).code,400,'reason required');
   const del=await call(admin,`/orders/${made.body.id}/cancel`,'POST',{reason:'Table opened by mistake',adminOverride:true});assert.equal(del.code,200,JSON.stringify(del.body));
   assert.equal((await q('SELECT status FROM knockout.restaurant_tables WHERE id=$1',[free[5].id]))[0].status,'available');
   assert.equal((await q('SELECT reason FROM knockout.order_cancellations WHERE order_id=$1',[made.body.id]))[0].reason,'Table opened by mistake');
   const next=await call(waiter,'/orders','POST',{tableId:free[5].id,items:[{menuId:A.id,qty:1}]});assert.equal(next.code,201);
   assert.equal((await call(admin,'/state')).body.orders.find(o=>o.id===next.body.id).dailyNumber,number,'next bill reuses the deleted number');
   const paid=(await q("SELECT id FROM knockout.orders WHERE payment_status='paid' ORDER BY id DESC LIMIT 1"))[0];
   assert.equal((await call(admin,`/orders/${paid.id}/cancel`,'POST',{reason:'try delete',adminOverride:true})).code,409,'paid bills cannot be deleted');
  });
  await t.test('a parcel can be paid split (cash + UPI) when it is created or later',async()=>{
   const total=2*Number(A.price);
   const bad=await call(admin,'/parcels','POST',{customerName:'Split Bad',items:[{menuId:A.id,qty:2}],payments:[{method:'Cash',amount:1},{method:'Card / UPI',amount:1}]});assert.equal(bad.code,400,'split must add up to the bill');
   assert.equal((await q("SELECT COUNT(*)::int n FROM knockout.orders WHERE guest_name='Split Bad'"))[0].n,0,'nothing saved when the split is wrong');
   const cash=Math.round(total*0.4*100)/100,card=Math.round((total-cash)*100)/100;
   const made=await call(admin,'/parcels','POST',{customerName:'Split Now',items:[{menuId:A.id,qty:2}],payments:[{method:'Cash',amount:cash},{method:'Card / UPI',amount:card}]});assert.equal(made.code,201,JSON.stringify(made.body));
   assert.equal(made.body.paymentStatus,'paid');assert.equal(made.body.paymentMethod,'Split');
   const [row]=await q('SELECT payment_status,payment_method,payment_split,total FROM knockout.orders WHERE id=$1',[made.body.id]);
   assert.deepEqual([row.payment_status,row.payment_method,Number(row.total)],['paid','Split',total]);assert.equal(row.payment_split.length,2);
   const single=await call(admin,'/parcels','POST',{customerName:'Cash Now',items:[{menuId:A.id,qty:1}],paymentMethod:'Cash'});assert.equal(single.code,201);assert.equal(single.body.paymentMethod,'Cash');
   const later=await call(admin,'/parcels','POST',{customerName:'Pay Later',items:[{menuId:A.id,qty:2}]});assert.equal(later.body.paymentStatus,'unpaid');
   const withCharge=await call(admin,'/parcels','POST',{customerName:'Charge Split',items:[{menuId:A.id,qty:2}],parcelCharge:20,payments:[{method:'Cash',amount:cash},{method:'Card / UPI',amount:Math.round((card+20)*100)/100}]});assert.equal(withCharge.code,201,JSON.stringify(withCharge.body));
   assert.equal(withCharge.body.bill.parcelCharges,20);assert.equal(withCharge.body.bill.total,total+20);
   assert.deepEqual((await q('SELECT parcel_charge,total FROM knockout.orders WHERE id=$1',[withCharge.body.id])).map(r=>[Number(r.parcel_charge),Number(r.total)])[0],[20,total+20]);
   const paid=await call(admin,`/orders/${later.body.id}/mark-paid`,'POST',{payments:[{method:'Cash',amount:cash},{method:'Card / UPI',amount:card}]});assert.equal(paid.code,200,JSON.stringify(paid.body));assert.equal(paid.body.paymentMethod,'Split');
  });
  await t.test('bill numbers restart at #1 every day and are given when the order is opened',async()=>{
   // Pretend every existing bill belongs to yesterday: today's first order must be #1.
   await q("UPDATE knockout.orders SET bill_date=CURRENT_DATE-1 WHERE bill_date=CURRENT_DATE");
   const tables=(await q("SELECT t.id FROM knockout.restaurant_tables t WHERE t.active AND t.status='available' AND t.order_id IS NULL AND NOT EXISTS(SELECT 1 FROM knockout.bookings b WHERE b.table_id=t.id AND b.status IN ('confirmed','seated')) ORDER BY t.id LIMIT 3")).map(r=>r.id);
   const one=await call(waiter,'/orders','POST',{tableId:tables[0],items:[{menuId:A.id,qty:1}]}),two=await call(waiter,'/orders','POST',{tableId:tables[1],items:[{menuId:A.id,qty:1}]});
   const parcel=await call(admin,'/parcels','POST',{customerName:'Numbered',items:[{menuId:A.id,qty:1}]});
   const num=async id=>(await q('SELECT bill_number,bill_date=CURRENT_DATE today,guest_name FROM knockout.orders WHERE id=$1',[id]))[0];
   assert.deepEqual([(await num(one.body.id)).bill_number,(await num(two.body.id)).bill_number,(await num(parcel.body.id)).bill_number],[1,2,3]);
   assert.equal((await num(parcel.body.id)).guest_name,'Numbered','the customer name is kept');
   const st=(await call(admin,'/state')).body.orders.find(o=>o.id===two.body.id);assert.equal(st.billNumber,2);assert.equal(st.dailyNumber,2);
   // Delete the latest (#3): the next order reuses #3.
   assert.equal((await call(admin,`/orders/${parcel.body.id}/cancel`,'POST',{reason:'mistake',adminOverride:true})).code,200);
   assert.equal((await num(parcel.body.id)).bill_number,null);
   const three=await call(waiter,'/orders','POST',{tableId:tables[2],items:[{menuId:A.id,qty:1}]});assert.equal((await num(three.body.id)).bill_number,3);
   // Paying keeps the number given at opening.
   await served(two.body.id);await call(waiter,`/orders/${two.body.id}/request-bill`,'POST',{parcel:false});
   const paid=await call(admin,`/orders/${two.body.id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(paid.code,200);assert.equal(paid.body.billNumber,2);
  });
  await t.test('a combo can include extra items that are not on the menu',async()=>{
   assert.equal((await call(admin,'/combos','POST',{name:'Bad Extra',price:99,components:[{name:'  ',quantity:1}]})).code,400,'extra items need a name');
   const combo=await call(admin,'/combos','POST',{name:'Snack Box',price:149,components:[{menuId:A.id,quantity:1},{name:' Mayonnaise   dip ',quantity:2}]});assert.equal(combo.code,201,JSON.stringify(combo.body));
   let item=(await call(admin,'/state')).body.menu.find(m=>m.id===combo.body.id);
   assert.deepEqual(item.components.map(c=>[c.name,c.quantity,!!c.custom]).sort(),[[(await q('SELECT name FROM knockout.menu_items WHERE id=$1',[A.id]))[0].name,1,false],['Mayonnaise dip',2,true]].sort());
   assert.equal((await q("SELECT COUNT(*)::int n FROM knockout.menu_items WHERE name='Mayonnaise dip'"))[0].n,0,'extras never become menu dishes');
   const onlyExtras=await call(admin,`/combos/${combo.body.id}`,'PUT',{name:'Snack Box',price:149,components:[{name:'Soft drink',quantity:1}]});assert.equal(onlyExtras.code,200);
   item=(await call(admin,'/state')).body.menu.find(m=>m.id===combo.body.id);assert.deepEqual(item.components.map(c=>c.name),['Soft drink']);
   const order=await call(admin,'/parcels','POST',{customerName:'Combo buyer',items:[{menuId:combo.body.id,qty:1}]});assert.equal(order.code,201,'a combo with extras can be ordered');
   assert.equal((await call(admin,`/combos/${combo.body.id}`,'DELETE')).code,200);
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
