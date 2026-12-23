const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('node:assert/strict'),http=require('http'),path=require('path');
const chromium=require('playwright')[process.env.ENGINE||'chromium'];const stats=[],errors=[];
const m=new Map(),props={getProperty:k=>m.get(k),setProperty:(k,v)=>m.set(k,v),deleteProperty:k=>m.delete(k),getKeys:()=>[...m.keys()],getProperties:()=>Object.fromEntries(m),setProperties:o=>Object.entries(o).forEach(([k,v])=>m.set(k,v))};
const ctx=vm.createContext({console,PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},ContentService:{MimeType:{JSON:'json'},createTextOutput:x=>({setMimeType:()=>JSON.parse(x)})},Utilities:{computeHmacSha256Signature:(x,k)=>crypto.createHmac('sha256',k).update(x).digest(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),formatDate:d=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric'}).format(d),getUuid:()=>crypto.randomUUID()}});
vm.runInContext(fs.readFileSync('google-apps-script/Code.gs','utf8'),ctx);
const endpoint='https://script.google.com/macros/s/QA_TEST/exec';
const bill={uid:'legacy',billNo:101,total:10,sub:10,packing:0,discount:0,gst:0,items:[{id:1,name:'Tea',cat:'Drinks',price:10,qty:1}],staff:'Alice',date:new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(Date.now()-86400000)),time:'12:00 PM',timestamp:1795933800000,mode:'Cash',customer:'Walk-in',type:'Dine In'};
const seed={settings:{name:'QA shop',phone:'42',updatedAt:3,gdriveUrl:endpoint,paperSize:'80mm',theme:'day'},menu:[{id:1,name:'Tea',cat:'Drinks',price:10,updatedAt:1}],bills:[bill],attendance:[],expenses:[],shopEntries:[]};
ctx.snapshot=structuredClone(seed);
vm.runInContext('readBackup = () => snapshot; writeBackup = value => { snapshot = value; };',ctx);
const digest=(id,p)=>ctx.raviStaffDigest('b'.repeat(64),id,p);
m.set('RAVI_OWNER_KEY','a'.repeat(64));m.set('RAVI_STAFF_PEPPER','b'.repeat(64));m.set('RAVI_PRIMARY_ID','owner');m.set('staff:owner',digest('owner','X'.repeat(24)));m.set('staff:worker',digest('worker','Y'.repeat(24)));m.set('staff-pin:worker',JSON.stringify({approved:true,digest:digest('staff-pin:worker','1234')}));
const req=(action,fields)=>ctx.doPost({postData:{contents:JSON.stringify({protocol:'ravi-cloud-v2',action,...fields})}});
const owner={id:'owner',password:'X'.repeat(24),sessionDevice:crypto.randomUUID()};
const server=http.createServer((r,s)=>{
  const name=path.resolve('.'+new URL(r.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));
  if(!name.startsWith(process.cwd()+path.sep)||!fs.existsSync(name)||!fs.statSync(name).isFile()){s.writeHead(404);return s.end();}
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
  s.setHeader('Content-Type',types[path.extname(name)]||'application/octet-stream');fs.createReadStream(name).pipe(s);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.ENGINE==='webkit' ? {executablePath:chromium.executablePath()} : process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});let calls=0;
 try {
 const newPage=async(viewport,legacy)=>{
  const c=await browser.newContext({viewport,serviceWorkers:'block',userAgent:process.env.ENGINE==="webkit"? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" : "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36"});
  await c.route('**/*',async route=>{
   const r=route.request(),u=r.url();
   if(u.startsWith(origin+'/')) return route.continue();
   if(u.startsWith(endpoint)){
    calls++;let data;
    try{data=r.method()==='GET'?ctx.doGet({parameter:{raviProtocol:1}}):ctx.doPost({postData:{contents:r.postData()}});}
    catch(e){console.error('MOCK exception',e.message);data={ok:false,reason:'mock-exception'};}
    if(r.method()==="POST")stats.push({action:JSON.parse(r.postData()).action,requestSize:r.postData().length,replySize:JSON.stringify(data).length,ok:data.ok,reason:data.reason,bills:data.data?.bills?.length});return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
   }
   return route.abort();
  });
  if(legacy) await c.addInitScript(({seed,endpoint})=>{
   if(localStorage.getItem('qa-initialized'))return;
   localStorage.setItem('qa-initialized','1');localStorage.setItem('tc_settings',JSON.stringify(seed.settings));localStorage.setItem('tc_menu',JSON.stringify(seed.menu));localStorage.setItem('tc_bills',JSON.stringify(seed.bills));localStorage.setItem('tc_staff_shop',JSON.stringify(endpoint));
  },{seed,endpoint});
  else await c.addInitScript(endpoint=>localStorage.setItem('tc_staff_shop',JSON.stringify(endpoint)),endpoint);
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin);return p;
 };
 const login=async(p,mode,id,password,role)=>{
  await p.locator('#loginMode').selectOption(mode);
  await p.locator('#loginUserIdInput').fill(id);
  await p.locator('#loginPassInput').fill(password);
  await p.locator('#appLoginButton').click();
  try{await p.waitForFunction(role=>sessionStorage.getItem('tc_session_logged')==='1'&&sessionStorage.getItem('tc_logged_role')===role,role,{timeout:20000});}
  catch(e){console.error('Login failed:',await p.locator('#loginSyncHint').textContent());throw e;}
 };
 const staffLogin=async page=>{
  await login(page,'staff','worker','1234','Staff');
  await page.waitForFunction(()=>menu.some(i=>i.id===1)&&document.querySelector('#syncStatusBadge').textContent==='Synced');
 };
 const ownerLogin=async page=>{
  await login(page,'owner','owner','X'.repeat(24),'Owner');
  await page.waitForFunction(()=>RaviCloud.ownerConnected()&&!isSyncing&&document.querySelector('#syncStatusBadge').textContent==='Synced');
 };
 const logout=p=>p.evaluate(()=>logoutApp());
 const punch=async(p,direction)=>{
  await p.evaluate(direction=>RaviCloud.changeShift(direction,'worker',RaviCloud.activeShift()?.uid),direction);
 };
 const sale=async(p,n=1)=>p.evaluate(n=>{
  switchTab('pos',document.getElementById('nav-pos'));
  for(let i=0;i<n;i++)addToCart(1);
  checkoutBill(false);checkoutBill(false);
  if(cart.length)throw Error('Checkout failed');
  return bills[0].uid;
 },n);
 const worker={id:'worker',password:'Y'.repeat(24),sessionDevice:crypto.randomUUID(),installation:crypto.randomUUID(),stationV6:true};
 assert.equal(req('staff.login',{...worker,loginMode:'owner'}).reason,'choose-staff');
 assert(!m.has('session:worker:'+worker.sessionDevice));
 const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
 const yesterday={uid:crypto.randomUUID(),kind:'message',recipient:'worker',by:'owner',note:'Old message',amount:0,date:bill.date,updatedAt:Date.now()-86400000};
 ctx.snapshot.shopEntries.push(yesterday,{uid:crypto.randomUUID(),kind:'stock',menuItemId:1,amount:3,note:'Tea',updatedAt:Date.now()-50000,manufactured:day,expiry:new Date(Date.now()+86400000+19800000).toISOString().slice(0,10)});
 const A=await newPage({width:800,height:1280},false);
 const B=await newPage({width:393,height:852},false);
 const P=await newPage({width:1366,height:768},true);
 await ownerLogin(P);
 await staffLogin(A);
 assert(await A.evaluate(()=>inboxRows().some(x=>x.uid.includes(':expiry:'))));
 assert(!await A.evaluate(()=>inboxRows().some(x=>x.text==='Old message')));
 await punch(A,'in');
 await P.evaluate(()=>syncNowBothWays(false));
 assert(await P.evaluate(()=>inboxRows().some(x=>x.kind==='punchIn'&&x.id==='worker')));
 await sale(A);
 await A.waitForFunction(()=>bills[0].cloud.uploadedAt>0);
 await staffLogin(B);
 assert.equal(await B.evaluate(()=>myBillsToday().length),1);
 await sale(B,2);
 await B.waitForFunction(()=>bills[0].cloud.uploadedAt>0);
 await A.evaluate(()=>RaviCloud.syncStaff());
 for(const p of [A,B]){
  assert.deepEqual(await p.evaluate(()=>{switchTab('home',document.getElementById('nav-home'));refreshHomeMetrics();return [document.getElementById('homeSalesAmount').textContent,myBillsToday().length,currentStockBalances()[1].quantity,inboxRows().filter(x=>x.uid.includes(':expiry:')).length]}),['₹30',2,0,0]);
 }
 await logout(B);await ownerLogin(B);await logout(B);await staffLogin(B);
 assert.equal(await B.evaluate(()=>myBillsToday().length),2);
 console.log('PASS two counters, staff sales and My Bills after switching, stock depletion, message date and punch-in notification');
 await B.context().setOffline(true);
 const queued=await sale(B);
 await punch(A,'out');
 await A.waitForFunction(()=>!RaviCloud.staffActive());
 await B.context().setOffline(false);
 await B.waitForFunction(()=>!RaviCloud.staffActive());
 assert(await B.evaluate(()=>!document.querySelector('#billRecovery').hidden));
 assert(!ctx.snapshot.bills.some(b=>b.uid===queued));
 await ownerLogin(B);
 await B.waitForFunction(uid=>bills.find(b=>b.uid===uid).cloud.uploadedAt>0,queued);
 assert.equal(ctx.snapshot.bills.filter(b=>b.uid===queued).length,1);
 await P.evaluate(()=>syncNowBothWays(false));
 const events=await P.evaluate(()=>inboxRows().filter(x=>x.id==='worker').map(x=>x.kind));
 for(const kind of ['login','logout','punchIn','punchOut'])assert(events.includes(kind),kind);
 const devices=await P.evaluate(async()=>(await RaviCloud.owner(settings.gdriveUrl,'device.list')).devices);
 assert(devices.some(d=>d.current));
 assert(!devices.some(d=>d.id==='worker'&&!d.historical));
 await P.evaluate(()=>syncNowBothWays(false));
 assert.equal(stats.filter(s=>s.action==='backup.write').at(-1).bills,0);
 assert.equal(await P.evaluate(()=>rcSnapshot.bills.length),ctx.snapshot.bills.length);
 assert(!await P.evaluate(()=>/only bills|differing bills/.test(rcAuditText())));
 console.log('PASS remote punch-out locks both counters, authorized Owner recovers offline staff sale once, devices, notifications and delta sync');
 await logout(B);await staffLogin(B);
 assert.equal(await B.evaluate(()=>myBillsToday().length),3);
 await staffLogin(A);
 const order=p=>p.evaluate(()=>{switchTab('pos',document.getElementById('nav-pos'));document.querySelector('#orderTypeDesk').value="Swiggy";syncOrderFields("desk");document.querySelector('#custNameDesk').value="SW100";addToCart(1);checkoutBill(false)});
 await order(A);await A.waitForFunction(()=>bills[0].cloud.uploadedAt>0&&bills[0].customer==='SW100');
 await B.context().setOffline(true);await order(B);const clean=await sale(B);await B.context().setOffline(false);
 await B.waitForFunction(()=>billIssues().length===1&&bills[0].cloud.uploadedAt>0);
 assert.equal(ctx.snapshot.bills.filter(b=>b.customer==='SW100').length,1);
 assert.equal(ctx.snapshot.bills.filter(b=>b.uid===clean).length,1);
 assert.equal(await B.evaluate(()=>myBillsToday().length),5);
 await logout(B);
 await login(B,'owner','owner','X'.repeat(24),'Owner');
 await B.waitForFunction(()=>document.querySelector('#gdriveSyncLog').dataset.state==='review');
 B.once('dialog',d=>d.accept());
 await B.evaluate(()=>reviewOrder(billIssues()[0].uid));
 await B.waitForFunction(()=>billIssues().length===0&&document.querySelector('#syncStatusBadge').textContent==='Synced');
 assert.equal(await B.evaluate(()=>bills.filter(b=>b.reviewedAt).length),1);
 console.log('PASS delivery conflict isolated, valid sale synced, duplicate retained for audit');
 for(const p of [A,B,P])await p.context().close();
 const archive=await newPage({width:800,height:1280},true);
 await archive.evaluate(async()=>{
  await saleStore.loaded;
  const old=Array.from({length:5000},(_,i)=>({...bills[0],uid:crypto.randomUUID(),billNo:'TC-'+(i+101)+'-test'}));
  localStorage.setItem('tc_bills',JSON.stringify(old));
 });
 await archive.reload();await archive.evaluate(()=>saleStore.loaded);
 assert.deepEqual(await archive.evaluate(()=>[saleStore.available(),bills.length,localStorage.getItem('tc_bills')]),[true,5000,null]);
 await archive.evaluate(()=>{
  const row={...bills[0],uid:"durable-sale",billNo:"TC-5101-test"};
  localStorage.setItem('tc_sale:'+row.uid,JSON.stringify(row));
 });
 for(let i=0;i<2;i++){
  await archive.reload();await archive.evaluate(()=>saleStore.loaded);
  assert.deepEqual(await archive.evaluate(()=>[bills.length,bills.filter(b=>b.uid==='durable-sale').length,localStorage.getItem('tc_sale:durable-sale')]),[5001,1,null]);
 }
 console.log('PASS 5,000 legacy bills migrated, simulated interrupted checkout recovered exactly once over two restarts');
 assert.deepEqual(errors,[]);
 } finally { await browser.close(); server.close(); }
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
