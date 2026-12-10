/* RAVI POS 2.0 — management ledger pilot. No external payment processing. */
(() => {
"use strict";
const key="ravi_management_v2";
const initial=()=>({customers:[],refunds:[],payroll:[],closings:[],branches:[],splits:[],audit:[]});
let db;try{db=JSON.parse(localStorage.getItem(key))||initial();}catch(e){db=initial();}
for(const k of Object.keys(initial()))if(!Array.isArray(db[k]))db[k]=[];
const logged=()=>sessionStorage.getItem("tc_session_logged")==="1";
const allowed=()=>logged()&&getLoggedAccount().isOwnerOrMgr;
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random();
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=x=>"₹"+Number(x||0).toFixed(2);
const sum=(a,f)=>a.reduce((n,x)=>n+Number(f(x)||0),0);
const nav=document.querySelector(".nav-tabs"),pos=document.querySelector("#tab-pos");if(!nav||!pos)return;
const btn=document.createElement("button");btn.textContent="Management";btn.id="nav-management";nav.append(btn);
const panel=document.createElement("section");panel.id="tab-management";panel.className="section";pos.parentNode.append(panel);
const style=document.createElement("style");style.textContent="#tab-management .mg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}#tab-management .mg-card{border:1px solid var(--muted);border-radius:12px;padding:12px;overflow-wrap:anywhere}#tab-management input,#tab-management select,#tab-management button{max-width:100%;margin:4px;padding:8px;border-radius:6px}";document.head.append(style);
let page="finance";
const input=(n,p,t="text")=>'<input required name="'+n+'" placeholder="'+p+'" type="'+t+'" '+(t==="number"?'min="0" step="0.01"':'')+'>';
const select=(n,a,f)=>'<select required name="'+n+'"><option value="">Select</option>'+a.map(x=>'<option value="'+esc(x.uid||x.id)+'">'+esc(f(x))+'</option>').join("")+'</select>';
const form=(a,fields,label)=>'<form data-action="'+a+'">'+fields+'<button type="submit">'+label+'</button></form>';
const card=(t,b)=>'<div class="mg-card"><h3>'+t+'</h3>'+b+'</div>';
const rows=a=>a.length?a.map(x=>'<p>'+x+'</p>').join(""):"<p>No entries.</p>";
function save(action){db.audit.push({id:uid(),action,at:Date.now(),actor:getLoggedAccount().username});localStorage.setItem(key,JSON.stringify(db));}
function render(){
 if(!allowed()){panel.innerHTML="<p>Owner or manager access required.</p>";return;}
 panel.innerHTML='<h2>RAVI Management</h2><p>Local pilot · manual ledgers only · not a payment gateway or central accounting system.</p>'+["finance","payments","customers","payroll","branches","audit","backup"].map(x=>'<button data-page="'+x+'">'+x+'</button>').join("")+'<div class="mg-grid"></div>';
 const grid=panel.querySelector(".mg-grid");
 if(page==="finance"){
 const gross=sum(bills,b=>b.total),tax=sum(bills,b=>b.gst),refund=sum(db.refunds,b=>b.amount),exp=sum(expenses,e=>e.amount),salary=sum(db.payroll,p=>p.amount);
 grid.innerHTML=card("All recorded bills",money(gross))+card("GST recorded",money(tax))+card("Refund ledger",money(refund))+card("Recorded expenses",money(exp))+card("Payroll ledger",money(salary))+card("Indicative balance",money(gross-tax-refund-exp-salary)+"<p>Not audited profit. Excludes unrecorded costs, and payroll must not already be included in expenses. Refund tax adjustments are not calculated.</p>")+card("Daily closing",form("closing",input("date","Date","date")+input("cash","Counted cash","number")+input("note","Closing note"),"Record closing"))+card("Closing history",rows(db.closings.slice(-20).reverse().map(x=>esc(x.date)+" · "+money(x.cash)+" · "+esc(x.note))));
 }else if(page==="payments"){
 const opts=select("bill",bills,b=>b.billNo+" · "+money(b.total));
 grid.innerHTML=card("Record split tender",form("split",opts+input("cash","Cash amount","number")+input("digital","Digital amount","number"),"Record split"))+card("Record completed refund",form("refund",opts+input("amount","Amount already refunded","number")+input("reason","Reason"),"Record refund"))+card("Split records",rows(db.splits.slice(-20).reverse().map(x=>esc(x.no)+" · Cash "+money(x.cash)+" / Digital "+money(x.digital))))+card("Refund records",rows(db.refunds.slice(-20).reverse().map(x=>esc(x.no)+" · "+money(x.amount)+" · "+esc(x.reason))))+card("UPI payment request",form("upi",input("amount","Amount","number"),"Open UPI app")+"<p>Payment status must be verified independently.</p>");
 }else if(page==="customers"){
 grid.innerHTML=card("Add customer",form("customer",input("name","Name")+input("phone","Phone"),"Add"))+card("Loyalty adjustment",form("points",select("customer",db.customers,x=>x.name)+input("points","Points","number")+'<select name="mode"><option>Add</option><option>Redeem</option></select>',"Record points"))+card("Customer feedback",form("feedback",select("customer",db.customers,x=>x.name)+input("note","Feedback"),"Save"))+card("Customer directory",rows(db.customers.map(x=>esc(x.name)+" · "+esc(x.phone)+" · "+x.points+" points"+(x.feedback?" · "+esc(x.feedback):""))));
 }else if(page==="payroll"){
 grid.innerHTML=card("Record salary paid",form("payroll",input("name","Employee")+input("month","Month","month")+input("amount","Paid amount","number"),"Record"))+card("Salary history",rows(db.payroll.slice(-40).reverse().map(x=>esc(x.name)+" · "+esc(x.month)+" · "+money(x.amount))));
 }else if(page==="branches"){
 grid.innerHTML=card("Branch directory",form("branch",input("name","Branch name")+input("address","Address"),"Add branch"))+card("Saved branches",rows(db.branches.map(x=>esc(x.name)+" · "+esc(x.address)))+"<p>Directory only; no branch-specific data isolation or consolidated cloud reporting.</p>");
 }else if(page==="audit"){
 grid.innerHTML=card("Management activity",rows(db.audit.slice(-100).reverse().map(x=>esc(new Date(x.at).toLocaleString())+" · "+esc(x.actor)+" · "+esc(x.action)))+"<p>Local, editable browser storage; not tamper-proof.</p>");
 }else if(page==="backup"){
 grid.innerHTML=card("Export management ledger",'<button data-export>Download JSON</button><p>Does not include existing POS bills or restaurant inventory. Keep backups private.</p>');
 }
}
btn.onclick=()=>{if(!logged())return;switchTab("management",btn);render();};
panel.addEventListener("click",e=>{if(!allowed())return;const b=e.target.closest("button");if(!b)return;if(b.dataset.page){page=b.dataset.page;render();}if(b.hasAttribute("data-export")){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:"application/json"}));a.href=url;a.download="ravi-management-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}});
panel.addEventListener("submit",e=>{
 e.preventDefault();if(!allowed())return;const f=e.target,a=f.dataset.action,v=Object.fromEntries(new FormData(f)),n=Number(v.amount),valid=x=>Number.isFinite(x)&&x>=0,record={id:uid(),at:Date.now()};
 const bill=bills.find(b=>b.uid===v.bill);
 if(a==="split"){const c=Number(v.cash),d=Number(v.digital);if(!bill||!valid(c)||!valid(d)||Math.round((c+d)*100)!==Math.round(Number(bill.total)*100))return showToast("Amounts must equal bill total");if(db.splits.some(x=>x.bill===bill.uid))return showToast("Split already recorded");db.splits.push({...record,bill:bill.uid,no:bill.billNo,cash:c,digital:d});}
 else if(a==="refund"){if(!bill||!valid(n)||n<=0||n+sum(db.refunds.filter(x=>x.bill===bill.uid),x=>x.amount)>Number(bill.total)+0.001)return showToast("Refund exceeds available bill amount");db.refunds.push({...record,bill:bill.uid,no:bill.billNo,amount:n,reason:v.reason});}
 else if(a==="upi"){const pa=String(settings.upi||"").trim();if(!/^[\w.\-]+@[\w.\-]+$/.test(pa)||!valid(n)||n<=0)return showToast("Set valid UPI ID and amount");const params=new URLSearchParams({pa,pn:settings.name||"RAVI",am:n.toFixed(2),cu:"INR"});window.location.href="upi://pay?"+params.toString();return;}
 else if(a==="customer"){if(db.customers.some(x=>x.phone===v.phone.trim()))return showToast("Customer already exists");db.customers.push({...record,name:v.name.trim(),phone:v.phone.trim(),points:0});}
 else if(a==="points"){const c=db.customers.find(x=>x.id===v.customer),p=Number(v.points);if(!c||!Number.isInteger(p)||p<=0||v.mode==="Redeem"&&p>c.points)return showToast("Invalid points");c.points+=v.mode==="Redeem"?-p:p;}
 else if(a==="feedback"){const c=db.customers.find(x=>x.id===v.customer);if(!c)return;c.feedback=v.note;}
 else if(a==="payroll"){if(!valid(n)||n<=0)return;db.payroll.push({...record,name:v.name,month:v.month,amount:n});}
 else if(a==="branch"){db.branches.push({...record,name:v.name,address:v.address});}
 else if(a==="closing"){const cash=Number(v.cash);if(!valid(cash))return;db.closings.push({...record,date:v.date,cash,note:v.note});}
 else return;
 save(a);render();
});
})();
