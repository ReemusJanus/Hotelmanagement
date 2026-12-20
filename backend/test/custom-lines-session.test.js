import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

// Customised order lines (portion + price) and the 6-hour hotel login.
test('customised order lines and 6-hour hotel login',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_cls_${process.pid}`,port=56125,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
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

  await t.test('hotel login token lasts exactly 6 hours',async()=>{
   const exp=JSON.parse(Buffer.from(admin.accessToken.split('.')[0],'base64url')).exp,sixHours=6*60*60*1000;
   assert(exp>=before+sixHours-1000&&exp<=Date.now()+sixHours+1000,`exp ${exp - before}ms after login`);
   assert(Math.abs(Date.parse(admin.sessionExpiresAt)-exp)<2000,'sessionExpiresAt matches the token');
  });

  await t.test('a customised portion and price is stored per line and kept apart from the normal dish',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[0].id,items:[{menuId:A.id,qty:1},{menuId:A.id,qty:2,portion:'  1   piece ',customPrice:100},{menuId:B.id,qty:1,customPrice:'150.5'}]});
   assert.equal(made.code,201,JSON.stringify(made.body));
   const more=await call(waiter,`/orders/${made.body.id}/items`,'POST',{items:[{menuId:A.id,qty:1,portion:'1 piece',customPrice:100},{menuId:A.id,qty:1}]});assert.equal(more.code,201,JSON.stringify(more.body));
   const lines=await q('SELECT menu_id,quantity,price::float price,portion,batch_no FROM knockout.order_items WHERE order_id=$1 ORDER BY id',[made.body.id]);
   assert.deepEqual(lines.map(l=>[l.menu_id,l.quantity,l.price,l.portion,l.batch_no]),[
    [Number(A.id),1,Number(A.price),'',1],[Number(A.id),2,100,'1 piece',1],[Number(B.id),1,150.5,'',1],
    [Number(A.id),1,100,'1 piece',2],[Number(A.id),1,Number(A.price),'',2]]);
   const state=(await call(admin,'/state')).body.orders.find(o=>o.id===made.body.id);
   assert(state.items.some(i=>i.portion==='1 piece'&&Number(i.price)===100),'state exposes portion and price');
   const done=await call(admin,`/orders/${made.body.id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(done.code,200,JSON.stringify(done.body));
   assert.equal(done.body.bill.total,2*Number(A.price)+3*100+150.5);
   assert(done.body.bill.items.some(i=>i.portion==='1 piece'),'bill lines carry the portion');
  });

  await t.test('parcels accept customised lines; invalid customisations are rejected',async()=>{
   const parcel=await call(admin,'/parcels','POST',{customerName:'Test Customer',items:[{menuId:B.id,qty:1,portion:'Half',customPrice:0}],paymentMethod:'Cash'});assert.equal(parcel.code,201,JSON.stringify(parcel.body));
   assert.equal(parcel.body.bill.total,0);assert.equal(parcel.body.bill.items[0].portion,'Half');
   for(const bad of [{customPrice:-1},{customPrice:1.005},{customPrice:'abc'},{customPrice:100001},{portion:'x'.repeat(61)}]){
    const r=await call(waiter,'/orders','POST',{tableId:free[1].id,items:[{menuId:A.id,qty:1,...bad}]});
    assert.equal(r.code,400,`rejects ${JSON.stringify(bad)}: ${JSON.stringify(r.body)}`);
   }
   assert.equal((await q('SELECT COUNT(*)::int n FROM knockout.orders WHERE table_id=$1',[free[1].id]))[0].n,0,'nothing half-created');
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
