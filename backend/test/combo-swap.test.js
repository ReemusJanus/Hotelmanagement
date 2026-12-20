import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

// A combo's contents changed for one order (e.g. Alfaham with 2 rice instead of parotta).
test('combo contents changed per order',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_cmb_${process.pid}`,port=56127,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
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


  const combo=(await call(admin,'/combos','POST',{name:'Alfaham + 10 Parotta',price:499,components:[{menuId:A.id,quantity:1},{menuId:B.id,quantity:10}]})).body;
  const swap=[{menuId:A.id,quantity:1},{menuId:B.id,quantity:2},{name:'Extra mayo',quantity:1}];
  await t.test('waiter order: changed combo is stored, kept apart from the standard one, billed at the combo price',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[0].id,items:[{menuId:combo.id,qty:1,comboItems:swap},{menuId:combo.id,qty:1},{menuId:combo.id,qty:1,comboItems:swap}]});
   assert.equal(made.code,201,JSON.stringify(made.body));
   const lines=await q('SELECT quantity,price::float price,combo_items FROM knockout.order_items WHERE order_id=$1 ORDER BY id',[made.body.id]);
   assert.deepEqual(lines.map(l=>[l.quantity,l.price,l.combo_items]),[
    [2,499,[{menuId:Number(A.id),name:A.name,quantity:1},{menuId:Number(B.id),name:B.name,quantity:2},{menuId:null,name:'Extra mayo',quantity:1}]],
    [1,499,null]]);
   const st=(await call(admin,'/state')).body.orders.find(o=>o.id===made.body.id);
   assert.deepEqual(st.items[0].comboItems.map(c=>c.quantity),[1,2,1],'state shows the changed contents to the kitchen');
   const more=await call(waiter,`/orders/${made.body.id}/items`,'POST',{items:[{menuId:combo.id,qty:1,comboItems:swap}]});assert.equal(more.code,201,JSON.stringify(more.body));
   const bill=(await call(admin,`/orders/${made.body.id}/bill`)).body;
   assert.equal(bill.total,4*499);assert(bill.items.some(i=>Array.isArray(i.comboItems)&&i.comboItems.length===3),'bill lines carry the combo contents');
  });
  await t.test('parcel and add-items accept changed combos; bad contents are rejected',async()=>{
   const p=await call(admin,'/parcels','POST',{customerName:'Ravi',items:[{menuId:combo.id,qty:1,comboItems:[{menuId:A.id,quantity:1},{menuId:B.id,quantity:2}]}]});assert.equal(p.code,201,JSON.stringify(p.body));
   const add=await call(admin,`/parcels/${p.body.id}/items`,'POST',{items:[{menuId:combo.id,qty:1,comboItems:[{menuId:B.id,quantity:10}]}]});assert.equal(add.code,201,JSON.stringify(add.body));
   const rows=await q('SELECT combo_items FROM knockout.order_items WHERE order_id=$1 ORDER BY id',[p.body.id]);
   assert.deepEqual(rows.map(r=>r.combo_items.map(c=>c.quantity)),[[1,2],[10]]);
   for(const bad of [{menuId:A.id,qty:1,comboItems:[{menuId:B.id,quantity:1}]},{menuId:combo.id,qty:1,comboItems:[]},{menuId:combo.id,qty:1,comboItems:[{menuId:B.id,quantity:0}]},{menuId:combo.id,qty:1,comboItems:[{menuId:combo.id,quantity:1}]},{menuId:combo.id,qty:1,comboItems:[{name:'',quantity:1}]},{menuId:combo.id,qty:1,comboItems:'x'}]){
    const r=await call(admin,'/parcels','POST',{customerName:'Bad',items:[bad]});assert.equal(r.code,400,`rejects ${JSON.stringify(bad)}: ${JSON.stringify(r.body)}`);
   }
   assert.equal((await q("SELECT COUNT(*)::int n FROM knockout.orders WHERE guest_name='Bad'"))[0].n,0,'nothing half-created');
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
