import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
// Lightweight DOM stub for state/navigation checks, not a browser or screenshot test.
function makeNode(){return {innerHTML:'',textContent:'',hidden:false,open:false,addEventListener(){},querySelector(){return null},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false},classList:{toggle(){}}}}
const nodes=new Map(),events={};
const document={querySelector(s){if(!nodes.has(s))nodes.set(s,makeNode());return nodes.get(s)},querySelectorAll(){return []},addEventListener(type,fn){events[type]=fn}};
const context=vm.createContext({document,Intl,console,setTimeout:()=>0,clearTimeout(){}});
vm.runInContext(readFileSync(new URL('../app.js',import.meta.url),'utf8'),context);
const run=code=>vm.runInContext(code,context);
const click=dataset=>events.click({target:{closest:()=>({dataset,disabled:false})}});
assert.match(document.querySelector('#app').innerHTML,/Visão geral/);
click({nav:'Catálogo'});assert.match(document.querySelector('#app').innerHTML,/Classic Burger/);click({detail:'0'});assert.match(document.querySelector('#modal-content').innerHTML,/78910001/);
click({view:'pos'});assert.equal(run("quantity('pos')"),2);assert.equal(run("cartTotal('pos')"),3780);click({product:'p4'});assert.equal(run("cartTotal('pos')"),4770);
click({posAction:'suspender'});assert.equal(run("quantity('pos')"),0);click({posAction:'recuperar'});assert.equal(run("quantity('pos')"),3);
click({checkout:'pos'});click({method:'DEBIT'});click({sim:'declined'});assert.equal(run("state.payment.status"),'declined');click({sim:'approved'});assert.equal(run("state.pos.status"),'paid');assert.match(document.querySelector('#modal-content').innerHTML,/Pedido confirmado/);click({newPos:''});assert.equal(run("quantity('pos')"),0);
click({view:'kiosk'});run("addProduct('kiosk','p1',1,350,['Extra cheddar'])");assert.equal(run("cartTotal('kiosk')"),2840);click({kstage:'review'});assert.match(document.querySelector('#app').innerHTML,/Como deseja receber/);click({checkout:'kiosk'});click({sim:'unknown'});assert.equal(run("state.kiosk.status"),'unknown');assert.match(document.querySelector('#app').innerHTML,/Pagamento indeterminado/);click({kstage:'menu'});assert.equal(run("state.kiosk.stage"),'payment');
click({view:'pos'});click({product:'p3'});click({checkout:'pos'});click({sim:'unknown'});assert.equal(run("state.pos.status"),'unknown');click({view:'kiosk'});assert.equal(run("state.kiosk.stage"),'payment');assert.match(document.querySelector('#app').innerHTML,/Não repita a cobrança/);
assert.equal(run("state.pos.status"),'unknown');
console.log('PASS: admin navigation/detail; POS cart, suspension, recovery, decline, success; kiosk customized total, review, timeout and independent blocked states. DOM stub only.');
