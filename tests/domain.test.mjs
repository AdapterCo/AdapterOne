import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.mjs';
const actor={tenant:'DEMO-A',device:'KIOSK-A',mode:'KIOSK'}, clerk={tenant:'DEMO-A',device:'PDV-A',mode:'PDV'}, other={tenant:'DEMO-B',device:'PDV-B',mode:'PDV'};
const item=(quantity=1)=>({items:[{productId:'burger',quantity,priceMinor:1}],amountMinor:1,tenant:'DEMO-B'});
const approved={method:'CREDIT',scenario:'approved'};
const stock=(s,a=actor)=>s.catalog(a).find(p=>p.id==='burger').stock;
function setup(t){const s=openStore();t.after(()=>s.close());return s;}
test('price is authoritative, reservation and idempotent checkout',t=>{
 const s=setup(t),before=stock(s);const o=s.createOrder(actor,item(2),'request-1');assert.equal(o.amountMinor,4580);assert.equal(stock(s),before-2);assert.deepEqual(s.createOrder(actor,item(2),'request-1'),o);assert.equal(stock(s),before-2);assert.throws(()=>s.createOrder(actor,item(1),'request-1'),/IDEMPOTENCY_CONFLICT/);assert.throws(()=>s.createOrder(actor,item(2),'request-2'),/ACTIVE_ORDER_EXISTS/);
});
test('tenant and device isolation for orders and independent stock',t=>{
 const s=setup(t),o=s.createOrder(actor,item(),'req');assert.equal(stock(s,other),20);assert.equal(stock(s,clerk),19);
 for(const a of [other,clerk]){assert.throws(()=>s.order(a,o.id),/NOT_FOUND/);assert.throws(()=>s.pay(a,o.id,approved,'pay'),/NOT_FOUND/);assert.equal(s.orders(a).length,0);}
 assert.throws(()=>s.audits(actor),/FORBIDDEN/);
});
test('payment idempotency, no double payment and no cancellation after approval',t=>{
 const s=setup(t),o=s.createOrder(actor,item(),'req'),p=s.pay(actor,o.id,approved,'p1');assert.equal(p.status,'CONFIRMED');assert.deepEqual(s.pay(actor,o.id,approved,'p1'),p);assert.equal(s.order(actor,o.id).status,'PAID');
 assert.throws(()=>s.pay(actor,o.id,approved,'p2'),/PAYMENT_BLOCKED/);assert.throws(()=>s.cancelOrder(actor,o.id),/CANNOT_CANCEL/);assert.equal(stock(s),19);
});
test('decline permits a different attempt; changing original request rejected',t=>{
 const s=setup(t),o=s.createOrder(actor,item(),'req');const p=s.pay(actor,o.id,{method:'DEBIT',scenario:'declined'},'p1');assert.equal(p.status,'DECLINED');assert.throws(()=>s.pay(actor,o.id,approved,'p1'),/IDEMPOTENCY_CONFLICT/);assert.equal(s.pay(actor,o.id,approved,'p2').status,'CONFIRMED');
});
test('unknown payment blocks retry, order cancellation and new orders',t=>{
 const s=setup(t),o=s.createOrder(actor,item(),'req');s.pay(actor,o.id,{method:'PIX',scenario:'unknown'},'p1');assert.equal(s.order(actor,o.id).status,'PAYMENT_UNKNOWN');assert.throws(()=>s.pay(actor,o.id,approved,'p2'),/PAYMENT_BLOCKED/);assert.throws(()=>s.cancelOrder(actor,o.id),/CANNOT_CANCEL/);assert.throws(()=>s.createOrder(actor,item(),'new'),/ACTIVE_ORDER_EXISTS/);
});
test('cancel releases reservation exactly once',t=>{
 const s=setup(t),o=s.createOrder(actor,item(2),'req');s.cancelOrder(actor,o.id);s.cancelOrder(actor,o.id);assert.equal(stock(s),20);
});
test('reject malformed items, quantity and stock violations',t=>{
 const s=setup(t);for(const bad of [{items:[]},{items:[{productId:'burger',quantity:-1}]},{items:[{productId:'burger',quantity:1.5}]},{items:[{productId:'burger',quantity:21}]},{items:[{productId:"' OR 1=1",quantity:1}]}]) assert.throws(()=>s.createOrder(actor,bad,'req'));
 s.createOrder(clerk,item(20),'clerk');assert.throws(()=>s.createOrder(actor,item(),'req'),/INSUFFICIENT_STOCK/);
});
test('restart preserves paid order and treats pending payment as uncertain',t=>{
 const dir=mkdtempSync(join(tmpdir(),'adapter-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'demo.sqlite');let s=openStore(file);
 const o=s.createOrder(actor,item(),'req');s.pay(actor,o.id,approved,'p');s.acknowledge(actor,o.id);const second=s.createOrder(actor,item(),'req2');s.pay(actor,second.id,{method:'PIX',scenario:'unknown'},'p2');s.close();
 // Inject the exact persisted state that would remain after a crash mid-call.
 const d=new DatabaseSync(file);d.prepare("UPDATE payments SET status='PENDING' WHERE order_id=?").run(second.id);d.prepare("UPDATE orders SET status='PAYMENT_PENDING' WHERE id=?").run(second.id);d.close();
 s=openStore(file);assert.equal(s.order(actor,o.id).status,'PAID');assert.equal(s.order(actor,second.id).status,'PAYMENT_UNKNOWN');assert.throws(()=>s.pay(actor,second.id,approved,'p3'),/PAYMENT_BLOCKED/);s.close();
});

test('unacknowledged paid receipt recovered before next sale',t=>{
 const s=setup(t), o=s.createOrder(actor,item(),'req');s.pay(actor,o.id,approved,'p');assert.equal(s.orders(actor)[0].status,'PAID');assert.throws(()=>s.createOrder(actor,item(),'req2'),/ACTIVE_ORDER_EXISTS/);s.acknowledge(actor,o.id);s.acknowledge(actor,o.id);assert.equal(s.orders(actor).length,0);assert.equal(s.createOrder(actor,item(),'req2').status,'AWAITING_PAYMENT');
});
