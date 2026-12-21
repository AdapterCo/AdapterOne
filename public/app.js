const $=id=>document.getElementById(id), money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
let session=null, catalog=[], cart=new Map(), category='Todos', order=null, method='PIX', busy=false, orderKey=null, paymentKey=null, noticeTimer;
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function button(text,cls,fn){const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;}
function notice(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,4500);}
const messages={INVALID_CREDENTIALS:'Código de acesso inválido.',UNAUTHENTICATED:'Sessão expirada. Entre novamente.',ACTIVE_ORDER_EXISTS:'Há um pedido em andamento. Recupere-o antes de vender.',INSUFFICIENT_STOCK:'Estoque insuficiente.',PRODUCT_UNAVAILABLE:'Produto indisponível.',PAYMENT_BLOCKED:'Pagamento bloqueado: verifique a tentativa anterior.',CANNOT_CANCEL:'Não é possível cancelar enquanto o pagamento estiver incerto.',IDEMPOTENCY_CONFLICT:'A operação anterior precisa ser verificada.'};
async function api(path,{method='GET',data,key}={}){
  const headers={};if(method==='POST'){headers['Content-Type']='application/json';if(session)headers['X-CSRF-Token']=session.csrf;}if(key)headers['Idempotency-Key']=key;
  const r=await fetch('/api'+path,{method,headers,body:method==='POST'?JSON.stringify(data??{}):undefined,credentials:'same-origin'}); const j=await r.json();
  if(!r.ok)throw new Error(messages[j.error]??('Operação não concluída: '+j.error)); return j;
}
function lock(on){busy=on; $('checkout').disabled=on||!cart.size; $('clear').disabled=on;}
async function task(fn){if(busy)return;lock(true);try{await fn();}catch(e){notice(e.message);}finally{lock(false);}}
function renderCatalog(){
  $('categories').replaceChildren(...['Todos',...new Set(catalog.map(p=>p.category))].map(x=>button(x,x===category?'active':'',()=>{category=x;renderCatalog();})));
  const query=$('search').value.trim().toLowerCase();
  const products=catalog.filter(p=>(category==='Todos'||p.category===category)&&(!query||[p.name,p.barcode,p.description].some(v=>v.toLowerCase().includes(query))));
  $('products').replaceChildren(...products.map(p=>{
    const card=el('article',undefined,'product'), bottom=el('div',undefined,'product-bottom');
    card.append(el('span',p.category,'product-type'),el('h3',p.name),el('p',p.description));
    const add=button('+','',()=>addItem(p.id));add.setAttribute('aria-label','Adicionar '+p.name);add.disabled=p.stock===0;bottom.append(el('strong',money(p.priceMinor)),add);card.append(bottom);return card;
  }));
  if(!products.length)$('products').append(el('p','Nenhum produto encontrado.'));
}
function addItem(id,delta=1){
  if(busy||order)return;const p=catalog.find(p=>p.id===id);if(!p)return;
  const qty=(cart.get(id)||0)+delta;if(qty>Math.min(p.stock,20)){notice('Limite de estoque atingido.');return;}
  if(qty<=0)cart.delete(id);else cart.set(id,qty);orderKey=null;renderCart();
}
function renderCart(){
  let count=0,total=0;const rows=[];
  for(const [id,qty] of cart){const p=catalog.find(p=>p.id===id);if(!p)continue;count+=qty;total+=qty*p.priceMinor;
    const row=el('div',undefined,'cart-row');const top=el('div',undefined,'cart-row-top');top.append(el('strong',p.name),el('span',money(p.priceMinor*qty)));const controls=el('div',undefined,'qty');const sub=button('−','',()=>addItem(id,-1)),add=button('+','',()=>addItem(id));sub.setAttribute('aria-label','Remover '+p.name);add.setAttribute('aria-label','Adicionar '+p.name);controls.append(sub,el('span',qty),add);row.append(top,controls);rows.push(row);
  }
  $('cart-list').replaceChildren(...rows);if(!count)$('cart-list').append(el('p','Adicione produtos para começar.','empty'));$('count').textContent=count;$('total').textContent=money(total);$('checkout').disabled=busy||!count||!!order;
}
async function refresh(){catalog=await api('/catalog');renderCatalog();renderCart();}
function clearOrder(){order=null;cart.clear();orderKey=null;paymentKey=null;$('order-panel').hidden=true;renderCart();}
async function recover(){const rows=await api('/orders');const active=rows.find(o=>['AWAITING_PAYMENT','PAYMENT_PENDING','PAYMENT_UNKNOWN'].includes(o.status)||(o.status==='PAID'&&!o.acknowledged));if(active){order=await api('/orders/'+active.id);renderOrder();}return active;}
function renderOrder(){
  if(!order)return;
  $('order-panel').hidden=false;$('order-title').textContent=order.status==='PAID'?'Pedido confirmado (simulação)':order.status==='PAYMENT_UNKNOWN'?'Pagamento indeterminado':'Finalizar pedido';
  const content=$('order-content');content.replaceChildren(el('p','Pedido '+order.id.slice(0,8).toUpperCase()),el('div',money(order.amountMinor),'amount'));
  if(order.status==='PAID'){
    content.append(el('p','Pedido aprovado pelo simulador. Nenhum dinheiro foi movimentado.'),button('Novo pedido','primary',()=>task(async()=>{await api('/orders/'+order.id+'/acknowledge',{method:'POST'});clearOrder();await refresh();})));return;
  }
  if(['PAYMENT_UNKNOWN','PAYMENT_PENDING'].includes(order.status)){
    content.append(el('p','Não repita o pagamento. O terminal permanece bloqueado até reconciliação. O simulador não inventa resultados.','warning'),button('Consultar situação','primary',()=>task(async()=>{order=await api('/orders/'+order.id);renderOrder();})));return;
  }
  if(order.status==='CANCELLED'){content.append(button('Voltar ao catálogo','primary',()=>task(async()=>{clearOrder();await refresh();})));return;}
  const lines=el('div');for(const i of order.items){const row=el('div',undefined,'history-row');row.append(el('span',i.quantity+' × '+i.name),el('strong',money(i.subtotalMinor)));lines.append(row);}content.append(lines);
  const grid=el('div',undefined,'method-grid');
  for(const [m,label] of [['PIX','Pix'],['DEBIT','Débito'],['CREDIT','Crédito']]){grid.append(button(label,m===method?'active':'',()=>{if(busy)return;method=m;paymentKey=null;renderOrder();}));}content.append(grid);
  const label=el('label','Resultado de teste');label.htmlFor='scenario';const select=el('select');select.id='scenario';for(const [v,t] of [['approved','Aprovado (simulado)'],['declined','Recusado (simulado)'],['unknown','Indeterminado / timeout']]){const opt=el('option',t);opt.value=v;select.append(opt);}select.addEventListener('change',()=>paymentKey=null);content.append(label,select,el('p','Pin Pad e Pix reais ainda não estão conectados. Não insira cartão, senha ou dados bancários.','warning'));
  content.append(button('Executar teste de pagamento','primary',()=>task(async()=>{
    const scenario=select.value;paymentKey??=crypto.randomUUID();
    try{const p=await api('/orders/'+order.id+'/pay',{method:'POST',data:{method,scenario},key:paymentKey});order=await api('/orders/'+order.id);paymentKey=null;renderOrder();if(p.status==='DECLINED')notice('Pagamento recusado — nova tentativa permitida.');}
    catch(e){try{order=await api('/orders/'+order.id);renderOrder();}catch{}throw e;}
  })),button('Cancelar pedido','quiet',()=>task(async()=>{order=await api('/orders/'+order.id+'/cancel',{method:'POST'});clearOrder();await refresh();})));
}
async function enter(s){session=s;cart.clear();order=null;orderKey=null;paymentKey=null;category='Todos';$('store-info').textContent=s.name;$('login').hidden=true;$('terminal').hidden=false;$('logout').hidden=false;$('history').hidden=s.mode!=='PDV';$('mode-label').textContent=s.mode==='PDV'?'PDV ASSISTIDO':'AUTOATENDIMENTO';$('headline').textContent=s.mode==='PDV'?'Nova venda':'Monte seu pedido';await refresh();await recover();}
$('login-form').addEventListener('submit',e=>{e.preventDefault();task(async()=>{const s=await api('/login',{method:'POST',data:{code:$('code').value.trim()}});$('code').value='';await enter(s);});});
$('logout').addEventListener('click',()=>task(async()=>{await api('/logout',{method:'POST'});session=null;clearOrder();$('history-panel').hidden=true;$('store-info').textContent='';$('terminal').hidden=true;$('logout').hidden=true;$('login').hidden=false;}));
$('search').addEventListener('input',renderCatalog);
$('search-form').addEventListener('submit',e=>{e.preventDefault();if(session?.mode!=='PDV')return;const p=catalog.find(p=>p.barcode===$('search').value.trim());if(p){addItem(p.id);$('search').value='';renderCatalog();}else notice('Código não encontrado no catálogo.');});
$('clear').addEventListener('click',()=>{if(busy||order)return;cart.clear();orderKey=null;renderCart();});
$('checkout').addEventListener('click',()=>task(async()=>{orderKey??=crypto.randomUUID();try{order=await api('/orders',{method:'POST',data:{items:[...cart].map(([productId,quantity])=>({productId,quantity}))},key:orderKey});renderOrder();}catch(e){await recover();throw e;}}));
$('history').addEventListener('click',()=>task(async()=>{const rows=await api('/orders');const wrapper=$('history-content');wrapper.replaceChildren(...rows.map(o=>{const row=el('div',undefined,'history-row');row.append(el('span',o.id.slice(0,8)+' · '+o.status),el('strong',money(o.amountMinor)));return row;}));if(!rows.length)wrapper.append(el('p','Nenhum pedido registrado.'));$('history-panel').hidden=false;}));
$('close-history').addEventListener('click',()=>{$('history-panel').hidden=true;});
try{await enter(await api('/session'));}catch{}
