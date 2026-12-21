import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, AppError, assert } from './store.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const assets=new Map([['/',['index.html','text/html; charset=utf-8']],['/app.js',['app.js','text/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']]]);
const token=()=>randomBytes(32).toString('hex');
const cookies=req=>Object.fromEntries((req.headers.cookie??'').split(';').map(v=>v.trim().split('=')).filter(v=>v.length===2));
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
const body=async req=>{
  assert(req.headers['content-type']?.split(';')[0]==='application/json','UNSUPPORTED_MEDIA_TYPE',415);
  let size=0; const chunks=[];
  for await(const part of req){size+=part.length;assert(size<=32768,'BODY_TOO_LARGE',413);chunks.push(part);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError('INVALID_JSON');}
};
export function createApp({dbPath=':memory:', credentials}={}){
  if(process.env.NODE_ENV==='production')throw new Error('PRODUCTION_DISABLED: this is a local simulation only.');
  const store=openStore(dbPath);
  const accounts=credentials??[
    {code:token().slice(0,16),tenant:'DEMO-A',device:'KIOSK-A',mode:'KIOSK',name:'Adapter Café'},
    {code:token().slice(0,16),tenant:'DEMO-A',device:'PDV-A',mode:'PDV',name:'Adapter Café'},
    {code:token().slice(0,16),tenant:'DEMO-B',device:'PDV-B',mode:'PDV',name:'Loja B'}
  ];
  const sessions=new Map();
  const rate=new Map();
  const server=http.createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    try{
      const port=server.address().port;
      assert(req.headers.host===`127.0.0.1:${port}`||req.headers.host===`localhost:${port}`,'INVALID_HOST',403);
      const url=new URL(req.url,'http://127.0.0.1');
      const path=url.pathname; const method=req.method;
      if(method==='GET'&&assets.has(path)){
        const [file,type]=assets.get(path);res.writeHead(200,{'Content-Type':type});return res.end(readFileSync(resolve(here,'../public',file)));
      }
      if(!path.startsWith('/api/'))throw new AppError('NOT_FOUND',404);
      if(method!=='GET'){
        assert(method==='POST','METHOD_NOT_ALLOWED',405);
        assert(req.headers.origin===`http://${req.headers.host}`,'INVALID_ORIGIN',403);
      }
      const id=cookies(req).adapter_session;
      if(path==='/api/login'&&method==='POST'){
        const key=req.socket.remoteAddress; const t=Date.now(); const bucket=rate.get(key)??{count:0,until:t+60000}; if(t>=bucket.until){bucket.count=0;bucket.until=t+60000;}
        bucket.count++;rate.set(key,bucket);assert(bucket.count<=12,'TOO_MANY_ATTEMPTS',429);
        const input=await body(req);
        const a=accounts.find(account=>safeEqual(account.code,input?.code));
        assert(a,'INVALID_CREDENTIALS',401);
        if(id)sessions.delete(id);
        for(const [k,v] of sessions)if(v.expires<=t)sessions.delete(k);
        const sid=token(),csrf=token(); sessions.set(sid,{a,csrf,expires:t+8*3600000});
        res.setHeader('Set-Cookie',`adapter_session=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`);
        return json(res,200,{name:a.name,mode:a.mode,csrf,simulation:true});
      }
      const session=id&&sessions.get(id);
      assert(session&&session.expires>Date.now(),'UNAUTHENTICATED',401);
      const a=session.a;
      if(method==='POST')assert(safeEqual(req.headers['x-csrf-token'],session.csrf),'INVALID_CSRF',403);
      if(path==='/api/session'&&method==='GET')return json(res,200,{name:a.name,mode:a.mode,csrf:session.csrf,simulation:true});
      if(path==='/api/logout'&&method==='POST'){sessions.delete(id);res.setHeader('Set-Cookie','adapter_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json(res,200,{ok:true});}
      if(path==='/api/catalog'&&method==='GET')return json(res,200,store.catalog(a));
      if(path==='/api/orders'&&method==='GET')return json(res,200,store.orders(a));
      if(path==='/api/orders'&&method==='POST')return json(res,201,store.createOrder(a,await body(req),req.headers['idempotency-key']));
      if(path==='/api/audit'&&method==='GET')return json(res,200,store.audits(a));
      const match=path.match(/^\/api\/orders\/([a-zA-Z0-9-]{1,80})(?:\/(pay|cancel|acknowledge))?$/);
      if(match){
        if(!match[2]&&method==='GET')return json(res,200,store.order(a,match[1]));
        if(match[2]==='pay'&&method==='POST')return json(res,200,store.pay(a,match[1],await body(req),req.headers['idempotency-key']));
        if(match[2]==='acknowledge'&&method==='POST')return json(res,200,store.acknowledge(a,match[1]));
        if(match[2]==='cancel'&&method==='POST')return json(res,200,store.cancelOrder(a,match[1]));
      }
      throw new AppError('NOT_FOUND',404);
    }catch(e){
      if(res.headersSent)return res.end();
      if(e instanceof AppError)return json(res,e.status,{error:e.code});
      // Do not expose internals, stack, raw requests or provider data.
      console.error('Internal error in local demonstration:',e.name);
      return json(res,500,{error:'INTERNAL_ERROR'});
    }
  });
  return {server,accounts,store};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  mkdirSync(resolve('data'),{recursive:true,mode:0o700});
  const app=createApp({dbPath:resolve('data/demo.sqlite')});
  app.server.listen(Number(process.env.PORT??8787),'127.0.0.1',()=>{
    console.log('Adapter One — SIMULAÇÃO LOCAL, sem transações reais');
    console.log('Abra http://127.0.0.1:'+app.server.address().port);
    console.log('Códigos temporários de entrada, apenas para a demonstração local:');
    app.accounts.forEach(a=>console.log(a.tenant+' '+a.mode+': '+a.code));
  });
  const stop=()=>app.server.close(()=>{app.store.close();process.exit(0);});process.on('SIGINT',stop);process.on('SIGTERM',stop);
}
