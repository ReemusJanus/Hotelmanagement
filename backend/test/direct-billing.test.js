import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

// Direct billing (Super Admin setting): table orders skip the Chef/Juicer screens; parcels still go to the kitchen.
test('direct billing skips the kitchen',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_dbl_${process.pid}`,port=56129,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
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


  const mcall=async(token,path,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return{code:r.status,body:await r.json().catch(()=>null)}};
  const master=(await mcall(null,'/master/login','POST',{username:'master',password:'test-master-password-1'})).body.accessToken;
  const [company]=await q("SELECT id FROM knockout_master.companies WHERE database_name='knockout'");
  await t.test('only Super Admin can switch it; it shows on the company and in the hotel state',async()=>{
   assert.equal((await mcall(admin.accessToken,`/companies/${company.id}/direct-billing`,'PATCH',{enabled:true})).code===200,false,'hotel admin cannot switch it');
   assert.equal((await mcall(master,`/companies/${company.id}/direct-billing`,'PATCH',{enabled:'yes'})).code,400);
   const on=await mcall(master,`/companies/${company.id}/direct-billing`,'PATCH',{enabled:true});assert.equal(on.code,200,JSON.stringify(on.body));
   assert.equal((await call(admin,'/state')).body.settings.directBilling,true);
   const ms=await mcall(master,'/state');assert.equal(ms.body.companies.find(c=>Number(c.id)===Number(company.id)).directBilling,true);
  });
  await t.test('table order: no kitchen step, waiter can send the bill at once; more food and item removal before payment',async()=>{
   const made=await call(waiter,'/orders','POST',{tableId:free[0].id,items:[{menuId:A.id,qty:1},{menuId:B.id,qty:2}]});assert.equal(made.code,201,JSON.stringify(made.body));
   const id=made.body.id;
   let st=(await call(admin,'/state')).body.orders.find(o=>o.id===id);
   assert.equal(st.status,'received');assert(st.items.every(i=>i.itemStatus==='ready'&&i.handoffStatus==='received'),'nothing waits for the kitchen');
   const chef=(await call(await login(await pin('chef')),'/state')).body.orders.find(o=>o.id===id);assert(chef.items.every(i=>i.handoffStatus==='received'),'chef queue stays empty');
   assert.equal((await call(waiter,`/orders/${id}/request-bill`,'POST',{})).code,200,'bill straight away');
   const more=await call(waiter,`/orders/${id}/items`,'POST',{items:[{menuId:A.id,qty:1}],sessionId:id,tableId:free[0].id});assert.equal(more.code,201,JSON.stringify(more.body));
   st=(await call(admin,'/state')).body.orders.find(o=>o.id===id);assert.equal(st.status,'received');
   const del=await call(waiter,`/orders/${id}/items/${B.id}`,'DELETE',{reason:'not wanted'});assert.equal(del.code,200,JSON.stringify(del.body));
   assert.equal((await call(waiter,`/orders/${id}/request-bill`,'POST',{})).code,200);
   const done=await call(admin,`/orders/${id}/finalize`,'POST',{paymentMethod:'Cash'});assert.equal(done.code,200);assert.equal(done.body.bill.total,2*Number(A.price));
  });
  await t.test('parcel: still goes to the kitchen with direct billing on; switching off keeps tables in the kitchen flow',async()=>{
   const p=await call(admin,'/parcels','POST',{customerName:'Direct',items:[{menuId:A.id,qty:2}]});assert.equal(p.code,201);
   let st=(await call(admin,'/state')).body.orders.find(o=>o.id===p.body.id);assert.equal(st.status,'new');assert.equal(st.items[0].itemStatus,'new','parcel waits for the Chef');
   const chef=await login(await pin('chef'));
   assert.equal((await call(chef,`/orders/${p.body.id}/items/status`,'PATCH',{status:'preparing',batchNo:1})).code,200);
   const e=await call(admin,`/parcels/${p.body.id}/items`,'PUT',{items:[{lineId:st.items[0].lineId,qty:1}]});assert.equal(e.code,409,'started parcel food stays locked');
   assert.equal((await mcall(master,`/companies/${company.id}/direct-billing`,'PATCH',{enabled:false})).code,200);
   const t2=await call(waiter,'/orders','POST',{tableId:free[1].id,items:[{menuId:A.id,qty:1}]});assert.equal(t2.code,201);
   st=(await call(admin,'/state')).body.orders.find(o=>o.id===t2.body.id);assert.equal(st.status,'new');assert.equal(st.items[0].itemStatus,'new');
  });
  await t.test('Juicer module off: juice goes to the Chef; back on: Juicer again',async()=>{
   let [juice]=await q("SELECT id FROM knockout.menu_items WHERE lower(category)='juices' AND available AND NOT is_combo LIMIT 1");
   if(!juice)[juice]=await q("INSERT INTO knockout.menu_items(name,category,price,available) VALUES('Test Lime','Juices',40,TRUE) RETURNING id");
   const station=async()=>{await new Promise(r=>setTimeout(r,1200));return (await call(admin,'/state')).body.menu.find(m=>Number(m.id)===Number(juice.id)).productionStation};
   assert.equal(await station(),'juicer');
   assert.equal((await mcall(master,`/companies/${company.id}/modules`,'PATCH',{module:'juicer',enabled:false})).code,200);
   assert.equal(await station(),'kitchen');
   const p=await call(admin,'/parcels','POST',{customerName:'Juice',items:[{menuId:Number(juice.id),qty:1}]});assert.equal(p.code,201,JSON.stringify(p.body));
   const chef=await login(await pin('chef'));
   const r=await call(chef,`/orders/${p.body.id}/items/status`,'PATCH',{status:'preparing',batchNo:1});assert.equal(r.code,200,JSON.stringify(r.body));
   assert.equal((await mcall(master,`/companies/${company.id}/modules`,'PATCH',{module:'juicer',enabled:true})).code,200);
   assert.equal(await station(),'juicer');
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
