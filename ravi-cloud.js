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

  const server = [
    "const RAVI_PROTOCOL = \"ravi-cloud-v2\";",
    "",
    "function raviReply(data) {",
    "  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);",
    "}",
    "",
    "function doGet(e) {",
    "  return raviReply({ protocol: RAVI_PROTOCOL, devicePin: true, ownerStaffPin: true, accountPasswordReset: true, shopOperations: true, staffActivity: true, memberLimit: RAVI_MEMBER_LIMIT, teamAccess: true, staffDelete: true, advancedTeam:true, storageV2:true, receiptProfileV2:true, cancellationV1:true });",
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
    "  const credential=String(req.approvalCredential||\"\"), managed=JSON.parse(props.getProperty(\"owner-pin:\"+req.id)||\"null\");",
    "  const ok=managed ? /^\\d{4}$/.test(credential)&&raviEqual(managed.account,props.getProperty(\"staff:\"+req.id))&&raviEqual(managed.digest,raviStaffDigest(pepper,\"owner-pin:\"+req.id,credential)) :",
    "    /^[A-Za-z0-9_-]{24}$/.test(credential)&&raviEqual(props.getProperty(\"staff:\"+req.id),raviStaffDigest(pepper,req.id,credential));",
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
    "        status:\"cancelled\",decidedBy:req.id,decidedAt:now,updatedAt:now,refundStatus:bill.mode===\"Khata\"||Number(bill.total)<=0?\"not required\":\"pending\",restockAt:0};",
    "    }else if(kind===\"bill.cancel.refund\"){",
    "      if(old?.status!==\"cancelled\"||old.refundStatus!==\"pending\")return {ok:false,reason:\"cancel-state\"};",
    "      const cash=bill.mode===\"Cash\"?Number(bill.total):bill.mode===\"Split\"?Math.max(0,Math.min(Number(bill.total),Number(bill.cashPaid)||0)):0;",
    "      if(cash>0){current.shopEntries=[...(current.shopEntries||[]),{uid:Utilities.getUuid(),kind:\"cash\",movement:\"withdrawal\",amount:cash,date:raviMessageDay(),by:req.id,actorName:req.id,updatedAt:now,note:\"Refund for \"+String(bill.billNo),refundBillId:billId}];}",
    "      next={...old,refundStatus:\"refunded\",refundAt:now,refundBy:req.id,cashRefund:cash,onlineRefund:Math.max(0,Number(bill.total)-cash),updatedAt:now};",
    "    }else if(kind===\"bill.cancel.restock\"){",
    "      if(old?.status!==\"cancelled\"||old.restockAt)return {ok:false,reason:\"cancel-state\"};",
    "      next={...old,restockAt:now,restockBy:req.id,updatedAt:now};",
    "    }else return {ok:false};",
    "  }",
    "  current.billCancellations=[...rows.filter(c=>c.billId!==billId),next];",
    "  current.majorActions=[...(current.majorActions||[]),{uid:Utilities.getUuid(),at:now,actorName:req.id,device:String(req.deviceLabel||\"Device\").slice(0,32),action:kind+\" \"+bill.billNo}];",
    "  writeBackup(current,true);",
    "  return {ok:true,cancellation:next};",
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
    "    const rows = new Map();",
    "    for (const row of [...(saved[field] || []), ...(incoming[field] || [])]) {",
    "      const id = String(identify(row));",
    "      if (deleted.has(id)) continue;",
    "      const existing = rows.get(id);",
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
    "      items: row.items.map(item => ({ id: text(item.id, 48), name: text(item.name), cat: text(item.cat), price: number(item.price), qty: number(item.qty, 100000) })),",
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
    "function stockBalances(entries, bills, cancellations=[]) {",
    "  const items = new Map();",
    "  for (const row of entries) {",
    "    if (row.kind !== \"stock\" || !Number.isSafeInteger(row.menuItemId)) continue;",
    "    const balance = items.get(row.menuItemId) || { quantity: 0, batches: [], name: row.note };",
    "    balance.batches.push({ at: row.updatedAt, quantity: row.amount });",
    "    items.set(row.menuItemId, balance);",
    "  }",
    "  const movements = new Map(),returned=new Map(cancellations.filter(c=>c.restockAt).map(c=>[c.billId,c.restockAt]));",
    "  for (const bill of bills) {",
    "    for (const item of bill.items || []) {",
    "      const id = Number(item.id);",
    "      if (!items.has(id)) continue;",
    "      if (!movements.has(id)) movements.set(id, []);",
    "      movements.get(id).push({ at: bill.timestamp, quantity: item.qty });",
    "      if(returned.has(raviBillKey(bill)))movements.get(id).push({at:returned.get(raviBillKey(bill)),quantity:item.qty,stock:true});",
    "    }",
    "  }",
    "  for (const [id, balance] of items) {",
    "    const events = balance.batches.map(batch => ({ ...batch, stock: true })).concat(movements.get(id) || []);",
    "    events.sort((a, b) => a.at - b.at || Number(Boolean(b.stock)) - Number(Boolean(a.stock)));",
    "    for (const event of events) {",
    "      balance.quantity = event.stock ? balance.quantity + event.quantity : Math.max(0, balance.quantity - event.quantity);",
    "    }",
    "    delete balance.batches;",
    "  }",
    "  return Object.fromEntries(items);",
    "}",
    "",
    "function raviOwnerData(data, role) {",
    "  const output = {...data};",
    "  if (output.shopAppearance) output.shopAppearance = raviAppearancePreset(output.shopAppearance);",
    "  if (output.settings) { output.settings={...output.settings}; delete output.settings.palette; }",
    "  if (role !== \"primary\" && output.shopEntries) output.shopEntries = output.shopEntries.filter(row => row.kind !== \"advance\");",
    "  return output;",
    "}",
    "",
    "function raviMessageToday(row, today) {",
    "  return row.kind === \"message\" && !row.clearedAt;",
    "}",
    "",
    "function raviMessageDay() {",
    "  return Utilities.formatDate(new Date(), \"Asia/Kolkata\", \"dd/MM/yyyy\");",
    "}",
    "",
    "function raviStaffSync(req) {",
    "  const props = PropertiesService.getScriptProperties();",
    "  const role = raviRole(props, req.id);",
    "  const permissions = role === \"manager\" ? raviPermissionsFor(props,req.id) : {};",
    "  const canMessages = role !== \"manager\" || permissions.shiftMessages;",
    "  const bills = raviStaffRows(req.bills, req.id, \"bills\");",
    "  let attendance = raviStaffRows(req.attendance, req.id, \"attendance\");",
    "  const expensePermissionDenied=role===\"manager\"&&!permissions.addExpenses;",
    "  const expenses = expensePermissionDenied?[]:raviStaffRows(req.expenses === undefined ? [] : req.expenses, req.id, \"expenses\");",
    "  const stock = raviStaffRows(req.stock === undefined ? [] : req.stock, req.id, \"stock\");",
    "  let current = readBackup();",
    "  const existingShiftIds=new Set((current.attendance||[]).map(a=>a.uid));",
    "  attendance=attendance.filter(a=>a.loginPunch!==true||existingShiftIds.has(a.uid));",
    "  const today = raviMessageDay();",
    "  const receipts = new Set(canMessages && Array.isArray(req.messageSeen) ? req.messageSeen.slice(0, 50) : []);",
    "  const acknowledged = (current.shopEntries || []).filter(row => receipts.has(row.uid) && row.recipient === req.id",
    "    && raviMessageToday(row, today) && !row.seenAt).map(row => ({ ...row, seenAt: Date.now() }));",
    "  if (bills.length || attendance.length || expenses.length || stock.length || acknowledged.length) {",
    "    const changes = { bills: bills.length > 0, attendance: attendance.length > 0, expenses: expenses.length > 0, stock: stock.length > 0 };",
    "    const incoming = { bills, attendance, expenses, shopEntries: stock };",
    "    const merged = raviMergeBackup(current, incoming);",
    "    if (acknowledged.length) {",
    "      const receiptsById = new Map(acknowledged.map(row => [row.uid, row]));",
    "      merged.shopEntries = (merged.shopEntries || []).map(row => receiptsById.get(row.uid) || row);",
    "    }",
    "    if (JSON.stringify(merged) !== JSON.stringify(current) || PropertiesService.getScriptProperties().getProperty(\"RAVI_SHEET_DIRTY\")) {",
    "      writeBackup(merged, false, current.empty ? undefined : changes);",
    "    }",
    "    current = merged;",
    "  }",
    "  const whatsAppPdf = false;",
    "  const shop = current.settings;",
    "  const receiptShop = shop ? { name: shop.name, address:shop.address,phone:shop.phone,gstin:shop.gstin,upi:shop.upi,fssai:shop.fssai,receiptLogo:shop.receiptLogo,receiptFooter:shop.receiptFooter,receiptQr:shop.receiptQr,holdBills:shop.holdBills,kitchenOrder:shop.kitchenOrder } : undefined;",
    "  const shopEntries = (current.shopEntries || []).filter(row => row.kind === \"stock\"",
    "    || (canMessages && raviMessageToday(row, today) && (row.recipient === req.id || row.by===req.id)));",
    "  return raviReply({ ok: true, role, managerPermissions: permissions, expensePermissionDenied, ownAttendance:raviOwnAttendance(current,req.id), ...(permissions.salesReports?{managerReport:raviManagerReport(current)}:{}),",
    "    ...(permissions.staffAttendance ? { managerAttendance: current.attendance || [] } : {}),",
    "    ...(permissions.shiftBox ? { managerCash: raviDrawerCash(current), managerDrawer: raviDrawerSummary(current) } : {}),",
    "    ...((permissions.shiftMessages || permissions.staffAttendance) ? { managerRecipients: props.getKeys().filter(k => k.startsWith(\"staff:\")).map(k => k.slice(6)).filter(id => [\"staff\",\"manager\"].includes(raviRole(props,id)) && !props.getProperty(\"revoked:\"+id)) } : {}),",
    "    menu: current.menu, whatsAppPdf, receiptShop, ownBillCancellations:raviOwnCancellations(current,req.id), shopAppearance: raviAppearancePreset(current.shopAppearance), stockAlerts: current.stockAlerts, shopEntries, stockBalances: stockBalances(current.shopEntries || [], current.bills || [],current.billCancellations||[]), messageLifecycle: true, shopOperations: true });",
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
    "function raviChangeShift(req,props){",
    "  const role=raviRole(props,req.id), owner=[\"primary\",\"co-owner\"].includes(role), current=readBackup(), rows=current.attendance||[], own=raviOwnAttendance(current,req.id), now=Date.now();",
    "  if(req.direction===\"in\"){",
    "    if(own.some(a=>!a.outTimestamp&&a.loginPunch!==true&&a.date===raviMessageDay()))return raviReply({ok:false,reason:\"shift-active\"});",
    "    const row={uid:Utilities.getUuid(),serverShift:true,name:req.id,userId:req.id,role:owner?\"Owner\":role===\"manager\"?\"Manager\":\"Staff\",date:raviMessageDay(),inTimestamp:now,inTime:Utilities.formatDate(new Date(now),\"Asia/Kolkata\",\"hh:mm a\"),outTimestamp:0,outTime:\"\",duration:\"\",device:String(req.deviceLabel||\"Device\").slice(0,32),actorName:req.id,updatedAt:now};",
    "    current.attendance=[row,...rows];writeBackup(current,true);return raviReply({ok:true,ownAttendance:raviOwnAttendance(current,req.id),changed:[row]});",
    "  }",
    "  if(req.direction!==\"out\")return raviReply({ok:false});",
    "  const row=rows.find(a=>a.uid===req.uid&&!a.outTimestamp);",
    "  if(!row||(!owner&&raviShiftIdentity(row)!==req.id))return raviReply({ok:false,reason:\"shift-missing\"});",
    "  const mins=Math.max(0,Math.floor((now-row.inTimestamp)/60000));",
    "  const updated={...row,serverShift:true,outTimestamp:now,outTime:Utilities.formatDate(new Date(now),\"Asia/Kolkata\",\"hh:mm a\"),duration:Math.floor(mins/60)+\"h \"+mins%60+\"m\",updatedAt:now,closedBy:req.id};",
    "  current.attendance=rows.map(a=>a.uid===row.uid?updated:a);writeBackup(current,true);return raviReply({ok:true,ownAttendance:raviOwnAttendance(current,req.id),changed:[updated]});",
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
    "      if(verified && /^[a-f0-9-]{36}$/.test(req.sessionDevice||\"\")){",
    "        const key=\"session:\"+req.id+\":\"+req.sessionDevice, previous=JSON.parse(props.getProperty(key)||\"null\");",
    "        if(previous?.revoked && req.action!==\"staff.login\")return raviReply({ok:false,reason:\"revoked\"});",
    "        if(req.action===\"staff.login\"||!previous||Date.now()-previous.lastSeen>60000) {",
    "          props.setProperty(key,JSON.stringify({id:req.id,session:req.sessionDevice,label:String(req.deviceLabel||\"Device\").slice(0,40),lastSeen:Date.now(),revoked:false}));",
    "          const old=props.getKeys().filter(k=>k.startsWith(\"session:\"+req.id+\":\")).map(k=>[k,JSON.parse(props.getProperty(k)||\"{}\")]).sort((a,b)=>b[1].lastSeen-a[1].lastSeen);",
    "          for(const [k,v] of old.slice(30))if(Date.now()-v.lastSeen>86400000)props.deleteProperty(k);",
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
    "      if(req.action.startsWith(\"bill.cancel.\"))return raviReply(verified?raviBillCancellation(req,props,staffPepper,raviRole(props,req.id)):bad);",
    "      if (req.action === \"staff.login\") return raviReply(verified",
    "        ? { ok: true, staffId: req.id, role: raviRole(props, req.id) } : bad);",
    "      if (req.action === \"staff.activity\") {",
    "        return raviReply(verified && [\"staff\", \"manager\", \"primary\", \"co-owner\"].includes(raviRole(props, req.id)) && raviSaveStaffActivity(props, req) ? { ok: true } : bad);",
    "      }",
    "      if (req.action === \"staff.sync\") return verified ? raviStaffSync(req) : raviReply({ ok: false, reason: \"revoked\" });",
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
    "        const devices=props.getKeys().filter(k=>k.startsWith(\"session:\")).map(k=>JSON.parse(props.getProperty(k)||\"{}\")).filter(d=>d.id&&d.lastSeen>Date.now()-30*86400000).sort((a,b)=>b.lastSeen-a.lastSeen).slice(0,100);",
    "        return raviReply({ok:true,devices});",
    "      }",
    "      if(req.action===\"device.logout\"){",
    "        if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(req.target||\"\")||! /^[a-f0-9-]{36}$/.test(req.sessionDeviceTarget||\"\")||req.target===req.id||(role!==\"primary\"&&[\"primary\",\"co-owner\"].includes(raviRole(props,req.target))))return raviReply(bad);",
    "        const key=\"session:\"+req.target+\":\"+req.sessionDeviceTarget,d=JSON.parse(props.getProperty(key)||\"null\");if(!d)return raviReply(bad);props.setProperty(key,JSON.stringify({...d,revoked:true}));return raviReply({ok:true});",
    "      }",
    "      if (req.action === \"owner.check\") return raviReply({ ok: true, role, canBootstrap: !accountLogin });",
    "      if (req.action.startsWith(\"storage.\")) {",
    "        if (role !== \"primary\") return raviReply({ok:false,reason:\"storage-owner\"});",
    "        if (req.action === \"storage.configure\") return raviReply(raviStorageConfigure(req,props));",
    "        if (req.action === \"storage.status\") return raviReply(raviStorageStatus(props));",
    "        if (req.action === \"storage.history\") return raviReply(raviStorageHistory());",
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
    "      if (req.action === \"backup.read\") return raviReply({ ok: true, data: raviOwnerData(readBackup(), role) });",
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
    "        delete data.billCancellations;",
    "        delete data.deletedBillIds; // New cancellation flow preserves bills; legacy tombstones already stored remain.",
    "        if(Array.isArray(data.attendance)){const existingShiftIds=new Set((current.attendance||[]).map(a=>a.uid));data.attendance=data.attendance.filter(a=>a.loginPunch!==true||existingShiftIds.has(a.uid));}",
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
    "        const merged = raviMergeBackup(current, data);",
    "        const today = raviMessageDay();",
    "        if (merged.shopEntries) merged.shopEntries = merged.shopEntries",
    "          .map(row => raviMessageToday(row, today) && clearedMessages.has(row.uid) ? { ...row, clearedAt: Date.now() } : row);",
    "        const fields = new Set([...Object.keys(current), ...Object.keys(merged)]);",
    "        fields.delete(\"syncedAt\");",
    "        const changed = [...fields].some(field => JSON.stringify(current[field]) !== JSON.stringify(merged[field]));",
    "        if (changed || props.getProperty(\"RAVI_SHEET_DIRTY\")) writeBackup(merged, true);",
    "        return raviReply({ ok: true, data: raviOwnerData(merged, role), messageLifecycle: true, staffActivity: JSON.parse(props.getProperty(\"RAVI_STAFF_ACTIVITY\") || \"[]\") });",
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

  async function request(raw, action, fields) {
    const endpoint = endpointUrl(raw);
    let entry = protocolCache.get(endpoint);
    if (!entry || entry.expires <= Date.now()) {
      entry = { expires: Date.now() + 60000, promise: (async () => {
        const probe = await fetchWithTimeout(endpoint + "?raviProtocol=1", { cache: "no-store" }, 8000);
        const info = await probe.json().catch(() => null);
        if (!probe.ok || info?.protocol !== protocol) {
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
    if(action.startsWith("bill.cancel.")&&info.cancellationV1!==true){protocolCache.delete(endpoint);throw Error("Deploy the latest RAVI Code.gs for bill cancellation.");}
    if(action.startsWith("storage.") && info.storageV2!==true){protocolCache.delete(endpoint);throw Error("Deploy the latest RAVI Code.gs to manage live storage.");}
    if(action==="staff.login")sessionDevice=crypto.randomUUID();
    const options = {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ protocol, action, ...fields,sessionDevice,deviceLabel:DEVICE_LABEL })
    };
    let response, result;
    // A busy response happens before the server handles the request, so only that result is safe to retry.
    for (const delay of [0, 350, 800, 1600]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 150));
      response = await fetchWithTimeout(endpoint, options, action === "storage.configure" ? 60000 : 15000);
      result = await response.json();
      if (result?.reason !== "busy") break;
    }
    if (!response.ok || result?.ok !== true) {
      const cancelErrors={"approval-invalid":"Owner verification failed or temporarily locked.","bill-missing":"Bill must be synced and belong to your account.","cancel-state":"This bill already changed. Sync and check status."};if(cancelErrors[result?.reason])throw Error(cancelErrors[result.reason]);
      const storageErrors={"storage-owner":"Only the primary Owner can manage live storage.","storage-invalid":"Invalid folder ID or report settings.","storage-access":"The script owner cannot access this Drive folder.","storage-conflict":"This folder already contains POS data. Choose a new empty folder.","storage-confirm":"Confirm storage migration first.","storage-verify":"Storage could not be verified. Refresh active storage status; the previous folder is retained."};
      if(storageErrors[result?.reason])throw Error(storageErrors[result.reason]);
      if (result?.reason === "exists") throw Error("That Staff ID already exists. Deactivate it before replacing the password.");
      if (result?.reason === "revoked") {
        const error = Error("Online access changed. Sign in again.");
        error.revoked = true;
        throw error;
      }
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
      throw Error(action === "staff.login" ? "Invalid Staff ID or password." : "Owner access was rejected. Check your owner key.");
    }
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

  async function staff(endpoint, id, secret, method) {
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
    const result = await request(endpoint, "staff.login", { id, ...credentials });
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
    try{const result=await request(connection.endpoint,"staff.shift",{id:connection.id,...connection.credentials,direction,uid});
      if(staffConnection!==connection)return;
      if(isOnlineOwner()&&Array.isArray(result.changed)){const map=new Map(attendance.map(a=>[a.uid,a]));for(const row of result.changed)map.set(row.uid,row);attendance=[...map.values()];safeStorageSet("tc_attendance",attendance);}
      mergeOwnAttendance(connection,result.ownAttendance);
      if(connection.role==="manager"&&Array.isArray(result.changed)){const map=new Map((connection.managerAttendance||[]).map(a=>[a.uid,a]));for(const row of result.changed)map.set(row.uid,row);connection.managerAttendance=[...map.values()];}
      logMajorAction(direction==="in"?"Punch In":"Punch Out");refreshHomeMetrics();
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
    byId("enableMessageAlerts").hidden = true;
  }

  async function notifyStaffMessages(connection, entries) {
    const plugin = phoneNotifications();
    if (!plugin || !Array.isArray(entries)) return;
    if ((await plugin.checkPermissions()).display !== "granted" || staffConnection !== connection) return;
    const storageKey = "tc_message_alerts:" + connection.endpoint + ":" + connection.id;
    const seen = new Set(safeStorageGet(storageKey, []));
    const messages = entries.filter(row => row.kind === "message" && row.recipient === connection.id)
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

  async function syncStaff() {
    const connection = staffConnection;
    if (!connection || syncingStaff || !navigator.onLine) return;
    syncingStaff = true;
    if (staffActive()) void flushStaffActivity(connection);
    setSyncBadge("syncing");
    try {
      const batch = records => records.filter(record => record.cloud?.id === connection.id && record.cloud.endpoint === connection.endpoint
        && record.cloud.uploadedAt !== (record.updatedAt || 0)).slice(0, 25);
      const billBatch = batch(bills);
      const attendanceBatch = batch(attendance).filter(row=>!row.serverShift);
      const expenseBatch = connection.role==="manager"&&connection.permissions?.addExpenses===false?[]:batch(expenses);
      const stockBatch = batch(shopEntries);

      const snapshots = [...billBatch, ...attendanceBatch].map(row => [row, row.updatedAt || 0]);
      const outgoing = records => records.map(({ cloud, ...row }) => row);
      const messageSeen = pendingMessageActions("seen", connection.endpoint, connection.id);
      const remote = await request(connection.endpoint, "staff.sync", {
        id: connection.id, ...connection.credentials, bills: outgoing(billBatch), attendance: outgoing(attendanceBatch), expenses: outgoing(expenseBatch), stock: outgoing(stockBatch), messageSeen
      });
      if (staffConnection !== connection) return;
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
        if(staffActive())receiveBillCancellations(remote.ownBillCancellations);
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
      if (billBatch.length) safeStorageSet("tc_bills", bills);
      if (attendanceBatch.length) safeStorageSet("tc_attendance", attendance);
      if (!isOnlineOwner() && Array.isArray(remote.menu)) {
        const clean = value => String(value ?? "").replace(/[<>&"'`\\]/g, "");
        menu = remote.menu.filter(row => Number.isFinite(Number(row.id))).map(row => ({
          id: Number(row.id), name: clean(row.name), cat: clean(row.cat), price: Number(row.price) || 0, updatedAt: row.updatedAt || 0
        }));
        connection.menuBaseline = new Map(menu.map(row => [row.id,JSON.stringify(row)]));
        renderCategories();
        renderMenu();
        if (activeTabName === "menu") renderMenuManager();
      }
      if (!isOnlineOwner()) { applyRolePermissionsUI(); if (activeTabName === "staff") renderAttendance(); if (activeTabName === "shift-box") renderShiftBox(); if(activeTabName==="manager-report")renderManagerReport(); }
      if (staffConnection !== connection) return;
      const pending = batch(bills).length || batch(attendance).length || (!remote.expensePermissionDenied&&batch(expenses).length) || batch(shopEntries).length;
      if(remote.expensePermissionDenied&&batch(expenses).length)byId("syncStatusBadge").title="Pending expense retained locally; Owner permission required."
      setSyncBadge(pending ? "pending" : "synced"); void syncInbox();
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
    return [safeStorageGet("tc_staff_shop", ""), settings.gdriveUrl, DEFAULT_RAVI_ENDPOINT]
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
      byId("loginSyncHint").textContent = owner && authUsers.some(account => account.firstOwnerSetup && account.mustChange)
        && !safeStorageGet("tc_recent_online_owner", null)
        ? "Setting up a new shop? Use ravi for the Login ID and password." : "";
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

    const logout = window.logoutApp;
    window.logoutApp = function () {
      clearTimeout(staffExpiry);
      if (staffActive()) recordStaffActivity(staffConnection, "logout");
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
      lastBill = undefined;
      byId("loginGreeting").hidden = true;
      closeModal();
      closePinModal();
      closeBillDrawer();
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

  return { init, owner, staff, requestBillCancellation, syncInbox, staffMessage, changeShift, remoteShiftReady:()=>Array.isArray(staffConnection?.ownAttendance), ownAttendance:()=>staffConnection?.ownAttendance||[], activeShift:()=>staffConnection?.ownAttendance?.find(isCurrentManualShift)||null, managerPermission, managerAction, changeOwnerCredential, saveManagerMenu, managerCash: () => staffConnection?.managerCash, managerDrawer: () => staffConnection?.managerDrawer, managerReport:()=>staffConnection?.managerReport||[], managerAttendance: () => staffConnection?.managerAttendance || [], managerRecipients: () => staffConnection?.managerRecipients || [], staffStockBalances: () => staffConnection?.stockBalances, staffWhatsAppEnabled: () => staffConnection?.whatsAppPdf === true, staffReceiptShop: () => staffConnection?.receiptShop, canAssignStaffPin: () => ownerConnection?.role === "primary", staffShopLink, enrollPin, refreshOwnerPanel, startStaffSession, startOnlineOwner, isOnlineOwner, staffActive, ownsRecord, tagRecord, syncStaff, ownerConnected, ownerSyncSession };
})();
