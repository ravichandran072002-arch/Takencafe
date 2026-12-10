/* RAVI POS 2.0 pilot: local-device restaurant operations. */
(() => {
"use strict";
const key="ravi_ops_v2", empty=()=>({stock:[],recipes:[],moves:[],orders:[],suppliers:[],seen:[]});
let data; try { data=JSON.parse(localStorage.getItem(key))||empty(); } catch(e){data=empty();}
for(const k of Object.keys(empty())) if(!Array.isArray(data[k])) data[k]=[];
const logged=()=>sessionStorage.getItem("tc_session_logged")==="1";
const manager=()=>logged()&&getLoggedAccount().isOwnerOrMgr;
const id=()=>crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random();
const save=()=>localStorage.setItem(key,JSON.stringify(data));
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num=x=>Number(x), money=x=>"₹"+Number(x||0).toFixed(2);
const nav=document.querySelector(".nav-tabs"); if(!nav)return;
const btn=document.createElement("button");btn.id="nav-ops";btn.textContent="Restaurant 2.0";nav.append(btn);
const panel=document.createElement("section");panel.id="tab-ops";panel.className="section";document.querySelector("#tab-pos").parentNode.append(panel);
const css=document.createElement("style");css.textContent="#tab-ops .ops-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}#tab-ops .ops-card{border:1px solid var(--muted);border-radius:12px;padding:14px;min-width:0}#tab-ops input,#tab-ops select,#tab-ops button{padding:8px;margin:4px;max-width:100%;border-radius:6px}#tab-ops ul{padding-left:20px}#tab-ops .ops-line{overflow-wrap:anywhere;margin:8px 0}";document.head.append(css);
let page="kitchen";
const options=(arr,label)=>arr.map(x=>'<option value="'+esc(x.id)+'">'+esc(label(x))+'</option>').join("");
const inp=(name,placeholder,type="text")=>'<input required name="'+name+'" placeholder="'+placeholder+'" type="'+type+'" '+(type==="number"?'step="any" min="0"':'')+'>';
const select=(name,items,label)=>'<select required name="'+name+'"><option value="">Select</option>'+options(items,label)+'</select>';
const form=(action,fields,label)=>'<form data-action="'+action+'">'+fields+'<button type="submit">'+label+'</button></form>';
const card=(title,body)=>'<div class="ops-card"><h3>'+title+'</h3>'+body+'</div>';
const lines=arr=>arr.length?arr.map(x=>'<div class="ops-line">'+x+'</div>').join(""):"<p>No records yet.</p>";
function render(){
 if(!logged()){panel.innerHTML="";return;}
 const admin=manager();if(!admin&&page!=="kitchen")page="kitchen";
 panel.innerHTML='<h2>RAVI Restaurant 2.0</h2><p>Local-device pilot · New modules are not cloud synced.</p><div>'+["kitchen",...(admin?["inventory","recipes","suppliers","reports","backup"]:[])].map(p=>'<button data-page="'+p+'">'+p+'</button>').join("")+'</div><div class="ops-grid"></div>';
 const grid=panel.querySelector(".ops-grid");
 if(page==="kitchen"){
 grid.innerHTML=card("Create kitchen ticket",'<p>Add items in POS cart first. Ticket is independent of billing.</p>'+form("kot",inp("table","Table / token"),"Send current cart"))+card("Kitchen queue",lines(data.orders.filter(o=>o.status!=="Served").map(o=>esc(o.table)+" · "+esc(o.status)+"<br>"+o.items.map(i=>esc(i.name)+" × "+i.qty).join(", ")+'<br><button data-order="'+esc(o.id)+'" data-status="'+(o.status==="Pending"?"Preparing":o.status==="Preparing"?"Ready":"Served")+'">Next status</button><button data-print="'+esc(o.id)+'">Print KOT</button>')))+card("Completed",lines(data.orders.filter(o=>o.status==="Served").slice(-20).reverse().map(o=>esc(o.table)+" · "+esc(o.status))));
 } else if(page==="inventory"){
 grid.innerHTML=card("New material",form("stock",inp("name","Material")+inp("unit","Unit (g / ml / pcs)")+inp("qty","Opening quantity","number")+inp("min","Low stock limit","number")+inp("cost","Cost per unit","number"),"Add material"))+card("Stock movement",form("move",select("stock",data.stock,x=>x.name)+'<select name="kind"><option>Purchase</option><option>Return to supplier</option><option>Wastage</option><option>Adjustment in</option></select>'+inp("qty","Quantity","number"),"Record"))+card("Current stock",lines(data.stock.map(s=>esc(s.name)+" · "+s.qty.toFixed(3)+" "+esc(s.unit)+(s.qty<=s.min?" · LOW STOCK":""))))+card("Movement history",lines(data.moves.slice(-30).reverse().map(m=>esc(m.kind)+" · "+esc(m.name)+" · "+m.qty)));
 } else if(page==="recipes"){
 grid.innerHTML=card("Recipe mapping",form("recipe",select("item",menu,x=>x.name)+select("stock",data.stock,x=>x.name)+inp("qty","Material per serving","number"),"Save ingredient"))+card("Recipes & ingredient cost",lines(data.recipes.map(r=>{const m=menu.find(x=>String(x.id)===r.item),s=data.stock.find(x=>x.id===r.stock);return esc(m?.name||r.item)+" · "+esc(s?.name||"Deleted material")+" × "+r.qty+" · "+money(r.qty*(s?.cost||0))+' <button data-remove="'+esc(r.id)+'">Remove</button>';})));
 } else if(page==="suppliers"){
 grid.innerHTML=card("Add supplier",form("supplier",inp("name","Supplier name")+inp("phone","Phone"),"Save"))+card("Supplier directory",lines(data.suppliers.map(s=>esc(s.name)+" · "+esc(s.phone))));
 } else if(page==="reports"){
 const today=bills.filter(b=>b.date===getTodayDDMMYYYY(new Date()));grid.innerHTML=card("Today's gross billing",money(today.reduce((a,b)=>a+num(b.total||0),0)))+card("Current stock value",money(data.stock.reduce((a,s)=>a+s.qty*s.cost,0)))+card("Low stock",lines(data.stock.filter(s=>s.qty<=s.min).map(s=>esc(s.name))))+card("Kitchen tickets",String(data.orders.length));
 } else if(page==="backup"){
 grid.innerHTML=card("Export local operations",'<button data-export>Download JSON backup</button><p>Only new operations data. Existing billing backup is separate.</p>');
 }
}
btn.addEventListener("click",()=>{if(!logged())return;switchTab("ops",btn);render();});
panel.addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b||!logged())return;
 if(b.dataset.page){page=b.dataset.page;render();}
 if(b.dataset.order){const o=data.orders.find(x=>x.id===b.dataset.order);const next={Pending:"Preparing",Preparing:"Ready",Ready:"Served"};if(o&&next[o.status]===b.dataset.status){o.status=b.dataset.status;save();render();}}
 if(b.dataset.print){const o=data.orders.find(x=>x.id===b.dataset.print);if(!o)return;const w=window.open("","_blank");if(!w)return showToast("Allow popups to print");w.document.write("<title>KOT</title><h2>KOT "+esc(o.table)+"</h2>"+o.items.map(i=>"<p>"+esc(i.name)+" × "+i.qty+"</p>").join(""));w.document.close();w.print();}
 if(manager()&&b.dataset.remove){data.recipes=data.recipes.filter(r=>r.id!==b.dataset.remove);save();render();}
 if(manager()&&b.hasAttribute("data-export")){const a=document.createElement("a");const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));a.href=url;a.download="ravi-operations-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
});
panel.addEventListener("submit",e=>{
 e.preventDefault();if(!logged())return;const f=e.target,a=f.dataset.action,v=Object.fromEntries(new FormData(f));if(a!=="kot"&&!manager())return;
 if(a==="kot"){if(!cart.length)return showToast("Add POS items first");if(!v.table.trim())return showToast("Enter table or token");data.orders.push({id:id(),table:v.table.trim(),status:"Pending",items:cart.map(i=>({name:i.name,qty:i.qty})),created:Date.now()});}
 if(a==="stock"){if(!v.name.trim()||!v.unit.trim()||[v.qty,v.min,v.cost].some(x=>!Number.isFinite(num(x))||num(x)<0))return;data.stock.push({id:id(),name:v.name.trim(),unit:v.unit.trim(),qty:num(v.qty),min:num(v.min),cost:num(v.cost)});}
 if(a==="move"){const s=data.stock.find(x=>x.id===v.stock),q=num(v.qty),negative=["Return to supplier","Wastage"].includes(v.kind);if(!s||!Number.isFinite(q)||q<=0||negative&&s.qty<q)return showToast("Invalid stock quantity");s.qty+=negative?-q:q;data.moves.push({id:id(),name:s.name,kind:v.kind,qty:negative?-q:q,at:Date.now()});}
 if(a==="recipe"){const q=num(v.qty);if(!Number.isFinite(q)||q<=0||!data.stock.some(s=>s.id===v.stock)||!menu.some(m=>String(m.id)===v.item))return;data.recipes=data.recipes.filter(r=>r.item!==v.item||r.stock!==v.stock);data.recipes.push({id:id(),item:v.item,stock:v.stock,qty:q});}
 if(a==="supplier"){if(!v.name.trim())return;data.suppliers.push({id:id(),name:v.name.trim(),phone:v.phone.trim()});}
 save();render();
});
const original=window.checkoutBill;
window.addEventListener("storage",e=>{if(e.key===key&&e.newValue){try{const next=JSON.parse(e.newValue);if(Object.keys(empty()).every(k=>Array.isArray(next[k]))){data=next;if(panel.classList.contains("active"))render();}}catch(_){}}});
window.checkoutBill=function(...args){
 if(!logged())return;
 try{const current=JSON.parse(localStorage.getItem(key));if(current&&Object.keys(empty()).every(k=>Array.isArray(current[k])))data=current;}catch(_){}
 const usage=new Map();for(const item of cart)for(const r of data.recipes.filter(r=>r.item===String(item.id)))usage.set(r.stock,(usage.get(r.stock)||0)+r.qty*item.qty);
 for(const [sid,q] of usage){const s=data.stock.find(x=>x.id===sid);if(!s||s.qty+1e-8<q)return showToast("Insufficient stock: "+(s?.name||sid));}
 const previous=bills[0]?.uid;const result=original.apply(this,args);const bill=bills[0];
 if(bill&&bill.uid!==previous&&!data.seen.includes(bill.uid)){for(const [sid,q] of usage){const s=data.stock.find(x=>x.id===sid);s.qty=Math.max(0,s.qty-q);data.moves.push({id:id(),name:s.name,kind:"Sale "+bill.billNo,qty:-q,at:Date.now()});}data.seen.push(bill.uid);save();}
 return result;
};
})();
