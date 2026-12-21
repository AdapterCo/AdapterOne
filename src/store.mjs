import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import { Simulator } from './payment.mjs';
export class AppError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const now = () => new Date().toISOString();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid = /^[a-z0-9-]{1,80}$/i;
export const assert = (ok, code, status=400) => { if (!ok) throw new AppError(code,status); };
export function openStore(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants(id TEXT PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products(tenant TEXT NOT NULL REFERENCES tenants(id),id TEXT NOT NULL,barcode TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL CHECK(stock>=0),enabled INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(tenant,id),UNIQUE(tenant,barcode));
    CREATE TABLE IF NOT EXISTS orders(tenant TEXT NOT NULL REFERENCES tenants(id),id TEXT NOT NULL,device TEXT NOT NULL,mode TEXT NOT NULL,key TEXT NOT NULL,fingerprint TEXT NOT NULL,status TEXT NOT NULL,amount INTEGER NOT NULL,items TEXT NOT NULL,created TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0,1)),PRIMARY KEY(tenant,id),UNIQUE(tenant,device,key));
    CREATE TABLE IF NOT EXISTS payments(tenant TEXT NOT NULL,id TEXT NOT NULL,order_id TEXT NOT NULL,key TEXT NOT NULL,method TEXT NOT NULL,scenario TEXT NOT NULL,status TEXT NOT NULL,amount INTEGER NOT NULL,provider TEXT NOT NULL,reference TEXT,created TEXT NOT NULL,PRIMARY KEY(tenant,id),UNIQUE(tenant,order_id,key),FOREIGN KEY(tenant,order_id) REFERENCES orders(tenant,id));
    CREATE TABLE IF NOT EXISTS audit(tenant TEXT NOT NULL,id TEXT PRIMARY KEY,device TEXT NOT NULL,event TEXT NOT NULL,entity TEXT NOT NULL,created TEXT NOT NULL);
  `);
  const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const out=fn(); db.exec('COMMIT'); return out; } catch(e) { db.exec('ROLLBACK'); throw e; } };
  const q = sql => db.prepare(sql);
  const audit = (a,event,entity) => q('INSERT INTO audit VALUES(?,?,?,?,?,?)').run(a.tenant,randomUUID(),a.device,event,entity,now());
  const entries = [
    ['burger','78910001','Classic Burger','Lanches','Hambúrguer, queijo e molho da casa',2290,20],
    ['chicken','78910002','Chicken Crispy','Lanches','Frango crocante e salada',2490,20],
    ['veggie','78910003','Veggie Garden','Lanches','Hambúrguer vegetal, alface e tomate',2190,20],
    ['fries','78910004','Batata crocante','Acompanhamentos','Porção individual',1190,30],
    ['onion','78910005','Onion Rings','Acompanhamentos','Anéis de cebola empanados',1390,20],
    ['cola','78910006','Refrigerante','Bebidas','Lata 350 ml',690,50],
    ['juice','78910007','Suco de laranja','Bebidas','Copo 300 ml',990,20],
    ['sundae','78910008','Sundae','Sobremesas','Sorvete com calda de chocolate',1290,20]
  ];
  tx(() => {
    for (const tenant of ['DEMO-A','DEMO-B']) {
      const {changes}=q('INSERT OR IGNORE INTO tenants VALUES(?,?)').run(tenant,tenant==='DEMO-A'?'Adapter Café (demo)':'Loja B (demo)');
      if (changes) for (const [id,barcode,name,category,description,price,stock] of entries) q('INSERT INTO products VALUES(?,?,?,?,?,?,?,?,1)').run(tenant,id,barcode,name,category,description,price,stock);
    }
    // A crash between provider invocation and result persistence could be ambiguous.
    q("UPDATE payments SET status='UNKNOWN' WHERE status='PENDING'").run();
    q("UPDATE orders SET status='PAYMENT_UNKNOWN' WHERE EXISTS(SELECT 1 FROM payments p WHERE p.tenant=orders.tenant AND p.order_id=orders.id AND p.status='UNKNOWN') AND status='PAYMENT_PENDING'").run();
  });
  const provider = new Simulator();
  const findOrder = (a,id) => {
    assert(typeof id==='string' && uuid.test(id),'INVALID_ID');
    const order=q('SELECT * FROM orders WHERE tenant=? AND device=? AND id=?').get(a.tenant,a.device,id);
    assert(order,'NOT_FOUND',404); return order;
  };
  const publicOrder = row => ({id:row.id,status:row.status,amountMinor:row.amount,items:JSON.parse(row.items),createdAt:row.created,mode:row.mode,acknowledged:!!row.acknowledged,simulated:true});
  const publicPayment = row => ({id:row.id,orderId:row.order_id,status:row.status,method:row.method,amountMinor:row.amount,reference:row.reference,simulated:true});
  return {
    close:()=>db.close(),
    catalog(a) { return q('SELECT id,barcode,name,category,description,price AS priceMinor,stock FROM products WHERE tenant=? AND enabled=1 ORDER BY rowid').all(a.tenant); },
    orders(a) { const sql=a.mode==='KIOSK' ? "SELECT * FROM orders WHERE tenant=? AND device=? AND (status IN ('AWAITING_PAYMENT','PAYMENT_PENDING','PAYMENT_UNKNOWN') OR (status='PAID' AND acknowledged=0)) ORDER BY created DESC LIMIT 1" : 'SELECT * FROM orders WHERE tenant=? AND device=? ORDER BY created DESC LIMIT 50'; return q(sql).all(a.tenant,a.device).map(publicOrder); },
    order(a,id) { const o=findOrder(a,id); return {...publicOrder(o),payments:q('SELECT * FROM payments WHERE tenant=? AND order_id=? ORDER BY created').all(a.tenant,id).map(publicPayment)}; },
    createOrder(a,input,key) {
      assert(typeof key==='string' && uuid.test(key),'INVALID_IDEMPOTENCY_KEY');
      assert(input && Array.isArray(input.items) && input.items.length>0 && input.items.length<=50,'INVALID_ITEMS');
      const counts=new Map();
      for(const item of input.items){
        assert(item && typeof item.productId==='string' && uuid.test(item.productId) && Number.isInteger(item.quantity) && item.quantity>0 && item.quantity<=20,'INVALID_ITEM');
        const qty=(counts.get(item.productId)||0)+item.quantity; assert(qty<=20,'INVALID_QUANTITY'); counts.set(item.productId,qty);
      }
      const normalized=[...counts].sort(([a],[b])=>a.localeCompare(b));
      const fingerprint=hash(normalized);
      return tx(()=>{
        const prior=q('SELECT * FROM orders WHERE tenant=? AND device=? AND key=?').get(a.tenant,a.device,key);
        if(prior){assert(prior.fingerprint===fingerprint,'IDEMPOTENCY_CONFLICT',409);return publicOrder(prior);}
        const active=q("SELECT id FROM orders WHERE tenant=? AND device=? AND (status IN ('AWAITING_PAYMENT','PAYMENT_PENDING','PAYMENT_UNKNOWN') OR (status='PAID' AND acknowledged=0))").get(a.tenant,a.device);
        assert(!active,'ACTIVE_ORDER_EXISTS',409);
        let amount=0;
        const items=normalized.map(([id,quantity])=>{
          const p=q('SELECT * FROM products WHERE tenant=? AND id=? AND enabled=1').get(a.tenant,id);
          assert(p,'PRODUCT_UNAVAILABLE',404);
          assert(p.stock>=quantity,'INSUFFICIENT_STOCK',409);
          const subtotal=p.price*quantity; amount+=subtotal;
          return {productId:id,name:p.name,quantity,unitPriceMinor:p.price,subtotalMinor:subtotal};
        });
        assert(Number.isSafeInteger(amount)&&amount>0&&amount<=1000000,'INVALID_TOTAL');
        const id=randomUUID(); q('INSERT INTO orders(tenant,id,device,mode,key,fingerprint,status,amount,items,created) VALUES(?,?,?,?,?,?,?,?,?,?)').run(a.tenant,id,a.device,a.mode,key,fingerprint,'AWAITING_PAYMENT',amount,JSON.stringify(items),now());
        for(const item of items) q('UPDATE products SET stock=stock-? WHERE tenant=? AND id=?').run(item.quantity,a.tenant,item.productId);
        audit(a,'ORDER_CREATED',id); return publicOrder(findOrder(a,id));
      });
    },
    acknowledge(a,id) {
      return tx(()=>{
        const o=findOrder(a,id);assert(o.status==='PAID','NOT_PAID',409);
        if(!o.acknowledged){q('UPDATE orders SET acknowledged=1 WHERE tenant=? AND id=?').run(a.tenant,id);audit(a,'ORDER_ACKNOWLEDGED',id);}
        return publicOrder(findOrder(a,id));
      });
    },
    cancelOrder(a,id) {
      return tx(()=>{
        const o=findOrder(a,id);
        if(o.status==='CANCELLED') return publicOrder(o);
        assert(o.status==='AWAITING_PAYMENT','CANNOT_CANCEL',409);
        for(const item of JSON.parse(o.items)) q('UPDATE products SET stock=stock+? WHERE tenant=? AND id=?').run(item.quantity,a.tenant,item.productId);
        q("UPDATE orders SET status='CANCELLED' WHERE tenant=? AND id=?").run(a.tenant,id);
        audit(a,'ORDER_CANCELLED',id); return publicOrder(findOrder(a,id));
      });
    },
    pay(a,id,input,key) {
      assert(typeof key==='string'&&uuid.test(key),'INVALID_IDEMPOTENCY_KEY');
      assert(input && provider.capabilities.includes(input.method) && ['approved','declined','unknown'].includes(input.scenario),'INVALID_PAYMENT');
      // Persist first; call provider outside DB transaction; finalize in separate commit.
      const staged=tx(()=>{
        const o=findOrder(a,id);
        const existing=q('SELECT * FROM payments WHERE tenant=? AND order_id=? AND key=?').get(a.tenant,id,key);
        if(existing){assert(existing.method===input.method&&existing.scenario===input.scenario,'IDEMPOTENCY_CONFLICT',409);return {existing};}
        assert(o.status==='AWAITING_PAYMENT','PAYMENT_BLOCKED',409);
        const pid=randomUUID();
        q('INSERT INTO payments VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(a.tenant,pid,id,key,input.method,input.scenario,'PENDING',o.amount,provider.id,null,now());
        q("UPDATE orders SET status='PAYMENT_PENDING' WHERE tenant=? AND id=?").run(a.tenant,id);
        audit(a,'PAYMENT_STARTED',pid);return {pid,amount:o.amount};
      });
      if(staged.existing)return publicPayment(staged.existing);
      let result;
      try{result=provider.start({paymentId:staged.pid,amountMinor:staged.amount,method:input.method,scenario:input.scenario});}
      catch{result={status:'UNKNOWN',providerReference:null};}
      return tx(()=>{
        const status=result.status==='CONFIRMED'?'PAID':result.status==='DECLINED'?'AWAITING_PAYMENT':'PAYMENT_UNKNOWN';
        q('UPDATE payments SET status=?,reference=? WHERE tenant=? AND id=?').run(result.status,result.providerReference??null,a.tenant,staged.pid);
        q('UPDATE orders SET status=? WHERE tenant=? AND id=?').run(status,a.tenant,id);
        audit(a,'PAYMENT_'+result.status,staged.pid);
        return publicPayment(q('SELECT * FROM payments WHERE tenant=? AND id=?').get(a.tenant,staged.pid));
      });
    },
    audits(a) { assert(a.mode==='PDV','FORBIDDEN',403);return q('SELECT event,entity,created FROM audit WHERE tenant=? AND device=? ORDER BY created DESC LIMIT 100').all(a.tenant,a.device); }
  };
}
