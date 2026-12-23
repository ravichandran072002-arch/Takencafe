const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('node:assert/strict'),http=require('http'),path=require('path');
const {chromium}=require('playwright');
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
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});let calls=0;
 try {
 const newPage=async(viewport,legacy)=>{
  const c=await browser.newContext({viewport,serviceWorkers:'block'});
  await c.route('**/*',async route=>{
   const r=route.request(),u=r.url();
   if(u.startsWith(origin+'/')) return route.continue();
   if(u.startsWith(endpoint)){
    calls++;let data;
    try{data=r.method()==='GET'?ctx.doGet({parameter:{raviProtocol:1}}):ctx.doPost({postData:{contents:r.postData()}});}
    catch(e){console.error('MOCK exception',e.message);data={ok:false,reason:'mock-exception'};}
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
   }
   return route.abort();
  });
  if(legacy) await c.addInitScript(({seed,endpoint})=>{
   if(localStorage.getItem('qa-initialized'))return;
   localStorage.setItem('qa-initialized','1');localStorage.setItem('tc_settings',JSON.stringify(seed.settings));localStorage.setItem('tc_menu',JSON.stringify(seed.menu));localStorage.setItem('tc_bills',JSON.stringify(seed.bills));localStorage.setItem('tc_staff_shop',JSON.stringify(endpoint));
  },{seed,endpoint});
  else await c.addInitScript(endpoint=>localStorage.setItem('tc_staff_shop',JSON.stringify(endpoint)),endpoint);
  const p=await c.newPage();p.on('pageerror',e=>console.error('PAGE ERROR',e.message));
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
 const freshContext=await browser.newContext({viewport:{width:393,height:852},serviceWorkers:'block'});
 await freshContext.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 const fresh=await freshContext.newPage();await fresh.goto(origin);
 await fresh.locator('#appLoginButton').waitFor();
 const clean=await fresh.evaluate(()=>({fresh:raviFreshInstall,menu:menu.length,bills:bills.length,name:settings.name,endpoint:RaviCloud.staffShopLink()}));
 assert.deepEqual(clean,{fresh:true,menu:0,bills:0,name:'MY SHOP',endpoint:''});
 await fresh.locator('#loginUserIdInput').fill('ravi');await fresh.locator('#loginPassInput').fill('ravi');await fresh.locator('#appLoginButton').click();
 await fresh.locator('#ownerPasswordChange').waitFor({state:'visible'});
 assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('tc_session_logged')),null);
 await fresh.locator('#ownerNewLoginId').fill('newowner');await fresh.locator('#raviNewShopName').fill('New QA Cafe');
 await fresh.locator('#ownerNewPassword').fill('Unique-qa-pass-35');await fresh.locator('#ownerConfirmPassword').fill('Unique-qa-pass-35');
 await fresh.locator('#appLoginButton').click();await fresh.waitForFunction(()=>sessionStorage.getItem('tc_session_logged')==='1');
 assert.equal(await fresh.evaluate(()=>settings.name),'New QA Cafe');
 await fresh.evaluate(()=>logoutApp());await fresh.locator('#loginUserIdInput').fill('ravi');await fresh.locator('#loginPassInput').fill('ravi');await fresh.locator('#appLoginButton').click();
 await fresh.waitForFunction(()=>document.getElementById('loginSyncHint').textContent.includes('Invalid login'));
 assert.equal(await fresh.evaluate(()=>sessionStorage.getItem('tc_session_logged')),null);
 await login(fresh,'owner','newowner','Unique-qa-pass-35','Owner');
 await freshContext.close();
 console.log('PASS fresh shop starts empty, forced credential change, old defaults retired, new login works');
 const p=await newPage({width:1280,height:850},true);
 const loginTheme=await p.evaluate(()=>document.documentElement.dataset.theme);
 await p.locator('.r-monogram-lg').first().evaluate(e=>e.decode());
 assert.equal(await p.locator('#shopAccountLoginHelp').evaluate(e=>getComputedStyle(e).borderTopWidth),'0px');
 assert.match(await p.locator('#shopAccountLoginHelp').textContent(),/Full shop/);
 await login(p,'owner','owner','X'.repeat(24),'Owner');
 assert.equal(await p.locator('#teamOwnerTag').textContent(),'Hi, owner');
 assert.equal(await p.evaluate(()=>activeTabName),'pos');
 assert.equal(await p.locator('#mainNav button:visible').count(),5);
 await p.locator('#nav-home').click();
 assert.ok(await p.getByRole('heading',{name:'Quick actions'}).isVisible());
 assert.equal(await p.locator('#homeSalesChart button').count(),7);
 assert.ok(await p.locator('#homeTopItems').isVisible());
 await p.locator('#homeSalesChart .is-today').click();
 assert.equal(await p.evaluate(()=>activeTabName),'summary');
 assert.ok(await p.locator('#reportDrilldown').isVisible());
 await p.locator('#nav-more').click();
 await p.getByRole('button',{name:/Team Access Accounts/}).click();
 assert.ok(await p.getByRole('heading',{name:'Manage existing users'}).isVisible());
 assert.equal(await p.locator('#nav-more').getAttribute('aria-current'),'page');
 await p.locator('#nav-more').click();
 await p.getByRole('button',{name:/Reorder list Low-stock/}).click();
 assert.ok(await p.locator('#stockReorderCard').isVisible());
 console.log('PASS Billing landing, Home shortcuts, and grouped shop tools open working screens');
 await p.locator('#nav-more').click();
 assert.ok(await p.getByRole('heading',{name:'Finance & settlements'}).isVisible());
 assert.ok(await p.getByRole('button',{name:/Sales reports View sales/}).isVisible());
 const priceRows=await p.evaluate(()=>raviSupplierPriceRows([
 {kind:'purchase',ingredient:'tea',supplier:'A',qty:10,amount:100,at:1},
 {kind:'purchase',ingredient:'tea',supplier:'a',qty:10,amount:80,at:2},
 {kind:'purchase',ingredient:'tea',supplier:'B',qty:5,amount:30,at:1},
 {kind:'purchase',ingredient:'tea',supplier:'C',qty:0,amount:10,at:3},
 {kind:'waste',ingredient:'tea',supplier:'D',qty:5,amount:5,at:3}
 ],{tea:{name:'Tea',unit:'g'}}));
 assert.deepEqual(priceRows.map(r=>[r.supplier,r.unitCost]),[['B',6],['a',8]]);
 console.log('PASS department navigation and historical supplier unit-cost comparison');
 const codeAndTax=await p.evaluate(()=>{
 const m=[{id:1},{id:2}],cfg={products:{1:{shortcode:'T01'},2:{shortcode:'T02'}}};
 const rows=raviTaxRegisterRows([{uid:'a',billNo:1,date:'18/12/2026',sub:100,gst:5,total:105},{uid:'b',billNo:2,date:'19/12/2026',sub:10,gst:0,total:10}],new Set(['a']),'2026-12-18','2026-12-18');
 return {code:raviFindShortcode(' t01 ',m,cfg)?.id,invalid:raviFindShortcode('none',m,cfg),row:rows[1],count:rows.length};
 });
 assert.equal(codeAndTax.code,1);assert.equal(codeAndTax.invalid,null);assert.equal(codeAndTax.count,2);assert.equal(codeAndTax.row[6],5);assert.equal(codeAndTax.row[8],'Cancelled');
 console.log('PASS shortcode lookup and date-filtered tax register');
 const iconAudit=await p.evaluate(()=>({missing:[...document.querySelectorAll('svg.dashboard-icon use')].filter(e=>!document.getElementById(e.getAttribute('href').slice(1))).length,unlabelled:[...document.querySelectorAll('#tab-more .team-home-stack button')].filter(b=>!b.querySelector('.dashboard-icon')||!b.querySelector('strong')?.textContent.trim()).length,solid:getComputedStyle(document.querySelector('#nav-home svg')).stroke}));
 assert.equal(iconAudit.missing,0);assert.equal(iconAudit.unlabelled,0);assert.equal(iconAudit.solid,'none');
 console.log('PASS unified SVG icon references and accessible tool labels');
 await p.evaluate(()=>{const d=opsData();d.config.workflowsV3=true;safeStorageSet(opsScope(),d);opsRender();});
 await p.locator('#tab-more [data-shop-tool="workflows"]').first().click();
 await p.locator('#raviWorkflowDialog').waitFor({state:'visible'});
 assert.ok(await p.locator('[data-workflow-form="task"]').isVisible());
 assert.equal(await p.locator('[data-workflow-form="leave"]').isVisible(),false);
 await p.locator('#raviWorkflowDialog button').first().click();
 console.log('PASS shared task workflow dialog and owner form visibility');
 const taxCounter=await p.evaluate(()=>({exclusive:raviTaxMath(100,10,10,12,"exclusive",true),inclusive:raviTaxMath(112,0,0,12,"inclusive",true),counters:raviCounterTotals([{counter:"Tea",total:10},{counter:"Tea",total:20},{total:5}])}));
 assert.equal(taxCounter.exclusive.grand,112);assert.equal(taxCounter.inclusive.gst,12);assert.equal(taxCounter.inclusive.grand,112);assert.equal(taxCounter.counters[0].total,30);
 console.log('PASS tax modes and counter sales grouping');
 const releaseMath=await p.evaluate(()=>({tax:raviMixedTax([{price:100,qty:1,taxRate:5},{price:100,qty:1,taxRate:12}],0,20,5,"exclusive"),split:raviPartitionCart([{id:1,qty:3,price:20},{id:2,qty:1,price:50}],[1,0])}));
 assert.equal(releaseMath.tax.gst,15.3);assert.equal(releaseMath.split.first[0].qty,1);assert.equal(releaseMath.split.rest[0].qty,2);assert.equal(releaseMath.split.rest[1].qty,1);
 console.log('PASS mixed GST and separate unpaid invoice partition');
 const kotDraftTest=await p.evaluate(()=>{const savedCart=cart,held=heldBills(),oldId=activeHeldId,oldAttempt=opsOrderAttempt;try{cart=[{id:1,name:"Tea",cat:"Drinks",price:10,qty:1}];const attempt={id:"qa-kot",signature:"qa",durable:true};if(!raviKotDraft(attempt))return false;opsOrderAttempt=attempt;const row=heldBills().find(x=>x.id===activeHeldId);return row.opsMeta.orderAttempt.id==="qa-kot"&&raviPendingKot()&&raviResolveKotDraft("qa-kot")&&heldBills().find(x=>x.id===activeHeldId).opsMeta.orderId==="qa-kot";}finally{safeStorageSet(heldBillKey(),held);cart=savedCart;activeHeldId=oldId;opsOrderAttempt=oldAttempt;}});
 assert.equal(kotDraftTest,true);console.log('PASS durable pending kitchen draft and acknowledgement');

 const legacy=await p.evaluate(()=>({settings,bills,menu}));
 assert.equal(legacy.settings.name,'QA shop');assert.equal(legacy.bills.find(b=>b.uid==='legacy').total,10);
 assert.equal(legacy.bills.find(b=>b.uid==='legacy').billedBy,'Alice');assert.equal(legacy.settings.printerEnabled,false);
 console.log('PASS owner login, legacy shop/menu/bill migration');
 const peak=await p.evaluate(()=>peakBillingWindows([{time:'21:10',total:150},{time:'9:45 pm',total:100},{time:'23:50',total:45},{time:'12:00 AM',total:60},{time:'12:05 pm',total:20}]));
 assert.equal(peak[0].label,'9 PM – 10 PM');assert.equal(peak[0].sales,250);assert.equal(peak[0].count,2);assert.equal(peak[1].label,'12 AM – 1 AM');assert.ok(peak.some(w=>w.label==='11 PM – 12 AM'));assert.ok(peak.some(w=>w.label==='12 PM – 1 PM'));
 console.log('PASS peak billing windows, sales ranking and AM/PM rollover');

 await p.evaluate(()=>{switchTab('settings',document.getElementById('nav-settings'));showSettingsPanel('shop')});
 await p.locator('#setFssai').fill('12345678901234');
 await p.locator('#setReceiptFooter').fill('Thanks, QA!');
 await p.locator('#setHoldBills').check();await p.locator('#setKitchenOrder').check();
 assert.equal(await p.locator('#prevFooter').textContent(),'Thanks, QA!');
 await p.getByRole('button',{name:'Save shop details'}).click();
 await p.evaluate(()=>{switchTab('pos',document.getElementById('nav-pos'));addToCart(1);holdCurrentBill()});
 assert.equal(await p.evaluate(()=>cart.length),0);assert.equal(await p.evaluate(()=>heldBills().length),1);
 assert.equal(await p.evaluate(()=>bills.length),1);
 await p.locator('#heldBillButton').click();await p.getByRole('button',{name:'Resume',exact:true}).click();
 assert.equal(await p.evaluate(()=>cart.length),1);
 await p.locator('#kitchenOrderButton').click();await p.locator('#kitchenOrderNote').fill('No sugar');
 await p.getByRole('button',{name:'Preview KOT'}).click();assert.match(await p.locator('#rMeta').textContent(),/KITCHEN ORDER/);
 assert.equal(await p.locator('#rTotals').textContent(),'No sugar');
 assert.equal(await p.evaluate(()=>bills.length),1);
 await p.evaluate(()=>{closeModal();clearCart();safeStorageSet(heldBillKey(),[]);switchTab('settings',document.getElementById('nav-settings'));showSettingsPanel('shop')});
 await p.locator('#setHoldBills').uncheck();await p.locator('#setKitchenOrder').uncheck();await p.getByRole('button',{name:'Save shop details'}).click();
 await p.evaluate(()=>switchTab('home',document.getElementById('nav-home')));
 console.log('PASS shop profile preview, optional counter controls, held draft, KOT not counted as sale');

 assert.equal(await p.evaluate(()=>attendance.length),0);
 await p.locator('#headerStaffBtn').click();
 await p.locator('#staffNameInput').fill('owner');
 await p.locator('#shiftModalPunchIn').click();
 await p.waitForFunction(()=>attendance.length===1);
 assert.equal(await p.evaluate(()=>attendance.length),1);
 await p.locator('#headerStaffBtn').click();
 await p.locator('#activeShiftModalBox button').click();
 await p.waitForFunction(()=>attendance.length===1&&attendance[0].outTimestamp>0);
 await p.waitForFunction(()=>sessionStorage.getItem('tc_session_logged')===null);
 assert.equal(await p.evaluate(()=>attendance.length===1&&attendance[0].outTimestamp>0),true);
 await login(p,'owner','owner','X'.repeat(24),'Owner');
 assert.equal(req('staff.login',owner).role,'primary');
 console.log('PASS owner sign-in does not punch in; explicit Punch Out saves attendance and signs out');
 await p.evaluate(()=>switchTab('pos',document.getElementById('nav-pos')));
 await p.locator('.menu-item[data-id="1"]').click();
 assert.equal(await p.locator('#grandTotalDesk').textContent(),'₹10.00');
 const firstCartPlus=await p.locator('#cartListDesk button[aria-label="Add one Tea"]').elementHandle();
 await p.locator('[data-menu-add="1"]').click();
 assert.equal(await p.locator('#grandTotalDesk').textContent(),'₹20.00');
 assert.equal(await firstCartPlus.evaluate(el=>el.isConnected),true,'Quantity changes keep the cart controls mounted');
 await p.locator('[data-menu-decrement="1"]').click();
 assert.equal(await p.locator('#grandTotalDesk').textContent(),'₹10.00');
 await p.locator('#searchMenu').fill('tea drinks');
 await p.locator('#searchMenu').press('Enter');
 assert.equal(await p.locator('#grandTotalDesk').textContent(),'₹20.00');
 await p.locator('#clearMenuSearch').click();
 assert.equal(await p.locator('#searchMenu').inputValue(),'');
 await p.evaluate(()=>setReceiptPrinter(true));
 assert.ok((await p.locator('[data-primary-checkout]').allTextContents()).every(s=>s.trim()==='Print & Save'));
 await p.evaluate(()=>setReceiptPrinter(false));
 assert.ok((await p.locator('[data-primary-checkout]').allTextContents()).every(s=>s.trim()==='Save'));
 await p.evaluate(()=>selectBillPayment('UPI'));
 assert.equal(await p.locator('[data-pay-mode="UPI"]').getAttribute('aria-pressed'),'true');
 await p.locator('[data-primary-checkout]:visible').first().click();
 const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('tc_bills')));
 assert.equal(saved.find(b=>b.uid!=='legacy').total,20);assert.equal(saved.find(b=>b.uid!=='legacy').billedBy,'owner');assert.equal(saved.find(b=>b.uid==='legacy').total,10);
 assert.equal(await p.locator('[data-primary-checkout]:visible').first().isDisabled(),true);
 await p.locator('[data-category="Top sellers"]').click();
 assert.equal(await p.locator('[data-category="Top sellers"]').getAttribute('aria-pressed'),'true');
 assert.ok(await p.locator('[data-menu-card="1"]').isVisible());
 await p.locator('[data-category="All"]').click();
 await p.evaluate(()=>{
  window.qaStock=shopEntries;
  shopEntries=[...shopEntries,{kind:'stock',uid:'qa-stock',menuItemId:1,note:'Tea',amount:3,updatedAt:Date.now()+1,manufactured:'2026-01-01',expiry:'2080-01-01'}];
  switchTab('stock',document.getElementById('nav-stock'));
 });
 assert.match(await p.locator('#stockReorderRows').textContent(),/Tea · 3 remaining · Low at 5/);
 const [reorderFile]=await Promise.all([p.waitForEvent('download'),p.locator('#exportStockReorder').click()]);
 assert.match(reorderFile.suggestedFilename(),/^RAVI_Reorder_.*\.xlsx$/);
 await p.evaluate(()=>{shopEntries=window.qaStock;delete window.qaStock;});
 console.log('PASS fast counter controls, top sellers, and Owner reorder export');
 console.log('PASS live cart, printer button, checkout attribution and old bill retained');
 const printerAudit=await p.evaluate(async()=>{
   const original={bill:lastBill,kind:previewReceiptKind,channel:btCharacteristic,enabled:localStorage.getItem('tc_receipt_printer'),status:document.getElementById('btPrinterStatus').textContent};
   const before=localStorage.getItem('tc_bills');let writes=0,release;
   try{
     lastBill=bills.find(b=>b.uid==='legacy');previewReceiptKind='sale';
     localStorage.setItem('tc_receipt_printer','true');
     btCharacteristic={properties:{write:true},writeValueWithResponse:async()=>{writes++;if(writes===1)await new Promise(resolve=>release=resolve);}};
     const first=printBluetoothThermal();await Promise.resolve();await printBluetoothThermal();
     const single=writes===1;release();await first;
     btCharacteristic={properties:{writeWithoutResponse:true},writeValueWithoutResponse:async()=>{throw Error('mock disconnect');}};
     await printBluetoothThermal();
     return {single,recovered:!btPrintBusy&&btCharacteristic===null,unchanged:localStorage.getItem('tc_bills')===before,interrupted:document.getElementById('btPrinterStatus').textContent.includes('interrupted')};
   }finally{
     lastBill=original.bill;previewReceiptKind=original.kind;btCharacteristic=original.channel;
     if(original.enabled===null)localStorage.removeItem('tc_receipt_printer');else localStorage.setItem('tc_receipt_printer',original.enabled);
     document.getElementById('btPrinterStatus').textContent=original.status;
   }
 });
 assert.deepEqual(printerAudit,{single:true,recovered:true,unchanged:true,interrupted:true});
 console.log('PASS mocked Bluetooth write, double-tap guard, disconnect recovery and saved bill preservation');
 await p.evaluate(()=>switchTab('summary',document.getElementById('nav-summary')));
 await p.locator('.report-kpi').filter({hasText:"Today's Total Sales"}).click();
 assert.match(await p.locator('#reportDetailRows').textContent(),/Tea/);
 await p.locator('#reportDrilldown button').filter({hasText:'Back'}).click();
 await p.locator('.report-kpi').filter({hasText:'UPI / Online Sales'}).click();
 assert.match(await p.locator('#reportDetailRows').textContent(),/Tea/);
 await p.locator('#reportDrilldown button').filter({hasText:'Back'}).click();
 await p.locator('.report-kpi').filter({hasText:"Today's Expenses"}).click();
 await p.locator('#reportExpenseForm [name=amount]').fill('75');
 await p.locator('#reportExpenseForm [name=note]').fill('QA expense');
 await p.locator('#reportExpenseForm button').click();
 assert.match(await p.locator('#reportDetailRows').textContent(),/QA expense/);
 await p.locator('#reportDrilldown button').filter({hasText:'Back'}).click();
 assert.match(await p.locator('#kpiCashDrawer').textContent(),/^₹0(?:[.]00)?$/);
 assert.match(await p.locator('#kpiCashShortfall').textContent(),/75/);
 await p.locator('#cashEntryCard summary').click();
 await p.locator('#cashEntryCard [name=amount]').fill('100');
 await p.locator('#cashEntryCard [name=note]').fill('QA opening float');
 await p.locator('#cashEntryCard button').click();
 assert.match(await p.locator('#cashEntryList').textContent(),/QA opening float/);
 assert.match(await p.locator('#kpiCashDrawer').textContent(),/^₹25(?:[.]00)?$/);
 assert.match(await p.locator('#kpiCashSub').textContent(),/Added ₹100/);
 assert.equal(await p.locator('#kpiCashShortfall').isVisible(),false);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('tc_shop_entries')).some(e=>e.note==='QA opening float')),true);
 assert.equal(await p.locator('#paletteSelect,#btnThemeAuto').count(),0);
 console.log('PASS clickable reports, quick expense, shortfall, persistent cash float, no palette controls');
 await p.evaluate(()=>switchTab('home',document.getElementById('nav-home')));
 assert.equal(await p.locator('#homeSalesAmount').textContent(),'₹20');
 assert.equal(await p.locator('#homeDrawer').textContent(),'₹25');
 await p.evaluate(()=>{window.qaExport=[];window.Capacitor={getPlatform:()=> 'android',Plugins:{RaviExports:{exportFile:async data=>{window.qaExport.push(data);return {saved:true}}}}};void saveOrShareFile(new Uint8Array([1,2,3]),'QA.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')});
 await p.locator('#exportFileDialog [data-export-choice=open]').click();
 assert.equal(await p.evaluate(()=>window.qaExport[0].action),'open');
 await p.evaluate(()=>{delete window.Capacitor;});
 console.log('PASS home live metrics and Android export bridge UI payload (mock bridge)');
 await p.evaluate(()=>setAppTheme('dark'));
 assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),'dark');
 await p.evaluate(()=>setAppTheme('day'));
 assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),'day');
 assert.equal(await p.locator('button').filter({hasText:'Export Items (.xlsx)'}).count(),1);
 const cashier=await newPage({width:393,height:852},false);
 await cashier.clock.install();
 const probeGate=Promise.withResolvers();
 const timedOutLoginGate=Promise.withResolvers();
 const retryGate=Promise.withResolvers();
 let loginAttempts=0;
 const isStaffLogin=request=>request.url()===endpoint && request.method()==='POST'
  && request.postDataJSON()?.action==='staff.login';
 const loginRoute=endpoint+'**';
 await cashier.route(loginRoute,async route=>{
  const request=route.request();
  if(request.method()==='GET') await probeGate.promise;
  if(isStaffLogin(request)){
   loginAttempts++;
   if(loginAttempts===1){
    await timedOutLoginGate.promise;
    return route.abort();
   }
   await retryGate.promise;
  }
  return route.fallback();
 });
 const probeRequest=cashier.waitForRequest(endpoint+'?raviProtocol=1');
 await cashier.locator('#loginMode').selectOption('staff');
 await cashier.locator('#loginUserIdInput').fill('worker');
 await cashier.locator('#loginPassInput').fill('1234');
 await cashier.locator('#appLoginButton').click();
 await probeRequest;
 await cashier.clock.fastForward(9000);
 assert.equal(await cashier.locator('#loginSyncHint').textContent(),'Connecting to your shop…');
 const firstLoginRequest=cashier.waitForRequest(isStaffLogin);
 probeGate.resolve();
 await firstLoginRequest;
 await cashier.clock.fastForward(31000);
 await cashier.waitForFunction(()=>document.getElementById('loginSyncHint').textContent.includes('took too long'));
 assert.equal(loginAttempts,1,'A timed-out PIN submission must not be replayed');
 assert.equal(await cashier.locator('#loginPassInput').inputValue(),'1234');
 timedOutLoginGate.resolve();

 const retryRequest=cashier.waitForRequest(isStaffLogin);
 await cashier.locator('#appLoginButton').click();
 await retryRequest;
 await cashier.clock.fastForward(16000);
 assert.equal(await cashier.locator('#loginSyncHint').textContent(),'Connecting to your shop…');
 retryGate.resolve();
 await cashier.waitForFunction(()=>sessionStorage.getItem('tc_logged_role')==='Staff');
 await cashier.unroute(loginRoute);
 console.log('PASS slow connection check, staff PIN timeout without replay, and successful retry');
 await cashier.waitForFunction(()=>activeTabName==='pos'&&menu.some(item=>item.id===1));
 await cashier.locator('#nav-more').click();
 assert.equal(await cashier.locator('#tab-more [data-shop-tool="settings"]:visible').count(),0);
 assert.equal(await cashier.locator('#tab-more [data-shop-tool="drawer"]:visible').count(),0);
 await cashier.locator('#nav-home').click();
 await cashier.context().setOffline(true);
 await cashier.clock.setFixedTime(new Date('2026-12-16T18:31:00Z'));
 await cashier.evaluate(()=>{
  const now=Date.now(),shop=RaviCloud.staffShopLink(),today=getTodayDDMMYYYY();
  const saved=(billNo,total,cloud,day=today,timestamp=now)=>({uid:billNo,billNo,total,sub:total,date:day,time:'12:01 AM',timestamp,cloud,items:[]});
  const own={id:'worker',endpoint:shop,uploadedAt:-1};
  bills=[saved('CANCELLED-TODAY',40,own),saved('OWN-TODAY',60,own),
   saved('OWN-YESTERDAY',200,own,getTodayDDMMYYYY(new Date(now-120000)),now-120000),
   saved('OTHER-STAFF',500,{...own,id:'other'}),saved('OTHER-SHOP',600,{...own,endpoint:shop+'-other'}),saved('OWNER-TODAY',700,null)];
  receiveBillCancellations([{billId:'CANCELLED-TODAY',status:'cancelled',updatedAt:now}]);
  refreshVisibleSession();
 });
 assert.ok(await cashier.locator('#homeSalesHero').isVisible());
 assert.equal(await cashier.locator('#homeSalesAmount').textContent(),'₹60');
 assert.equal(await cashier.locator('#homeBillCount').textContent(),'1 bill');
 assert.equal(await cashier.locator('#homeMetrics').isVisible(),false);
 assert.equal(await cashier.locator('#homeSalesOverview').isVisible(),false);
 assert.match(await cashier.locator('#homeRecentList').textContent(),/OWN-TODAY/);
 assert.doesNotMatch(await cashier.locator('#homeRecentList').textContent(),/YESTERDAY|OTHER|OWNER/);
 await cashier.locator('#homeMyBills').click();
 assert.equal(await cashier.locator('#myBillList .staff-bill-row').count(),2);
 assert.match(await cashier.locator('#myBillList').textContent(),/OWN-TODAY/);
 assert.doesNotMatch(await cashier.locator('#myBillList').textContent(),/YESTERDAY|OTHER|OWNER/);
 await cashier.locator('#nav-pos').click();
 await cashier.locator('[data-menu-add="1"]').click();
 await cashier.locator('#liveBillBar [data-primary-checkout]').click();
 await cashier.locator('#nav-home').click();
 assert.equal(await cashier.locator('#homeSalesAmount').textContent(),'₹70');
 await cashier.locator('#homeMyBills').click();
 assert.equal(await cashier.locator('#myBillList .staff-bill-row').count(),3);
 await cashier.clock.setFixedTime(new Date('2026-12-17T18:31:00Z'));
 await cashier.evaluate(()=>refreshVisibleSession());
 assert.equal(await cashier.locator('#myBillList').textContent(),'No bills saved today.');
 assert.equal(await cashier.evaluate(()=>bills.length),7);
 await cashier.context().close();
 console.log('PASS Staff own sales and today-only My Bills, offline checkout, cancellations and midnight IST');

 const localCashier=await newPage({width:393,height:852},false);
 await localCashier.evaluate(()=>{
  authUsers.push({uid:'qa-local-staff',username:'localworker',role:'Staff',password:'qa-local-password'});
  const date=getTodayDDMMYYYY(),time=getNowTimeIST();
  bills=[{uid:'local-mine',billNo:'LOCAL-MINE',billedBy:'LocalWorker',date,time,total:25,items:[]},
   {uid:'local-other',billNo:'LOCAL-OTHER',billedBy:'another',date,time,total:70,items:[]}];
 });
 await login(localCashier,'staff','localworker','qa-local-password','Staff');
 await localCashier.waitForFunction(()=>activeTabName==='pos');
 await localCashier.locator('#nav-home').click();
 assert.equal(await localCashier.locator('#homeSalesAmount').textContent(),'₹25');
 await localCashier.locator('#homeMyBills').click();
 assert.equal(await localCashier.locator('#myBillList .staff-bill-row').count(),1);
 assert.match(await localCashier.locator('#myBillList').textContent(),/LOCAL-MINE/);
 await localCashier.locator('#headerStaffBtn').click();
 await localCashier.locator('#staffNameInput').fill('localworker');
 await localCashier.locator('#shiftModalPunchIn').click();
 await localCashier.locator('#headerStaffBtn').click();
 await localCashier.locator('#activeShiftModalBox button').click();
 await localCashier.waitForFunction(()=>sessionStorage.getItem('tc_session_logged')===null);
 assert.ok(await localCashier.evaluate(()=>JSON.parse(localStorage.getItem('tc_attendance')).some(row=>row.outTimestamp>0)));
 assert.ok(await localCashier.evaluate(()=>bills.some(bill=>bill.billNo==='LOCAL-MINE')));
 await localCashier.context().close();
 console.log('PASS Device Staff sees only their own sales and bills');

 await p.evaluate(()=>updateManagerPermissions('all',true));
 assert.equal(req('manager.promote',{...owner,target:'worker'}).ok,true);
 console.log('PASS post-login modes, reports export, owner manager control');
 const mobile=await newPage({width:400,height:850},false);
 await login(mobile,'staff','worker','1234','Manager');
 await mobile.waitForFunction(()=>!document.getElementById('nav-menu').hidden);
 await mobile.evaluate(()=>switchTab('summary',document.getElementById('nav-summary')));
 assert.equal(await mobile.evaluate(()=>activeTabName),'manager-report');
 assert.match(await mobile.locator('#managerReportRows').textContent(),/bills/);
 assert.equal(await mobile.evaluate(()=>attendance.filter(a=>RaviCloud.ownsRecord(a)).length),0);
 await mobile.locator('#headerStaffBtn').click();
 await mobile.locator('#shiftModalPunchIn').click();
 await mobile.waitForFunction(()=>attendance.filter(a=>RaviCloud.ownsRecord(a)).length===1);
 assert.equal(await mobile.evaluate(()=>attendance.filter(a=>RaviCloud.ownsRecord(a)).length),1);
 const otherDevice=await newPage({width:1100,height:700},false);
 await login(otherDevice,'staff','worker','1234','Manager');
 await otherDevice.waitForFunction(()=>RaviCloud.remoteShiftReady()&&RaviCloud.activeShift());
 await mobile.context().setOffline(true);
 await otherDevice.locator('#headerStaffBtn').click();
 await otherDevice.locator('#activeShiftModalBox button').click();
 await otherDevice.waitForFunction(()=>sessionStorage.getItem('tc_session_logged')===null);
 assert.equal(await mobile.evaluate(()=>sessionStorage.getItem('tc_session_logged')),'1');
 await mobile.context().setOffline(false);
 await mobile.waitForFunction(()=>sessionStorage.getItem('tc_session_logged')===null);
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('tc_session_logged')),'1');
 await login(mobile,'staff','worker','1234','Manager');
 await mobile.waitForFunction(()=>attendance.some(a=>RaviCloud.ownsRecord(a)&&a.outTimestamp>0));
 assert.equal(await mobile.evaluate(()=>attendance.filter(a=>RaviCloud.ownsRecord(a)).every(a=>a.outTimestamp>0)),true);
 console.log('PASS Punch Out signs out the initiating and reconnecting Manager devices, leaves Owner signed in, and permits a new login');
 assert.equal(await mobile.locator('#nav-shift-box').getAttribute('hidden'),null);
 await p.evaluate(()=>updateManagerPermissions('all',false));
 await mobile.evaluate(()=>RaviCloud.syncStaff());
 await mobile.waitForFunction(()=>document.getElementById('nav-menu').hidden&&document.getElementById('nav-shift-box').hidden);
 await mobile.evaluate(()=>switchTab('menu',document.getElementById('nav-menu')));
 assert.notEqual(await mobile.evaluate(()=>activeTabName),'menu');
 // Test dedicated co-owner action with a disposable, already-existing staff account.
 assert.equal(req('staff.create',{...owner,target:'partner',newPassword:'P'.repeat(24)}).ok,true);
 await p.evaluate(()=>{switchTab('settings',document.getElementById('nav-settings'));showSettingsPanel('users')});
 await p.waitForFunction(()=>Array.from(document.getElementById('coOwnerCandidate').options).some(o=>o.value==='partner'));
 await p.evaluate(()=>showTeamPanel('ownership'));
 await p.locator('#coOwnerCandidate').selectOption('partner');
 p.once('dialog',dialog=>dialog.accept());
 await p.locator('#addCoOwnerButton').click();
 await p.waitForFunction(()=>document.getElementById('teamOwners').textContent.includes('partner'));
 assert.equal(req('staff.login',{id:'partner',password:'P'.repeat(24)}).role,'co-owner');
 assert.equal(req('staff.login',owner).role,'primary');
 assert.equal(req('backup.read',owner).ok,true);
 console.log('PASS dedicated Ownership Transfer control preserves original owner');
 await p.evaluate(()=>showTeamPanel('users'));
 const target='deleteqa';
 assert.equal(req('staff.create',{...owner,target,newPassword:'D'.repeat(24)}).ok,true);
 assert.equal(req('staff.revoke',{...owner,target}).ok,true);
 await p.locator('#listCloudStaff').click();
 await p.waitForFunction(()=>document.querySelector('#deactivatedUsers [data-login-id="deleteqa"]'));
 await p.locator('#deactivatedUsers').evaluate(e=>{e.parentElement.open=true;e.querySelector('[data-login-id="deleteqa"] details').open=true;});
 const beforeDeletion=JSON.stringify(ctx.snapshot.bills);
 await p.locator('#deactivatedUsers [data-login-id="deleteqa"] button').filter({hasText:'Delete ID'}).click();
 await p.locator('#deleteTeamDialog button[value="cancel"]').click();
 assert.equal(req('staff.list',owner).ids.includes(target),true);
 await p.locator('#deactivatedUsers [data-login-id="deleteqa"] button').filter({hasText:'Delete ID'}).click();
 await p.locator('#deleteTeamDialog button[value="delete"]').click();
 await p.waitForFunction(()=>!document.querySelector('#deactivatedUsers [data-login-id="deleteqa"]'));
 assert.equal(req('staff.list',owner).ids.includes(target),false);
 assert.equal(JSON.stringify(ctx.snapshot.bills),beforeDeletion);
 console.log('PASS deactivate list, cancel/confirm permanent deletion, bills preserved');

 // Check the real computed notification palette in both themes and mobile/desktop.
 fs.mkdirSync('prototype-ui-qa',{recursive:true});
 const contrast=(fg,bg)=>{
  const luminance=color=>{
   const rgb=color.match(/[\d.]+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);
   return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
  };
  const a=luminance(fg),b=luminance(bg);
  return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
 };
 for(const width of [360,800,1280]){
  await p.setViewportSize({width,height:850});
  await p.evaluate(()=>switchTab('home',document.getElementById('nav-home')));
  for(const mode of ['day','dark']){
   await p.evaluate(mode=>setAppTheme(mode),mode);
   await p.locator(".r-logo-badge").evaluate(e=>e.decode());
   const logo=await p.locator('.r-logo-badge').evaluate(e=>({background:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color}));
   assert.equal(logo.color,'rgb(255, 255, 255)');
   assert.ok(contrast(logo.color,logo.background)>=4.5);
   const brand=await p.evaluate(()=>{const s=getComputedStyle(document.documentElement),header=getComputedStyle(document.querySelector('body > header'));return {action:s.getPropertyValue('--ravi-action').trim(),ink:s.getPropertyValue('--ravi-action-text').trim(),hero:header.backgroundColor,accent:s.getPropertyValue('--brand-accent').trim()};});
   assert.equal(brand.action,'#ba1035');assert.equal(brand.ink,'#ffffff');assert.equal(brand.hero,mode==='day'?'rgb(186, 16, 53)':'rgb(135, 14, 44)');assert.equal(brand.accent,mode==='day'?'#ad0d31':'#ffabc0');
   for(const [message,tone] of [['Bill TC-QA (₹20) Saved!','success'],['Sync pending. Changes are saved on this device.','warning'],['Invalid PIN. Try again.','danger'],['Team update received.','info']]){
    await p.evaluate(message=>showToast(message),message);
    const v=await p.locator('#toast').evaluate(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return {tone:e.dataset.tone,color:c.color,bg:c.backgroundColor,left:r.left,right:r.right,top:r.top,header:document.querySelector('body > header').getBoundingClientRect().bottom}});
    assert.equal(v.tone,tone);
    assert.ok(contrast(v.color,v.bg)>=4.5,'Toast contrast '+JSON.stringify(v));
    assert.ok(v.left>=0&&v.right<=width&&v.top>=v.header,'Toast viewport '+JSON.stringify(v));
    if(width===360||width===1280){await p.waitForTimeout(200);await p.screenshot({path:'prototype-ui-qa/notice-'+width+'-'+mode+'-'+tone+'.png'});}
   }
   for(const [state,tone] of [['synced','success'],['syncing','info'],['queued','info'],['offline','warning'],['pending','warning'],['setup','neutral']]){
    const v=await p.evaluate(state=>{setSyncBadge(state);const e=document.getElementById('syncStatusBadge'),c=getComputedStyle(e);return {tone:e.dataset.tone,color:c.color,bg:c.backgroundColor}},state);
    assert.equal(v.tone,tone);assert.ok(contrast(v.color,v.bg)>=4.5);
   }
   await p.evaluate(()=>{setSyncBadge('synced');renderStaffActivity();document.getElementById('toast').classList.remove('show')});
   const all=await p.evaluate(()=>Array.from(document.querySelectorAll('#headerStaffBtn,#activityAlert,#syncStatusBadge')).filter(e=>!e.hidden).map(e=>({id:e.id,color:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor})));
   assert.ok(all.every(v=>contrast(v.color,v.bg)>=4.5));
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
   console.log('PASS NOTIFICATION_PALETTE',width,mode,'all semantic states and header contrast');
  }
 }
 for(const [width,height] of [[800,600],[1024,600],[1200,800]]){
  await p.setViewportSize({width,height});
  const layout=await p.evaluate(()=>{
   const brand=document.querySelector('header .brand-box'),actions=document.querySelector('header .header-actions');
   const alerts=['stockAlert','activityAlert'].map(id=>document.getElementById(id));
   const previous=alerts.map(e=>({hidden:e.hidden,text:e.textContent}));
   alerts.forEach((e,i)=>{e.hidden=false;e.textContent=i?'Staff punched in +2':'2 expiry alerts';});
   const a=actions.getBoundingClientRect(),b=brand.getBoundingClientRect(),h=document.querySelector('header').getBoundingClientRect();
   const ok=a.left>=b.right-1&&[...actions.querySelectorAll('button')].filter(e=>e.getBoundingClientRect().width).every(e=>{const r=e.getBoundingClientRect();return r.left>=a.left-1&&r.right<=innerWidth&&r.top>=h.top&&r.bottom<=h.bottom+1});
   alerts.forEach((e,i)=>{e.hidden=previous[i].hidden;e.textContent=previous[i].text;});
   return ok;
  });
  assert.equal(layout,true,'tablet header overflow at '+width);
 }
 console.log('PASS crowded tablet header fits all pills');
 fs.mkdirSync('prototype-ui-qa',{recursive:true});
 // Reproduce the iPhone Reports screenshot with a notch and fractional expenses.
 await p.setViewportSize({width:393,height:852});
 await p.evaluate(()=>{
  const root=document.documentElement;
  root.style.setProperty('--ravi-safe-top','59px');
  root.style.setProperty('--ravi-safe-bottom','34px');
  const savedExpenses=expenses;
  expenses=[2400.2,83.2,0.1].map(amount=>({amount,date:getTodayDDMMYYYY(),cat:'Miscellaneous',note:'QA fractional expense'}));
  switchTab('summary',document.getElementById('nav-summary'));
  expenses=savedExpenses;
  for(const [id,label] of [['activityAlert','Notifications (8)'],['stockAlert','4 expiry alerts']]){
   const button=document.getElementById(id);
   button.textContent=label;
   button.hidden=false;
  }
 });
 assert.match(await p.locator('meta[name="viewport"]').getAttribute('content'),/viewport-fit=cover/);
 assert.equal(await p.locator('#kpiExp').textContent(),'₹2,483.50');
 assert.match(await p.locator('#kpiCashSub').textContent(),/Cash out ₹2,483\.50/);
 assert.ok(await p.evaluate(()=>{
  const box=selector=>document.querySelector(selector).getBoundingClientRect();
  const headerSafe=box('.brand-box').top>=59&&box('#sessionSwitch').top>=59;
  const statusFits=box('#activityAlert').top>=box('#sessionSwitch').bottom&&box('#syncStatusBadge').right<=innerWidth;
  const cardsFit=[...document.querySelectorAll('.report-kpi')].every(card=>card.scrollWidth<=card.clientWidth);
  return headerSafe&&statusFits&&cardsFit&&box('#nav-summary').bottom<=innerHeight-34;
 }),'iPhone status bar, amounts, and gesture area must stay clear');
 await p.screenshot({path:'prototype-ui-qa/393-iphone-reports.png'});
 await p.evaluate(()=>{
  document.documentElement.style.removeProperty('--ravi-safe-top');
  document.documentElement.style.removeProperty('--ravi-safe-bottom');
  renderSummary();
  renderStaffActivity();
  renderShopEntries();
 });
 console.log('PASS iPhone-safe header and navigation, report numbers fit with paise');
 // Compare real rendered app geometry with the supplied prototype's layout requirements.
 const screens=[['home'],['pos'],['settings','users'],['settings','security'],['staff'],['summary'],['shift-box'],['menu'],['more']];
 for(const [width,height] of [[360,780],[400,850],[800,1024],[1280,850],[1366,768]]){
  await p.setViewportSize({width,height});
  for(const mode of ['day','dark']){
   await p.evaluate(mode=>setAppTheme(mode),mode);
   for(const [tab,panel] of screens){
    await p.evaluate(({tab,panel})=>{switchTab(tab,document.getElementById('nav-'+tab));if(panel)showSettingsPanel(panel);window.scrollTo(0,0);},{tab,panel});
    await p.waitForTimeout(100);
    const result=await p.evaluate(({tab,panel})=>{
     const visible=e=>!!(e&&e.getBoundingClientRect().width&&e.getBoundingClientRect().height&&getComputedStyle(e).visibility!=='hidden');
     const box=e=>{if(!visible(e))return null;let r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),bottom:Math.round(r.bottom)}};
     const active=document.querySelector('.section.active'), nav=document.getElementById('mainNav');
     const headings=[...active.querySelectorAll('h2,h3')].filter(visible).map(e=>e.textContent.trim());
     const primary=[...active.querySelectorAll('[data-primary-checkout]')].filter(visible);
     return {theme:document.documentElement.dataset.theme,active:active.id,viewport:innerWidth,bodyWidth:document.documentElement.scrollWidth,nav:box(nav),navPosition:getComputedStyle(nav).position,navLabels:[...nav.querySelectorAll('button')].filter(visible).map(e=>e.textContent.trim()),homeGrid:tab==='home'?getComputedStyle(document.querySelector('.team-home-grid')).gridTemplateColumns:undefined,heading:headings.slice(0,12),primary:primary.map(box),liveBar:tab==='pos'?box(document.getElementById('liveBillBar')):undefined,detailPanel:tab==='pos'?box(document.querySelector('.desktop-bill-card')):undefined,permissions:panel==='users'?[...active.querySelectorAll('.team-toggle input')].filter(visible).map(e=>e.id):undefined};
    },{tab,panel});
    assert.equal(result.theme,mode);
    assert.equal(result.bodyWidth,width,'Horizontal overflow: '+tab+' '+mode+' '+width);
    if(tab==='summary'){const report=await p.evaluate(()=>({cards:document.querySelectorAll('.ravi-report-grid .report-kpi svg').length,filters:document.querySelectorAll('#filterFromDate,#filterToDate,#salesStaffFilter').length,chart:document.querySelectorAll('#salesAnalytics .ravi-analytics-block').length,logo:document.querySelector('header .r-logo-badge').getAttribute('src')}));assert.equal(report.cards,4);assert.equal(report.filters,3);assert.ok(report.chart>=5);assert.equal(report.logo,'./icons/icon.svg');}
    assert.equal(result.nav.bottom,height,'Bottom navigation must stay in viewport');
    assert.equal(result.navLabels.length,5,'Owner primary navigation count');
    if(tab==='pos'&&width>840){assert.equal(result.primary.length,1);assert.ok(width>=1200 ? result.primary[0].x>=result.nav.x+result.nav.w&&result.primary[0].bottom<=height : result.primary[0].bottom<=result.nav.y,'Save button overlaps nav: '+JSON.stringify(result));}
    if(tab==='pos'&&width<=840){assert.ok(result.liveBar.bottom<=result.nav.y,'Mobile bill bar overlaps nav');}
    if(panel==='users'){assert.equal(result.permissions.length,0);assert.ok(result.heading.includes('Manage existing users'));}
    if(tab==='home' && mode==='day'){const banner=await p.locator('#tab-home .team-home-welcome').evaluate(e=>getComputedStyle(e).backgroundImage);assert.ok(banner.includes('rgb(186, 16, 53)'),banner);}
    console.log('UI_AUDIT',width,mode,tab,panel||'',JSON.stringify(result));
    if(['home','pos','settings','more','summary'].includes(tab)) await p.screenshot({path:'prototype-ui-qa/'+width+'-'+mode+'-'+tab+(panel?'-'+panel:'')+'.png',fullPage:false});
   }
  }
 }
 // Laptop regression: test usable web-content dimensions (after Windows chrome/taskbar).
 const compactCases=[[1024,540],[1280,600],[1366,630],[1366,768],[1536,860]];
 for(const [width,height] of compactCases){
  await p.setViewportSize({width,height});
  for(const mode of ['day','dark']){
   await p.evaluate(mode=>{
    setAppTheme(mode);switchTab('pos',document.getElementById('nav-pos'));
    cart=[];renderCart();
    menu=Array.from({length:74},(_,i)=>({id:i+1000,name:i===0?'Classic Cheese Maggie':i===1?'French Fries':'Menu item '+i,cat:'Snacks',price:i===0?59:40}));
    activeCat='All';renderCategories();renderMenu();
    selectBillPayment('Split');syncSplitCash('100');
    addToCart(1000);addToCart(1000);addToCart(1001);
    document.getElementById('packChargeDesk').value='5';document.getElementById('discountDesk').value='5';syncExtras('desk');
    document.getElementById('applyGstDesk').checked=true;syncGst('desk');
   },mode);
   await p.waitForTimeout(100);
   const view=await p.evaluate(()=>{
    const box=e=>{let r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height}};
    const q=s=>document.querySelector(s), card=q('.desktop-bill-card'), content=q('.desktop-bill-content'), list=q('#cartListDesk'), nav=q('#mainNav');
    return {pageHeight:document.documentElement.scrollHeight,height:innerHeight,card:box(card),nav:box(nav),contentOverflow:content.scrollHeight-content.clientHeight,controls:['#orderTypeDesk','#payModeDesk','#splitCashDesk','#custNameDesk','#packChargeDesk','#discountDesk','#applyGstDesk','#subTotalDesk','#gstTotalDesk','#grandTotalDesk','.desktop-checkout-actions [data-primary-checkout]'].map(s=>({id:s,...box(q(s))})),list:box(list),listClient:list.clientHeight,listScroll:list.scrollHeight,rows:[...list.children].map(box),grand:q('#grandTotalDesk').textContent};
   });
   assert.ok(view.pageHeight<=height+2,'Page scroll: '+JSON.stringify(view));
   assert.ok(view.contentOverflow<=1,'Nested bill panel scroll: '+JSON.stringify(view));
   const checkoutBottom=width>=1200?height:view.nav.top;
   assert.ok(view.controls.every(x=>x.height>0&&x.top>=view.card.top-1&&x.bottom<=checkoutBottom+1),'Control outside screen: '+JSON.stringify(view));
   assert.ok(view.listScroll<=view.listClient+1,'Two-item bill must not scroll: '+JSON.stringify(view));
   assert.equal(view.grand,'₹166.00');
   await p.screenshot({path:'prototype-ui-qa/compact-bill-'+width+'x'+height+'-'+mode+'.png'});
   await p.evaluate(()=>{for(let i=1002;i<1030;i++)addToCart(i);});
   const long=await p.evaluate(()=>{const list=document.getElementById('cartListDesk'), content=document.querySelector('.desktop-bill-content'), nav=document.getElementById('mainNav').getBoundingClientRect(),last=list.lastElementChild.getBoundingClientRect();return {scroll:list.scrollHeight,client:list.clientHeight,top:list.scrollTop,last:last.bottom,listBottom:list.getBoundingClientRect().bottom,contentOverflow:content.scrollHeight-content.clientHeight,save:document.querySelector('.desktop-checkout-actions [data-primary-checkout]').getBoundingClientRect().bottom,total:document.getElementById('grandTotalDesk').getBoundingClientRect().bottom,nav:nav.top}});
   assert.ok(long.scroll>long.client&&long.top>0&&long.last<=long.listBottom+1&&long.contentOverflow<=1&&long.save<=checkoutBottom&&long.total<=checkoutBottom,'Long bill: '+JSON.stringify(long));
   console.log('PASS COMPACT_BILL',width,height,mode,JSON.stringify({short:view.listClient,long:long.client,grand:view.grand}));
  }
 }
 for(const [width,height] of [[360,640],[400,780],[800,1024]]){
  await p.setViewportSize({width,height});
  await p.evaluate(()=>{switchTab('pos',document.getElementById('nav-pos'));cart=[];renderCart();menu=[{id:1000,name:'Classic Cheese Maggie',cat:'Snacks',price:59},{id:1001,name:'French Fries',cat:'Snacks',price:40}];addToCart(1000);addToCart(1001);openBillDrawer();});
  await p.locator('#payModeMob').selectOption('Split');
  await p.locator('#splitCashDrawer').fill('40');
  assert.equal(await p.locator('#splitCashDesk').inputValue(),'40');
  assert.equal(await p.locator('#splitCashMob').inputValue(),'40');
  const v=await p.evaluate(()=>{const d=document.querySelector('.bill-drawer'),r=d.getBoundingClientRect(), save=d.querySelector('[data-primary-checkout]').getBoundingClientRect(),total=document.getElementById('grandTotalMob').getBoundingClientRect();return {drawer:d.scrollHeight-d.clientHeight,top:r.top,bottom:r.bottom,save:save.bottom,total:total.bottom,viewport:innerHeight}});
  assert.ok(v.drawer<=1&&v.top>=0&&v.save<=v.viewport&&v.total<=v.viewport,'Mobile drawer: '+JSON.stringify(v));
  await p.screenshot({path:'prototype-ui-qa/compact-mobile-'+width+'x'+height+'.png'});
  await p.evaluate(()=>closeBillDrawer());
  console.log('PASS COMPACT_MOBILE',width,height);
 }
 await p.evaluate(()=>{cart=[];renderCart();selectBillPayment('UPI');syncSplitCash('');});
 await p.setViewportSize({width:1280,height:850});
 await p.evaluate(()=>{switchTab('settings',document.getElementById('nav-settings'));showSettingsPanel('users');void confirmDeactivation('QA worker')});
 await p.locator('#deactivateTeamDialog').waitFor({state:'visible'});
 assert.match(await p.locator('#deactivateTeamDialog p').textContent(),/Past bills and records remain untouched/);
 await p.screenshot({path:'prototype-ui-qa/deactivate-modal.png'});
 await p.locator('#deactivateTeamDialog button[value="cancel"]').click();
 console.log('UI_AUDIT PASS deactivate confirmation cancellation');

 await p.evaluate(async()=>{await opsCall("ops.read");switchTab("settings",document.getElementById("nav-settings"));showSettingsPanel("advanced")});
 assert.equal(await p.locator("#opsFeatureToggles input").count(),9);
 await p.evaluate(async()=>{await opsSaveConfig(c=>{c.flags.variants=true;c.flags.targets=true;c.flags.tables=true;c.flags.kitchen=true;c.flags.customers=true;c.target=5000;c.tables=["Table 1","Table 2"];c.products["1000"]={variants:[{name:"Large",price:80}],addOns:[{name:"Extra cheese",price:15}],recipe:[],components:[]};});});
 assert.ok(await p.locator("#opsFeatureToggles input").first().isChecked());
 await p.screenshot({path:"prototype-ui-qa/optional-features.png"});
 await p.evaluate(()=>{switchTab('menu',document.getElementById('nav-menu'));openEditModal(1000)});
 await p.locator('#editItemCode').fill('t1');
 await p.screenshot({path:'prototype-ui-qa/shortcut-edit.png'});
 await p.evaluate(()=>saveEditedItem());
 assert.equal(await p.locator('#shortcutError').textContent(),'');
 assert.equal(await p.evaluate(()=>raviMenuShortcode({id:1000})),'T1');
 await p.evaluate(async()=>{await opsCall("ops.read");openEditModal(1000)});
 assert.equal(await p.locator('#editItemCode').inputValue(),'T1');
 await p.evaluate(()=>{closeEditModal();switchTab("pos",document.getElementById("nav-pos"));selectCategory("★ Favorites");});
 await p.locator('#searchMenu').fill('t1');
 await p.waitForFunction(()=>document.querySelectorAll('[data-menu-card]').length===1&&document.querySelector('[data-menu-card]').dataset.menuCard==='1000',null,{timeout:4000});
 await p.evaluate(()=>{clearMenuSearch();selectCategory('All')});
 console.log('PASS inline shortcut saved and reloaded, exact lookup outside category');
 await p.evaluate(()=>{switchTab("pos",document.getElementById("nav-pos"));clearCart();addToCart(1000);});
 await p.locator("#opsProductDialog").waitFor({state:"visible"});
 await p.locator("#opsProductDialog select").selectOption("0");await p.locator("#opsAddOnChoices input").check();
 await p.locator("#opsProductDialog button[type=submit],#opsProductDialog .btn-primary").click();
 assert.equal(await p.evaluate(()=>cart[0].price),95);assert.match(await p.evaluate(()=>cart[0].name),/Large.*Extra cheese/);
 await p.locator("#opsUndo").click();assert.equal(await p.evaluate(()=>cart.length),0);
 await p.evaluate(()=>{
  window.qaKitchen=opsData();
  const now=Date.now();
  safeStorageSet(opsScope(),{...window.qaKitchen,orders:[
   {id:'qa-o1',status:'preparing',tableName:'Table 1',at:now-11*60000,items:[{name:'Tea',qty:2}]},
   {id:'qa-o2',status:'ready',tableName:'Table 2',at:now-3*60000,items:[{name:'Toast',qty:1}]}
  ]});
  document.getElementById('raviKitchenDialog').showModal();raviKitchenRender();
 });
 await p.locator('[data-kitchen-filter="preparing"]').click();
 assert.match(await p.locator('.kitchen-ticket[data-waiting="true"]').textContent(),/Table 1.*11 min.*Waiting/s);
 await p.locator('[data-kitchen-filter="ready"]').click();
 assert.equal(await p.locator('.kitchen-ticket').count(),1);
 assert.match(await p.locator('.kitchen-ticket').textContent(),/Table 2/);
 await p.evaluate(()=>{document.getElementById('raviKitchenDialog').close();kitchenFilter='active';safeStorageSet(opsScope(),window.qaKitchen);delete window.qaKitchen;});
 await p.locator("#opsDetails").click();await p.locator("#opsDetailsDialog input[name=customerRef]").fill("QA member");await p.locator("#opsDetailsDialog select").selectOption("Table 1");await p.locator("#opsDetailsDialog .btn-primary").click();
 assert.match(await p.locator("#opsCurrentOrder").textContent(),/Table 1.*QA member/);
 const saleCount=ctx.snapshot.bills.length;
 const orderCount=(ctx.snapshot.opsOrders||[]).length;
 await p.evaluate(()=>addToCart(1001));
 await p.locator('#opsSendKitchen').evaluate(button=>{button.click();button.click();void opsOpenOrder();});
 await p.waitForFunction(()=>Boolean(opsOrderId));
 assert.equal(ctx.snapshot.opsOrders.length,orderCount+1);
 assert.equal(ctx.snapshot.bills.length,saleCount);
 assert.match(await p.locator('#opsSendKitchen').textContent(),/Sent to kitchen/);
 await p.locator('#nav-home').click();
 assert.match(await p.locator('#homeRecentList').textContent(),/Table 1.*Open/);
 await p.locator('#homeRecentAll').click();
 await p.locator('#opsOrdersDialog').waitFor({state:'visible'});
 await p.locator('#opsOrdersDialog form button').click();
 await p.locator('#nav-pos').click();
 await mobile.evaluate(()=>RaviCloud.syncStaff());
 await mobile.locator('#nav-home').click();
 await mobile.locator('#tab-home [data-shop-tool="kitchen"]').click();
 const ticket=mobile.locator('.kitchen-ticket').filter({hasText:'Table 1'});
 await ticket.getByRole('button',{name:'Mark preparing'}).click();
 await ticket.getByRole('button',{name:'Mark ready'}).click();
 await ticket.getByRole('button',{name:'Mark served'}).click();
 await ticket.getByText('SERVED', {exact:false}).waitFor();
 await mobile.locator('#raviKitchenDialog form button').click();
 await p.evaluate(()=>opsCall('ops.read'));
 assert.match(await p.locator('#opsCurrentOrder').textContent(),/Served/);
 console.log('PASS double-tap-safe Kitchen send, second-device preparation and serving, and no bill recorded by sending');
 await p.evaluate(()=>{switchTab("summary",document.getElementById("nav-summary"));});
 assert.ok(await p.locator("#opsTargetPanel").isVisible());assert.ok(await p.locator("#opsCustomerPanel").isVisible());
 await p.screenshot({path:"prototype-ui-qa/advanced-reports.png"});
 console.log("PASS optional features owner settings, variants/add-ons, undo, table and customer details, target and customer report");
 // Bill-management UI regression: use the mock server, never a live shop.
 await p.evaluate(()=>openCancellationDialog("legacy"));
 await p.locator('#billCancellationDialog').waitFor({state:'visible'});
 assert.match(await p.locator('#cancelBillStatus').innerText(),/Paid/);
 assert.equal(await p.locator('#cancelOwnerCredential').isVisible(),false);
 assert.equal(await p.locator('#cancelRefundBtn').isVisible(),false);
 await p.locator('#cancelApproveBtn').click();
 assert.ok(await p.locator('#cancelOwnerCredential').isVisible());
 assert.ok(await p.locator('#cancelReasonLabel').isVisible());
 await p.locator('#cancelBackBtn').click();
 assert.equal(await p.locator('#cancelOwnerCredential').isVisible(),false);
 await p.locator('#cancelApproveBtn').click();
 await p.locator('#billCancellationForm textarea').fill('QA cancelled order');
 await p.locator('#billCancellationForm input').fill('X'.repeat(24));
 await p.locator('#cancelConfirmBtn').click();
 await p.waitForFunction(()=>document.getElementById('cancelRefundBtn').hidden===false&&document.getElementById('billCancellationForm').hidden);
 assert.match(await p.locator('#cancelBillStatus').innerText(),/Cancelled.*Pending/s);
 assert.equal(await p.locator('#cancelApproveBtn').isVisible(),false);
 await p.locator('#cancelRefundBtn').click();
 assert.equal(await p.locator('#cancelReasonLabel').isVisible(),false);
 assert.match(await p.locator('#cancelConfirmHelp').innerText(),/does not send a UPI/);
 await p.locator('#billCancellationForm input').fill('X'.repeat(24));
 await p.locator('#cancelConfirmBtn').click();
 await p.waitForFunction(()=>document.getElementById('cancelRefundBtn').hidden&&document.getElementById('billCancellationForm').hidden);
 assert.match(await p.locator('#cancelBillStatus').innerText(),/Customer refund.*Recorded/s);
 assert.ok(await p.locator('#cancelRestockBtn').isVisible());
 await p.locator('#cancelRestockBtn').click();
 assert.equal(await p.locator('#cancelReasonLabel').isVisible(),false);
 await p.locator('#billCancellationForm input').fill('X'.repeat(24));
 await p.locator('#cancelConfirmBtn').click();
 await p.waitForFunction(()=>document.getElementById('cancelRestockBtn').hidden&&document.getElementById('billCancellationForm').hidden);
 assert.equal(await p.locator('#cancelOwnerCredential').isVisible(),false);
 assert.equal(await p.evaluate(()=>document.activeElement.id),'cancelCloseBtn');
 assert.ok(ctx.snapshot.bills.some(b=>b.uid==='legacy'));
 await p.screenshot({path:'prototype-ui-qa/bill-cancellation-complete.png'});
 await p.locator('#cancelCloseBtn').click();
 console.log('PASS bill management: separate cancellation/refund/stock, no unnecessary credential or repeat actions, original bill retained');

 // Large menus load in batches, and search still indexes items past the first batch.
 await p.context().setOffline(true);
 await p.setViewportSize({width:393,height:852});
 await p.evaluate(()=>{
  switchTab('pos',document.getElementById('nav-pos'));
  clearCart();
  menu=Array.from({length:175},(_,i)=>({id:4000+i,name:'Counter item '+String(i).padStart(3,'0'),cat:'Snacks',price:25}));
  document.getElementById('searchMenu').value='';
  renderCategories();selectCategory('All');
 });
 const cards=p.locator('[data-menu-card]');
 assert.equal(await cards.count(),48);
 const keptFirstCard=await p.locator('[data-menu-more]').evaluate(button=>{
  const firstCard=document.querySelector('[data-menu-card]');
  button.click();
  return firstCard.isConnected;
 });
 assert.equal(await cards.count(),96);
 assert.equal(keptFirstCard,true);
 await p.locator('#searchMenu').fill('counter item 174');
 await p.locator('#searchMenu').press('Enter');
 assert.equal(await cards.count(),1);
 assert.equal(await p.evaluate(()=>cart[0].id),4174);
 await p.locator('#clearMenuSearch').click();
 assert.equal(await cards.count(),48);
 await p.setViewportSize({width:852,height:393});
 await p.evaluate(()=>window.scrollTo(0,0));
 await p.waitForFunction(()=>{
  const button=document.querySelector('.desktop-checkout-actions [data-primary-checkout]');
  return button.getBoundingClientRect().bottom <= document.getElementById('mainNav').getBoundingClientRect().top;
 });
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),852);
 console.log('PASS large menu batching, whole-menu keyboard search, and visible landscape checkout');
 await p.evaluate(()=>logoutApp());
 assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),loginTheme);
 assert.equal(await p.locator('#appLoginButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(186, 16, 53)');
 assert.ok(calls>4);
 console.log('PASS mobile Staff PIN -> Manager, permission change sync, direct navigation guard, original login theme');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
