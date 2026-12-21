import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/server.mjs';
test('HTTP authentication, CSRF, same-origin, authorization and security headers',async t=>{
 const app=createApp({credentials:[{code:'test-kiosk-only',tenant:'DEMO-A',device:'KIOSK-A',mode:'KIOSK',name:'Test'},{code:'test-clerk-only',tenant:'DEMO-B',device:'PDV-B',mode:'PDV',name:'Test B'}]});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(()=>{app.server.close();app.store.close();});const origin='http://127.0.0.1:'+app.server.address().port;
 const call=(path,init)=>fetch(origin+path,init);let r=await call('/');assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal((await call('/api/catalog')).status,401);
 const login=await call('/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({code:'test-kiosk-only'})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);const {csrf}=await login.json();
 const h={cookie:cookie.split(';')[0],origin,'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':'req-1'};
 assert.equal((await call('/api/audit',{headers:h})).status,403);
 const data=JSON.stringify({items:[{productId:'burger',quantity:1}],amountMinor:1,tenant:'DEMO-B'});
 assert.equal((await call('/api/orders',{method:'POST',headers:{...h,origin:'https://evil.example'},body:data})).status,403);
 assert.equal((await call('/api/orders',{method:'POST',headers:{...h,'x-csrf-token':'bad'},body:data})).status,403);
 r=await call('/api/orders',{method:'POST',headers:h,body:data});assert.equal(r.status,201);const o=await r.json();assert.equal(o.amountMinor,2290);
 const other=await call('/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({code:'test-clerk-only'})});assert.equal(other.status,200);assert.equal((await call('/api/orders/'+o.id,{headers:{cookie:other.headers.get('set-cookie').split(';')[0]}})).status,404);
 r=await call('/api/orders/'+o.id+'/pay',{method:'POST',headers:{...h,'idempotency-key':'payment-1'},body:JSON.stringify({method:'PIX',scenario:'approved'})});assert.equal(r.status,200);assert.equal((await r.json()).simulated,true);
 assert.equal((await call('/api/logout',{method:'POST',headers:h,body:'{}'})).status,200);assert.equal((await call('/api/catalog',{headers:h})).status,401);
});
test('cannot start in production mode',()=>{const old=process.env.NODE_ENV;process.env.NODE_ENV='production';try{assert.throws(()=>createApp(),/PRODUCTION_DISABLED/);}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;}});
