/* Google Apps Script transport and owner controls. */
const RaviCloud = (() => {
  "use strict";
  const protocol = "ravi-cloud-v2";
  const byId = id => document.getElementById(id);
  const staffId = /^[a-z0-9][a-z0-9._-]{2,31}$/;
  const ownerKeyFormat = /^[a-f0-9]{64}$/;
  let ownerConnection;
  let staffExpiry;
  let staffConnection;
  let syncingStaff = false;
  let localMenu;
  let sessionDevice=crypto.randomUUID();
  const installations=new Map();
  function installationId(endpoint) {
    if (installations.has(endpoint)) return installations.get(endpoint);
    const key="tc_station:"+endpoint;
    let value=safeStorageGet(key,"");
    if (!/^[a-f0-9-]{36}$/.test(value)) {
      value=crypto.randomUUID();
      safeStorageSet(key,value);
    }
    installations.set(endpoint,value);
    return value;
  }
  const supportedStations=new Set();

  const server = [
    "const RAVI_PROTOCOL = \"ravi-cloud-v2\";",
    "",
    "function raviReply(data) {",
    "  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);",
    "}",
    "",
    "function doGet(e) {",
    "  return raviReply({ protocol: RAVI_PROTOCOL, devicePin: true, ownerStaffPin: true, accountPasswordReset: true, shopOperations: true, staffActivity: true, memberLimit: RAVI_MEMBER_LIMIT, teamAccess: true, staffDelete: true, advancedTeam:true, storageV2:true, receiptProfileV2:true, cancellationV1:true, operationsV1:true, staffDailyBackupV1:true, shiftReviewV1:true, stationV6:true });",
    "}",
    "",
    "function raviEqual(left, right) {",
    "  if (typeof left !== \"string\" || typeof right !== \"string\" || left.length !== right.length) return false;",
    "  let diff = 0;",
    "  for (let i = 0; i < right.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);",
    "  return diff === 0;",
    "}",
    "",
    "function raviStaffDigest(secret, id, password) {",
    "  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + \":\" + password, secret));",
    "}",
    "",
    "function raviAppearancePreset(preset) {",
    "  if (![\"day\",\"dark\",\"auto\"].includes(preset?.mode) || !Number.isSafeInteger(preset.updatedAt) || preset.updatedAt <= 0) return undefined;",
    "  return { mode:preset.mode === \"auto\" ? (preset.manual === \"dark\" ? \"dark\" : \"day\") : preset.mode, updatedAt:preset.updatedAt };",
    "}",
    "function raviBillKey(b){return String(b.uid||b.billNo||\"\");}",
    "function raviCancellation(current,b){return (current.billCancellations||[]).find(c=>c.billId===raviBillKey(b));}",
    "function raviSaleBills(current){const cancelled=new Set((current.billCancellations||[]).filter(c=>c.status===\"cancelled\").map(c=>c.billId));return (current.bills||[]).filter(b=>!cancelled.has(raviBillKey(b)));}",
    "function raviBillOwner(b,id){return String(b.uid||\"\").startsWith(\"s:\"+id+\":\");}",
    "function raviOwnCancellations(current,id){const own=new Set((current.bills||[]).filter(b=>raviBillOwner(b,id)).map(raviBillKey));return (current.billCancellations||[]).filter(c=>own.has(c.billId));}",
    "function raviCancellationAuth(req,props,pepper){",
    "  const key=\"cancel-auth:\"+req.id,now=Date.now(),state=JSON.parse(props.getProperty(key)||\"{}\");",
    "  if(state.until>now&&state.failures>=5)return false;",
    "  const credential=String(req.approvalCredential||\"\").trim(), managed=JSON.parse(props.getProperty(\"owner-pin:\"+req.id)||\"null\"),account=props.getProperty(\"staff:\"+req.id);",
    "  const passwordOK=/^[A-Za-z0-9_-]{24}$/.test(credential)&&raviEqual(account,raviStaffDigest(pepper,req.id,credential));",
    "  let pinOK=false;",
    "  if(/^\\d{4}$/.test(credential)&&account&&!props.getProperty(\"revoked:\"+req.id)){",
    "    if(managed)pinOK=managed.approved===true&&raviEqual(managed.account,account)&&raviEqual(managed.digest,raviStaffDigest(pepper,\"owner-pin:\"+req.id,credential));",
    "    // An existing legacy device PIN may be re-entered only when the authenticated",
    "    // session supplies its own valid enrolled device token and no newer PIN exists.",
    "    else if(/^[a-f0-9]{64}$/.test(req.deviceToken||\"\")){",
    "      const deviceKey=raviPinDeviceKey(pepper,req.id,req.deviceToken),device=JSON.parse(props.getProperty(deviceKey)||\"null\");",
    "      pinOK=!!device&&device.expires>now&&raviEqual(device.account,account)&&raviEqual(device.pinHash,raviStaffDigest(pepper,deviceKey,credential));",
    "    }",
    "  }",
    "  const ok=!props.getProperty(\"revoked:\"+req.id)&&(passwordOK||pinOK);",
    "  if(!ok){props.setProperty(key,JSON.stringify({until:state.until>now?state.until:now+15*60000,failures:(state.until>now?state.failures:0)+1}));return false;}",
    "  props.deleteProperty(key);return true;",
    "}",
    "function raviBillCancellation(req,props,pepper,role){",
    "  const owner=[\"primary\",\"co-owner\"].includes(role),current=readBackup(),billId=String(req.billId||\"\");",
    "  const bill=(current.bills||[]).find(b=>raviBillKey(b)===billId);",
    "  if(!bill||!billId||(!owner&&!raviBillOwner(bill,req.id)))return {ok:false,reason:\"bill-missing\"};",
    "  const rows=current.billCancellations||[],old=rows.find(c=>c.billId===billId),now=Date.now(),kind=req.action,reason=String(req.reason||\"\").trim().slice(0,240);",
    "  let next;",
    "  if(kind===\"bill.cancel.request\"){",
    "    if(owner||![\"staff\",\"manager\"].includes(role)||!reason)return {ok:false};",
    "    if(old&&old.status!==\"rejected\")return {ok:true,cancellation:old};",
    "    next={billId,billNo:String(bill.billNo),status:\"pending\",reason,requestedBy:req.id,requestedAt:now,updatedAt:now};",
    "  }else{",
    "    if(!owner||!req.id||!raviCancellationAuth(req,props,pepper))return {ok:false,reason:\"approval-invalid\"};",
    "    if(kind===\"bill.cancel.reject\"){",
    "      if(old?.status!==\"pending\")return {ok:false,reason:\"cancel-state\"};",
    "      next={...old,status:\"rejected\",decidedBy:req.id,decidedAt:now,updatedAt:now};",
    "    }else if(kind===\"bill.cancel.approve\"){",
    "      if(old?.status===\"cancelled\")return {ok:true,cancellation:old};",
    "      if(!reason&&!old?.reason)return {ok:false};",
    "      next={billId,billNo:String(bill.billNo),reason:reason||old.reason,requestedAt:old?.requestedAt||now,requestedBy:old?.requestedBy||req.id,",
    "        status:\"cancelled\",decidedBy:req.id,decidedAt:now,updatedAt:now,refundStatus:(bill.mode===\"Khata\"?Object.values(raviOpsCreditPaid(current,billId)).reduce((n,v)=>n+v,0)<=0:Number(bill.total)<=0)?\"not required\":\"pending\",restockAt:0};",
    "    }else if(kind===\"bill.cancel.refund\"){",
    "      if(old?.status===\"cancelled\"&&old.refundStatus===\"refunded\")return {ok:true,cancellation:old,alreadyRecorded:true};",
    "      if(old?.status!==\"cancelled\"||old.refundStatus!==\"pending\")return {ok:false,reason:\"cancel-state\"};",
    "      const creditPaid=raviOpsCreditPaid(current,billId),cash=bill.mode===\"Cash\"?Number(bill.total):bill.mode===\"Split\"?Math.max(0,Math.min(Number(bill.total),Number(bill.cashPaid)||0)):bill.mode===\"Khata\"?creditPaid.cash:0;",
    "      if(cash>0){current.shopEntries=[...(current.shopEntries||[]),{uid:Utilities.getUuid(),kind:\"cash\",movement:\"withdrawal\",amount:cash,date:raviMessageDay(),by:req.id,actorName:req.id,updatedAt:now,note:\"Refund for \"+String(bill.billNo),refundBillId:billId}];}",
    "      next={...old,refundStatus:\"refunded\",refundAt:now,refundBy:req.id,cashRefund:cash,onlineRefund:bill.mode===\"Khata\"?creditPaid.online:Math.max(0,Number(bill.total)-cash),updatedAt:now};",
    "    }else if(kind===\"bill.cancel.restock\"){",
    "      if(old?.status===\"cancelled\"&&old.restockAt)return {ok:true,cancellation:old,alreadyRecorded:true};",
    "      if(old?.status!==\"cancelled\")return {ok:false,reason:\"cancel-state\"};",
    "      next={...old,restockAt:now,restockBy:req.id,updatedAt:now};",
    "    }else return {ok:false};",
    "  }",
    "  current.billCancellations=[...rows.filter(c=>c.billId!==billId),next];",
    "  current.majorActions=[...(current.majorActions||[]),{uid:Utilities.getUuid(),at:now,actorName:req.id,device:String(req.deviceLabel||\"Device\").slice(0,32),action:kind+\" \"+bill.billNo}];",
    "  const saved=writeBackup(current,true);",
    "  return {ok:true,cancellation:next,reportPending:saved?.reportPending===true};",
    "}",
    "",
    "// Advanced optional tools. Authoritative settings and append-only entries, never overwrite legacy data.",
    "const RAVI_OPS_FLAGS=[\"variants\",\"combos\",\"recipe\",\"targets\",\"payroll\",\"customers\",\"tables\",\"kitchen\",\"discountGuard\"];",
    "function raviOpsNumber(v,max=100000000){const n=Number(v);if(!Number.isFinite(n)||n<0||n>max)throw Error(\"Invalid number\");return n;}",
    "function raviOpsText(v,max=80){return String(v??\"\").trim().slice(0,max).replace(/[<>&\"'\\x60]/g,\"\");}",
    "function raviOpsId(v){const id=String(v||\"\");if(!/^[a-zA-Z0-9_.:-]{1,80}$/.test(id)||[\"__proto__\",\"prototype\",\"constructor\"].includes(id))throw Error(\"Invalid ID\");return id;}",
    "function raviTaxProfile(raw){",
    "  const src=raw||{},rates={};",
    "  for(const kind of [\"Dine-In\",\"Takeaway\",\"Delivery\",\"Swiggy\",\"Zomato\"]){",
    "    const v=src.rates?.[kind];rates[kind]=v===undefined?5:Math.round(raviOpsNumber(v,100)*100)/100;",
    "  }",
    "  return {mode:src.mode===\"inclusive\"?\"inclusive\":\"exclusive\",rates};",
    "}",
    "function raviTaxMath(sub,packing,discount,rate,mode,enabled){",
    "  const base=Math.max(0,Number(sub)+Number(packing)-Number(discount)),r=enabled?Number(rate):0;",
    "  const tax=Math.round((mode===\"inclusive\"?base*r/(100+r):base*r/100)*100)/100;",
    "  return {gst:tax,grand:Math.max(0,Math.round(base+(mode===\"inclusive\"?0:tax))),rate:r,mode};",
    "}",
    "function raviMixedTax(items,packing,discount,defaultRate,mode){",
    "  const groups=new Map();let sub=0;",
    "  for(const item of items){const base=Math.round(Number(item.price)*Number(item.qty)*100),rate=Number(item.taxRate??defaultRate);sub+=base;groups.set(rate,(groups.get(rate)||0)+base);}",
    "  const pack=Math.round(Number(packing)*100);if(pack)groups.set(defaultRate,(groups.get(defaultRate)||0)+pack);",
    "  const total=sub+pack,net=Math.max(0,total-Math.round(Number(discount)*100));let allocated=0;",
    "  const sorted=[...groups].sort((a,b)=>a[0]-b[0]);",
    "  const breakdown=sorted.map(([rate,base],i)=>{const part=i===sorted.length-1?net-allocated:Math.min(net-allocated,Math.round(total?net*base/total:0));allocated+=part;const tax=Math.round(mode===\"inclusive\"?part*rate/(100+rate):part*rate/100);return {rate,base:part/100,tax:tax/100};});",
    "  const gst=Math.round(breakdown.reduce((n,x)=>n+x.tax,0)*100)/100;",
    "  return {gst,grand:Math.max(0,Math.round(net/100+(mode===\"inclusive\"?0:gst))),breakdown};",
    "}",
    "function raviBillTaxSnapshot(row){",
    "  if(row.taxRate===undefined)return {};",
    "  const rate=raviOpsNumber(row.taxRate,100),mode=row.taxMode;",
    "  if(![\"inclusive\",\"exclusive\"].includes(mode))throw Error(\"Invalid tax mode\");",
    "  if(row.taxScheme===\"item\"){",
    "    if(!Array.isArray(row.items)||!row.items.length||row.items.length>200)throw Error(\"Invalid tax items\");",
    "    const items=row.items.map(i=>({price:raviOpsNumber(i.price),qty:raviOpsNumber(i.qty,100000),taxRate:raviOpsNumber(i.taxRate,100)}));",
    "    const sub=items.reduce((n,i)=>n+Math.round(i.price*i.qty*100),0)/100;",
    "    if(Math.abs(sub-row.sub)>0.005)throw Error(\"Invalid item subtotal\");",
    "    const t=raviMixedTax(items,row.packing,row.discount,rate,mode);",
    "    if(Math.abs(t.gst-row.gst)>0.005||t.grand!==row.total)throw Error(\"Invalid item tax total\");",
    "    return {taxRate:rate,taxMode:mode,taxScheme:\"item\",taxBreakdown:t.breakdown};",
    "  }",
    "  const t=raviTaxMath(row.sub,row.packing,row.discount,rate,mode,true);",
    "  if(Math.abs(t.gst-row.gst)>0.005||t.grand!==row.total)throw Error(\"Invalid tax total\");",
    "  return {taxRate:rate,taxMode:mode};",
    "}",
    "function raviOpsConfig(raw){",
    "  raw=raw||{};const flags=Object.fromEntries(RAVI_OPS_FLAGS.map(k=>[k,raw.flags?.[k]===true]));",
    "  const ingredients={},products={};",
    "  for(const [id,v] of Object.entries(raw.ingredients||{}).slice(0,500)){raviOpsId(id);const name=raviOpsText(v.name);if(!name)throw Error(\"Ingredient name required\");ingredients[id]={name,unit:[\"g\",\"ml\",\"pcs\"].includes(v.unit)?v.unit:\"pcs\",low:raviOpsNumber(v.low||0),cost:raviOpsNumber(v.cost||0)};}",
    "  const parts=(v,limit)=>{if(!Array.isArray(v))return [];return v.slice(0,limit).map(p=>({id:raviOpsId(p.id),qty:raviOpsNumber(p.qty,1000000)})).filter(p=>p.qty>0);};",
    "  const options=v=>Array.isArray(v)?v.slice(0,24).map(x=>({name:raviOpsText(x.name,40),price:raviOpsNumber(x.price)})).filter(x=>x.name):[];",
    "  const usedShortcodes=new Set();",
    "  for(const [id,v] of Object.entries(raw.products||{}).slice(0,800)){raviOpsId(id);const shortcode=String(v.shortcode||'').trim().toUpperCase();if(shortcode&&(!/^[A-Z0-9][A-Z0-9_-]{0,15}$/.test(shortcode)||usedShortcodes.has(shortcode)))throw Error('Invalid or duplicate shortcode');if(shortcode)usedShortcodes.add(shortcode);products[id]={...(shortcode?{shortcode}:{}),...(v.taxRate!==undefined&&v.taxRate!==null&&v.taxRate!==\"\"?{taxRate:Math.round(raviOpsNumber(v.taxRate,100)*100)/100}:{}),variants:options(v.variants),addOns:options(v.addOns),components:parts(v.components,30).filter(p=>p.id!==id),recipe:parts(v.recipe,30).filter(p=>ingredients[p.id]),...(v.cost!==undefined&&v.cost!==null&&v.cost!==\"\"?{cost:raviOpsNumber(v.cost)}:{})};}",
    "  const tables=[...new Set((Array.isArray(raw.tables)?raw.tables:[]).map(t=>raviOpsText(t,40)).filter(Boolean))].slice(0,100);",
    "  const platformRates=Object.fromEntries([\"Swiggy\",\"Zomato\"].map(p=>[p,raviOpsNumber(raw.platformRates?.[p]||0,100)]));",
    "  const taxProfile=raviTaxProfile(raw.taxProfile);const terminals=[...new Set((Array.isArray(raw.terminals)?raw.terminals:[]).map(v=>raviOpsText(v,40)).filter(Boolean))].slice(0,30);",
    "  return {flags,ingredients,products,tables,platformRates,taxProfile,terminals,target:raviOpsNumber(raw.target||0),discountLimit:raviOpsNumber(raw.discountLimit||0),pointsRate:raviOpsNumber(raw.pointsRate||100),revision:Number(raw.revision)||0};",
    "}",
    "function raviOpsItem(item){",
    "  const out={};if(item.taxRate!==undefined)out.taxRate=raviOpsNumber(item.taxRate,100);if(Number.isSafeInteger(item.opsRevision)&&item.opsRevision>=0)out.opsRevision=item.opsRevision;if(Number.isFinite(item.unitCost)&&item.unitCost>=0&&item.unitCost<=100000000)out.unitCost=item.unitCost;",
    "  for(const k of [\"components\",\"recipe\"])if(Array.isArray(item[k]))out[k]=item[k].slice(0,30).map(p=>({id:raviOpsId(p.id),qty:raviOpsNumber(p.qty,1000000)})).filter(p=>p.qty>0);",
    "  return out;",
    "}",
    "function raviOpsBillExtra(row){return {...raviBillTaxSnapshot(row),...(row.counter?{counter:raviOpsText(row.counter,40)}:{}),...(Number.isSafeInteger(row.opsRevision)?{opsRevision:row.opsRevision}:{}),...(row.discountApproval?{discountApproval:raviOpsId(row.discountApproval)}:{}),...(row.customerRef?{customerRef:raviOpsText(row.customerRef,48)}:{}),...(row.tableName?{tableName:raviOpsText(row.tableName,40)}:{}),...(row.orderId?{orderId:raviOpsId(row.orderId)}:{}),...(Number.isFinite(row.loyaltyPoints)&&row.loyaltyPoints>=0?{loyaltyPoints:Math.min(100000000,Math.floor(row.loyaltyPoints))}:{})};}",
    "// Append-only operational requests. No salary, stock, or cash movement is generated by status changes.",
    "function raviWorkflowRows(current,role,staffId){",
    "  const all=current.opsEntries||[],byId=new Map(),owner=[\"primary\",\"co-owner\"].includes(role);",
    "  for(const e of all){",
    "    if(e.kind===\"workflowCreate\")byId.set(e.id,{...e,latestId:e.id});",
    "    else if(e.kind===\"workflowStatus\"&&byId.has(e.targetId)){",
    "      const old=byId.get(e.targetId);",
    "      if(old.latestId===e.previousId)byId.set(e.targetId,{...old,status:e.status,latestId:e.id,updatedAt:e.at,updatedBy:e.actor,statusNote:e.note});",
    "    }",
    "  }",
    "  return [...byId.values()].filter(e=>owner||(![\"purchaseOrder\",\"campaign\",\"consent\"].includes(e.type)&&e.staff===staffId)).reverse();",
    "}",
    "function raviWorkflowDay(v){",
    "  const s=String(v||\"\");",
    "  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(s))return \"\";",
    "  const d=new Date(s+\"T00:00:00Z\");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:\"\";",
    "}",
    "function raviWorkflowAction(req,props,role,cur){",
    "  const owner=[\"primary\",\"co-owner\"].includes(role),actor=String(req.id||\"\"),input=req.entry||{},id=raviOpsId(input.id),entries=cur.opsEntries||[];",
    "  if(!actor||(!owner&&![\"staff\",\"manager\"].includes(role)))return {ok:false,reason:\"workflow-access\"};",
    "  const replay=entries.find(e=>e.id===id);",
    "  if(replay)return replay.actor===actor&&[\"workflowCreate\",\"workflowStatus\"].includes(replay.kind)?{ok:true,...raviOpsPublic(cur,role,actor)}:{ok:false,reason:\"workflow-conflict\"};",
    "  const row={id,actor,at:Date.now(),date:raviMessageDay(),note:raviOpsText(input.note,200)};",
    "  if(input.operation===\"create\"){",
    "    row.kind=\"workflowCreate\";row.type=String(input.type||\"\");row.title=raviOpsText(input.title,120);",
    "    if(row.type===\"task\"){",
    "      if(!owner)return {ok:false,reason:\"workflow-access\"};",
    "      row.staff=raviOpsText(input.staff,32);row.due=raviWorkflowDay(input.due);row.status=\"assigned\";",
    "      if(!row.title||!row.due||!props.getProperty(\"staff:\"+row.staff)||props.getProperty(\"revoked:\"+row.staff)||![\"staff\",\"manager\"].includes(raviRole(props,row.staff)))return {ok:false,reason:\"workflow-details\"};",
    "    }else if(row.type===\"leave\"){",
    "      if(owner)return {ok:false,reason:\"workflow-access\"};",
    "      row.staff=actor;row.from=raviWorkflowDay(input.from);row.to=raviWorkflowDay(input.to);row.status=\"requested\";",
    "      if(!row.from||!row.to||row.from>row.to||!row.note)return {ok:false,reason:\"workflow-details\"};",
    "      if(raviWorkflowRows(cur,role,actor).some(e=>e.type===\"leave\"&&[\"requested\",\"approved\"].includes(e.status)&&row.from<=e.to&&row.to>=e.from))return {ok:false,reason:\"workflow-overlap\"};",
    "    }else if(row.type===\"consent\"){",
    "      if(!owner)return {ok:false,reason:\"workflow-access\"};row.title=raviOpsText(input.title,48);row.status=\"opted-in\";if(!row.title||!row.note)return {ok:false,reason:\"workflow-details\"};",
    "      if(raviWorkflowRows(cur,role,actor).some(e=>e.type===\"consent\"&&e.title.toLowerCase()===row.title.toLowerCase()))return {ok:false,reason:\"workflow-conflict\"};",
    "    }else if(row.type===\"campaign\"){",
    "      if(!owner)return {ok:false,reason:\"workflow-access\"};row.due=raviWorkflowDay(input.due);row.status=\"scheduled\";if(!row.title||!row.due||!row.note)return {ok:false,reason:\"workflow-details\"};",
    "    }else if(row.type===\"purchaseOrder\"){",
    "      if(!owner)return {ok:false,reason:\"workflow-access\"};",
    "      row.supplier=raviOpsText(input.supplier,80);row.qty=raviOpsNumber(input.qty,1000000);row.unit=raviOpsText(input.unit,24);row.amount=Math.round(raviOpsNumber(input.amount)*100)/100;row.status=\"draft\";",
    "      if(!row.title||!row.supplier||!row.qty||!row.unit)return {ok:false,reason:\"workflow-details\"};",
    "    }else return {ok:false,reason:\"workflow-details\"};",
    "  }else if(input.operation===\"status\"){",
    "    const target=raviWorkflowRows(cur,role,actor).find(e=>e.id===String(input.targetId||\"\")),status=String(input.status||\"\");",
    "    if(!target)return {ok:false,reason:\"workflow-access\"};",
    "    if(target.latestId!==String(input.previousId||\"\"))return {ok:false,reason:\"workflow-conflict\"};",
    "    const allowed=target.type===\"task\"?(owner?{assigned:[\"cancelled\"],completed:[\"reviewed\",\"assigned\",\"cancelled\"]}:{assigned:[\"completed\"]}):target.type===\"leave\"?(owner?{requested:[\"approved\",\"denied\"],approved:[\"cancelled\"]}:{requested:[\"cancelled\"]}):target.type===\"consent\"?(owner?{\"opted-in\":[\"withdrawn\"],withdrawn:[\"opted-in\"]}:{}):target.type===\"campaign\"?(owner?{scheduled:[\"completed\",\"cancelled\"]}:{}):owner?{draft:[\"ordered\",\"cancelled\"],ordered:[\"received\",\"cancelled\"]}:{};",
    "    if(!(allowed[target.status]||[]).includes(status))return {ok:false,reason:\"workflow-transition\"};",
    "    if(target.type===\"consent\"&&!row.note)return {ok:false,reason:\"workflow-details\"};",
    "    row.kind=\"workflowStatus\";row.targetId=target.id;row.previousId=target.latestId;row.status=status;",
    "  }else return {ok:false,reason:\"workflow-details\"};",
    "  cur.opsEntries=[...entries,row];",
    "  cur.majorActions=[...(cur.majorActions||[]),{uid:Utilities.getUuid(),actorName:actor,at:row.at,device:String(req.deviceLabel||\"Device\").slice(0,32),action:\"Workflow \"+(row.type||row.status)}];",
    "  writeBackup(cur,true);return {ok:true,...raviOpsPublic(cur,role,actor)};",
    "}",
    "function raviOpsPublic(current,role,staffId){",
    "  const c=raviOpsConfig(current.opsConfig),owner=[\"primary\",\"co-owner\"].includes(role);c.platformLedger=true;c.menuShortcodes=true;c.supplierPayables=owner;c.platformOverhead=owner;c.workflowsV3=true;c.taxV3=true;c.terminalsV3=true;c.itemTaxV3=true;c.counterKitchenV3=true;c.consentV3=true;c.kotOutboxV3=true;",
    "  const workflows=raviWorkflowRows(current,role,staffId);",
    "  if(owner)return {workflows,config:c,entries:(current.opsEntries||[]).filter(e=>role===\"primary\"||![\"payroll\",\"schedule\",\"attendanceCorrection\"].includes(e.kind)),orders:current.opsOrders||[]};",
    "  delete c.platformRates;",
    "  const products=Object.fromEntries(Object.entries(c.products).map(([id,p])=>[id,{...p}]));for(const p of Object.values(products))delete p.cost;",
    "  // Cost snapshots are calculated on the server from owner data; staff cannot inspect purchase prices or customer balances.",
    "  return {workflows,schedules:(current.opsEntries||[]).filter(e=>e.kind===\"schedule\"&&e.staff===staffId).map(({day,start,end,note})=>({day,start,end,note})),config:{...c,products,ingredients:Object.fromEntries(Object.entries(c.ingredients).map(([id,v])=>[id,{name:v.name,unit:v.unit,low:v.low}]))},orders:(current.opsOrders||[]).filter(o=>![\"closed\",\"cancelled\"].includes(o.status)).map(({items,...o})=>({...o,items:(items||[]).map(({unitCost,...i})=>i)}))};",
    "}",
    "function raviOpsCostedItems(rows,current){",
    "  const config=raviOpsConfig(current.opsConfig),history=current.opsConfigHistory||[];",
    "  return rows.map(i=>{const result={...i};delete result.unitCost;delete result.components;delete result.recipe;",
    "    if(!Number.isSafeInteger(i.opsRevision))return result;",
    "    const cfg=i.opsRevision===config.revision?config:history.find(c=>c.revision===i.opsRevision);",
    "    if(!cfg){result.opsSnapshotMissing=true;return result;}",
    "    const p=cfg.products[String(i.id)]||{},components=cfg.flags.combos?p.components||[]:[];",
    "    let recipe=cfg.flags.recipe?p.recipe||[]:[];",
    "    if(cfg.flags.recipe&&components.length&&!recipe.length){const m=new Map();for(const part of components)for(const r of cfg.products[part.id]?.recipe||[])m.set(r.id,(m.get(r.id)||0)+part.qty*r.qty);recipe=[...m].map(([id,qty])=>({id,qty}));}",
    "    if(components.length)result.components=components;if(recipe.length)result.recipe=recipe;",
    "    if(cfg.flags.recipe&&p.cost!==undefined)result.unitCost=p.cost;",
    "    else if(cfg.flags.recipe&&recipe.length&&recipe.every(r=>cfg.ingredients[r.id]?.cost>0))result.unitCost=recipe.reduce((n,r)=>n+r.qty*cfg.ingredients[r.id].cost,0);",
    "    return result;});",
    "}",
    "function raviOpsKeepRevision(cur,cfg){if(cfg.revision>0)cur.opsConfigHistory=[...(cur.opsConfigHistory||[]).filter(c=>c.revision!==cfg.revision),cfg].slice(-50);}",
    "function raviOpsCloseBilledOrders(current){",
    "  if(!current.opsOrders?.length)return;",
    "  const billed=new Set((current.bills||[]).filter(b=>b.orderId).map(b=>b.orderId));",
    "  current.opsOrders=current.opsOrders.map(o=>billed.has(o.id)&&![\"closed\",\"cancelled\"].includes(o.status)?{...o,status:\"closed\",updatedAt:Date.now(),updatedBy:\"Bill saved\"}:o);",
    "}",
    "function raviOpsIngredientBalances(current){",
    "  const cfg=raviOpsConfig(current.opsConfig),map=Object.fromEntries(Object.keys(cfg.ingredients).map(id=>[id,0]));",
    "  for(const e of current.opsEntries||[])if(e.kind===\"purchase\"||e.kind===\"waste\")map[e.ingredient]=(map[e.ingredient]||0)+e.qty*(e.kind===\"waste\"?-1:1);",
    "  const returned=new Set((current.billCancellations||[]).filter(c=>c.restockAt).map(c=>c.billId));",
    "  for(const b of current.bills||[])if(!returned.has(raviBillKey(b)))for(const i of b.items||[])for(const r of i.recipe||[])map[r.id]=(map[r.id]||0)-r.qty*i.qty;",
    "  return map;",
    "}",
    "function raviOpsCreditPaid(current,billId){",
    "  const paid={cash:0,online:0};for(const e of current.opsEntries||[])if(e.kind===\"payment\")for(const a of e.allocations||[])if(a.billId===billId)paid[e.payment===\"Cash\"?\"cash\":\"online\"]+=Number(a.amount||0);return paid;",
    "}",
    "function raviOpsOutstanding(current,ref){",
    "  const credit=raviSaleBills(current).filter(b=>b.mode===\"Khata\"&&b.customerRef===ref).reduce((n,b)=>n+Number(b.total||0),0);",
    "  const active=new Set(raviSaleBills(current).map(raviBillKey));const paid=(current.opsEntries||[]).filter(e=>e.kind===\"payment\"&&e.customerRef===ref).reduce((n,e)=>n+(Array.isArray(e.allocations)?e.allocations.filter(a=>active.has(a.billId)).reduce((v,a)=>v+a.amount,0):e.amount),0);return Math.max(0,Math.round((credit-paid)*100)/100);",
    "}",
    "function raviSupplierKey(value) {",
    "  return raviOpsText(value).normalize(\"NFKC\").replace(/\\s+/g, \" \").toLowerCase();",
    "}",
    "",
    "function raviSupplierPaid(entries, purchaseId) {",
    "  const paise = entries.reduce((total, row) => total + (row.kind === \"supplierPayment\" && row.purchaseId === purchaseId",
    "    ? Math.round(Number(row.amount || 0) * 100) : 0), 0);",
    "  return paise / 100;",
    "}",
    "",
    "function raviOpsAction(req,props,role){",
    "  const owner=[\"primary\",\"co-owner\"].includes(role),primary=role===\"primary\",cur=readBackup(),cfg=raviOpsConfig(cur.opsConfig),now=Date.now(),actor=req.id||\"owner\";",
    "  if(req.action===\"ops.read\")return {ok:true,...raviOpsPublic(cur,role,req.id)};",
    "  if(req.action===\"ops.workflow\")return raviWorkflowAction(req,props,role,cur);",
    "  if(req.action===\"ops.orderAbandon\"){",
    "    const id=raviOpsId(req.orderId),orders=cur.opsOrders||[],old=orders.find(o=>o.id===id);",
    "    if(old&&old.actor!==actor&&!owner)return {ok:false,reason:\"order-owner\"};",
    "    if(old?.status===\"closed\"||(cur.bills||[]).some(b=>b.orderId===id))return {ok:false,reason:\"order-already-billed\"};",
    "    if(old?.status!==\"cancelled\"){cur.opsOrders=[...orders.filter(o=>o.id!==id),{...(old||{id,actor,items:[],tableName:\"\",at:now}),status:\"cancelled\",updatedAt:now,updatedBy:actor}];writeBackup(cur,true);}",
    "    return {ok:true,orderAck:{id,status:\"cancelled\"},...raviOpsPublic(cur,role,req.id)};",
    "  }",
    "  if(req.action===\"ops.approveDiscount\"){",
    "    if(owner||!cfg.flags.discountGuard||![\"staff\",\"manager\"].includes(role))return {ok:false};",
    "    const approver=String(req.approver||\"\").trim().toLowerCase(),approverRole=raviRole(props,approver);",
    "    if(![\"primary\",\"co-owner\"].includes(approverRole)||!raviCancellationAuth({id:approver,approvalCredential:req.approvalCredential},props,props.getProperty(\"RAVI_STAFF_PEPPER\")))return {ok:false,reason:\"approval-invalid\"};",
    "    const billUid=raviOpsId(req.billUid),discount=raviOpsNumber(req.discount),total=raviOpsNumber(req.total),sub=raviOpsNumber(req.sub);",
    "    if(!billUid.startsWith(\"s:\"+actor+\":\")||discount<=cfg.discountLimit)return {ok:false};",
    "    const token=Utilities.getUuid(),row={token,billUid,actor,approver,discount,total,sub,at:now,expires:now+15*60000};",
    "    cur.opsDiscountApprovals=[...(cur.opsDiscountApprovals||[]).filter(a=>a.expires>now-30*86400000),row];cur.majorActions=[...(cur.majorActions||[]),{uid:Utilities.getUuid(),actorName:approver,at:now,device:String(req.deviceLabel||\"Device\").slice(0,32),action:\"Approved discount \"+discount+\" for \"+actor}];writeBackup(cur,false);return {ok:true,token,expires:row.expires};",
    "  }",
    "  if(req.action===\"ops.config\"){",
    "    if(!owner||Number(req.config?.revision)!==cfg.revision)return {ok:false,reason:\"ops-conflict\"};",
    "    const c=raviOpsConfig(req.config);raviOpsKeepRevision(cur,cfg);c.revision=cfg.revision+1;cur.opsConfig=c;",
    "  }else if(req.action===\"ops.order\"){",
    "    if(!cfg.flags.tables&&!cfg.flags.kitchen)return {ok:false,reason:\"ops-disabled\"};",
    "    const id=raviOpsId(req.orderId),orders=cur.opsOrders||[],old=orders.find(o=>o.id===id),status=String(req.status),tableName=raviOpsText(req.tableName,40);",
    "    if(![\"open\",\"preparing\",\"ready\",\"served\",\"closed\",\"cancelled\"].includes(status))return {ok:false};",
    "    if(old&&status===\"open\"){if(!owner&&old.actor!==actor)return {ok:false,reason:\"order-owner\"};return {ok:true,orderAck:{id,status:old.status},...raviOpsPublic(cur,role,req.id)};}",
    "    if(old&&[\"closed\",\"cancelled\"].includes(old.status))return {ok:true,...raviOpsPublic(cur,role,req.id)};",
    "    if(!old){",
    "      if(status!==\"open\"||!Array.isArray(req.items)||!req.items.length||req.items.length>200)return {ok:false};",
    "      if(tableName&&(!cfg.flags.tables||!cfg.tables.includes(tableName)||orders.some(o=>o.tableName===tableName&&![\"closed\",\"cancelled\"].includes(o.status))))return {ok:false,reason:\"table-busy\"};",
    "    }else if(!owner&&old.actor!==actor&&[\"closed\",\"cancelled\"].includes(status))return {ok:false};",
    "    if(status===\"closed\"&&!(cur.bills||[]).some(b=>b.orderId===id))return {ok:false,reason:\"bill-missing\"};",
    "    const counter=raviOpsText(req.counter,40);if(!old&&counter&&!cfg.terminals.includes(counter))return {ok:false,reason:\"counter-invalid\"};",
    "    const next=old?{...old,status,updatedAt:now,updatedBy:actor}:{id,tableName,actor,status,counter,at:now,updatedAt:now,items:req.items.map(i=>({name:raviOpsText(i.name,120),qty:raviOpsNumber(i.qty,100000)})),note:raviOpsText(req.note,240)};",
    "    cur.opsOrders=[...orders.filter(o=>o.id!==id),next];",
    "  }else if(req.action===\"ops.entry\"){",
    "    if(!owner)return {ok:false};const e=req.entry||{},id=raviOpsId(e.id),entries=cur.opsEntries||[];",
    "    if(entries.some(x=>x.id===id))return {ok:true,...raviOpsPublic(cur,role,req.id)};",
    "    const kind=String(e.kind),row={id,kind,actor,at:now,date:raviMessageDay(),note:raviOpsText(e.note,200)};",
    "    if([\"purchase\",\"waste\"].includes(kind)&&cfg.flags.recipe){",
    "      row.ingredient=raviOpsId(e.ingredient);if(!cfg.ingredients[row.ingredient])return {ok:false};row.qty=raviOpsNumber(e.qty,100000000);if(!row.qty)return {ok:false};",
    "      if (kind === \"purchase\") {",
    "        row.amount = Math.round(raviOpsNumber(e.amount) * 100) / 100;",
    "        row.supplier = raviOpsText(e.supplier);",
    "        row.invoice = raviOpsText(e.invoice);",
    "        if (e.trackPayable === true) {",
    "          if (!row.amount || !row.supplier || !row.invoice) return {ok:false,reason:\"supplier-invoice-required\"};",
    "          if (entries.some(x => x.kind === \"purchase\" && raviSupplierKey(x.supplier) === raviSupplierKey(row.supplier)",
    "            && raviSupplierKey(x.invoice) === raviSupplierKey(row.invoice))) return {ok:false,reason:\"supplier-invoice-exists\"};",
    "          row.trackPayable = true;",
    "        }",
    "        if (row.amount > 0) {",
    "          raviOpsKeepRevision(cur,raviOpsConfig(cfg));",
    "          cfg.ingredients[row.ingredient].cost = row.amount / row.qty;",
    "          cfg.revision++;",
    "          cur.opsConfig = cfg;",
    "        }",
    "      }",
    "      if(kind===\"waste\"&&!row.note)return {ok:false};",
    "    }else if (kind === \"supplierPayment\" && cfg.flags.recipe) {",
    "      const purchase = entries.find(x => x.id === String(e.purchaseId || \"\") && x.kind === \"purchase\" && x.trackPayable === true);",
    "      if (!purchase) return {ok:false,reason:\"supplier-invoice-required\"};",
    "      row.purchaseId = purchase.id;",
    "      row.amount = Math.round(raviOpsNumber(e.amount) * 100) / 100;",
    "      row.reference = raviOpsText(e.reference);",
    "      row.payment = raviOpsText(e.payment, 12);",
    "      if (!row.reference || ![\"Cash\", \"UPI\", \"Bank\"].includes(row.payment)) return {ok:false,reason:\"supplier-payment-details\"};",
    "      if (entries.some(x => x.kind === \"supplierPayment\" && x.purchaseId === row.purchaseId",
    "        && raviSupplierKey(x.reference) === raviSupplierKey(row.reference))) return {ok:false,reason:\"supplier-payment-reference\"};",
    "      const due = Math.round((purchase.amount - raviSupplierPaid(entries, purchase.id)) * 100) / 100;",
    "      if (row.amount <= 0 || row.amount > due) return {ok:false,reason:\"ops-balance\"};",
    "      // Supplier settlement reduces the drawer once when paid in cash. Purchase costs are tracked separately.",
    "      if (row.payment === \"Cash\") cur.shopEntries = [...(cur.shopEntries || []), {",
    "        uid: Utilities.getUuid(),kind:\"cash\",movement:\"withdrawal\",amount:row.amount,date:row.date,",
    "        by:actor,actorName:actor,updatedAt:now,note:\"Supplier payment \" + purchase.invoice,opsEntryId:id",
    "      }];",
    "    }else if(kind===\"platformFees\"||kind===\"platformSettlement\"||kind===\"platformOverhead\"){",
    "      const bill=(cur.bills||[]).find(b=>raviBillKey(b)===String(e.billId||\"\"));",
    "      if(!bill||![\"Swiggy\",\"Zomato\"].includes(bill.type)||bill.mode!==\"Platform\"||raviCancellation(cur,bill)?.status===\"cancelled\")return {ok:false,reason:\"platform-bill\"};",
    "      row.billId=raviBillKey(bill);row.platform=bill.type;",
    "      const round=n=>Math.round(n*100)/100;",
    "      const fees=entries.find(x=>x.kind===\"platformFees\"&&x.billId===row.billId);",
    "      if (kind === \"platformOverhead\") {",
    "        if (!fees) return {ok:false,reason:\"platform-fees-required\"};",
    "        if (e.amount === undefined || e.amount === \"\" || e.amount === null || !row.note) return {ok:false,reason:\"platform-overhead-details\"};",
    "        const latest = entries.filter(x => x.kind === \"platformOverhead\" && x.billId === row.billId).pop();",
    "        if (String(e.previousId || \"\") !== (latest?.id || \"\")) return {ok:false,reason:\"ops-conflict\"};",
    "        row.amount = round(raviOpsNumber(e.amount));",
    "      } else if(kind===\"platformFees\"){",
    "        if(fees)return {ok:false,reason:\"platform-fees-exist\"};",
    "        row.rate=raviOpsNumber(e.rate,100);row.base=round(raviOpsNumber(e.base,Number(bill.total)));row.commission=round(row.base*row.rate/100);",
    "        row.charges=round(raviOpsNumber(e.charges||0));row.amount=round(row.commission+row.charges);",
    "        if(row.amount>Number(bill.total))return {ok:false,reason:\"platform-fees\"};",
    "        if(e.foodCost!==undefined&&e.foodCost!==\"\")row.foodCost=round(raviOpsNumber(e.foodCost));",
    "      }else{",
    "        if(!fees)return {ok:false,reason:\"platform-fees-required\"};",
    "        row.amount=round(raviOpsNumber(e.amount));row.reference=raviOpsText(e.reference,80);",
    "        const received=round(entries.filter(x=>x.kind===\"platformSettlement\"&&x.billId===row.billId).reduce((n,x)=>n+Number(x.amount||0),0));",
    "        if(!row.reference||!row.amount||row.amount>round(Number(bill.total)-fees.amount-received))return {ok:false,reason:\"platform-balance\"};",
    "        if(entries.some(x=>x.kind===\"platformSettlement\"&&x.billId===row.billId&&x.reference===row.reference))return {ok:false,reason:\"platform-reference\"};",
    "      }",
    "    }else if(kind===\"payment\"&&cfg.flags.customers){",
    "      row.customerRef=raviOpsText(e.customerRef,48);row.amount=raviOpsNumber(e.amount);row.payment=e.payment===\"Cash\"?\"Cash\":\"UPI\";",
    "      if(!row.customerRef||!row.amount||row.amount>raviOpsOutstanding(cur,row.customerRef))return {ok:false,reason:\"ops-balance\"};",
    "      let remaining=row.amount;row.allocations=[];for(const b of raviSaleBills(cur).filter(b=>b.mode===\"Khata\"&&b.customerRef===row.customerRef).sort((a,b)=>(a.timestamp||0)-(b.timestamp||0))){const paid=raviOpsCreditPaid(cur,raviBillKey(b)),due=Math.max(0,Number(b.total||0)-paid.cash-paid.online),amount=Math.round(Math.min(remaining,due)*100)/100;if(amount>0){row.allocations.push({billId:raviBillKey(b),amount});remaining=Math.round((remaining-amount)*100)/100;}if(remaining<=0)break;}if(remaining>0)return {ok:false,reason:\"ops-balance\"};",
    "      if(row.payment===\"Cash\")cur.shopEntries=[...(cur.shopEntries||[]),{uid:Utilities.getUuid(),kind:\"cash\",movement:\"deposit\",amount:row.amount,date:row.date,by:actor,actorName:actor,updatedAt:now,note:\"Credit payment \"+row.customerRef,opsEntryId:id}];",
    "    }else if([\"payroll\",\"schedule\",\"attendanceCorrection\"].includes(kind)&&cfg.flags.payroll&&primary){",
    "      row.staff=raviOpsText(e.staff,32);if(!props.getProperty(\"staff:\"+row.staff)||![\"staff\",\"manager\"].includes(raviRole(props,row.staff)))return {ok:false};",
    "      if(kind===\"payroll\"){",
    "        row.month=String(e.month);if(!/^\\d{4}-(0[1-9]|1[0-2])$/.test(row.month)||entries.some(x=>x.kind===\"payroll\"&&x.staff===row.staff&&x.month===row.month))return {ok:false,reason:\"ops-conflict\"};",
    "        row.base=raviOpsNumber(e.base);row.overtime=raviOpsNumber(e.overtime);row.deduction=raviOpsNumber(e.deduction);row.payment=e.payment===\"Cash\"?\"Cash\":\"UPI\";",
    "        const outstanding=Math.max(0,(cur.shopEntries||[]).filter(x=>x.kind===\"advance\"&&x.recipient===row.staff).reduce((n,x)=>n+Number(x.amount||0)*(x.movement===\"repayment\"?-1:1),0));",
    "        if(row.deduction>outstanding||row.deduction>row.base+row.overtime)return {ok:false,reason:\"ops-balance\"};",
    "        row.amount=Math.round((row.base+row.overtime-row.deduction)*100)/100;",
    "        if(row.deduction)cur.shopEntries=[...(cur.shopEntries||[]),{uid:Utilities.getUuid(),kind:\"advance\",movement:\"repayment\",payment:\"Salary deduction\",amount:row.deduction,recipient:row.staff,by:actor,actorName:actor,date:row.date,updatedAt:now,note:\"Payroll \"+row.month}];",
    "        if(row.amount)cur.expenses=[...(cur.expenses||[]),{uid:Utilities.getUuid(),cat:\"Salary\",note:\"Salary \"+row.staff+\" \"+row.month,amount:row.amount,date:row.date,timestamp:now,updatedAt:now,payment:row.payment,staff:actor,actorName:actor}];",
    "      }else if(kind===\"schedule\"){row.day=String(e.day);row.start=String(e.start);row.end=String(e.end);if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(row.day)||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(row.start)||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(row.end)||row.start===row.end)return {ok:false};}",
    "      else {row.shiftId=raviOpsId(e.shiftId);const shift=(cur.attendance||[]).find(x=>x.uid===row.shiftId&&(x.userId||x.name)===row.staff);if(!shift||!shift.outTimestamp||!row.note)return {ok:false};row.hours=raviOpsNumber(e.hours,24);}",
    "    }else return {ok:false,reason:\"ops-disabled\"};",
    "    cur.opsEntries=[...entries,row];",
    "  }else return {ok:false};",
    "  cur.majorActions=[...(cur.majorActions||[]),{uid:Utilities.getUuid(),actorName:actor,at:now,device:String(req.deviceLabel||\"Device\").slice(0,32),action:req.action+\" \"+String(req.entry?.kind||req.status||\"\")}];",
    "  writeBackup(cur,true);return {ok:true,...raviOpsPublic(cur,role,req.id)};",
    "}",
    "// Restore only missing stable-ID records from an existing backup in the verified shop folder.",
    "function raviRestoreMissing(req){",
    "  const history=raviStorageHistory().rows,match=history.find(r=>r.id===req.backupId);if(!match)return {ok:false,reason:\"invalid-backup\"};",
    "  const current=readBackup(),file=DriveApp.getFileById(match.id),raw=JSON.parse(file.getBlob().getDataAsString());",
    "  if(!raw||typeof raw!==\"object\"||Array.isArray(raw)||raw.settings?.name!==current.settings?.name)return {ok:false,reason:\"invalid-backup\"};",
    "  const fields={menu:\"deletedMenuIds\",bills:\"deletedBillIds\",expenses:\"deletedExpenseIds\",attendance:null,shopEntries:null},incoming={},counts={};",
    "  for(const [field,tomb] of Object.entries(fields)){const key=r=>String(field===\"menu\"?r.id:r.uid||\"\");const existing=new Set((current[field]||[]).map(key));for(const id of current[tomb]||[])existing.add(String(id));const rows=[];for(const r of Array.isArray(raw[field])?raw[field]:[]){if(!r||typeof r!==\"object\")continue;const id=key(r);if(!id||id===\"undefined\"||existing.has(id))continue;if(field===\"menu\"&&(!Number.isSafeInteger(r.id)||!Number.isFinite(r.price)))continue;if(field===\"bills\"&&(!Array.isArray(r.items)||!Number.isFinite(r.total)))continue;if(field===\"attendance\"&&(!r.outTimestamp||r.loginPunch))continue; // never restore active shifts",
    "    existing.add(id);rows.push(r);}incoming[field]=rows;counts[field]=rows.length;}",
    "  // Do not resurrect a cancelled bill without its cancellation ledger; restore only when status can be preserved.",
    "  const restoredIds=new Set(incoming.bills.map(r=>r.uid||r.billNo));const known=new Set((current.billCancellations||[]).map(c=>c.billId));const ledger=(raw.billCancellations||[]).filter(c=>restoredIds.has(c.billId)&&!known.has(c.billId));",
    "  if(req.confirmRestore!==true)return {ok:true,counts};",
    "  if(JSON.stringify(req.counts)!==JSON.stringify(counts))return {ok:false,reason:\"ops-conflict\"};",
    "  const next={...current};for(const field of Object.keys(incoming))next[field]=[...(current[field]||[]),...incoming[field]];next.billCancellations=[...(current.billCancellations||[]),...ledger];",
    "  const folder=getOrCreateFolder();raviWriteArchive(folder,\"RAVI_PreRestore_\"+Utilities.getUuid()+\".json\",JSON.stringify(current));writeBackup(next,true);return {ok:true,counts};",
    "}",
    "",
    "function raviMergeBackup(saved, incoming) {",
    "  const merged = { ...saved, ...incoming };",
    "  for (const field of [\"billingPreferences\", \"shopAppearance\", \"stockAlerts\"]) {",
    "    if (saved[field] && (saved[field].updatedAt || 0) >= (incoming[field]?.updatedAt || 0)) {",
    "      merged[field] = saved[field];",
    "    }",
    "  }",
    "  if (merged.shopAppearance) merged.shopAppearance = raviAppearancePreset(merged.shopAppearance);",
    "  delete merged.authUsers;",
    "  delete merged.deletedUserIds;",
    "  delete merged.empty;",
    "  for (const [field, tombstones, identify] of [",
    "    [\"menu\", \"deletedMenuIds\", row => row.id],",
    "    [\"bills\", \"deletedBillIds\", row => row.uid || row.billNo],",
    "    [\"expenses\", \"deletedExpenseIds\", row => row.uid || (row.date + row.note + row.amount)],",
    "    [\"attendance\", null, row => row.uid],",
    "    [\"majorActions\",null,row=>row.uid],",
    "    [\"shopEntries\", null, row => row.uid]",
    "  ]) {",
    "    const deleted = new Set(tombstones ? [...(saved[tombstones] || []), ...(incoming[tombstones] || [])].map(String) : []);",
    "    if (tombstones) merged[tombstones] = [...deleted].map(id => field === \"menu\" && /^\\d+$/.test(id) ? Number(id) : id);",
    "    if (!(field in saved) && !(field in incoming)) continue;",
    "    if (field === \"bills\" && !incoming.bills?.length && !deleted.size && Array.isArray(saved.bills)) {",
    "      merged.bills = saved.bills;",
    "      continue;",
    "    }",
    "    const rows = new Map();",
    "    for (const row of [...(saved[field] || []), ...(incoming[field] || [])]) {",
    "      const id = String(identify(row));",
    "      if (deleted.has(id)) continue;",
    "      const existing = rows.get(id);",
    "      if(field===\"bills\"&&existing)continue; // historic sale snapshots are immutable",
    "      if(field===\"attendance\"&&existing?.serverShift){if(!existing.outTimestamp&&row.serverShift&&row.outTimestamp&&row.updatedAt>existing.updatedAt)rows.set(id,row);continue;}",
    "      if (field === \"attendance\" && existing?.loginPunch && row.loginPunch) {",
    "        const first = row.inTimestamp < existing.inTimestamp ? row : existing;",
    "        const last = row.outTimestamp > existing.outTimestamp ? row : existing;",
    "        rows.set(id, { ...first, outTime: last.outTime, outTimestamp: last.outTimestamp, duration: last.duration,",
    "          updatedAt: Math.max(existing.updatedAt || 0, row.updatedAt || 0) });",
    "      } else if (!existing || (row.updatedAt || 0) > (existing.updatedAt || 0)) rows.set(id, row);",
    "    }",
    "    merged[field] = [...rows.values()];",
    "  }",
    "  if (saved.settings || incoming.settings) merged.settings = (saved.settings?.updatedAt || 0) > (incoming.settings?.updatedAt || 0)",
    "    ? {...incoming.settings, ...saved.settings} : {...saved.settings, ...incoming.settings};",
    "  if (merged.settings) delete merged.settings.palette;",
    "  return merged;",
    "}",
    "",
    "function raviPlatformConflict(current,incoming){",
    "  const channels=[\"Swiggy\",\"Zomato\"],known=new Set((current.bills||[]).map(raviBillKey)),refs=new Map();",
    "  const key=b=>b.type+\":\"+String(b.customer||\"\").trim().toLowerCase();",
    "  for(const b of current.bills||[])if(channels.includes(b.type)&&b.mode===\"Platform\")refs.set(key(b),raviBillKey(b));",
    "  for(const b of incoming||[]){",
    "    if(!b||typeof b!==\"object\")return \"platform-bill\";",
    "    const id=raviBillKey(b);if(known.has(id))continue;",
    "    const online=channels.includes(b.type);",
    "    if(!online&&b.mode!==\"Platform\")continue;",
    "    if(!id||!online||b.mode!==\"Platform\"||typeof b.customer!==\"string\"||!b.customer.trim()||b.customer.trim().length>80)return \"platform-bill\";",
    "    const ref=key(b);if(refs.has(ref)&&refs.get(ref)!==id)return \"platform-duplicate\";",
    "    refs.set(ref,id);known.add(id);",
    "  }",
    "  return \"\";",
    "}",
    "function raviStaffRows(rows, id, kind) {",
    "  if (!Array.isArray(rows) || rows.length > 25) throw Error(\"Invalid batch\");",
    "  const text = (value, max = 120) => String(value ?? \"\").slice(0, max);",
    "  const number = (value, max = 100000000) => {",
    "    if (!Number.isFinite(value) || value < 0 || value > max) throw Error(\"Invalid amount\");",
    "    return value;",
    "  };",
    "  const date = value => number(value, 9007199254740991);",
    "  return rows.map(row => {",
    "    if (typeof row.uid !== \"string\" || !/^s:[a-z0-9._-]+:[a-f0-9-]{36}$/.test(row.uid) || !row.uid.startsWith(\"s:\" + id + \":\")) throw Error(\"Invalid record ID\");",
    "    const base = { actorName: id, uid: row.uid, date: text(row.date, 16), device: text(row.device, 32), updatedAt: date(row.updatedAt || 0) };",
    "    if (kind === \"expenses\") return {",
    "      ...base, timestamp: date(row.timestamp), cat: text(row.cat), note: text(row.note), amount: number(row.amount), payment:[\"Cash\",\"UPI\",\"Card\"].includes(row.payment)?row.payment:\"Cash\", staff: id",
    "    };",
    "    if (kind === \"stock\") {",
    "      if (row.kind !== \"stock\" || !raviValidStockDates(row) || !Number.isSafeInteger(row.amount) || row.amount < 1 || row.amount > 1000000 || !text(row.note).trim()) throw Error(\"Invalid stock batch\");",
    "      return { ...base, kind: \"stock\", ...(Number.isSafeInteger(row.menuItemId) ? { menuItemId: row.menuItemId } : {}), by: id, note: text(row.note), amount: row.amount, manufactured: row.manufactured, expiry: row.expiry };",
    "    }",
    "    if (kind === \"attendance\") return {",
    "      ...base, name: id, userId: id, role: \"Staff\", loginPunch: row.loginPunch === true, inTimestamp: date(row.inTimestamp), outTimestamp: date(row.outTimestamp),",
    "      inTime: text(row.inTime, 20), outTime: text(row.outTime, 20), duration: text(row.duration, 32)",
    "    };",
    "    const cashPaid = row.mode === \"Split\" && row.cashPaid !== undefined ? number(row.cashPaid, row.total) : undefined;",
    "    if (!Array.isArray(row.items) || !row.items.length || row.items.length > 200) throw Error(\"Invalid bill items\");",
    "    return {",
    "      ...base, ...(cashPaid === undefined ? {} : { cashPaid }), timestamp: date(row.timestamp), time: text(row.time, 24), billNo: text(row.billNo, 48), staff: id, billedBy: id,",
    "      type: text(row.type, 32), mode: text(row.mode, 32), customer: text(row.customer), ...(row.kitchenNote ? {kitchenNote:text(row.kitchenNote,240)} : {}),",
    "      ...(typeof row.customerPhone === \"string\" && /^\\+[1-9]\\d{7,14}$/.test(row.customerPhone) ? { customerPhone: row.customerPhone } : {}),",
    "      ...raviOpsBillExtra(row), items: row.items.map(item => ({ ...raviOpsItem(item), id: text(item.id, 48), name: text(item.name), cat: text(item.cat), price: number(item.price), qty: number(item.qty, 100000) })),",
    "      sub: number(row.sub), packing: number(row.packing), discount: number(row.discount), gst: number(row.gst), total: number(row.total)",
    "    };",
    "  });",
    "}",
    "",
    "function raviValidStockDates(row) {",
    "  const datePattern = /^\\d{4}-\\d{2}-\\d{2}$/;",
    "  return datePattern.test(row.manufactured) && datePattern.test(row.expiry) && row.manufactured <= row.expiry;",
    "}",
    "",
    "function raviSaveStaffActivity(props, req) {",
    "  if (!Array.isArray(req.events) || !req.events.length || req.events.length > 25) return false;",
    "  const now = Date.now();",
    "  if (req.events.some(event => !event || !/^[a-f0-9-]{36}$/.test(event.uid || \"\")",
    "    || ![\"login\", \"logout\"].includes(event.kind) || !Number.isSafeInteger(event.at)",
    "    || event.at <= 0 || event.at > now + 300000)) return false;",
    "  const key = \"RAVI_STAFF_ACTIVITY\";",
    "  const rows = new Map(JSON.parse(props.getProperty(key) || \"[]\").map(event => [event.uid, event]));",
    "  for (const { uid, kind, at } of req.events) {",
    "    if (at >= now - 7 * 86400000 && !rows.has(uid)) rows.set(uid, { uid, kind, at, id: req.id });",
    "  }",
    "  props.setProperty(key, JSON.stringify([...rows.values()].sort((a, b) => b.at - a.at).slice(0, 50)));",
    "  return true;",
    "}",
    "",
    "function debitBatches(balance, units) {",
    "  const parts = [];",
    "  for (const batch of balance.batches || []) {",
    "    if (units <= 0) break;",
    "    const used = Math.min(units,batch.left);",
    "    if (used > 0) {",
    "      batch.left -= used;",
    "      balance.quantity -= used;",
    "      units -= used;",
    "      parts.push({batch,used});",
    "    }",
    "  }",
    "  if (units>0) balance.quantity=Math.max(0,balance.quantity-units);",
    "  return parts;",
    "}",
    "function stockBalances(entries, bills, cancellations=[]) {",
    "  const balances = new Map(), events = [];",
    "  for (const row of entries) {",
    "    if (row.kind !== \"stock\" || !Number.isSafeInteger(row.menuItemId)) continue;",
    "    if (!balances.has(row.menuItemId)) balances.set(row.menuItemId,{quantity:0,name:row.note,batches:[]});",
    "    events.push({at:row.updatedAt, row, order:0});",
    "  }",
    "  if(!balances.size)return {};",
    "  const returned=new Map(cancellations.filter(c=>c.restockAt).map(c=>[c.billId,c.restockAt]));",
    "  for (const sale of bills) {",
    "    if (sale.syncIssue) continue;",
    "    const back=returned.get(String(sale.uid||sale.billNo));",
    "    for (const item of sale.items || []) {",
    "      for(const part of item.components?.length?item.components:[{id:item.id,qty:1}]) {",
    "        const balance=balances.get(Number(part.id));",
    "        if(!balance)continue;",
    "        const movement={at:sale.timestamp,qty:part.qty*item.qty,balance,order:1};",
    "        events.push(movement);",
    "        if(back)events.push({at:back,restore:movement,order:2});",
    "      }",
    "    }",
    "  }",
    "  // Consume oldest received stock first. Returns restore the original lots.",
    "  events.sort((a,b)=>a.at-b.at||a.order-b.order);",
    "  for(const event of events){",
    "    if(event.row){",
    "      const row=event.row,balance=balances.get(row.menuItemId);",
    "      balance.quantity+=row.amount;",
    "      balance.batches.push({uid:row.uid,left:row.amount});",
    "    }else if(event.restore){",
    "      const {balance,qty,parts=[]}=event.restore;",
    "      let untracked=qty;",
    "      for(const {batch,used} of parts){batch.left+=used;untracked-=used;}",
    "      if(untracked>0)balance.batches.push({uid:\"returned\",left:untracked});",
    "      balance.quantity+=qty;",
    "    }else event.parts=debitBatches(event.balance,event.qty);",
    "  }",
    "  return Object.fromEntries(balances);",
    "}",
    "",
    "function raviOwnerData(data, role) {",
    "  const output = {...data};",
    "  output.ops=raviOpsPublic(data,role);delete output.opsEntries;delete output.opsOrders;delete output.opsConfig;delete output.opsConfigHistory;delete output.opsDiscountApprovals;",
    "  if (output.shopAppearance) output.shopAppearance = raviAppearancePreset(output.shopAppearance);",
    "  if (output.settings) { output.settings={...output.settings}; delete output.settings.palette; }",
    "  if (role !== \"primary\" && output.shopEntries) output.shopEntries = output.shopEntries.filter(row => row.kind !== \"advance\");",
    "  return output;",
    "}",
    "",
    "function raviMessageToday(row, today) {",
    "  return row.kind === \"message\" && !row.clearedAt && row.date === today;",
    "}",
    "",
    "function raviMessageDay() {",
    "  return Utilities.formatDate(new Date(), \"Asia/Kolkata\", \"dd/MM/yyyy\");",
    "}",
    "",
    "// Immutable sales are appended by raviMergeBackup. A lost cursor or changed",
    "// prefix falls back to the complete authorized list. Never trust a client ID",
    "// to select which cashier's rows leave the shop.",
    "function raviSalePage(rows, cursor, day) {",
    "  const count = cursor && cursor.count;",
    "  const start = Number.isSafeInteger(count) && count > 0 && count <= rows.length",
    "    && cursor.day === day && cursor.tail === raviBillKey(rows[count - 1])",
    "    && cursor.first === raviBillKey(rows[0]) ? count : 0;",
    "  return { rows: rows.slice(start), cursor: { count: rows.length, day,",
    "    first: rows.length ? raviBillKey(rows[0]) : \"\", tail: rows.length ? raviBillKey(rows[rows.length - 1]) : \"\" } };",
    "}",
    "function raviOwnerPage(req, current, role) {",
    "  const data = raviOwnerData(current, role);",
    "  if (req.stationV6 !== true) return {data};",
    "  const page = raviSalePage(data.bills || [], req.billCursor, \"owner\");",
    "  data.billOffset = page.cursor.count - page.rows.length;",
    "  data.bills = page.rows;",
    "  return {data, billCursor: page.cursor};",
    "}",
    "function raviOwnDay(req, current, role, day) {",
    "  if (req.stationV6 !== true || ![\"manager\",\"staff\"].includes(role)) return {};",
    "  const rows = (current.bills || []).filter(b => b.date === day &&",
    "    String(b.uid || \"\").startsWith(\"s:\" + req.id + \":\") && b.billedBy === req.id);",
    "  const page = raviSalePage(rows, req.billCursor, day);",
    "  const ownBills = page.rows.map(({discountApproval, cloud, items, ...sale}) => ({",
    "    ...sale, items: (items || []).map(({unitCost,recipe,cost,...item}) => item)",
    "  }));",
    "  return {ownBills, billCursor: page.cursor};",
    "}",
    "",
    "// Only clients which understand explicit per-row rejections can opt in.",
    "// Older clients must not mark a rejected sale as uploaded.",
    "function raviAcceptSales(current, incoming, rejected) {",
    "  if (!incoming.some(b => b?.mode===\"Platform\" || [\"Swiggy\",\"Zomato\"].includes(b?.type))) {",
    "    if (incoming.some(b=>!b || !raviBillKey(b))) throw Error(\"Invalid bill\");",
    "    return incoming;",
    "  }",
    "  const known = new Set((current.bills || []).map(raviBillKey));",
    "  const key = b => b.type + \":\" + String(b.customer || \"\").trim().toLowerCase();",
    "  const refs = new Set((current.bills || []).filter(b => b.mode === \"Platform\").map(key));",
    "  return incoming.filter(b => {",
    "    if (!b || !raviBillKey(b)) throw Error(\"Invalid bill\");",
    "    if (known.has(raviBillKey(b))) return true;",
    "    if (b.mode !== \"Platform\" && ![\"Swiggy\",\"Zomato\"].includes(b.type)) return true;",
    "    const reason = raviPlatformConflict({bills:[]}, [b]) || (refs.has(key(b)) ? \"platform-duplicate\" : \"\");",
    "    if (reason) { rejected.push({uid:raviBillKey(b), reason}); return false; }",
    "    refs.add(key(b)); known.add(raviBillKey(b)); return true;",
    "  });",
    "}",
    "function raviStaffSync(req, punchOutEpoch) {",
    "  const props = PropertiesService.getScriptProperties();",
    "  const role = raviRole(props, req.id);",
    "  const permissions = role === \"manager\" ? raviPermissionsFor(props,req.id) : {};",
    "  const canMessages = role !== \"manager\" || permissions.shiftMessages;",
    "  let bills = raviStaffRows(req.bills, req.id, \"bills\");",
    "  let attendance = raviStaffRows(req.attendance, req.id, \"attendance\");",
    "  const expensePermissionDenied=role===\"manager\"&&!permissions.addExpenses;",
    "  const expenses = expensePermissionDenied?[]:raviStaffRows(req.expenses === undefined ? [] : req.expenses, req.id, \"expenses\");",
    "  const stock = raviStaffRows(req.stock === undefined ? [] : req.stock, req.id, \"stock\");",
    "  let current = readBackup();",
    "  const pendingSignout = (current.attendance || []).find(row => row.outTimestamp",
    "    && row.punchOutSignout?.id === req.id && row.punchOutSignout.previous === punchOutEpoch",
    "    && raviShiftIdentity(row) === req.id)?.punchOutSignout;",
    "  if (raviFinishPunchOut(props, pendingSignout)) return raviReply({ok:false,reason:\"revoked\",shiftEnded:true});",
    "  const rejectedBills = [];",
    "  if (req.stationV6 === true && bills.length) bills = raviAcceptSales(current, bills, rejectedBills);",
    "  else if (bills.length) {",
    "    const platformConflict = raviPlatformConflict(current,bills);",
    "    if (platformConflict) return raviReply({ok:false,reason:platformConflict});",
    "  }",
    "  for(const bill of bills){const cfg=Number.isSafeInteger(bill.opsRevision)?(raviOpsConfig(current.opsConfig).revision===bill.opsRevision?raviOpsConfig(current.opsConfig):(current.opsConfigHistory||[]).find(c=>c.revision===bill.opsRevision)):null;",
    "    if(!(current.bills||[]).some(b=>b.uid===bill.uid)&&cfg?.flags.discountGuard&&bill.discount>cfg.discountLimit){const a=(current.opsDiscountApprovals||[]).find(x=>x.token===bill.discountApproval&&x.billUid===bill.uid&&x.actor===req.id&&x.discount===bill.discount&&x.total===bill.total&&x.sub===bill.sub&&x.at<=bill.timestamp&&x.expires>=bill.timestamp);if(!a)return raviReply({ok:false,reason:\"discount-unapproved\"});}",
    "    bill.items=raviOpsCostedItems(bill.items,current);if(bill.orderId&&!(current.opsOrders||[]).some(o=>o.id===bill.orderId&&o.actor===req.id))delete bill.orderId;}",
    "  const existingShiftIds=new Set((current.attendance||[]).map(a=>a.uid));",
    "  attendance=attendance.filter(a=>a.loginPunch!==true||existingShiftIds.has(a.uid));",
    "  const today = raviMessageDay();",
    "  const receipts = new Set(canMessages && Array.isArray(req.messageSeen) ? req.messageSeen.slice(0, 50) : []);",
    "  const acknowledged = (current.shopEntries || []).filter(row => receipts.has(row.uid) && row.recipient === req.id",
    "    && raviMessageToday(row, today) && !row.seenAt).map(row => ({ ...row, seenAt: Date.now() }));",
    "  if (bills.length || attendance.length || expenses.length || stock.length || acknowledged.length) {",
    "    const changes = { bills: bills.length > 0, attendance: attendance.length > 0, expenses: expenses.length > 0, stock: stock.length > 0 };",
    "    const incoming = { bills, attendance, expenses, shopEntries: stock };",
    "    const merged = raviMergeBackup(current, incoming);raviOpsCloseBilledOrders(merged);",
    "    if (acknowledged.length) {",
    "      const receiptsById = new Map(acknowledged.map(row => [row.uid, row]));",
    "      merged.shopEntries = (merged.shopEntries || []).map(row => receiptsById.get(row.uid) || row);",
    "    }",
    "    if (JSON.stringify(merged) !== JSON.stringify(current) || PropertiesService.getScriptProperties().getProperty(\"RAVI_SHEET_DIRTY\")) {",
    "      writeBackup(merged, true, current.empty ? undefined : changes);",
    "    }",
    "    current = merged;",
    "  }",
    "  const whatsAppPdf = false;",
    "  const shop = current.settings;",
    "  const receiptShop = shop ? { name: shop.name, address:shop.address,phone:shop.phone,gstin:shop.gstin,upi:shop.upi,fssai:shop.fssai,receiptLogo:shop.receiptLogo,receiptFooter:shop.receiptFooter,receiptQr:shop.receiptQr,holdBills:shop.holdBills,kitchenOrder:shop.kitchenOrder } : undefined;",
    "  const shopEntries = (current.shopEntries || []).filter(row => row.kind === \"stock\"",
    "    || (canMessages && raviMessageToday(row, today) && (row.recipient === req.id || row.by===req.id)));",
    "  return raviReply({ ok: true, role, rejectedBills, ...raviOwnDay(req,current,role,today), managerPermissions: permissions, expensePermissionDenied, ownAttendance:raviOwnAttendance(current,req.id), ...(permissions.salesReports?{managerReport:raviManagerReport(current)}:{}),",
    "    ...(permissions.staffAttendance ? { managerAttendance: current.attendance || [] } : {}),",
    "    ...(permissions.shiftBox ? { managerCash: raviDrawerCash(current), managerDrawer: raviDrawerSummary(current) } : {}),",
    "    ...((permissions.shiftMessages || permissions.staffAttendance) ? { managerRecipients: props.getKeys().filter(k => k.startsWith(\"staff:\")).map(k => k.slice(6)).filter(id => [\"staff\",\"manager\"].includes(raviRole(props,id)) && !props.getProperty(\"revoked:\"+id)) } : {}),",
    "    menu: current.menu, ops:raviOpsPublic(current,role,req.id), whatsAppPdf, receiptShop, ownBillCancellations:raviOwnCancellations(current,req.id), shopAppearance: raviAppearancePreset(current.shopAppearance), stockAlerts: current.stockAlerts, shopEntries, stockBalances: stockBalances(current.shopEntries || [], current.bills || [],current.billCancellations||[]), messageLifecycle: true, shopOperations: true });",
    "}",
    "",
    "function raviManagerPermissions(value) {",
    "  return Object.fromEntries([\"menuEdit\", \"shiftBox\", \"staffAttendance\", \"shiftMessages\",\"salesReports\",\"addExpenses\"].map(key => [key,key===\"addExpenses\"?value?.[key]!==false:value?.[key]===true]));",
    "}",
    "function raviManagerReport(current){const day=new Map();for(const b of raviSaleBills(current)){const date=String(b.date||\"\");const row=day.get(date)||{date,count:0,sales:0,cash:0,online:0};const total=Number(b.total||0),cash=b.mode===\"Cash\"?total:b.mode===\"Split\"?Math.max(0,Math.min(total,Number(b.cashPaid||0))):0;row.count++;row.sales+=total;row.cash+=cash;if([\"UPI\",\"Card\",\"Online\",\"Split\"].includes(b.mode))row.online+=total-cash;day.set(date,row);}return [...day.values()].sort((a,b)=>b.date.split(\"/\").reverse().join(\"-\").localeCompare(a.date.split(\"/\").reverse().join(\"-\"))).slice(0,31);}",
    "function raviPermissionsFor(props,id){",
    "  return raviManagerPermissions(JSON.parse(props.getProperty(\"manager-permissions:\"+id)||props.getProperty(\"RAVI_MANAGER_PERMISSIONS\")||\"{}\"));",
    "}",
    "function raviShiftIdentity(row){return String(row.userId||row.name||\"\").toLowerCase();}",
    "function raviOwnAttendance(current,id){return (current.attendance||[]).filter(a=>raviShiftIdentity(a)===id).sort((a,b)=>(b.inTimestamp||0)-(a.inTimestamp||0)).slice(0,300);}",
    "function raviPunchOutEpochKey(id) { return \"punch-out-epoch:\" + id; }",
    "function raviFinishPunchOut(props, signOut) {",
    "  if (!signOut) return \"\";",
    "  const key = raviPunchOutEpochKey(signOut.id);",
    "  // A retry can finish revocation after the attendance save. A later closure",
    "  // already supersedes this one, so retrying never revokes newly signed-in devices.",
    "  if ((props.getProperty(key) || \"\") !== signOut.previous) return \"\";",
    "  props.setProperty(key, signOut.epoch);",
    "  return signOut.id;",
    "}",
    "function raviChangeShift(req,props){",
    "  const role=raviRole(props,req.id), owner=[\"primary\",\"co-owner\"].includes(role), current=readBackup(), rows=current.attendance||[], own=raviOwnAttendance(current,req.id), now=Date.now();",
    "  if(req.direction===\"in\"){",
    "    if(own.some(a=>!a.outTimestamp&&a.loginPunch!==true&&(a.date===raviMessageDay()||(now>=a.inTimestamp&&now-a.inTimestamp<86400000))))return raviReply({ok:false,reason:\"shift-active\"});",
    "    const row={uid:Utilities.getUuid(),serverShift:true,name:req.id,userId:req.id,role:owner?\"Owner\":role===\"manager\"?\"Manager\":\"Staff\",date:raviMessageDay(),inTimestamp:now,inTime:Utilities.formatDate(new Date(now),\"Asia/Kolkata\",\"hh:mm a\"),outTimestamp:0,outTime:\"\",duration:\"\",device:String(req.deviceLabel||\"Device\").slice(0,32),actorName:req.id,updatedAt:now};",
    "    current.attendance=[row,...rows];writeBackup(current,true);return raviReply({ok:true,ownAttendance:raviOwnAttendance(current,req.id),changed:[row]});",
    "  }",
    "  if(req.direction!==\"out\")return raviReply({ok:false});",
    "  const row=rows.find(a=>a.uid===req.uid);",
    "  const target = row && raviShiftIdentity(row);",
    "  if(!row||(!owner&&target!==req.id))return raviReply({ok:false,reason:\"shift-missing\"});",
    "  const linkedAccount = target === req.id || (row.serverShift === true && row.userId === target);",
    "  if (row.outTimestamp) {",
    "    if (!linkedAccount || row.punchOutSignout?.id !== target) return raviReply({ok:false,reason:\"shift-missing\"});",
    "    const signedOutId = raviFinishPunchOut(props, row.punchOutSignout);",
    "    return raviReply({ok:true,ownAttendance:raviOwnAttendance(current,req.id),changed:[row],signedOutId});",
    "  }",
    "  const signOut = linkedAccount && props.getKeys().some(key => key.startsWith(\"session:\" + target + \":\"))",
    "    ? { id: target, previous: props.getProperty(raviPunchOutEpochKey(target)) || \"\", epoch: Utilities.getUuid() }",
    "    : null;",
    "  const mins=Math.max(0,Math.floor((now-row.inTimestamp)/60000));",
    "  const updated={...row,serverShift:true,outTimestamp:now,outTime:Utilities.formatDate(new Date(now),\"Asia/Kolkata\",\"hh:mm a\"),duration:Math.floor(mins/60)+\"h \"+mins%60+\"m\",updatedAt:now,closedBy:req.id};",
    "  if (signOut) updated.punchOutSignout = signOut;",
    "  current.attendance=rows.map(a=>a.uid===row.uid?updated:a);",
    "  writeBackup(current,true);",
    "  const signedOutId = raviFinishPunchOut(props, signOut);",
    "  return raviReply({ok:true,ownAttendance:raviOwnAttendance(current,req.id),changed:[updated],signedOutId});",
    "}",
    "function raviDrawerSummary(current, day){",
    "  const today=day||raviMessageDay(), iso=date=>String(date||\"\").includes(\"/\")?String(date).split(\"/\").reverse().join(\"-\"):String(date||\"\"), sameDay=date=>iso(date)===iso(today);",
    "  const entries=(current.shopEntries||[]).filter(e=>e.kind===\"cash\"&&sameDay(e.date));",
    "  const sum=(rows,fn)=>rows.reduce((a,b)=>a+fn(b),0);",
    "  const cashSales=sum((current.bills||[]).filter(b=>sameDay(b.date)),b=>{const total=Number(b.total||0);return b.mode===\"Cash\"?total:b.mode===\"Split\"?Math.max(0,Math.min(total,Number(b.cashPaid)||0)):0;});",
    "  const prior=(current.shopEntries||[]).filter(e=>e.kind===\"cash\"&&e.movement===\"closing\"&&iso(e.date)<iso(today)).sort((a,b)=>iso(b.date).localeCompare(iso(a.date))||(b.updatedAt||0)-(a.updatedAt||0))[0];",
    "  const between=r=>prior&&iso(r.date)>iso(prior.date)&&iso(r.date)<iso(today);",
    "  const cash=b=>{const total=Number(b.total||0);return b.mode===\"Cash\"?total:b.mode===\"Split\"?Math.max(0,Math.min(total,Number(b.cashPaid)||0)):0;};",
    "  const opening=prior?Math.max(0,Number(prior.amount||0)+sum((current.bills||[]).filter(between),cash)+sum((current.shopEntries||[]).filter(r=>r.kind===\"cash\"&&between(r)),r=>Number(r.amount||0)*(r.movement===\"withdrawal\"?-1:r.movement===\"closing\"?0:1))-sum((current.expenses||[]).filter(e=>between(e)&&(!e.payment||e.payment===\"Cash\")),e=>Number(e.amount||0))+sum((current.shopEntries||[]).filter(r=>r.kind===\"advance\"&&r.payment===\"Cash\"&&between(r)),r=>Number(r.amount||0)*(r.movement===\"repayment\"?1:-1))):0;",
    "  const addedCash=sum(entries.filter(e=>!e.movement||e.movement===\"deposit\"),e=>Number(e.amount||0));",
    "  const withdrawals=sum(entries.filter(e=>e.movement===\"withdrawal\"),e=>Number(e.amount||0));",
    "  const expenseTotal=sum((current.expenses||[]).filter(e=>sameDay(e.date)&&(!e.payment||e.payment===\"Cash\")),e=>Number(e.amount||0));",
    "  const advances=sum((current.shopEntries||[]).filter(e=>e.kind===\"advance\"&&sameDay(e.date)&&e.payment===\"Cash\"),e=>Number(e.amount||0)*(e.movement===\"repayment\"?-1:1));",
    "  const net=opening+cashSales+addedCash-withdrawals-expenseTotal-advances, closing=entries.filter(e=>e.movement===\"closing\").sort((a,b)=>b.updatedAt-a.updatedAt)[0];",
    "  return {opening,cashSales,addedCash,withdrawals,expenseTotal,advances,available:Math.max(0,net),shortfall:Math.max(0,-net),...(closing?{counted:closing.amount,variance:Number(closing.amount)-net}:{}),entries:entries.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).slice(0,100)};",
    "}",
    "function raviDrawerCash(current) {return raviDrawerSummary(current).available;}",
    "function raviManagerAction(req, props) {",
    "  const permissions = raviPermissionsFor(props,req.id);",
    "  const current = readBackup();",
    "  const now = Date.now();",
    "  let incoming;",
    "  if (req.action === \"manager.menu.write\" && permissions.menuEdit && Array.isArray(req.menu) && req.menu.length <= 500) {",
    "    const rows = req.menu.filter(row => Number.isSafeInteger(row.id) && row.id > 0 && typeof row.name === \"string\" && row.name.trim() && row.name.length <= 120 && typeof row.cat === \"string\" && row.cat.length <= 120 && Number.isFinite(row.price) && row.price > 0 && row.price <= 100000000);",
    "    if (rows.length !== req.menu.length) return raviReply({ok:false});",
    "    incoming = {menu: rows.map(row => ({id:row.id,name:row.name,cat:row.cat,price:row.price,updatedAt:now,actorName:req.id}))};",
    "  } else if (req.action === \"manager.cash\" && permissions.shiftBox || req.action === \"manager.message\" && permissions.shiftMessages) {",
    "    const row = req.entry || {};",
    "    if (typeof row.uid !== \"string\" || !/^s:[a-z0-9._-]+:[a-f0-9-]{36}$/.test(row.uid) || !row.uid.startsWith(\"s:\"+req.id+\":\") || typeof row.note !== \"string\" || !row.note.trim() || row.note.length > 300) return raviReply({ok:false});",
    "    const kind = req.action === \"manager.cash\" ? \"cash\" : \"message\";",
    "    if (kind === \"cash\" && (!Number.isFinite(row.amount) || row.amount <= 0 || row.amount > 100000000)) return raviReply({ok:false});",
    "    if (kind === \"message\" && (!props.getProperty(\"staff:\"+row.recipient) || props.getProperty(\"revoked:\"+row.recipient))) return raviReply({ok:false});",
    "    incoming = {shopEntries: [{uid: row.uid, kind, note: row.note, amount: kind === \"cash\" ? row.amount : 0, ...(kind===\"cash\"?{movement:\"deposit\"}:{}), recipient: kind === \"message\" ? row.recipient : \"\", date: raviMessageDay(), updatedAt: now, by: req.id, actorName: req.id}]};",
    "    if ((current.shopEntries || []).some(e => e.uid === row.uid)) return raviReply({ok:true,...(kind===\"cash\"?{managerDrawer:raviDrawerSummary(current)}:{})});",
    "  } else if (req.action === \"manager.attendance\" && permissions.staffAttendance) {",
    "    const id = req.target;",
    "    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(id || \"\") || !props.getProperty(\"staff:\"+id) || props.getProperty(\"revoked:\"+id) || ![\"staff\",\"manager\"].includes(raviRole(props,id))) return raviReply({ok:false});",
    "    const today = raviMessageDay();",
    "    if ((current.attendance || []).some(row => !row.outTimestamp && raviShiftIdentity(row)===id)) return raviReply({ok:false,reason:\"shift-active\"});",
    "    incoming = {attendance:[{uid:Utilities.getUuid(),serverShift:true,name:id,userId:id,role:raviRole(props,id)===\"manager\"?\"Manager\":\"Staff\",date:today,inTimestamp:now,outTimestamp:0,inTime:Utilities.formatDate(new Date(now),\"Asia/Kolkata\",\"hh:mm a\"),outTime:\"\",duration:\"\",updatedAt:now,device:\"Manager\",actorName:req.id}]};",
    "  } else return raviReply({ok:false,reason:\"permission-denied\"});",
    "  const merged = raviMergeBackup(current, incoming);",
    "  writeBackup(merged, true);",
    "  return raviReply({ok:true,...(req.action===\"manager.cash\"?{managerDrawer:raviDrawerSummary(merged)}:{})});",
    "}",
    "",
    "function raviActiveMemberCount(props) {",
    "  const values = props.getProperties();",
    "  const primary = values.RAVI_PRIMARY_ID;",
    "  let count = 1;",
    "  for (const key of Object.keys(values)) {",
    "    if (!key.startsWith(\"staff:\")) continue;",
    "    const id = key.slice(6);",
    "    if (id !== primary && !values[\"revoked:\" + id]) count++;",
    "  }",
    "  return count;",
    "}",
    "",
    "function raviRole(props, id) {",
    "  if (props.getProperty(\"RAVI_PRIMARY_ID\") === id) return \"primary\";",
    "  return props.getProperty(\"co-owner:\" + id) ? \"co-owner\" : props.getProperty(\"manager:\" + id) ? \"manager\" : \"staff\";",
    "}",
    "",
    "function raviVerifyAccount(props, pepper, req) {",
    "  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(req.id || \"\") || !/^[A-Za-z0-9_-]{24}$/.test(req.password || \"\")) return false;",
    "  return !props.getProperty(\"revoked:\" + req.id) && raviEqual(raviStaffDigest(pepper, req.id, req.password), props.getProperty(\"staff:\" + req.id));",
    "}",
    "",
    "function raviPinDeviceKey(pepper, id, token) {",
    "  return \"device:\" + id + \":\" + raviStaffDigest(pepper, \"device\", token);",
    "}",
    "",
    "function raviDeviceShape(req) {",
    "  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(req.id || \"\")",
    "    && /^[a-f0-9]{64}$/.test(req.deviceToken || \"\") && /^\\d{4}$/.test(req.pin || \"\");",
    "}",
    "",
    "function raviDeviceKeys(props, id) {",
    "  return props.getKeys().filter(key => key.startsWith(\"device:\" + id + \":\"));",
    "}",
    "",
    "function raviResetDevices(props, id) {",
    "  for (const key of raviDeviceKeys(props, id)) props.deleteProperty(key);",
    "  props.deleteProperty(\"owner-pin:\" + id);",
    "}",
    "",
    "function raviCheckPin(props, pepper, req) {",
    "  if (!raviDeviceShape(req)) return { reason: \"pin-invalid\" };",
    "  const key = raviPinDeviceKey(pepper, req.id, req.deviceToken);",
    "  const now = Date.now();",
    "  const account = props.getProperty(\"staff:\" + req.id);",
    "  if (props.getProperty(\"revoked:\" + req.id)) return { reason: \"revoked\" };",
    "  if (!account) return { reason: req.action === \"staff.login\" ? \"pin-invalid\" : \"revoked\" };",
    "  const managedKey = ([\"staff\", \"manager\"].includes(raviRole(props, req.id)) ? \"staff-pin:\" : \"owner-pin:\") + req.id;",
    "  const managed = JSON.parse(props.getProperty(managedKey) || \"null\");",
    "  if (managed) {",
    "    if (![\"staff\", \"manager\"].includes(raviRole(props, req.id)) && !raviEqual(managed.account, account)) return { reason: \"pin-reset\" };",
    "    if (!managed.approved) return { reason: \"pending-approval\" };",
    "    if (managed.retryAfter > now) return { reason: \"pin-locked\" };",
    "    if (raviEqual(managed.digest, raviStaffDigest(pepper, managedKey, req.pin))) return null;",
    "    const windowEnd = managed.windowEnd > now ? managed.windowEnd : now + 60 * 60 * 1000;",
    "    const failures = managed.windowEnd === windowEnd ? managed.failures + 1 : 1;",
    "    const retryAfter = failures >= 5 ? windowEnd : 0;",
    "    props.setProperty(managedKey, JSON.stringify({ ...managed, failures, retryAfter, windowEnd }));",
    "    return { reason: retryAfter ? \"pin-locked\" : \"pin-invalid\" };",
    "  }",
    "  const record = JSON.parse(props.getProperty(key) || \"null\");",
    "  if (!record) return { reason: \"pin-reset\" };",
    "  if (record.expires <= now || !raviEqual(record.account, account)) {",
    "    props.deleteProperty(key);",
    "    return { reason: \"pin-reset\" };",
    "  }",
    "  if (raviEqual(record.pinHash, raviStaffDigest(pepper, key, req.pin))) {",
    "    if (record.failures) {",
    "      record.failures = 0;",
    "      props.setProperty(key, JSON.stringify(record));",
    "    }",
    "    return null;",
    "  }",
    "  record.failures++;",
    "  if (record.failures >= 5) {",
    "    props.deleteProperty(key);",
    "    return { reason: \"pin-reset\" };",
    "  }",
    "  props.setProperty(key, JSON.stringify(record));",
    "  return { reason: \"pin-invalid\" };",
    "}",
    "",
    "function doPost(e) {",
    "  const bad = { ok: false };",
    "  const props = PropertiesService.getScriptProperties();",
    "  const ownerKey = props.getProperty(\"RAVI_OWNER_KEY\");",
    "  const staffPepper = props.getProperty(\"RAVI_STAFF_PEPPER\");",
    "  try {",
    "    const req = JSON.parse(e.postData.contents);",
    "    if (!req || req.protocol !== RAVI_PROTOCOL || !/^[a-f0-9]{64}$/.test(ownerKey || \"\")",
    "        || !/^[a-f0-9]{64}$/.test(staffPepper || \"\") || ownerKey === staffPepper) return raviReply(bad);",
    "",
    "    if (req.action === \"staff.login\" && typeof req.password === \"string\"",
    "        && typeof req.ownerKey === \"undefined\" && typeof req.deviceToken === \"undefined\" && !req.sessionDevice) {",
    "      // Read the password and role from the same snapshot without waiting for a data write.",
    "      const values = props.getProperties();",
    "      const snapshot = { getProperty: key => values[key] };",
    "      return raviReply(raviVerifyAccount(snapshot, staffPepper, req)",
    "        ? { ok: true, staffId: req.id, role: raviRole(snapshot, req.id) } : bad);",
    "    }",
    "",
    "    const lock = LockService.getScriptLock();",
    "    if (!lock.tryLock(5000)) return raviReply({ ok: false, reason: \"busy\" });",
    "    try {",
    "      if (req.action === \"device.enroll\") {",
    "        if (!raviDeviceShape(req) || !raviVerifyAccount(props, staffPepper, req)) return raviReply(bad);",
    "        if ([\"staff\", \"manager\"].includes(raviRole(props, req.id))) return raviReply({ ok: false, reason: \"owner-sets-pin\" });",
    "        const key = raviPinDeviceKey(staffPepper, req.id, req.deviceToken);",
    "        raviResetDevices(props, req.id);",
    "        const managedKey = \"owner-pin:\" + req.id;",
    "        props.setProperty(managedKey, JSON.stringify({ approved: true, account: props.getProperty(\"staff:\" + req.id), digest: raviStaffDigest(staffPepper, managedKey, req.pin), failures: 0, retryAfter: 0, windowEnd: 0 }));",
    "        props.setProperty(key, JSON.stringify({",
    "          account: props.getProperty(\"staff:\" + req.id),",
    "          pinHash: raviStaffDigest(staffPepper, key, req.pin),",
    "          expires: Date.now() + 90 * 24 * 60 * 60 * 1000,",
    "          failures: 0",
    "        }));",
    "        return raviReply({ ok: true });",
    "      }",
    "      const pinLogin = typeof req.deviceToken === \"string\";",
    "      const accountLogin = typeof req.ownerKey !== \"string\" && (pinLogin || typeof req.password === \"string\");",
    "      const pinError = pinLogin ? raviCheckPin(props, staffPepper, req) : \"\";",
    "      if (pinError) return raviReply({ ok: false, ...pinError });",
    "      const verified = pinLogin || (accountLogin && raviVerifyAccount(props, staffPepper, req));",
    "      const punchOutEpoch = verified ? props.getProperty(raviPunchOutEpochKey(req.id)) || \"\" : \"\";",
    "      if (verified) {",
    "        const key = /^[a-f0-9-]{36}$/.test(req.sessionDevice || \"\") ? \"session:\" + req.id + \":\" + req.sessionDevice : \"\";",
    "        const previous = key ? JSON.parse(props.getProperty(key) || \"null\") : null;",
    "        if (req.action === \"staff.login\" && [\"staff\",\"owner\"].includes(req.loginMode)) {",
    "          const owner = [\"primary\",\"co-owner\"].includes(raviRole(props, req.id));",
    "          if (owner !== (req.loginMode===\"owner\")) return raviReply({ok:false,reason:owner?\"choose-owner\":\"choose-staff\"});",
    "        }",
    "        if (req.action === \"device.end\") {",
    "          if (previous && !previous.revoked) {",
    "            const endedAt = Date.now();",
    "            props.setProperty(key, JSON.stringify({...previous, revoked:true, endedAt}));",
    "            if ([\"staff\",\"manager\"].includes(raviRole(props,req.id))) {",
    "              raviSaveStaffActivity(props,{id:req.id,events:[{uid:req.sessionDevice,kind:\"logout\",at:endedAt}]});",
    "            }",
    "          }",
    "          return raviReply({ok:true});",
    "        }",
    "        const shiftEnded = Boolean(punchOutEpoch && previous?.punchOutEpoch !== punchOutEpoch);",
    "        if (req.action !== \"staff.login\" && (previous?.revoked || shiftEnded)) {",
    "          return raviReply({ok:false,reason:\"revoked\",...(shiftEnded?{shiftEnded:true}:{})});",
    "        }",
    "        if (key && (req.action===\"staff.login\" || !previous || Date.now()-previous.lastSeen>60000)) {",
    "          const installation = /^[a-f0-9-]{36}$/.test(req.installation || \"\") ? req.installation : \"\";",
    "          const now = Date.now();",
    "          const record = {id:req.id,session:req.sessionDevice,label:String(req.deviceLabel||\"Device\").slice(0,40),",
    "            lastSeen:now,startedAt:previous?.startedAt||now,revoked:false,punchOutEpoch,installation};",
    "          props.setProperty(key, JSON.stringify(record));",
    "          if (req.action === \"staff.login\") {",
    "            const all=props.getProperties();",
    "            const old=Object.keys(all).filter(k=>k.startsWith(\"session:\"+req.id+\":\")&&k!==key)",
    "              .map(k=>[k,JSON.parse(all[k])]).sort((a,b)=>b[1].lastSeen-a[1].lastSeen);",
    "            for(const [i,[k,v]] of old.entries()) {",
    "              if (installation && v.installation === installation && !v.revoked) {",
    "                props.setProperty(k,JSON.stringify({...v,revoked:true,endedAt:now}));",
    "              } else if (i>=29 && now-v.lastSeen>86400000 && v.revoked) {",
    "                // Do not erase revocation markers for recent sessions.",
    "                if (now-v.lastSeen>30*86400000) props.deleteProperty(k);",
    "              } else if (i>=29 && now-v.lastSeen>86400000 && !v.revoked) props.deleteProperty(k);",
    "            }",
    "          }",
    "        }",
    "      }",
    "      if(req.action===\"inbox.state\"){",
    "        if(!verified)return raviReply(bad);",
    "        const key=\"inbox-state:\"+req.id, old=JSON.parse(props.getProperty(key)||\"{}\");",
    "        const union=(a,b)=>[...new Set([...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])].filter(x=>typeof x===\"string\"&&x.length<=160))].slice(-45);",
    "        const state={read:union(old.read,req.state?.read),cleared:union(old.cleared,req.state?.cleared)};",
    "        while(JSON.stringify(state).length>7500){if(state.read.length>state.cleared.length)state.read.shift();else state.cleared.shift();}if(JSON.stringify(old)!==JSON.stringify(state))props.setProperty(key,JSON.stringify(state));return raviReply({ok:true,state});",
    "      }",
    "      if(req.action===\"staff.message\"){",
    "        if(!verified||![\"staff\",\"manager\"].includes(raviRole(props,req.id))||(raviRole(props,req.id)===\"manager\"&&!raviPermissionsFor(props,req.id).shiftMessages))return raviReply(bad);",
    "        const note=String(req.note||\"\").trim();if(!note||note.length>300)return raviReply(bad);",
    "        const current=readBackup(), recipients=props.getKeys().filter(k=>k.startsWith(\"staff:\")).map(k=>k.slice(6)).filter(id=>[\"primary\",\"co-owner\"].includes(raviRole(props,id)));",
    "        const now=Date.now(), rows=recipients.map(recipient=>({uid:Utilities.getUuid(),kind:\"message\",note,amount:0,recipient,by:req.id,actorName:req.id,date:raviMessageDay(),updatedAt:now}));",
    "        current.shopEntries=[...(current.shopEntries||[]),...rows];writeBackup(current,true);return raviReply({ok:true,rows});",
    "      }",
    "      if(req.action===\"staff.shift\")return verified?raviChangeShift(req,props):raviReply(bad);",
    "      if(req.action.startsWith(\"ops.\"))return raviReply(verified?raviOpsAction(req,props,raviRole(props,req.id)):bad);",
    "      if(req.action.startsWith(\"bill.cancel.\")){",
    "        if(!verified)return raviReply({ok:false,reason:\"approval-invalid\"});",
    "        try{return raviReply(raviBillCancellation(req,props,staffPepper,raviRole(props,req.id)));}",
    "        catch(_){return raviReply({ok:false,reason:\"cancel-storage-error\"});}",
    "      }",
    "      if (req.action === \"staff.login\") return raviReply(verified",
    "        ? { ok: true, staffId: req.id, role: raviRole(props, req.id) } : bad);",
    "      if (req.action === \"staff.activity\") {",
    "        return raviReply(verified && [\"staff\", \"manager\", \"primary\", \"co-owner\"].includes(raviRole(props, req.id)) && raviSaveStaffActivity(props, req) ? { ok: true } : bad);",
    "      }",
    "      if (req.action === \"staff.sync\") return verified ? raviStaffSync(req,punchOutEpoch) : raviReply({ ok: false, reason: \"revoked\" });",
    "      if (req.action.startsWith(\"manager.\") && req.action !== \"manager.permissions\" && req.action !== \"manager.promote\" && req.action !== \"manager.demote\") {",
    "        if (!verified || raviRole(props, req.id) !== \"manager\") return raviReply(bad);",
    "        return raviManagerAction(req, props);",
    "      }",
    "      if (req.action === \"owner.credential.change\") {",
    "        if (!verified || ![\"primary\", \"co-owner\"].includes(raviRole(props, req.id))) return raviReply(bad);",
    "        if (req.kind === \"pin\" && /^\\d{4}$/.test(req.newPin || \"\")) {",
    "          raviResetDevices(props, req.id);",
    "          const key = \"owner-pin:\" + req.id;",
    "          props.setProperty(key, JSON.stringify({ approved: true, account: props.getProperty(\"staff:\" + req.id), digest: raviStaffDigest(staffPepper, key, req.newPin), failures: 0, retryAfter: 0, windowEnd: 0 }));",
    "        } else if (req.kind === \"password\" && /^[A-Za-z0-9_-]{24}$/.test(req.newPassword || \"\")) {",
    "          props.setProperty(\"staff:\" + req.id, raviStaffDigest(staffPepper, req.id, req.newPassword));",
    "          raviResetDevices(props, req.id);",
    "        } else return raviReply(bad);",
    "        return raviReply({ ok: true });",
    "      }",
    "",
    "      const primaryId = props.getProperty(\"RAVI_PRIMARY_ID\");",
    "      if (req.action === \"owner.bootstrap\" && raviEqual(req.ownerKey, ownerKey)) {",
    "        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(req.id || \"\") || !/^[A-Za-z0-9_-]{24}$/.test(req.password || \"\")) return raviReply(bad);",
    "        const key = \"staff:\" + req.id;",
    "        const digest = raviStaffDigest(staffPepper, req.id, req.password);",
    "        if (primaryId) return raviReply(primaryId === req.id && raviEqual(digest, props.getProperty(key))",
    "          ? { ok: true } : { ok: false, reason: \"revoked\" });",
    "        if (props.getProperty(key)) return raviReply({ ok: false, reason: \"exists\" });",
    "        props.setProperties({ [key]: digest, RAVI_PRIMARY_ID: req.id });",
    "        return raviReply({ ok: true });",
    "      }",
    "      const role = accountLogin",
    "        ? (verified ? raviRole(props, req.id) : \"staff\")",
    "        : (!primaryId && raviEqual(req.ownerKey, ownerKey) ? \"primary\" : \"staff\");",
    "      if (role === \"staff\" || role === \"manager\") return raviReply(accountLogin || (primaryId && raviEqual(req.ownerKey, ownerKey))",
    "        ? { ok: false, reason: \"revoked\" } : bad);",
    "      if (req.action === \"manager.permissions\") {",
    "        const permissions = raviManagerPermissions(req.permissions);",
    "        if(req.target){if(raviRole(props,req.target)!==\"manager\"||!props.getProperty(\"staff:\"+req.target)||props.getProperty(\"revoked:\"+req.target))return raviReply(bad);props.setProperty(\"manager-permissions:\"+req.target,JSON.stringify(permissions));}",
    "        else props.setProperty(\"RAVI_MANAGER_PERMISSIONS\", JSON.stringify(permissions));",
    "        return raviReply({ ok: true, permissions });",
    "      }",
    "      if(req.action===\"device.list\"){",
    "        const all = props.getProperties(), now = Date.now();",
    "        const devices = Object.keys(all).filter(k => k.startsWith(\"session:\")).map(k=>JSON.parse(all[k]))",
    "          .filter(d => d.id && d.lastSeen > now-30*86400000).sort((a,b)=>b.lastSeen-a.lastSeen);",
    "        const recent=[],history=[],seen=new Set();",
    "        for(const {punchOutEpoch,installation,...d} of devices) {",
    "          const epoch=all[raviPunchOutEpochKey(d.id)];",
    "          const revoked=!!(d.revoked || (epoch && punchOutEpoch!==epoch) || all[\"revoked:\"+d.id] || !all[\"staff:\"+d.id]);",
    "          const group=d.id+\":\"+(installation||d.session);",
    "          const current=d.session===req.sessionDevice && d.id===req.id;",
    "          const historical=revoked || seen.has(group) || (!current && now-d.lastSeen>5*60000);",
    "          const item={...d,revoked,current,historical,code:(installation||d.session).slice(0,6).toUpperCase()};",
    "          if(!historical) { recent.push(item); seen.add(group); } else history.push(item);",
    "        }",
    "        return raviReply({ok:true,devices:recent.concat(history).slice(0,100)});",
    "      }",
    "      if(req.action===\"device.logout\"){",
    "        if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(req.target||\"\")||! /^[a-f0-9-]{36}$/.test(req.sessionDeviceTarget||\"\")||req.target===req.id||(role!==\"primary\"&&[\"primary\",\"co-owner\"].includes(raviRole(props,req.target))))return raviReply(bad);",
    "        const key=\"session:\"+req.target+\":\"+req.sessionDeviceTarget,d=JSON.parse(props.getProperty(key)||\"null\");if(!d)return raviReply(bad);props.setProperty(key,JSON.stringify({...d,revoked:true,endedAt:Date.now()}));return raviReply({ok:true});",
    "      }",
    "      if (req.action === \"owner.check\") return raviReply({ ok: true, role, canBootstrap: !accountLogin });",
    "      if (req.action.startsWith(\"storage.\")) {",
    "        if (role !== \"primary\") return raviReply({ok:false,reason:\"storage-owner\"});",
    "        if (req.action === \"storage.configure\") return raviReply(raviStorageConfigure(req,props));",
    "        if (req.action === \"storage.status\") return raviReply(raviStorageStatus(props));",
    "        if (req.action === \"storage.history\") return raviReply(raviStorageHistory());",
    "        if (req.action === \"storage.restore\") return raviReply(raviRestoreMissing(req));",
    "        if (req.action === \"storage.backup\") return raviReply({ok:true,data:readBackup()});",
    "        return raviReply(bad);",
    "      }",
    "      if (req.action === \"exports.xlsx\") {",
    "        if (role !== \"primary\") return raviReply(bad);",
    "        const exportLock = LockService.getUserLock();",
    "        if (!exportLock.tryLock(1)) return raviReply({ ok: false, reason: \"busy\" });",
    "        try {",
    "          const filename = raviExportWorkbook(readBackup(), props);",
    "          return raviReply({ ok: true, filename });",
    "        } finally { exportLock.releaseLock(); }",
    "      }",
    "      if (req.action === \"exports.configure\") {",
    "        if (role !== \"primary\") return raviReply(bad);",
    "        if (props.getProperty(\"RAVI_STORAGE_MANAGED\")===\"1\") return raviReply({ok:false,reason:\"storage-confirm\"});",
    "        const tabs = Array.isArray(req.tabs) ? [...new Set(req.tabs)] : [];",
    "        if (!tabs.length || tabs.some(tab => ![\"bills\", \"expenses\", \"attendance\", \"stock\", \"advances\"].includes(tab))) return raviReply(bad);",
    "        const current = readBackup();",
    "        const shopName = String(current.settings?.name || req.shopName || \"RAVI POS\").trim().slice(0,60) || \"RAVI POS\";",
    "        let folder;",
    "        if (req.folderId) {",
    "          if (!/^[A-Za-z0-9_-]{10,120}$/.test(req.folderId)) return raviReply(bad);",
    "          folder = DriveApp.getFolderById(req.folderId);",
    "        } else {",
    "          const savedId = current.exportSettings?.folderId || props.getProperty(\"RAVI_CREATED_EXPORT_FOLDER\");",
    "          folder = savedId ? DriveApp.getFolderById(savedId) : DriveApp.createFolder(shopName + \" · RAVI POS\");",
    "          props.setProperty(\"RAVI_CREATED_EXPORT_FOLDER\", folder.getId());",
    "        }",
    "        const autoExcel = req.autoExcel === true;",
    "        if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === \"raviRefreshExcel\")) {",
    "          ScriptApp.newTrigger(\"raviRefreshExcel\").timeBased().everyMinutes(5).create();",
    "        }",
    "        current.exportSettings = { folderId: folder.getId(), tabs, autoExcel, backgroundReports: true };",
    "        delete current.empty;",
    "        writeBackup(current, false);",
    "        return raviReply({ ok: true, folderName: folder.getName(), folderId: folder.getId() });",
    "      }",
    "      if (req.action === \"backup.read\") return raviReply({ ok: true, ...raviOwnerPage(req, readBackup(), role) });",
    "      if (req.action === \"staff.list\") {",
    "        const ids = props.getKeys().filter(key => key.startsWith(\"staff:\")).map(key => key.slice(6)).sort();",
    "        const roles = Object.fromEntries(ids.map(id => [id, raviRole(props, id)]));",
    "        const revokedIds = ids.filter(id => props.getProperty(\"revoked:\" + id));",
    "        const pendingPins = role === \"primary\" ? ids.filter(id => {",
    "          const pin = JSON.parse(props.getProperty(\"staff-pin:\" + id) || \"null\");",
    "          return [\"staff\", \"manager\"].includes(roles[id]) && pin && !pin.approved;",
    "        }) : [];",
    "        return raviReply({ ok: true, ids, roles, canManageOwners: role === \"primary\", pendingPins, revokedIds, managerOverrides:Object.fromEntries(ids.filter(id=>roles[id]===\"manager\"&&props.getProperty(\"manager-permissions:\"+id)).map(id=>[id,raviPermissionsFor(props,id)])), managerPermissions: raviManagerPermissions(JSON.parse(props.getProperty(\"RAVI_MANAGER_PERMISSIONS\") || \"{}\")), activeCount: raviActiveMemberCount(props), memberLimit: RAVI_MEMBER_LIMIT, teamAccess: true, staffDelete: true });",
    "      }",
    "      if (req.action === \"backup.write\" && req.data && typeof req.data === \"object\" && !Array.isArray(req.data)) {",
    "        const data = req.data;",
    "        if (accountLogin) {",
    "          for (const row of data.bills || []) { if (row.actorName === req.id || row.billedBy === req.id) { row.actorName = req.id; row.billedBy = req.id; } }",
    "        }",
    "        const clearedMessages = new Set(role === \"primary\" && Array.isArray(data.clearMessages) ? data.clearMessages.slice(0, 100) : []);",
    "        delete data.clearMessages;",
    "        delete data.authUsers;",
    "        delete data.deletedUserIds;",
    "        delete data.exportSettings;",
    "        const stockAlerts = data.stockAlerts;",
    "        if (typeof stockAlerts?.updates === \"boolean\" && typeof stockAlerts.expiry === \"boolean\"",
    "          && Number.isSafeInteger(stockAlerts.updatedAt) && stockAlerts.updatedAt > 0) {",
    "          data.stockAlerts = { updates: stockAlerts.updates, expiry: stockAlerts.expiry, expiryDays:[1,3,7].includes(stockAlerts.expiryDays)?stockAlerts.expiryDays:1, lowThreshold:Number.isInteger(stockAlerts.lowThreshold)?Math.max(0,Math.min(1000,stockAlerts.lowThreshold)):5, thresholds:Object.fromEntries(Object.entries(stockAlerts.thresholds||{}).filter(([id,v])=>/^\\d+$/.test(id)&&Number.isInteger(v)&&v>=0&&v<=1000).slice(0,500)), updatedAt: stockAlerts.updatedAt };",
    "        } else delete data.stockAlerts;",
    "        const preferences = data.billingPreferences;",
    "        if (typeof preferences?.whatsAppPdf !== \"boolean\" || !Number.isSafeInteger(preferences.updatedAt) || preferences.updatedAt <= 0) {",
    "          delete data.billingPreferences;",
    "        } else {",
    "          data.billingPreferences = { whatsAppPdf: preferences.whatsAppPdf, updatedAt: preferences.updatedAt };",
    "        }",
    "        const preset = raviAppearancePreset(data.shopAppearance);",
    "        if (preset) data.shopAppearance=preset; else delete data.shopAppearance;",
    "        if (!/^TakenCafe_AutoBackup_\\d{4}-\\d{2}-\\d{2}\\.json$/.test(data.backupFileName || \"\")) delete data.backupFileName;",
    "        if(data.settings && typeof data.settings===\"object\" && !Array.isArray(data.settings)){",
    "          for(const key of [\"fssai\",\"receiptFooter\"])if(key in data.settings){if(typeof data.settings[key]!==\"string\")delete data.settings[key];else data.settings[key]=data.settings[key].slice(0,key===\"fssai\"?40:120);}",
    "          if(\"receiptLogo\" in data.settings && (typeof data.settings.receiptLogo!==\"string\"||data.settings.receiptLogo.length>70000||(data.settings.receiptLogo!==\"\"&&!/^data:image\\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data.settings.receiptLogo))))delete data.settings.receiptLogo;",
    "          for(const key of [\"receiptQr\",\"holdBills\",\"kitchenOrder\"])if(key in data.settings&&typeof data.settings[key]!==\"boolean\")delete data.settings[key];",
    "        }",
    "        const current = readBackup();",
    "        const rejectedBills = [];",
    "        if (Array.isArray(data.bills)) {",
    "          if (req.stationV6 === true) data.bills = raviAcceptSales(current, data.bills, rejectedBills);",
    "          else { const reason = raviPlatformConflict(current,data.bills); if (reason) return raviReply({ok:false,reason}); }",
    "        }",
    "        delete data.ops;delete data.opsConfig;delete data.opsEntries;delete data.opsOrders;delete data.opsConfigHistory;delete data.opsDiscountApprovals;",
    "        delete data.billCancellations;",
    "        delete data.deletedBillIds; // New cancellation flow preserves bills; legacy tombstones already stored remain.",
    "        if (Array.isArray(data.attendance)) {",
    "          const existingShiftIds = new Set((current.attendance || []).map(a => a.uid));",
    "          data.attendance = data.attendance.filter(a => a.loginPunch !== true || existingShiftIds.has(a.uid))",
    "            .map(({punchOutSignout,...row}) => row);",
    "        }",
    "        if(Array.isArray(data.majorActions))data.majorActions=data.majorActions.filter(a=>a&&typeof a.uid===\"string\"&&a.uid.length<=80&&typeof a.action===\"string\"&&a.action.length<=300&&typeof a.actorName===\"string\"&&Number.isSafeInteger(a.at)).slice(-1000);",
    "        if (Array.isArray(data.shopEntries)) {",
    "          const known = new Set((current.shopEntries || []).map(row => row.uid));",
    "          data.shopEntries = data.shopEntries.filter(row => row && typeof row.uid === \"string\" && !known.has(row.uid)",
    "            && /^[a-f0-9-]{36}$/.test(row.uid) && typeof row.date === \"string\" && row.date.length <= 16",
    "            && Number.isSafeInteger(row.updatedAt) && row.updatedAt > 0 && typeof row.by === \"string\" && row.by.length <= 120",
    "            && typeof row.note === \"string\" && row.note.length <= 300",
    "            && (row.kind !== \"advance\" || role === \"primary\")",
    "            && (row.kind === \"message\" ? Boolean(row.note.trim()) : Number.isFinite(row.amount) && (row.amount > 0 || (row.kind===\"cash\"&&row.movement===\"closing\"&&row.amount===0)) && row.amount <= 100000000)",
    "            && (row.kind === \"stock\" ? raviValidStockDates(row) && Number.isSafeInteger(row.amount) && row.amount <= 1000000 && Boolean(row.note.trim())",
    "              : row.kind === \"cash\" ? Boolean(row.note.trim()) && (!row.movement||[\"deposit\",\"withdrawal\",\"closing\"].includes(row.movement))",
    "              : [\"message\", \"advance\"].includes(row.kind) && /^[a-z0-9][a-z0-9._-]{2,31}$/.test(row.recipient || \"\")",
    "                && props.getProperty(\"staff:\" + row.recipient) && [\"staff\", \"manager\"].includes(raviRole(props, row.recipient)) && !props.getProperty(\"revoked:\" + row.recipient)));",
    "          data.shopEntries = data.shopEntries.map(row => {",
    "            const { seenAt, clearedAt, ...entry } = row;",
    "            return entry;",
    "          });",
    "        } else delete data.shopEntries;",
    "        const merged = raviMergeBackup(current, data);raviOpsCloseBilledOrders(merged);",
    "        const today = raviMessageDay();",
    "        if (merged.shopEntries) merged.shopEntries = merged.shopEntries",
    "          .map(row => raviMessageToday(row, today) && clearedMessages.has(row.uid) ? { ...row, clearedAt: Date.now() } : row);",
    "        const fields = new Set([...Object.keys(current), ...Object.keys(merged)]);",
    "        fields.delete(\"syncedAt\");",
    "        const changed = [...fields].some(field => current[field] !== merged[field] && JSON.stringify(current[field]) !== JSON.stringify(merged[field]));",
    "        if (changed || props.getProperty(\"RAVI_SHEET_DIRTY\")) writeBackup(merged, true);",
    "        const reportPending=props.getProperty(\"RAVI_SHEET_DIRTY\")===\"1\"||props.getProperty(\"RAVI_REPORT_REVISION\")!==props.getProperty(\"RAVI_REPORT_EXPORTED_REVISION\");",
    "        return raviReply({ ok: true, reportPending, rejectedBills, ...raviOwnerPage(req, merged, role), messageLifecycle: true, staffActivity: JSON.parse(props.getProperty(\"RAVI_STAFF_ACTIVITY\") || \"[]\") });",
    "      }",
    "",
    "      const target = accountLogin ? req.target : req.id;",
    "      if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(target || \"\")) return raviReply(bad);",
    "      const key = \"staff:\" + target;",
    "      const targetRole = raviRole(props, target);",
    "      const revokedKey = \"revoked:\" + target;",
    "      if (req.action === \"staff.delete\") {",
    "        if (![\"staff\", \"manager\"].includes(targetRole) || !props.getProperty(key) || !props.getProperty(revokedKey)) return raviReply(bad);",
    "        // Keep a reservation under revokedKey so old clients cannot recreate this ID.",
    "        // Remove only credentials and role markers, never bills, attendance, or historical activity.",
    "        raviResetDevices(props, target);",
    "        props.deleteProperty(\"staff-pin:\" + target);",
    "        props.deleteProperty(\"manager:\" + target);",
    "        props.deleteProperty(\"manager-permissions:\"+target);",
    "        props.deleteProperty(key);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"staff.restore\" && [\"staff\", \"manager\"].includes(targetRole) && props.getProperty(key)) {",
    "        if (props.getProperty(revokedKey) && raviActiveMemberCount(props) >= RAVI_MEMBER_LIMIT) {",
    "          return raviReply({ ok: false, reason: \"member-limit\" });",
    "        }",
    "        props.deleteProperty(revokedKey);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (props.getProperty(revokedKey)) return raviReply(bad);",
    "      if (req.action === \"staff.pin.set\") {",
    "        if (role !== \"primary\" || ![\"staff\", \"manager\"].includes(targetRole) || !/^\\d{4}$/.test(req.assignedPin || \"\")) return raviReply(bad);",
    "        const created = !props.getProperty(key);",
    "        if (created) {",
    "          if (raviActiveMemberCount(props) >= RAVI_MEMBER_LIMIT) return raviReply({ ok: false, reason: \"member-limit\" });",
    "          if (!/^[A-Za-z0-9_-]{24}$/.test(req.recoveryPassword || \"\")) return raviReply(bad);",
    "          props.setProperty(key, raviStaffDigest(staffPepper, target, req.recoveryPassword));",
    "        }",
    "        const pinKey = \"staff-pin:\" + target;",
    "        const digest = raviStaffDigest(staffPepper, pinKey, req.assignedPin);",
    "        const changed = !raviEqual(JSON.parse(props.getProperty(pinKey) || \"null\")?.digest, digest);",
    "        if (changed) {",
    "          raviResetDevices(props, target);",
    "          props.setProperty(pinKey, JSON.stringify({ digest, approved: false, failures: 0, retryAfter: 0 }));",
    "        }",
    "        return raviReply({ ok: true, installed: changed, created });",
    "      }",
    "      if (req.action === \"staff.pin.approve\") {",
    "        if (role !== \"primary\" || ![\"staff\", \"manager\"].includes(targetRole) || !props.getProperty(key)) return raviReply(bad);",
    "        const pinKey = \"staff-pin:\" + target;",
    "        const pin = JSON.parse(props.getProperty(pinKey) || \"null\");",
    "        if (!pin) return raviReply(bad);",
    "        props.setProperty(pinKey, JSON.stringify({ ...pin, approved: true }));",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"staff.revoke\" && [\"staff\", \"manager\"].includes(targetRole) && props.getProperty(key)) {",
    "        props.setProperty(revokedKey, \"1\");",
    "        raviResetDevices(props, target);",
    "        return raviReply({ ok: true });",
    "      }",
    "      const password = accountLogin ? req.newPassword : req.password;",
    "      if (req.action === \"staff.create\" && /^[A-Za-z0-9_-]{24}$/.test(password || \"\")) {",
    "        const digest = raviStaffDigest(staffPepper, target, password);",
    "        const existing = props.getProperty(key);",
    "        if (existing && !raviEqual(existing, digest)) return raviReply({ ok: false, reason: \"exists\" });",
    "        if (!existing && raviActiveMemberCount(props) >= RAVI_MEMBER_LIMIT) return raviReply({ ok: false, reason: \"member-limit\" });",
    "        props.setProperty(key, digest);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (role !== \"primary\" || !props.getProperty(key) || targetRole === \"primary\") return raviReply(bad);",
    "      if (req.action === \"staff.password.reset\") {",
    "        if (!/^[A-Za-z0-9_-]{24}$/.test(password || \"\")) return raviReply(bad);",
    "        props.setProperty(key, raviStaffDigest(staffPepper, target, password));",
    "        raviResetDevices(props, target);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"manager.promote\" && targetRole === \"staff\") {",
    "        props.setProperty(\"manager:\" + target, \"1\");",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"manager.demote\" && targetRole === \"manager\") {",
    "        props.deleteProperty(\"manager:\" + target);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"owner.promote\") {",
    "        props.deleteProperty(\"manager:\" + target);",
    "        props.setProperty(\"co-owner:\" + target, \"1\");",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"owner.demote\") {",
    "        props.deleteProperty(\"co-owner:\" + target);",
    "        return raviReply({ ok: true });",
    "      }",
    "      if (req.action === \"owner.transfer\") {",
    "        props.deleteProperty(\"co-owner:\" + target);",
    "        if (primaryId && primaryId !== target) props.setProperty(\"co-owner:\" + primaryId, \"1\");",
    "        props.deleteProperty(\"manager:\" + target);",
    "        props.setProperty(\"RAVI_PRIMARY_ID\", target);",
    "        return raviReply({ ok: true });",
    "      }",
    "      return raviReply(bad);",
    "    } finally {",
    "      lock.releaseLock();",
    "    }",
    "  } catch (_) {",
    "    return raviReply(bad);",
    "  }",
    "}"
  ].join("\n");

  const validEndpoint = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

  function endpointUrl(raw) {
    if (!validEndpoint.test(raw)) {
      throw Error("Enter your shop’s Google Apps Script /exec link.");
    }
    return raw;
  }

  const protocolCache = new Map();

  async function fetchCloudJson(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      const data = await response.json().catch(error => {
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      return { ok: response.ok, data };
    } catch (error) {
      if (controller.signal.aborted) {
        throw Error("The shop server took too long to respond. Try again.");
      }
      if (error instanceof TypeError || error.name === "AbortError") {
        throw Error(navigator.onLine
          ? "Could not reach the shop server. Check your internet connection and try again."
          : "You’re offline. Connect to the internet and try again.");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function request(raw, action, fields) {
    const endpoint = endpointUrl(raw);
    const requestDevice = action === "staff.login" ? crypto.randomUUID() : sessionDevice;
    let entry = protocolCache.get(endpoint);
    if (!entry || entry.expires <= Date.now()) {
      entry = { expires: Date.now() + 60000, promise: (async () => {
        const { ok, data: info } = await fetchCloudJson(endpoint + "?raviProtocol=1", { cache: "no-store" }, 20000);
        if (!ok || !info) throw Error("The shop link did not return a valid response. Ask the Owner to check the Apps Script link.");
        if (info.protocol !== protocol) {
          throw Error("The owner must deploy the updated RAVI Apps Script for this link.");
        }
        return info;
      })() };
      protocolCache.set(endpoint, entry);
    }
    let info;
    try {
      info = await entry.promise;
    } catch (error) {
      if (protocolCache.get(endpoint) === entry) protocolCache.delete(endpoint);
      throw error;
    }
    if (info.stationV6) supportedStations.add(endpoint);
    if (action==="device.end" && !info.stationV6) return {};
    if (action === "staff.activity" && info.staffActivity !== true) {
      return { unsupported: true };
    }
    if (action === "staff.password.reset" && info.accountPasswordReset !== true) {
      protocolCache.delete(endpoint);
      throw Error("Deploy the latest RAVI Apps Script, then try the password reset again.");
    }
    if (action.startsWith("staff.pin.") && info.ownerStaffPin !== true) {
      throw Error("Deploy the Owner-managed Staff PIN update first.");
    }
    if ((action === "device.enroll" || fields.deviceToken) && info.devicePin !== true) {
      throw Error("The shop owner must deploy the PIN update before you can use a PIN.");
    }
    if ((action.startsWith("manager.") || action === "owner.credential.change") && !info.teamAccess) throw Error("Deploy the updated Team Access Apps Script first.");
    if((action==="staff.shift"||action==="staff.message"||action==="inbox.state"||action.startsWith("device.list")||action==="device.logout"||(action==="manager.permissions"&&fields.target))&&!info.advancedTeam)throw Error("Deploy the latest RAVI Apps Script before using this feature.");
    if(action.startsWith("ops.")&&info.operationsV1!==true){protocolCache.delete(endpoint);throw Error("Deploy the latest RAVI Code.gs for optional features.");}
    if(action.startsWith("bill.cancel.")&&info.cancellationV1!==true){protocolCache.delete(endpoint);throw Error("Deploy the latest RAVI Code.gs for bill cancellation.");}
    if(action.startsWith("storage.") && info.storageV2!==true){protocolCache.delete(endpoint);throw Error("Deploy the latest RAVI Code.gs to manage live storage.");}
    const options = {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ protocol, action, ...fields, stationV6:true, installation:installationId(endpoint), sessionDevice: requestDevice, deviceLabel: DEVICE_LABEL })
    };
    const timeoutMs = action === "storage.configure" ? 60000 : action === "staff.login" ? 30000 : 15000;
    let ok, result;
    // A busy response happens before the server handles the request, so only that result is safe to retry.
    for (const delay of [0, 350, 800, 1600]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 150));
      ({ ok, data: result } = await fetchCloudJson(endpoint, options, timeoutMs));
      if (!result || typeof result !== "object" || Array.isArray(result)) {
        throw Error("The shop server returned an invalid response. Try again.");
      }
      if (result?.reason !== "busy") break;
    }
    if (!ok || result.ok !== true) {
      const opsErrors={"ops-conflict":"Settings changed on another device or settlement already exists. Sync and try again.","ops-disabled":"This optional feature is disabled.","ops-balance":"Amount exceeds the outstanding balance.","table-busy":"Table is already occupied or no longer available.","discount-unapproved":"A bill needs Owner discount approval; the local bill is retained.","invalid-backup":"Backup is unavailable or belongs to a different shop."};Object.assign(opsErrors,{
        "supplier-invoice-required":"Enter a supplier, a unique invoice number and a positive purchase amount.",
        "supplier-invoice-exists":"This supplier invoice is already recorded. Refresh the invoices before trying again.",
        "supplier-payment-details":"Enter a payment method and reference.",
        "supplier-payment-reference":"This payment reference is already recorded for the invoice.",
        "platform-overhead-details":"Enter the allocated amount and how it was calculated."
      });
      if(opsErrors[result?.reason])throw Error(opsErrors[result.reason]);
      const cancelErrors={"approval-invalid":"Enter your current online Owner PIN or online password. If locked, wait 15 minutes. Do not enter the 64-character Owner key.","cancel-storage-error":"Cancellation could not be verified in Drive. Sync now and check the bill status before retrying.","bill-missing":"Bill must be synced and belong to your account.","cancel-state":"This bill already changed. Sync and check status."};if(cancelErrors[result?.reason])throw Error(cancelErrors[result.reason]);
      const storageErrors={"storage-owner":"Only the primary Owner can manage live storage.","storage-invalid":"Invalid folder ID or report settings.","storage-access":"The script owner cannot access this Drive folder.","storage-conflict":"This folder already contains POS data. Choose a new empty folder.","storage-confirm":"Confirm storage migration first.","storage-verify":"Storage could not be verified. Refresh active storage status; the previous folder is retained."};
      if(storageErrors[result?.reason])throw Error(storageErrors[result.reason]);
      const platformErrors={"platform-bill":"Invalid, missing or cancelled online order. Refresh cloud data.","platform-duplicate":"This platform order ID already exists on the shop server. Do not enter it again; retain the local record and contact the owner to reconcile the duplicate.","platform-fees-exist":"Fees have already been recorded. Refresh the report.","platform-fees-required":"Record platform deductions first.","platform-fees":"Deductions cannot exceed the bill total.","platform-balance":"Settlement must be positive and cannot exceed the outstanding amount.","platform-reference":"This settlement reference is already recorded for this bill."};
      if(platformErrors[result?.reason])throw Error(platformErrors[result.reason]);
      if(action.startsWith("bill.cancel.")&&!result?.reason)throw Error("Cancellation could not be completed. Sync and check bill status, then verify the current online Owner credentials.");
      if (result?.reason === "exists") throw Error("That Staff ID already exists. Deactivate it before replacing the password.");
      if (result?.reason === "revoked") {
        const error = Error(result.shiftEnded ? "Shift ended. Sign in to start again." : "Online access changed. Sign in again.");
        error.revoked = true;
        throw error;
      }
      if (result?.reason === "choose-owner") throw Error("Choose Owner Login for this account.");
      if (result?.reason === "choose-staff") throw Error("Choose Staff Login for this account.");
      if (result?.reason === "pending-approval") throw Error("Ask the Owner to approve your staff PIN, then tap Login again.");
      if (result?.reason === "pin-locked") throw Error("Too many incorrect PINs. Try again later or ask the Owner to reset your PIN.");
      if (result?.reason === "owner-sets-pin") throw Error("Ask the primary Owner to set your Staff PIN.");
      if (result?.reason === "pin-invalid") throw Error("Incorrect 4-digit PIN.");
      if (result?.reason === "pin-reset") {
        const error = Error("This PIN is unavailable for this account. If you’re an Owner or Co-owner, sign in with your online password.");
        error.revoked = true;
        throw error;
      }
      if (result?.reason === "member-limit") throw Error("This shop has reached its active member limit. Deactivate a staff account to free a slot.");
      if(result?.reason==="shift-active")throw Error("Already punched in on another device. Punch out the existing shift first.");
      if(result?.reason==="shift-missing")throw Error("Shift is already closed or unavailable. Sync and try again.");
      if (result?.reason === "permission-denied") throw Error("Manager access is disabled.");
      if (result?.reason === "busy") throw Error("The shop server is busy. Please try again.");
      if (action === "staff.shift") throw Error("Could not confirm the shift change. Sync and try again.");
      throw Error(action === "staff.login" ? "Invalid Staff ID or password." : "Owner access was rejected. Check your owner key.");
    }
    if (action === "staff.login") sessionDevice = requestDevice;
    return result;
  }

  function isOwner() {
    return sessionStorage.getItem("tc_session_logged") === "1" && getLoggedAccount().role === "Owner";
  }

  async function owner(endpoint, action, fields = {}) {
    if (!isOwner() || !ownerConnection || ownerConnection.endpoint !== endpoint) {
      throw Error("Save the owner key for this shop link first.");
    }
    const connection = ownerConnection;
    const { id: target, password: newPassword, ...payload } = fields;
    try {
      return await request(endpoint, action, connection.id
        ? { ...payload, target, newPassword, id: connection.id, ...connection.credentials }
        : { ...fields, ownerKey: connection.key });
    } catch (error) {
      if (connection === ownerConnection && error.revoked) {
        ownerConnection = undefined;
        if (connection.id) logoutApp();
      }
      throw error;
    }
  }

  function pinDevices() {
    const devices = safeStorageGet("tc_pin_devices", []);
    return Array.isArray(devices) ? devices : [];
  }

  function deviceTokenFor(endpoint, id) {
    return pinDevices().find(device => device.endpoint === endpoint && device.id === id)?.token;
  }

  async function staff(endpoint, id, secret, method, loginMode="owner") {
    if (!staffId.test(id)) throw Error("Use the online Login ID exactly as your Owner created it, without spaces.");
    let credentials;
    if (method === "pin") {
      if (!/^\d{4}$/.test(secret)) throw Error("Enter your 4-digit PIN.");
      const deviceToken = deviceTokenFor(endpoint, id) || newPinToken(endpoint, id);
      credentials = { deviceToken, pin: secret };
    } else {
      if (!/^[A-Za-z0-9_-]{24}$/.test(secret)) {
        throw Error("Enter your 4-digit PIN or your generated online password.");
      }
      credentials = { password: secret };
    }
    const result = await request(endpoint, "staff.login", { id, ...credentials, loginMode });
    if (result.staffId !== id) throw Error("The shop returned an invalid sign-in response.");
    return { ...result, credentials };
  }

  function newPinToken(endpoint, id) {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    const records = pinDevices().filter(record => record.endpoint !== endpoint || record.id !== id);
    if (!safeStorageSet("tc_pin_devices", [...records, { endpoint, id, token }])) {
      throw Error("Could not save this device's PIN registration.");
    }
    return token;
  }

  async function enrollPin(endpoint, id, password, pin) {
    const token = deviceTokenFor(endpoint, id) || newPinToken(endpoint, id);
    await request(endpoint, "device.enroll", { id, password, deviceToken: token, pin });
  }

  function ownerSyncSession() {
    const connection = ownerConnection;
    return () => ownerConnected() && ownerConnection === connection;
  }

  function ownerConnected() {
    return isOwner() && ownerConnection?.endpoint === settings.gdriveUrl;
  }

  function refreshOwnerPanel() {
    const allowed = isOwner();
    byId("cloudStaffPanel").hidden = !ownerConnected();
    if (!ownerConnected()) {
      byId("coOwnerControls").hidden = true;
      byId("coOwnerCandidate").replaceChildren(new Option("Select account", ""));
      byId("teamOwners").replaceChildren();
      byId("coOwnerFeedback").textContent = "";
    }
    updateMessageAlertButton();
    if (ownerConnected() && activeTabName === "staff") loadEntryStaff();
    const setup = byId("cloudOwnerSetup");
    setup.hidden = !allowed || isOnlineOwner();
    const connect = byId("connectOnlineOwner");
    connect.hidden = !allowed || ownerConnected();
    if (connect.hidden) {
      connect.open = false;
      byId("connectOnlineOwnerForm").reset();
      byId("connectOwnerStatus").textContent = "";
    }
    if (allowed && !ownerConnected()) {
      showOwnerSyncStatus("setup", "Connect your online Owner account to start automatic sync.");
    } else if (!allowed) {
      setup.open = false;
      showOwnerSyncStatus("setup", "Sign in as Owner to sync.");
      byId("cloudSetupResult").textContent = "";
    }
    byId("onlineOwnerActivation").hidden = !allowed || !ownerConnection?.canBootstrap;
    if (!allowed || isOnlineOwner()) {
      byId("onlineOwnerId").value = "";
      byId("onlineOwnerPassword").value = "";
      byId("onlineOwnerPasswordRow").hidden = true;
    }
    byId("gdriveUrlInput").readOnly = isOnlineOwner();
    if (!allowed) {
      ownerConnection = undefined;
      byId("cloudOwnerKey").value = "";
      byId("generatedOwnerKey").value = "";
      byId("generatedStaffPepper").value = "";
      byId("cloudStaffPassword").value = "";
      byId("cloudStaffPassword").hidden = true;
      byId("cloudStaffList").replaceChildren();
      byId("assignedStaffPin").value = "";
      byId("cloudStaffResult").textContent = "";
    }
    updateUserAccountForm();
  }

  function isOnlineOwner() {
    return Boolean(ownerConnection?.id);
  }

  function startOnlineOwner(endpoint, id, credentials, role) {
    ownerConnection = { endpoint, id, credentials, role };
    settings.gdriveUrl = endpoint;
    byId("gdriveUrlInput").value = endpoint;
    safeStorageSet("tc_staff_shop", endpoint);
    safeStorageSet("tc_recent_online_owner", { endpoint, id });
    safeStorageSet("tc_login_role", "owner");
    byId("loginMode").value = "owner";
    safeStorageSet("tc_settings", settings);
    staffConnection = { endpoint, id, credentials };
    clearTimeout(staffExpiry);
    staffExpiry = setTimeout(() => logoutApp(), 8 * 60 * 60 * 1000);
  }

  function activityQueue() {
    return safeStorageGet("tc_staff_activity_queue", []);
  }

  function recordStaffActivity(connection, kind) {
    const { endpoint, id } = connection;
    const queue = activityQueue().concat({ endpoint, id, kind, uid: crypto.randomUUID(), at: Date.now() });
    safeStorageSet("tc_staff_activity_queue", queue.slice(-100));
    void flushStaffActivity(connection);
  }

  async function flushStaffActivity(connection) {
    if (!navigator.onLine) return;
    const { endpoint, id, credentials } = connection;
    const events = activityQueue().filter(row => row.endpoint === endpoint && row.id === id).slice(0, 25);
    if (!events.length) return;
    try {
      const result = await request(endpoint, "staff.activity", { id, ...credentials,
        events: events.map(({ uid, kind, at }) => ({ uid, kind, at })) });
      if (result.unsupported) return;
      const sent = new Set(events.map(event => event.uid));
      safeStorageSet("tc_staff_activity_queue", activityQueue().filter(event => !sent.has(event.uid)));
    } catch {
      // Retry with this staff account's credentials on its next sync or login.
    }
  }

  function startStaffSession(endpoint, id, credentials, role) {
    staffConnection = { endpoint, id, credentials, role, permissions: {}, menuBaseline: new Map() };
    safeStorageSet("tc_login_role", "staff");
    localMenu = menu;
    clearCart();
    clearTimeout(staffExpiry);
    staffExpiry = setTimeout(() => logoutApp(), 8 * 60 * 60 * 1000);
    recordStaffActivity(staffConnection, "login");
    syncStaff();
  }

  function mergeOwnAttendance(connection,rows){
    if(!Array.isArray(rows))return;
    connection.ownAttendance=rows;
    const map=new Map(attendance.map(a=>[a.uid,a]));
    for(const row of rows){const old=map.get(row.uid);if(!old||(row.updatedAt||0)>=(old.updatedAt||0))map.set(row.uid,{...row,...(isOnlineOwner()?{}:{cloud:{endpoint:connection.endpoint,id:connection.id,uploadedAt:row.updatedAt||0}})});}
    attendance=[...map.values()].sort((a,b)=>(b.inTimestamp||0)-(a.inTimestamp||0));safeStorageSet("tc_attendance",attendance);updateStaffUIState();
  }
  let shiftBusy=false;
  async function changeShift(direction,name,uid){
    const connection=staffConnection;if(!connection||!navigator.onLine)throw Error("Connect to internet for cross-device attendance.");
    if(shiftBusy)throw Error("Attendance update already in progress.");
    shiftBusy=true;
    try{
      if(direction==="out"){
        if (isOnlineOwner()) {
          await syncNowBothWays(false);
          if (isSyncing || !["synced","review"].includes(byId("gdriveSyncLog").dataset.state)) throw Error("Finish syncing the counter before Punch Out.");
        } else {
          while (bills.some(row=>queuedSale(row,connection))) {
            if (syncingStaff) {
              const started=Date.now();
              while(syncingStaff && Date.now()-started<16000) await new Promise(resolve=>setTimeout(resolve,100));
              if(connection!==staffConnection)return;
              if(syncingStaff)throw Error("Still syncing. Wait for Synced before Punch Out.");
              continue;
            }
            const count=bills.filter(row=>queuedSale(row,connection)).length;
            await syncStaff();
            if(connection!==staffConnection)return;
            if(bills.filter(row=>queuedSale(row,connection)).length>=count) throw Error("Pending bills are safe on this device. Sync before Punch Out.");
          }
        }
      }
      if (staffConnection!==connection)return;
      const result=await request(connection.endpoint,"staff.shift",{id:connection.id,...connection.credentials,direction,uid});
      if(staffConnection!==connection)return;
      if(isOnlineOwner()&&Array.isArray(result.changed)){const map=new Map(attendance.map(a=>[a.uid,a]));for(const row of result.changed)map.set(row.uid,row);attendance=[...map.values()];safeStorageSet("tc_attendance",attendance);}
      mergeOwnAttendance(connection,result.ownAttendance);
      if(connection.role==="manager"&&Array.isArray(result.changed)){const map=new Map((connection.managerAttendance||[]).map(a=>[a.uid,a]));for(const row of result.changed)map.set(row.uid,row);connection.managerAttendance=[...map.values()];}
      logMajorAction(direction==="in"?"Punch In":"Punch Out");refreshHomeMetrics();
      const signedOutId = result.signedOutId ?? result.changed?.find(
        row => row.uid === uid && row.outTimestamp
      )?.userId;
      if (direction === "out" && signedOutId === connection.id) logoutApp();
      return true;
    } catch (error) {
      if (staffConnection !== connection) return;
      if (!error.revoked) throw error;
      logoutApp();
      showToast(error.message);
    }finally{shiftBusy=false;}
  }
  async function syncInbox(){
    const c=staffConnection;if(!c||!navigator.onLine)return;
    const key=inboxStateKey(),state=safeStorageGet(key,{});
    try{const result=await request(c.endpoint,"inbox.state",{id:c.id,...c.credentials,state});
      if(staffConnection!==c)return;
      const local=safeStorageGet(key,{});
      safeStorageSet(key,{read:[...new Set([...(result.state?.read||[]),...(local.read||[])])].slice(-300),cleared:[...new Set([...(result.state?.cleared||[]),...(local.cleared||[])])].slice(-300)});
      renderStaffActivity();
    }catch(e){/* local read state remains available offline */}
  }
  async function requestBillCancellation(billId,reason){const c=staffConnection;if(!c||!staffActive())throw Error("Staff sign-in required.");return request(c.endpoint,"bill.cancel.request",{id:c.id,...c.credentials,billId,reason});}
  async function staffMessage(note){
    const c=staffConnection;if(!c||!staffActive())throw Error("Staff sign-in required.");
    const result=await request(c.endpoint,"staff.message",{id:c.id,...c.credentials,note});
    if(staffConnection!==c)return;
    mergeShopEntries(result.rows);renderShopEntries();return result;
  }
  function managerPermission(key) { return staffConnection?.role === "manager" && staffConnection.permissions?.[key] === true; }
  async function managerAction(action, payload) {
    const connection = staffConnection;
    if (!connection || connection.role !== "manager") throw Error("Manager sign-in required.");
    const result = await request(connection.endpoint, action, { id: connection.id, ...connection.credentials, ...payload });
    if (staffConnection === connection && result.managerDrawer) connection.managerDrawer = result.managerDrawer;
    return result;
  }
  let menuWrite = Promise.resolve();
  function saveManagerMenu() {
    const connection = staffConnection;
    if (!managerPermission("menuEdit")) return;
    const delta = menu.filter(row => connection.menuBaseline.get(row.id) !== JSON.stringify(row)).map(row => ({...row}));
    if (!delta.length) return;
    menuWrite = menuWrite.catch(()=>{}).then(async () => {
      if (staffConnection !== connection) return;
      try { await managerAction("manager.menu.write", {menu:delta}); await syncStaff(); logMajorAction("Menu edited"); }
      catch (error) { showToast(error.message); await syncStaff(); }
    });
  }
  async function changeOwnerCredential(kind) {
    if (!isOnlineOwner() || !isOwner()) return showToast("Connect your online Owner account first.");
    const connection = ownerConnection;
    const next = kind === "pin" ? prompt("New 4-digit Owner PIN") : createPassword();
    if (!next || (kind === "pin" && !/^\d{4}$/.test(next))) return;
    if (kind === "pin" && prompt("Confirm new PIN") !== next) return showToast("PINs do not match.");
    if (kind === "password" && !confirm("Generate a new online password? Your old password and PIN will stop working.")) return;
    try {
      await request(connection.endpoint, "owner.credential.change", {id:connection.id,...connection.credentials,kind,...(kind === "pin" ? {newPin:next} : {newPassword:next})});
      if (ownerConnection !== connection) return;
      const credentials = kind === "pin" ? {deviceToken:deviceTokenFor(connection.endpoint,connection.id) || newPinToken(connection.endpoint,connection.id),pin:next} : {password:next};
      connection.credentials = credentials;
      if (staffConnection) staffConnection.credentials = credentials;
      if (kind === "password") prompt("Save the new online password securely. It will not be displayed again.",next);
      showToast("Owner credentials changed. Old credentials invalidated.");
      logMajorAction("Owner credential changed");
    } catch(error) { showToast(error.message); }
  }
  function staffActive() {
    return Boolean(staffConnection) && !isOnlineOwner();
  }

  function ownsRecord(record) {
    return !staffActive() || (record.cloud?.id === staffConnection.id && record.cloud.endpoint === staffConnection.endpoint);
  }

  function tagRecord(record, stableId) {
    if (staffActive()) {
      record.uid = "s:" + staffConnection.id + ":" + (stableId || crypto.randomUUID());
      record.cloud = { endpoint: staffConnection.endpoint, id: staffConnection.id, uploadedAt: -1 };
    }
  }

  function phoneNotifications() {
    const bridge = window.Capacitor;
    return bridge?.getPlatform?.() === "android" ? bridge.Plugins.LocalNotifications : null;
  }

  function updateMessageAlertButton() {
    byId("enableMessageAlerts").hidden = !(phoneNotifications() && staffActive());
  }

  async function notifyStaffMessages(connection, entries) {
    const plugin = phoneNotifications();
    if (!plugin || !Array.isArray(entries)) return;
    if ((await plugin.checkPermissions()).display !== "granted" || staffConnection !== connection) return;
    const storageKey = "tc_message_alerts:" + connection.endpoint + ":" + connection.id;
    const seen = new Set(safeStorageGet(storageKey, []));
    const messages = entries.filter(row => row.kind === "message" && row.recipient === connection.id && activeShopMessage(row,connection.id) && !row.seenAt)
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100);
    const fresh = messages.filter(row => !seen.has(row.uid));
    if (!fresh.length) return;
    const notifications = fresh.slice(0, 5).map(row => ({
      id: Array.from(row.uid).reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 0) & 0x7fffffff,
      title: "RAVI POS · New staff message",
      body: "Open Shift & Inbox to read your message."
    }));
    await plugin.schedule({ notifications });
    safeStorageSet(storageKey, messages.map(row => row.uid));
  }

  function queuedSale(row,c) {
    return !row.syncIssue && row.cloud?.id===c.id && row.cloud.endpoint===c.endpoint && row.cloud.uploadedAt!==(row.updatedAt||0);
  }

  async function acceptStaffBills(connection,remote,submitted) {
    const rejected=new Map((remote.rejectedBills||[]).map(x=>[x.uid,x.reason]));
    const changes=[];
    for (const row of submitted) {
      if (rejected.has(row.uid)) row.syncIssue=rejected.get(row.uid);
      else row.cloud.uploadedAt=row.updatedAt||0;
      changes.push(row);
    }
    if (remote.ownBills?.length) {
      const local=new Map(bills.map(row=>[saleKey(row),row]));
      for(const sale of remote.ownBills) {
        if (!sale.uid?.startsWith("s:"+connection.id+":") || sale.billedBy!==connection.id) continue;
        const existing=local.get(sale.uid);
        if(existing?.cloud && existing.cloud.endpoint!==connection.endpoint)continue;
        if(existing && !existing.syncIssue && existing.cloud?.id===connection.id && existing.cloud.uploadedAt===(existing.updatedAt||0))continue;
        const row=restoreBillDateTime({...sale,cloud:{id:connection.id,endpoint:connection.endpoint,uploadedAt:sale.updatedAt||0}});
        changes.push(row);local.set(row.uid,row);
      }
      if (changes.length) bills=[...local.values()].sort((a,b)=>b.timestamp-a.timestamp);
    }
    await saleStore.remote(changes);
    if (remote.billCursor) connection.billCursor=remote.billCursor;
    if (rejected.size) showToast("Delivery order needs review. Open Notifications.","warning");
  }

  async function syncStaff() {
    const connection = staffConnection;
    if (!connection || syncingStaff || !navigator.onLine) return;
    syncingStaff = true;
    if (staffActive()) void flushStaffActivity(connection);
    setSyncBadge("syncing");
    try {
      const batch = records => records.filter(record => record.cloud?.id === connection.id && record.cloud.endpoint === connection.endpoint
        && record.cloud.uploadedAt !== (record.updatedAt || 0)).slice(0, 25);
      const billBatch = bills.filter(row=>queuedSale(row,connection)).slice(0,25);
      const attendanceBatch = batch(attendance).filter(row=>!row.serverShift);
      const expenseBatch = connection.role==="manager"&&connection.permissions?.addExpenses===false?[]:batch(expenses);
      const stockBatch = batch(shopEntries);

      const snapshots = attendanceBatch.map(row => [row, row.updatedAt || 0]);
      const outgoing = records => records.map(({ cloud, ...row }) => row);
      const messageSeen = pendingMessageActions("seen", connection.endpoint, connection.id);
      const remote = await request(connection.endpoint, "staff.sync", {
        id: connection.id, ...connection.credentials, billCursor:connection.billCursor, bills: outgoing(billBatch), attendance: outgoing(attendanceBatch), expenses: outgoing(expenseBatch), stock: outgoing(stockBatch), messageSeen
      });
      if (staffConnection !== connection) return;
      await acceptStaffBills(connection,remote,billBatch);
      if(staffConnection!==connection)return;
      mergeOwnAttendance(connection,remote.ownAttendance);
      for (const [record, revision] of snapshots) record.cloud.uploadedAt = revision;
      if (isOnlineOwner() && remote.role && !["primary","co-owner"].includes(remote.role)) { logoutApp(); return; }
      if (!isOnlineOwner()) {
        if (remote.role) {
          if (remote.role === "primary" || remote.role === "co-owner") { logoutApp(); showToast("Account role changed. Sign in again."); return; }
          connection.role = remote.role;
          sessionStorage.setItem("tc_logged_role", remote.role === "manager" ? "Manager" : "Staff");
        }
        connection.permissions = normalizedManagerPermissions(remote.managerPermissions);
        connection.managerCash = remote.managerCash;
        connection.managerDrawer = remote.managerDrawer;
        connection.managerReport=remote.managerReport||[];
        connection.managerAttendance = remote.managerAttendance || [];
        connection.managerRecipients = remote.managerRecipients || [];
        for (const select of document.querySelectorAll("[data-staff-recipient], #managerAttendanceId")) {
          if (connection.role !== "manager") continue;
          const value = select.value;
          select.replaceChildren(new Option("Select staff", ""), ...connection.managerRecipients.map(id => new Option(id,id)));
          select.value = value;
        }
        connection.stockBalances = remote.stockBalances;
        connection.whatsAppPdf = remote.whatsAppPdf === true;
        connection.receiptShop = remote.receiptShop;
        if(staffActive()){receiveBillCancellations(remote.ownBillCancellations);opsReceive(remote.ops);}
        updateCounterFeatures();
        receiveShopAppearance(remote.shopAppearance, connection.endpoint);
        if (remote.messageLifecycle) {
          receiveStaffMessages(remote.shopEntries, connection.id);
          confirmMessageActions("seen", connection.endpoint, connection.id, messageSeen);
        } else mergeShopEntries(remote.shopEntries);
        receiveStockAlerts(remote.stockAlerts);
        await notifyStaffMessages(connection, remote.shopEntries).catch(() => {});
        if (staffConnection !== connection) return;
        renderShopEntries();
        updateWhatsAppBillingUI();
      }
      if (remote.shopOperations) {
        for (const record of [...(remote.expensePermissionDenied?[]:expenseBatch), ...stockBatch]) record.cloud.uploadedAt = record.updatedAt || 0;
        if (expenseBatch.length) safeStorageSet("tc_expenses", expenses);
        if (stockBatch.length) safeStorageSet("tc_shop_entries", shopEntries);
      }

      if (attendanceBatch.length) safeStorageSet("tc_attendance", attendance);
      if (!isOnlineOwner() && Array.isArray(remote.menu)) {
        const clean = value => String(value ?? "").replace(/[<>&"'`\\]/g, "");
        const incomingMenu = remote.menu.filter(row => Number.isFinite(Number(row.id))).map(row => ({
          id: Number(row.id), name: clean(row.name), cat: clean(row.cat), price: Number(row.price) || 0, updatedAt: row.updatedAt || 0
        }));
        connection.menuBaseline = new Map(incomingMenu.map(row => [row.id, JSON.stringify(row)]));
        const menuChanged = menu.length !== incomingMenu.length || incomingMenu.some((row, index) => {
          const old = menu[index];
          return row.id !== old.id || row.name !== old.name || row.cat !== old.cat || row.price !== old.price || row.updatedAt !== old.updatedAt;
        });
        if (menuChanged) {
          menu = incomingMenu;
          renderCategories();
          renderMenu();
          if (activeTabName === "menu") renderMenuManager();
        }
      }
      if (!isOnlineOwner()) { applyRolePermissionsUI(); if (activeTabName === "staff") renderAttendance(); if (activeTabName === "shift-box") renderShiftBox(); if(activeTabName==="manager-report")renderManagerReport(); }
      if (staffConnection !== connection) return;
      const pending = bills.some(row=>queuedSale(row,connection)) || batch(attendance).length || (!remote.expensePermissionDenied&&batch(expenses).length) || batch(shopEntries).length;
      if(remote.expensePermissionDenied&&batch(expenses).length)byId("syncStatusBadge").title="Pending expense retained locally; Owner permission required."
      if (staffActive()) {
        setSyncBadge(pending || billIssues().length || batch(expenses).length ? "pending" : "synced");
        if (activeTabName==="my-bills") renderMyBills();
        if (activeTabName==="home") refreshHomeMetrics();
      }
      void syncInbox();
      if (pending && (remote.shopOperations || batch(bills).length || batch(attendance).length)) setTimeout(syncStaff, 300);
      if (!remote.shopOperations && (expenseBatch.length || stockBatch.length)) byId("syncStatusBadge").title = "The Owner must update the Apps Script to sync expenses and stock.";
    } catch (error) {
      if (staffConnection !== connection) return;
      setSyncBadge("pending");
      if (error.revoked) {
        logoutApp();
        showToast(error.message);
      }
    } finally {
      syncingStaff = false;
    }
  }

  function staffShopLink() {
    const saved=safeStorageGet("tc_staff_shop", "");
    const input=byId("raviJoinShopLink");
    const candidate=raviFreshInstall&&!saved&&!settings.gdriveUrl&&authUsers.some(a=>a.firstOwnerSetup&&a.mustChange)&&!input?.closest("[hidden]")?input?.value.trim():"";
    return [saved, settings.gdriveUrl, candidate, DEFAULT_RAVI_ENDPOINT]
      .find(url => typeof url === "string" && url !== OLD_RAVI_ENDPOINT && validEndpoint.test(url)) || "";
  }

  function createPassword() {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
  }

  function init(openSession) {
    const keyField = byId("cloudOwnerKey");
    const passwordField = byId("cloudStaffPassword");
    const result = byId("cloudStaffResult");
    const setupResult = byId("cloudSetupResult");
    const shopField = byId("gdriveUrlInput");
    let pendingStaff;
    const mode = byId("loginMode");
    mode.value = safeStorageGet("tc_login_role", "owner") === "staff" ? "staff" : "owner";

    const setupPin = byId("setupPinOnLogin");
    const secret = byId("loginPassInput");
    const loginId = byId("loginUserIdInput");

    function updateLoginMode() {
      const owner = mode.value === "owner";
      const password = owner && /^[A-Za-z0-9_-]{24}$/.test(secret.value.trim());
      byId("localLoginStaffName").hidden = true;
      byId("shopAccountLoginHelp").textContent = owner
        ? "Full shop, reports & team access"
        : "Use your Staff ID & PIN (Managers included)";
      byId("pinEnrollment").hidden = !password;
      byId("newPinFields").hidden = !password || !setupPin.checked;
      const unclaimed=authUsers.some(account=>account.firstOwnerSetup&&account.mustChange)&&!safeStorageGet("tc_recent_online_owner",null);
      const canJoin=raviFreshInstall&&unclaimed&&!safeStorageGet("tc_staff_shop","")&&!settings.gdriveUrl;
      byId("raviJoinShopField").hidden=!canJoin;
      byId("loginSyncHint").textContent=owner&&unclaimed&&(!raviFreshInstall||canJoin)&&!byId("raviJoinShopLink").value.trim()?"New shop only: use ravi / ravi, then choose your own ID and password.":"";
    }

    function clearLoginSecret() {
      secret.value = "";
      if (secret.type === "text") toggleLoginPassword();
      byId("newLoginPin").value = "";
      byId("confirmLoginPin").value = "";
      secret.dispatchEvent(new Event("input"));
    }

    function recallLoginId() {
      const remembered = safeStorageGet("tc_last_login_ids", {});
      const saved = safeStorageGet("tc_recent_online_owner", null);
      const localOwner = authUsers.find(account => account.role === "Owner" && !account.firstOwnerSetup);
      loginId.value = mode.value === "owner"
        ? (saved?.endpoint === staffShopLink() ? saved.id : remembered?.owner || localOwner?.username || "")
        : remembered?.staff || "";
    }

    mode.addEventListener("change", () => {
      safeStorageSet("tc_login_role", mode.value);
      setupPin.checked = false;
      clearLoginSecret();
      recallLoginId();
      updateLoginMode();
    });
    secret.addEventListener("input", () => {
      const password = mode.value === "owner" && /^[A-Za-z0-9_-]{24}$/.test(secret.value.trim());
      if (!password) setupPin.checked = false;
      byId("pinEnrollment").hidden = !password;
      byId("newPinFields").hidden = !password || !setupPin.checked;
    });
    setupPin.addEventListener("change", () => {
      byId("newPinFields").hidden = !setupPin.checked;
    });
    recallLoginId();
    updateLoginMode();
    byId("raviJoinShopLink").addEventListener("input",()=>{clearLoginSecret();updateLoginMode();});

    const logout = window.logoutApp;
    window.logoutApp = function () {
      const ending = staffConnection;
      if (ending && navigator.onLine && supportedStations.has(ending.endpoint)) {
        void request(ending.endpoint,"device.end",{id:ending.id,...ending.credentials}).catch(()=>{});
      }
      ownerRecordBaselines.clear();
      ownerBillCursors.clear();
      clearTimeout(staffExpiry);
      if (staffActive() && (!navigator.onLine || !supportedStations.has(ending.endpoint))) recordStaffActivity(ending, "logout");
      staffConnection = undefined;
      if (localMenu) {
        menu = localMenu;
        localMenu = undefined;
        clearCart();
        renderCategories();
        renderMenu();
      }
      pendingStaff = undefined;
      ownerConnection = undefined;
      setupPin.checked = false;
      clearLoginSecret();
      logout();
      showBillRecovery();
      lastBill = undefined;
      byId("loginGreeting").hidden = true;
      closeModal();
      closePinModal();
      closeBillDrawer();
      closeStaffLoginModal();
      clearCart();
      recallLoginId();
      updateLoginMode();
      refreshOwnerPanel();
    };

    const run = (button, action, feedback = result) => {
      button.addEventListener("click", async () => {
        if (!isOwner()) return;
        button.disabled = true;
        feedback.textContent = "";
        try {
          await action();
        } catch (error) {
          if (isOwner()) feedback.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
    };

    function shopLink() {
      return endpointUrl(shopField.value.trim() || DEFAULT_RAVI_ENDPOINT);
    }

    async function refreshList(endpoint) {
      const { ids, roles, canManageOwners, pendingPins, revokedIds, activeCount, memberLimit, managerPermissions, managerOverrides:overrides, staffDelete } = await owner(endpoint, "staff.list");
      if (!isOwner() || endpoint !== shopLink()) return;
      managerOverrides=overrides||{};
      const target=byId("managerPermissionTarget"), prev=target.value;
      target.replaceChildren(new Option("Default permissions",""),...ids.filter(id=>roles?.[id]==="manager"&&!revokedIds?.includes(id)).map(id=>new Option(id,id)));
      target.value=[...target.options].some(o=>o.value===prev)?prev:"";
      if (managerPermissions) {
        settings.managerPermissions = normalizedManagerPermissions(managerPermissions);
        safeStorageSet("tc_settings",settings); renderManagerControls();
      }
      byId("teamOwners").replaceChildren(...ids.filter(id => ["primary","co-owner"].includes(roles?.[id])).map(id => {const tag=document.createElement("span");tag.className="team-owner-tag";tag.textContent=id+" • "+(roles[id]==="primary"?"Owner":"Co-Owner");return tag;}));
      const candidate = byId("coOwnerCandidate"), previous = candidate.value;
      const eligible = ids.filter(id => ["staff","manager"].includes(roles?.[id]) && !revokedIds?.includes(id));
      candidate.replaceChildren(new Option("Select account", ""), ...eligible.map(id => new Option(id, id)));
      if (eligible.includes(previous)) candidate.value = previous;
      byId("coOwnerControls").hidden = !canManageOwners;
      byId("addCoOwnerButton").disabled = !candidate.value;
      candidate.onchange = () => { byId("addCoOwnerButton").disabled = !candidate.value; };
      byId("addCoOwnerButton").onclick = async () => {
        const id = candidate.value, button = byId("addCoOwnerButton"), feedback = byId("coOwnerFeedback");
        if (!isOwner() || !canManageOwners || !eligible.includes(id) || endpoint !== shopLink()) return;
        if (!confirm("Add " + id + " as Co-Owner? Existing Owners keep their access. Co-Owner signs in with their online Owner password.")) return;
        button.disabled = true;
        try {
          await owner(endpoint, "owner.promote", {id});
          logMajorAction("Added Co-Owner: " + id);
          await refreshList(endpoint);
          feedback.textContent = id + " is now Co-Owner. Existing Owners retain access.";
        } catch(error) { feedback.textContent = error.message; }
        finally { button.disabled = !candidate.value; }
      };
      const count = byId("shopMemberCount");
      count.hidden = !Number.isInteger(activeCount) || !Number.isInteger(memberLimit);
      count.textContent = count.hidden ? "" : activeCount + " of " + memberLimit + " active members, including the owner";
      const list = byId("cloudStaffList");
      const expanded = list.querySelector("details[open]")?.dataset.account || pendingPins?.find(id => !revokedIds?.includes(id));
      list.replaceChildren();
      byId("deactivatedUsers").replaceChildren();
      if (ownerConnection) ownerConnection.role = canManageOwners ? "primary" : "co-owner";
      updateUserAccountForm();
      byId("cloudOwnershipNote").hidden = !canManageOwners || !ids.length;
      for (const id of ids.filter(id => staffId.test(id))) {
        const role = roles?.[id] || "staff";
        const roleLabel = { primary: "Primary owner", "co-owner": "Co-owner", manager: "Manager", staff: "Staff" }[role];
        const blocked = revokedIds?.includes(id);
        const { row, details, actions } = createUserAccountRow(id, roleLabel, blocked ? "Sign-in blocked" : "Sign-in allowed", !blocked);
        row.classList.add("online-account-row");
        const manage = document.createElement("span");
        manage.className = "online-manage-label";
        manage.textContent = "Manage";
        details.firstElementChild.append(manage);
        const groups = new Map();
        function group(title) {
          if (!groups.has(title)) {
            const section = document.createElement("div");
            const heading = document.createElement("strong");
            const controls = document.createElement("div");
            section.className = "online-account-action-group";
            heading.textContent = title;
            controls.className = "online-account-buttons";
            section.append(heading, controls);
            actions.append(section);
            groups.set(title, controls);
          }
          return groups.get(title);
        }
        details.dataset.account = id;
        details.open = expanded === id;
        const addAction = (title, label, action, message) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mini-btn";
          button.textContent = label;
          if (action === "staff.delete") button.classList.add("delete-login-id");
          run(button, async () => {
            if (shopLink() !== endpoint) throw Error("Refresh the staff list for this shop first.");
            if (action === "staff.revoke" && !(await confirmDeactivation(id))) return;
            if(["owner.transfer","owner.demote"].includes(action)&&!confirm(label+" for "+id+"? Existing historical records will remain."))return;
            if (action === "staff.delete") {
              if (!staffDelete) throw Error("Update Google Apps Script to the latest version before deleting a login ID.");
              if (!(await confirmTeamDeletion(id))) return;
            }
            await owner(endpoint, action, { id });
            logMajorAction(label + ": " + id);
            if (!isOwner()) return;
            passwordField.value = "";
            passwordField.hidden = true;
            if (pendingStaff?.id === id) pendingStaff = undefined;
            if (action === "owner.transfer") {
              showToast(message);
            }
            await refreshList(endpoint);
            result.textContent = message;
          });
          group(title).append(button);
        };
        if (blocked) {
          addAction("Online sign-in", "Restore access", "staff.restore", id + " can sign in again.");
          if (["staff","manager"].includes(role)) addAction("Permanent removal", "Delete ID", "staff.delete", id + " deleted. Past bills and activity history are retained.");
          byId("deactivatedUsers").append(row);
          continue;
        }
        if (canManageOwners && ["staff","manager"].includes(role)) {
          const reset = document.createElement("button");
          reset.type = "button";
          reset.className = "mini-btn";
          reset.textContent = "Set or reset PIN";
          reset.onclick = () => {
            showTeamPanel("users");
            byId("onlineUserMethod").value = "pin";
            byId("newLoginId").value = id;
            updateUserAccountForm();
            byId("onlineAccountCreate").scrollIntoView({ block: "nearest" });
            byId("assignedStaffPin").focus();
          };
          group("Password and PIN").append(reset);
        }
        if (canManageOwners && role !== "primary") {
          const resetPassword = document.createElement("button");
          resetPassword.type = "button";
          resetPassword.className = "mini-btn";
          resetPassword.textContent = "Reset online password";
          run(resetPassword, async () => {
            if (!confirm("Generate a new online password for " + id + "? Their old password and device-enrolled PIN will stop working.")) return;
            if (shopLink() !== endpoint) throw Error("Refresh the staff list for this shop first.");
            const password = createPassword();
            await owner(endpoint, "staff.password.reset", { id, password });
            if (!isOwner() || endpoint !== shopLink()) return;
            passwordField.value = password;
            passwordField.hidden = false;
            result.textContent = "New password for " + id + ". Share it privately and select Password on the login screen.";
            passwordField.scrollIntoView({ block: "nearest" });
          });
          group("Password and PIN").append(resetPassword);
        }
        if (["staff","manager"].includes(role)) addAction("Online sign-in", "Deactivate", "staff.revoke", id + " deactivated. Past records are retained.");
        if (canManageOwners && role !== "primary") {
          if (role === "staff") addAction("Account role", "Set Manager", "manager.promote", id + " is now Manager. Continue Staff Login with existing ID and PIN.");
          if (role === "manager") addAction("Account role", "Set Staff", "manager.demote", id + " is now Staff.");
          if (role === "staff" || role === "manager") addAction("Ownership", "Add as Co-Owner", "owner.promote", id + " is now Co-Owner. Existing Owners retain access.");
          if (role === "co-owner") {addAction("Ownership", "Make primary Owner", "owner.transfer", id + " is the primary Owner. Existing owners retain access.");addAction("Ownership","Remove Co-Owner role","owner.demote",id+" is now Staff. All records retained.");}
        }
        if (pendingPins?.includes(id)) {
          const approve = document.createElement("button");
          approve.type = "button";
          approve.className = "mini-btn";
          approve.textContent = "Approve staff PIN";
          run(approve, async () => {
            await owner(endpoint, "staff.pin.approve", { id });
            await refreshList(endpoint);
            result.textContent = "PIN approved. " + id + " can now sign in on any device.";
          });
          group("Online sign-in").append(approve);
        }
        if (!groups.size) {
          const note = document.createElement("p");
          note.textContent = role === "primary"
            ? "This is the shop’s Primary Owner."
            : "The Primary Owner manages this account’s role and sign-in.";
          actions.append(note);
        }
        list.append(row);
      }
    }

    run(byId("generateCloudKeys"), () => {
      for (const id of ["generatedOwnerKey", "generatedStaffPepper"]) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        byId(id).value = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      }
      setupResult.textContent = "Copy these into Apps Script → Project Settings → Script properties.";
    }, setupResult);
    const connectForm = byId("connectOnlineOwnerForm");
    const connectStatus = byId("connectOwnerStatus");
    connectForm.addEventListener("submit", async event => {
      event.preventDefault();
      const button = connectForm.querySelector("button");
      if (button.disabled || !isOwner() || ownerConnected()) return;
      const uid = sessionStorage.getItem("tc_logged_uid");
      const idField = byId("connectOwnerId");
      const credentialField = byId("connectOwnerCredential");
      const id = idField.value.trim().toLowerCase();
      const secret = credentialField.value.trim();
      const endpoint = shopLink();
      const method = /^\d{4}$/.test(secret) ? "pin" : "password";
      if (!staffId.test(id) || (method === "password" && !/^[A-Za-z0-9_-]{24}$/.test(secret))) {
        connectStatus.textContent = "Enter your online Owner ID and device PIN or generated online password.";
        return;
      }
      button.disabled = true;
      connectStatus.textContent = "Connecting…";
      const stillCurrent = () => isOwner() && !ownerConnected() && sessionStorage.getItem("tc_logged_uid") === uid
        && endpoint === shopLink() && idField.value.trim().toLowerCase() === id && credentialField.value.trim() === secret;
      try {
        const result = await staff(endpoint, id, secret, method);
        if (!stillCurrent()) return;
        if (result.role !== "primary" && result.role !== "co-owner") throw Error("Use an online Owner or Co-owner account to connect sync.");
        startOnlineOwner(endpoint, id, result.credentials, result.role);
        openSession({ uid: "cloud-owner:" + id, username: id, role: "Owner" });
        setupResult.textContent = "Online Owner connected. Sync starts automatically.";
      } catch (error) {
        if (stillCurrent()) connectStatus.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });

    run(byId("saveCloudOwnerKey"), async () => {
      const key = keyField.value.trim();
      const endpoint = shopLink();
      if (!ownerKeyFormat.test(key)) throw Error("Enter the 64-character owner key from Script Properties.");
      const ownerAccess = await request(endpoint, "owner.check", { ownerKey: key });
      if (!isOwner() || endpoint !== shopLink() || keyField.value.trim() !== key) return;
      ownerConnection = { endpoint, key, role: ownerAccess.role, canBootstrap: ownerAccess.canBootstrap === true };
      byId("onlineOwnerId").value = getLoggedAccount().username.trim().toLowerCase();
      keyField.value = "";
      shopField.value = endpoint;
      settings.gdriveUrl = endpoint;
      safeStorageSet("tc_staff_shop", endpoint);
      safeStorageSet("tc_settings", settings);
      refreshOwnerPanel();
      setupResult.textContent = "Owner key saved for this session.";
      triggerBackgroundSync();
    }, setupResult);

    run(byId("generateOnlineOwnerPassword"), () => {
      if (!ownerConnection?.canBootstrap) return;
      const field = byId("onlineOwnerPassword");
      field.value ||= createPassword();
      byId("onlineOwnerPasswordRow").hidden = false;
    }, setupResult);

    run(byId("activateOnlineOwner"), async () => {
      const connection = ownerConnection;
      if (!connection?.canBootstrap || connection.endpoint !== shopLink()) throw Error("Save the owner key for this shop link first.");
      const idField = byId("onlineOwnerId");
      const id = idField.value.trim().toLowerCase();
      if (!staffId.test(id)) throw Error("Use 3–32 lowercase letters, numbers, dots, dashes or underscores.");
      const password = byId("onlineOwnerPassword").value;
      if (!password) throw Error("Generate and save your online Owner password first.");
      const previousUid = sessionStorage.getItem("tc_logged_uid");
      idField.readOnly = true;
      try {
        await request(connection.endpoint, "owner.bootstrap", { ownerKey: connection.key, id, password });
        if (!isOwner() || sessionStorage.getItem("tc_logged_uid") !== previousUid) return;
        startOnlineOwner(connection.endpoint, id, { password }, "primary");
        openSession({ uid: "cloud-owner:" + id, username: id, role: "Owner" });
        setupResult.textContent = "Online Owner activated. Sync starts automatically.";
      } finally {
        idField.readOnly = false;
      }
    }, setupResult);

    async function createOnlinePassword(id) {
      const endpoint = shopLink();
      if (!staffId.test(id)) throw Error("Use 3–32 lowercase letters, numbers, dots, dashes or underscores.");
      if (pendingStaff?.id !== id || pendingStaff.endpoint !== endpoint) {
        pendingStaff = { id, endpoint, password: createPassword() };
      }
      const { password } = pendingStaff;
      passwordField.value = "";
      passwordField.hidden = true;
      await owner(endpoint, "staff.create", { id, password });
      if (!isOwner() || endpoint !== shopLink()) return;
      passwordField.value = password;
      passwordField.hidden = false;
      result.textContent = "Created " + id + ". Share this password with that staff member.";
      pendingStaff = undefined;
      await refreshList(endpoint);
    }

    async function createOnlinePin(id) {
      const pinField = byId("assignedStaffPin");
      const assignedPin = pinField.value;
      const endpoint = shopLink();
      if (!staffId.test(id) || !/^\d{4}$/.test(assignedPin)) throw Error("Enter an Online Staff ID and a 4-digit PIN.");
      const recoveryPassword = createPassword();
      const { created, installed } = await owner(endpoint, "staff.pin.set", { id, assignedPin, recoveryPassword });
      pinField.value = "";
      if (!isOwner() || endpoint !== shopLink()) return;
      passwordField.value = created ? recoveryPassword : "";
      passwordField.hidden = !created;
      await refreshList(endpoint);
      result.textContent = installed
        ? "PIN saved for " + id + ". Tap Approve staff PIN once. Then staff can sign in on any shop device with this ID and PIN." + (created ? " Keep the generated recovery password private." : "")
        : "The PIN for " + id + " is already set.";
    }

    const addUserButton = byId("addUserButton");
    addUserButton.addEventListener("click", async () => {
      if (addUserButton.disabled || !isOwner()) return;
      addUserButton.disabled = true;
      result.textContent = "";
      passwordField.value = "";
      passwordField.hidden = true;
      const idField = byId("newLoginId");
      const session = sessionStorage.getItem("tc_logged_uid");
      try {
        const id = idField.value.trim().toLowerCase();
        if (byId("onlineUserMethod").value === "pin") await createOnlinePin(id);
        else await createOnlinePassword(id);
        if (isOwner() && sessionStorage.getItem("tc_logged_uid") === session && idField.value.trim().toLowerCase() === id) idField.value = "";
      } catch (error) {
        if (sessionStorage.getItem("tc_logged_uid") === session) result.textContent = error.message;
      } finally {
        addUserButton.disabled = false;
      }
    });

    run(byId("listCloudStaff"), () => refreshList(shopLink()));
    const script = APPS_SCRIPT_TEMPLATE + "\n\n" + server;
    byId("appsScriptDisplay").textContent = script;
    window.copyAppsScript = async function () {
      try {
        await navigator.clipboard.writeText(script);
        showToast("RAVI Apps Script copied.");
      } catch (_) {
        showToast("Select the script in the panel and copy it.");
      }
    };
    byId("enableMessageAlerts").addEventListener("click", async () => {
      if (!staffActive()) return;
      try {
        const result = await phoneNotifications().requestPermissions();
        showToast(result.display === "granted" ? "Phone notifications enabled." : "Allow RAVI POS notifications in Android Settings.");
        triggerBackgroundSync();
      } catch { showToast("Phone notifications are unavailable."); }
    });
    window.addEventListener("online", triggerBackgroundSync);
    window.addEventListener("offline", () => {
      if (!staffConnection && !ownerConnection) return;
      setSyncBadge("offline");
    });
    refreshOwnerPanel();
  }

  return { init, owner, staff, stationReady:endpoint=>supportedStations.has(endpoint), opsAction:async(action,fields)=>{const c=staffConnection;if(!c||!staffActive())throw Error("Sign in as staff first.");return request(c.endpoint,action,{...fields,id:c.id,...c.credentials});}, requestBillCancellation, syncInbox, staffMessage, changeShift, remoteShiftReady:()=>Array.isArray(staffConnection?.ownAttendance), ownAttendance:()=>staffConnection?.ownAttendance||[], isThisSession:d=>d.session===sessionDevice, activeShift:()=>staffConnection?.ownAttendance?.find(isCurrentManualShift)||null, managerPermission, managerAction, changeOwnerCredential, saveManagerMenu, managerCash: () => staffConnection?.managerCash, managerDrawer: () => staffConnection?.managerDrawer, managerReport:()=>staffConnection?.managerReport||[], managerAttendance: () => staffConnection?.managerAttendance || [], managerRecipients: () => staffConnection?.managerRecipients || [], staffStockBalances: () => staffConnection?.stockBalances, staffWhatsAppEnabled: () => staffConnection?.whatsAppPdf === true, staffReceiptShop: () => staffConnection?.receiptShop, canAssignStaffPin: () => ownerConnection?.role === "primary", staffShopLink, enrollPin, refreshOwnerPanel, startStaffSession, startOnlineOwner, isOnlineOwner, staffActive, ownsRecord, tagRecord, syncStaff, ownerConnected, ownerSyncSession };
})();
