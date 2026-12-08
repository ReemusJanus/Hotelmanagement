import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));

test('Super Admin login is separate from hotel PIN login',{skip:!process.env.PG_TEMPLATE_TEST,timeout:120000},async t=>{
 const db=`knockout_mlogin_${process.pid}`,port=56123,base={host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD};
 const control=new pg.Client({...base,database:process.env.PGDATABASE||'postgres'});await control.connect();await control.query(`CREATE DATABASE "${db}"`);
 const env={...process.env,PORT:String(port),MASTER_SESSION_SECRET:'isolated-test-signing-key-not-for-deployment',PGDATABASE:db,DB_NAME:'knockout',MASTER_DB_NAME:'knockout_master',SEED_DEMO_DATA:'true',MASTER_BOOTSTRAP_PIN:'654321',MASTER_BOOTSTRAP_USERNAME:'Owner.Admin',MASTER_BOOTSTRAP_PASSWORD:'correct horse battery',REDIS_URL:'',NOTIFICATION_WEBHOOK_URL:'',SMS_WEBHOOK_URL:'',EMAIL_WEBHOOK_URL:''};
 let child,logs='',client;
 const launch=async()=>{child=spawn(process.execPath,['src/main.js'],{cwd:root,env});child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);for(let i=0;i<150;i++){try{if((await fetch(`http://127.0.0.1:${port}/api/health`)).ok)return}catch{}await new Promise(r=>setTimeout(r,200))}throw new Error(logs)};
 const stop=async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit')}};
 try{
  await launch();client=new pg.Client({...base,database:db});await client.connect();const q=async(s,v)=>(await client.query(s,v)).rows;
  const call=async(path,method='GET',body,token,ip)=>{const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{}),...(ip?{'x-real-ip':ip}:{})},body:body===undefined?undefined:JSON.stringify(body)});return{code:r.status,body:await r.json().catch(()=>null)}};
  const master=(u,p,ip)=>call('/master/login','POST',{username:u,password:p},undefined,ip);

  await t.test('the old master PIN no longer opens Super Admin from the hotel login',async()=>{
   assert.equal((await call('/public/resolve-login','POST',{hotelId:'',pin:'654321'})).code,401);
   assert.equal((await call('/public/resolve-login','POST',{hotelId:'0000',pin:'654321'})).code,400);
   const withHotel=await call('/public/resolve-login','POST',{hotelId:'1234',pin:'654321'});assert.notEqual(withHotel.body?.role,'superadmin');
   assert.equal((await call('/login','POST',{pin:'654321'})).code,401,'legacy master PIN route refuses PINs');
  });

  await t.test('username + password signs in; password stored only as a scrypt hash',async()=>{
   const ok=await master('owner.admin','correct horse battery','10.0.0.1');assert.equal(ok.code,200,JSON.stringify(ok.body));assert.equal(ok.body.role,'superadmin');assert.equal(ok.body.username,'owner.admin');
   const [row]=await q("SELECT username,password_hash FROM knockout_master.master_users WHERE username IS NOT NULL");assert.equal(row.username,'owner.admin');assert.match(row.password_hash,/^scrypt\$/);assert(!row.password_hash.includes('correct horse'));
   const exp=JSON.parse(Buffer.from(ok.body.accessToken.split('.')[0],'base64url')).exp;assert(exp-Date.now()<=4*3600e3+5000,'shorter console session');
   assert.equal((await call('/state','GET',undefined,ok.body.accessToken)).code,200);
   const state=(await call('/state','GET',undefined,ok.body.accessToken)).body;assert(!JSON.stringify(state.masterUsers||[]).includes('654321'),'master PINs are no longer sent to the console');
  });

  await t.test('wrong passwords fail the same way and lock after five misses',async()=>{
   assert.equal((await master('nobody','whatever-password','10.0.0.2')).code,401);
   for(let i=0;i<4;i++)assert.equal((await master('owner.admin','wrong password!!','10.0.0.2')).code,401);
   assert.equal((await master('owner.admin','wrong password!!','10.0.0.2')).code,429,'fifth miss locks');
   assert.equal((await master('owner.admin','correct horse battery','10.0.0.3')).code,429,'locked even with the right password');
   await q("UPDATE knockout_master.master_users SET locked_until=NOW()-INTERVAL '1 second' WHERE username='owner.admin'");
   assert.equal((await master('owner.admin','correct horse battery','10.0.0.3')).code,200,'unlocks after the window');
   assert.equal((await q("SELECT failed_logins FROM knockout_master.master_users WHERE username='owner.admin'"))[0].failed_logins,0);
  });

  await t.test('per-address rate limit on the console login',async()=>{
   let limited=false;for(let i=0;i<12;i++){if((await master('ghost-user','nope-nope-nope','10.9.9.9')).code===429){limited=true;break}}assert(limited);
   assert.equal((await master('owner.admin','correct horse battery','10.0.0.4')).code,200,'other addresses unaffected');
  });

  await t.test('credentials change: superadmin only, validated, old password stops working',async()=>{
   const token=(await master('owner.admin','correct horse battery','10.0.0.5')).body.accessToken,id=(await q("SELECT id FROM knockout_master.master_users WHERE username='owner.admin'"))[0].id;
   const pins=await q("SELECT pin FROM knockout.users WHERE role='admin' AND active LIMIT 1");
   const hotel=(await call('/public/resolve-login','POST',{hotelId:'1234',pin:pins[0].pin})).body;
   assert.ok([403,404].includes((await call(`/master-users/${id}/login`,'PATCH',{username:'x.user',password:'another long password'},hotel.accessToken)).code),'hotel admin token cannot change master login');assert.equal((await q("SELECT COUNT(*)::int n FROM knockout_master.master_users WHERE username='x.user'"))[0].n,0);
   assert.equal((await call(`/master-users/${id}/login`,'PATCH',{username:'ok.user',password:'short'},token)).code,400);
   assert.equal((await call(`/master-users/${id}/login`,'PATCH',{username:'Bad Name!',password:'another long password'},token)).code,400);
   assert.equal((await call(`/master-users/${id}/login`,'PATCH',{username:'new.owner',password:'another long password'},token)).code,200);
   assert.equal((await master('owner.admin','correct horse battery','10.0.0.6')).code,401);
   assert.equal((await master('NEW.OWNER','another long password','10.0.0.6')).code,200,'usernames are case-insensitive');
  });

  await t.test('hotel staff login is unchanged',async()=>{
   const [w]=await q("SELECT pin FROM knockout.users WHERE role='waiter' AND active LIMIT 1");
   const r=await call('/public/resolve-login','POST',{hotelId:'1234',pin:w.pin});assert.equal(r.code,200,JSON.stringify(r.body));assert.equal(r.body.role,'waiter');
   assert.notEqual((await call('/master/login','POST',{username:'x',password:'y'},r.body.accessToken,'10.0.0.7')).code,200);
  });
 }finally{if(process.env.SHOW_LOGS)console.log(logs.slice(-2500));await stop();await client?.end();await control.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);await control.end()}
});
