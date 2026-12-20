import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

// Adding food to a parcel after it was paid: the earlier payment is kept and only the balance is collected.
test('add items to a paid parcel',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_pai_${process.pid}`,port=56126,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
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
  const before=Date.now(),admin=await login(await pin('admin')),waiter=await login(await pin('waiter'));
  const call=async(u,path,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method,headers:{'content-type':'application/json',authorization:`Bearer ${u.accessToken}`,'x-portal-role':u.role},body:body===undefined?undefined:JSON.stringify(body)});return{code:r.status,body:await r.json().catch(()=>null)}};
  const [A,B]=await q("SELECT id,price,name FROM knockout.menu_items WHERE available AND NOT is_combo ORDER BY id LIMIT 2");
  const free=await q("SELECT t.id FROM knockout.restaurant_tables t WHERE t.active AND t.status='available' AND t.order_id IS NULL AND NOT EXISTS(SELECT 1 FROM knockout.orders o WHERE o.table_id=t.id AND o.status NOT IN ('completed','cancelled')) AND NOT EXISTS(SELECT 1 FROM knockout.bookings b WHERE b.table_id=t.id AND b.status IN ('confirmed','seated')) ORDER BY t.id LIMIT 3");


  const price=n=>Number(n);
  await t.test('paid parcel + 2 more items → balance only, merged payment',async()=>{
   const made=await call(admin,'/parcels','POST',{customerName:'Ravi',items:[{menuId:A.id,qty:1}],paymentMethod:'Cash'});assert.equal(made.code,201,JSON.stringify(made.body));
   const id=made.body.id,first=made.body.bill.total;
   assert.equal((await call(waiter,`/parcels/${id}/items`,'POST',{items:[{menuId:B.id,qty:1}]})).code,403,'admin only');
   assert.equal((await call(admin,`/parcels/${id}/items`,'POST',{items:[]})).code,400);
   const add=await call(admin,`/parcels/${id}/items`,'POST',{items:[{menuId:B.id,qty:2}]});assert.equal(add.code,201,JSON.stringify(add.body));
   assert.equal(add.body.batchNo,2);assert.equal(add.body.paidEarlier,first);assert.equal(add.body.balanceDue,2*price(B.price));
   const st=(await call(admin,'/state')).body.orders.find(o=>o.id===id);
   assert.equal(st.paymentStatus,'unpaid');assert.deepEqual(st.priorPayment,{batch:1,parts:[{method:'Cash',amount:first}]});
   assert.equal(st.status,'new');assert(st.items.some(i=>i.batchNo===2&&i.menuId===Number(B.id)),'kitchen gets round 2');
   // The paid round cannot be removed; the added one can, before cooking.
   assert.equal((await call(admin,`/orders/${id}/items/${A.id}?batchNo=1`,'DELETE',{reason:'x'})).code,409);
   assert.equal((await call(admin,`/orders/${id}/cancel`,'POST',{adminOverride:true,reason:'mistake'})).code,409,'part-paid parcel cannot be deleted');
   // Paying the balance by UPI gives a Cash + UPI split for the whole bill.
   const pay=await call(admin,`/orders/${id}/mark-paid`,'POST',{paymentMethod:'Card / UPI'});assert.equal(pay.code,200,JSON.stringify(pay.body));
   assert.equal(pay.body.paymentMethod,'Split');assert.deepEqual(pay.body.paymentSplit,[{method:'Cash',amount:first},{method:'Card / UPI',amount:2*price(B.price)}]);
   const row=(await q('SELECT payment_status,prior_payment,total::float total FROM knockout.orders WHERE id=$1',[id]))[0];
   assert.equal(row.payment_status,'paid');assert.equal(row.prior_payment,null);assert.equal(row.total,first+2*price(B.price));
  });
  await t.test('balance paid in the same method stays one method; split balance merges; handoff finalize works',async()=>{
   const made=await call(admin,'/parcels','POST',{customerName:'Test Customer',items:[{menuId:A.id,qty:2}],paymentMethod:'Cash'});const id=made.body.id,first=made.body.bill.total;
   await call(admin,`/parcels/${id}/items`,'POST',{items:[{menuId:B.id,qty:1}]});
   const bad=await call(admin,`/orders/${id}/finalize`,'POST',{payments:[{method:'Cash',amount:1},{method:'Card / UPI',amount:1}]});assert.equal(bad.code,400,'split must add up to the balance');
   const done=await call(admin,`/orders/${id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(done.code,200,JSON.stringify(done.body));
   assert.equal(done.body.paymentMethod,'Cash');assert.equal(done.body.paymentSplit,null);
   assert.equal((await call(admin,`/parcels/${id}/items`,'POST',{items:[{menuId:B.id,qty:1}]})).code,409,'closed parcel');
   // Unpaid parcel: items just join the bill, nothing to merge.
   const open=await call(admin,'/parcels','POST',{customerName:'Test Customer',items:[{menuId:A.id,qty:1}]});
   const add=await call(admin,`/parcels/${open.body.id}/items`,'POST',{items:[{menuId:B.id,qty:1}]});assert.equal(add.body.paidEarlier,0);assert.equal(add.body.balanceDue,add.body.bill.total);
   const fin=await call(admin,`/orders/${open.body.id}/finalize`,'POST',{payments:[{method:'Cash',amount:1},{method:'Card / UPI',amount:add.body.bill.total-1}]});assert.equal(fin.code,200,JSON.stringify(fin.body));
  });
  await t.test('edit items: reduce/remove unstarted items, refund on paid parcels, started items locked',async()=>{
   const lines=async id=>(await call(admin,'/state')).body.orders.find(o=>o.id===id).items;
   // Unpaid: 2×A + 3×B → 1×A, B removed.
   const u=await call(admin,'/parcels','POST',{customerName:'Edit Me',items:[{menuId:A.id,qty:2},{menuId:B.id,qty:3}]});
   let [la,lb]=await lines(u.body.id);
   assert.equal((await call(waiter,`/parcels/${u.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:1}]})).code,403,'admin only');
   const e1=await call(admin,`/parcels/${u.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:1},{lineId:lb.lineId,qty:0}],reason:'Customer changed mind'});
   assert.equal(e1.code,200,JSON.stringify(e1.body));assert.equal(e1.body.bill.total,price(A.price));assert.equal(e1.body.refund,0);
   const rows=await q('SELECT menu_id,quantity FROM knockout.order_items WHERE order_id=$1',[u.body.id]);assert.deepEqual(rows.map(r=>[r.menu_id,r.quantity]),[[Number(A.id),1]]);
   const audit=await q('SELECT reason,items FROM knockout.order_cancellations WHERE order_id=$1',[u.body.id]);assert.equal(audit.length,1);assert.equal(audit[0].reason,'Customer changed mind');assert.deepEqual(audit[0].items.map(i=>i.quantity),[1,3]);
   assert.equal((await call(admin,`/parcels/${u.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:0}]})).code,409,'cannot remove the last item');
   // Paid by split: removing food hands back Cash first.
   const total=2*price(A.price)+price(B.price),card=price(A.price);
   const pd=await call(admin,'/parcels','POST',{customerName:'Paid Edit',items:[{menuId:A.id,qty:2},{menuId:B.id,qty:1}],payments:[{method:'Cash',amount:total-card},{method:'Card / UPI',amount:card}]});assert.equal(pd.code,201,JSON.stringify(pd.body));
   [la,lb]=await lines(pd.body.id);
   const e2=await call(admin,`/parcels/${pd.body.id}/items`,'PUT',{items:[{lineId:lb.lineId,qty:0}]});assert.equal(e2.code,200,JSON.stringify(e2.body));
   assert.equal(e2.body.refund,price(B.price));
   const row=(await q('SELECT payment_status,payment_method,payment_split,total::float total FROM knockout.orders WHERE id=$1',[pd.body.id]))[0];
   assert.equal(row.payment_status,'paid');assert.equal(row.total,2*price(A.price));
   const cashLeft=total-card-price(B.price);
   assert.deepEqual(cashLeft>0?row.payment_split:row.payment_method,cashLeft>0?[{method:'Cash',amount:cashLeft},{method:'Card / UPI',amount:card}]:'Card / UPI');
   // Paid, then more added: still a balance.
   const e3=await call(admin,`/parcels/${pd.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:3}]});assert.equal(e3.code,200,JSON.stringify(e3.body));assert.equal(e3.body.balanceDue,price(A.price));
   assert.equal((await q('SELECT payment_status FROM knockout.orders WHERE id=$1',[pd.body.id]))[0].payment_status,'unpaid');
   // Kitchen started: locked.
   await q("UPDATE knockout.order_items SET production_status='preparing' WHERE id=$1",[la.lineId]);
   const e4=await call(admin,`/parcels/${pd.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:1}]});assert.equal(e4.code,409);assert.match(e4.body.message,/already being prepared/);
   assert.equal((await call(admin,`/parcels/${pd.body.id}/items`,'PUT',{items:[{lineId:la.lineId,qty:-1}]})).code,400);
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
