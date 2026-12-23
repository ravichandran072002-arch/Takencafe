/* RAVI POS fixes — load AFTER the main <script>:  <script src="ravi-fixes.js"></script> */
(function () {
  "use strict";
  const $r = id => document.getElementById(id);

  /* ---------- 4. HTML-injection protection ---------- */
  const MAP = { "<": "‹", ">": "›", "&": "＆", '"': "”", "'": "’", "`": "’", "\\": "/" };
  const cl = s => (typeof s === "string" ? s.replace(/[<>&"'`\\]/g, c => MAP[c]) : s);
  function sanitizeAll() {
    menu.forEach(m => { m.name = cl(m.name); m.cat = cl(m.cat); });
    bills.forEach(b => {
      b.uid = cl(b.uid); b.billNo = cl(b.billNo); b.customer = cl(b.customer); b.staff = cl(b.staff);
      b.type = cl(b.type); b.mode = cl(b.mode); b.device = cl(b.device);
      (b.items || []).forEach(i => { i.name = cl(i.name); i.cat = cl(i.cat); });
    });
    expenses.forEach(e => { e.uid = cl(e.uid); e.cat = cl(e.cat); e.note = cl(e.note); });
    attendance.forEach(a => { a.uid = cl(a.uid); a.name = cl(a.name); a.device = cl(a.device); });
    authUsers.forEach(u => { u.uid = cl(u.uid); u.username = cl(u.username); });
  }
  function saveAll() {
    safeStorageSet("tc_menu", menu); safeStorageSet("tc_expenses", expenses);
    safeStorageSet("tc_attendance", attendance); safeStorageSet("tc_auth_users", authUsers);
  }
  function cleanInputs() {
    document.querySelectorAll("input[type=text],input[type=tel],textarea").forEach(el => {
      if (["gdriveUrlInput", "loginPassInput"].includes(el.id)) return;
      const v = cl(el.value); if (v !== el.value) el.value = v;
    });
  }
  ["checkoutBill", "addExpense", "addMenuItem", "saveEditedItem", "punchInStaff", "saveSettings"].forEach(n => {
    const o = window[n];
    window[n] = function () { cleanInputs(); return o.apply(this, arguments); };
  });

  /* ---------- 3. Password hashing ---------- */
  /* Salted PBKDF2, fail closed if WebCrypto is unavailable. */
  const enc = new TextEncoder();
  const b64 = input => btoa(String.fromCharCode(...new Uint8Array(input)));
  const unb64 = input => Uint8Array.from(atob(input), c => c.charCodeAt(0));
  async function hashPw(password) {
    if (!crypto || !crypto.subtle || !crypto.getRandomValues) throw Error("Secure hashing unavailable");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const hash = await crypto.subtle.deriveBits({name:"PBKDF2",salt,hash:"SHA-256",iterations:160000},key,256);
    return "pbkdf2$160000$"+b64(salt)+"$"+b64(hash);
  }
  async function verifyPw(password, stored, uid) {
    if (typeof stored !== "string") return false;
    if (stored.startsWith("pbkdf2$")) {
      const pieces = stored.split("$"); if (pieces.length !== 4) return false;
      const iterations=Number(pieces[1]); if (!Number.isInteger(iterations)||iterations<100000||iterations>1000000) return false;
      if (!/^[A-Za-z0-9+/]{22}==$/.test(pieces[2]) || !/^[A-Za-z0-9+/]{43}=$/.test(pieces[3])) return false;
      const salt=unb64(pieces[2]), expected=unb64(pieces[3]);
      const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
      const real=new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt,hash:"SHA-256",iterations},key,256));
      if(real.length!==expected.length)return false;
      let difference=0; for(let i=0;i<real.length;i++)difference|=real[i]^expected[i]; return difference===0;
    }
    if (/^[a-f0-9]{64}$/.test(stored)) {
      const bytes=await crypto.subtle.digest("SHA-256",enc.encode("ravi|"+uid+"|"+password));
      return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,"0")).join("")===stored;
    }
    if (/^f[a-f0-9]{1,14}$/.test(stored)) {
      // Read the fallback format from older RAVI builds. Successful login upgrades it.
      const input = "ravi|" + uid + "|" + password;
      let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
      for (let i = 0; i < input.length; i++) {
        const code = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return stored === "f" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
    }
    return false;
  }

  let migrationQueue = Promise.resolve();
  function migrateUsers() {
    const task = migrationQueue.then(migrateUsersImpl);
    migrationQueue = task.catch(() => {});
    return task;
  }
  async function migrateUsersImpl() {
    while (authUsers.some(user => user.password !== undefined)) {
      const accounts = authUsers;
      const upgraded = [];
      for (const user of accounts) {
        if (user.password === undefined) {
          upgraded.push(user);
          continue;
        }
        const { password, ...account } = user;
        account.passHash = await hashPw(String(password));
        if (String(password) === "2002") account.mustChange = true;
        upgraded.push(account);
      }
      if (accounts !== authUsers) continue;
      if (!safeStorageSet("tc_auth_users", upgraded)) throw Error("Account storage unavailable");
      authUsers = upgraded;
    }
  }

  const loginForm = $r("appLoginForm");
  const loginButton = $r("appLoginButton");
  const passwordChange = $r("ownerPasswordChange");
  const loginHint = $r("loginSyncHint");

  function clearPasswordChange() {
    passwordChange.hidden = true;
    $r("ownerNewLoginId").value = "";
    $r("raviNewShopName").value="";
    $r("raviNewShopNameField").hidden=true;
    $r("ownerNewPassword").value = "";
    $r("ownerConfirmPassword").value = "";
    loginButton.textContent = "Login to RAVI";
  }
  ["loginUserIdInput", "loginPassInput"].forEach(id => {
    $r(id).addEventListener("input", clearPasswordChange);
  });

  async function handleAppLogin() {
    const id = $r("loginUserIdInput").value.trim().toLowerCase();
    const pw = $r("loginPassInput").value.trim();
    const staff = cl($r("loginStaffNameInput").value.trim());
    if (!id || !pw) return showToast("Enter your Login ID and sign-in code.");
    loginHint.textContent = "";
    const mode = $r("loginMode").value;
    const ownerLogin = mode === "owner";
    const joinInput=$r("raviJoinShopLink");
    const explicitJoin=raviFreshInstall&&!$r("raviJoinShopField").hidden?joinInput.value.trim():"";
    const initialEndpoint=RaviCloud.staffShopLink();
    if(explicitJoin&&!initialEndpoint){loginHint.textContent="Enter a valid Google Apps Script /exec link.";return;}
    const sameLogin = () => $r("loginMode").value === mode
      && $r("loginUserIdInput").value.trim().toLowerCase() === id
      && $r("loginPassInput").value.trim() === pw && RaviCloud.staffShopLink()===initialEndpoint;
    await migrateUsers();
    let u;
    let verifiedHash;
    const savedOwner = safeStorageGet("tc_recent_online_owner", null);
    for (const account of authUsers) {
      if (account.deactivated || (account.firstOwnerSetup && (savedOwner || (raviFreshInstall&&initialEndpoint))) || (ownerLogin && savedOwner?.id === id && /^\d{4}$|^[A-Za-z0-9_-]{24}$/.test(pw))) continue;
      if ((account.role === "Owner") !== ownerLogin || String(account.username).trim().toLowerCase() !== id) continue;
      const hash = account.passHash;
      if (await verifyPw(pw, hash, account.uid)) {
        u = account;
        verifiedHash = hash;
        break;
      }
    }
    if (!sameLogin()) return;
    if (!u) {
      clearPasswordChange();
      if (!/^(?:\d{4}|[A-Za-z0-9_-]{24})$/.test(pw)) {
        loginHint.textContent = "Invalid login ID or password.";
        return;
      }
      const connecting = "Connecting to your shop…";
      try {
        const endpoint = RaviCloud.staffShopLink();
        const method = /^\d{4}$/.test(pw) ? "pin" : "password";
        const enroll = ownerLogin && method === "password" && $r("setupPinOnLogin").checked;
        const pin = $r("newLoginPin").value;
        if (enroll && (!/^\d{4}$/.test(pin) || pin !== $r("confirmLoginPin").value)) {
          throw Error("Enter the same 4-digit PIN in both fields.");
        }
        loginHint.textContent = connecting;
        const result = await RaviCloud.staff(endpoint, id, pw, method, ownerLogin?"owner":"staff");
        if (!sameLogin() || RaviCloud.staffShopLink() !== endpoint) return;
        const isOnlineOwner = result.role === "primary" || result.role === "co-owner";
        if (isOnlineOwner !== ownerLogin) {
          throw Error(isOnlineOwner ? "Choose Owner Login for this account." : "Choose Staff Login for this account.");
        }
        if (enroll) await RaviCloud.enrollPin(endpoint, id, pw, pin);
        if (!sameLogin() || RaviCloud.staffShopLink() !== endpoint) return;
        $r("newLoginPin").value = "";
        $r("confirmLoginPin").value = "";
        $r("setupPinOnLogin").checked = false;
        if(raviFreshInstall&&!safeStorageGet("tc_staff_shop","")&&!safeStorageSet("tc_staff_shop",endpoint))throw Error("Could not save your shop connection.");
        if (isOnlineOwner) {
          clearCart();
          RaviCloud.startOnlineOwner(endpoint, id, result.credentials, result.role);
          openSession({ uid: "cloud-owner:" + result.staffId, username: result.staffId, role: "Owner" });
        } else {
          RaviCloud.startStaffSession(endpoint, id, result.credentials, result.role);
          openSession({ uid: "cloud-staff:" + result.staffId, username: result.staffId, role: result.role === "manager" ? "Manager" : "Staff" });
        }
      } catch (error) {
        if (sameLogin()) loginHint.textContent = error.message;
      } finally {
        if (loginHint.textContent === connecting) loginHint.textContent = "";
      }
      return;
    }
    const mustChange = u.mustChange || (u.role === "Owner" && pw === "2002");
    let nextHash;
    let nextId = u.username;
    let newShopName="";
    if (mustChange) {
      if (passwordChange.hidden) {
        passwordChange.hidden = false;
        $r("firstOwnerIdField").hidden = !u.firstOwnerSetup;
        $r("raviNewShopNameField").hidden=!(raviFreshInstall&&u.firstOwnerSetup);
        loginButton.textContent = "Save and sign in";
        loginHint.textContent = "Change the default password before signing in.";
        $r(u.firstOwnerSetup ? "ownerNewLoginId" : "ownerNewPassword").focus();
        return;
      }
      const nextPassword = $r("ownerNewPassword").value.trim();
      if (nextPassword.length < 8 || nextPassword.toLowerCase()==="raviravi" || nextPassword !== $r("ownerConfirmPassword").value.trim()) {
        loginHint.textContent = "Use at least 8 characters and enter the same password twice.";
        return;
      }
      if (u.firstOwnerSetup) {
        if(raviFreshInstall){newShopName=$r("raviNewShopName").value.trim();if(!newShopName||newShopName.length>80){loginHint.textContent="Enter your new shop name.";return;}}
        nextId = $r("ownerNewLoginId").value.trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(nextId)
          || authUsers.some(account => account !== u && account.username.toLowerCase() === nextId)) {
          loginHint.textContent = "Choose an available Login ID with 3–32 letters, numbers, dots, dashes or underscores.";
          return;
        }
      }
      nextHash = await hashPw(nextPassword);
    } else if (!verifiedHash.startsWith("pbkdf2$")) {
      nextHash = await hashPw(pw);
    }
    if (!authUsers.includes(u) || u.passHash !== verifiedHash
        || !sameLogin()) {
      clearPasswordChange();
      loginHint.textContent = "The account changed. Please sign in again.";
      return;
    }
    if (nextHash) {
      const updated = { ...u, username: nextId, passHash: nextHash, mustChange: false };
      delete updated.firstOwnerSetup;
      if (mustChange) updated.updatedAt = Math.max(Date.now(), (u.updatedAt || 0) + 1);
      const accounts = authUsers.map(account => account === u ? updated : account);
      if(newShopName){const nextSettings={...settings,name:newShopName,shopNameConfigured:true,updatedAt:Date.now()};if(!safeStorageSet("tc_settings",nextSettings)){loginHint.textContent="Could not save shop details.";return;}settings=nextSettings;}
      if (!safeStorageSet("tc_auth_users", accounts)) {
        loginHint.textContent = "Could not save the password. Free device storage and try again.";
        return;
      }
      authUsers = accounts;
      u = updated;
    }
    clearPasswordChange();
    if(newShopName)applySettingsToInputs();
    openSession(u, staff);
  }

  function openSession(u, staff) {
    const priv = u.role === "Owner" || u.role === "Admin" || u.role === "Manager";
    sessionStorage.setItem("tc_session_logged", "1");
    sessionStorage.setItem("tc_logged_uid", u.uid);
    sessionStorage.setItem("tc_logged_username", u.username);
    sessionStorage.setItem("tc_logged_role", u.role);
    sessionStorage.setItem("tc_logged_att_access", (priv || u.canViewAttendance) ? "1" : "0");
    const mode = $r("loginMode").value;
    const remembered = safeStorageGet("tc_last_login_ids", {});
    safeStorageSet("tc_last_login_ids", { ...remembered, [mode]: u.username });
    safeStorageSet("tc_login_role", mode);
    $r("appLoginScreen").classList.add("hidden");
    if ($r("loginPassInput").type === "text") toggleLoginPassword();
    $r("loginPassInput").value = "";
    $r("loginPassInput").dispatchEvent(new Event("input"));
    applyRolePermissionsUI();
    logMajorAction("Session started");
    switchTab("pos", $r("nav-pos"));
    updateStaffUIState();
    const greeting = $r("loginGreeting");
    greeting.hidden = false;
    greeting.textContent = "Hi, " + u.username;
    showToast("Hi, " + u.username);
    RaviCloud.refreshOwnerPanel();
    if (u.role === "Owner" && settings.gdriveUrl) triggerBackgroundSync();
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (loginButton.disabled) return;
    loginButton.disabled = true;
    try {
      await Promise.race([saleStore.loaded, new Promise(resolve=>setTimeout(resolve,8000))]);
      if (!saleStore.available()) { loginHint.textContent=saleStore.problem() || "Still opening bill history. Try again shortly."; return; }
      await handleAppLogin();
    } catch (error) {
      console.error("Login failed", error);
      loginHint.textContent = "Sign-in is unavailable. Check device storage and update Android System WebView.";
    } finally {
      loginButton.disabled = false;
    }
  });
  loginButton.disabled = false;

  window.resetUserPass = async function (uid) {
    if (sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner") return showToast("Owner / Manager mattum dhaan!");
    const u = authUsers.find(x => x.uid === uid); if (!u) return;
    if (u.role === "Owner" && getLoggedAccount().role !== "Owner") return showToast("Owner password Owner mattum dhaan maatha mudiyum");
    const np = prompt(`New password for ${u.username} (min 8 chars):`);
    if (!np || np.trim().length < 8) return showToast("Password change cancelled");
    u.passHash = await hashPw(np.trim()); u.mustChange = false; u.updatedAt = Date.now();
    safeStorageSet("tc_auth_users", authUsers); triggerBackgroundSync(); showToast(`🔑 Password reset for ${u.username}`);
  };

  window.renderLoginUsersTable = function () {
    const list = $r("loginUsersTable");
    const expanded = new Set([...list.querySelectorAll("details[open]")].map(row => row.dataset.account));
    list.replaceChildren();
    const current = getLoggedAccount();
    for (const user of authUsers.filter(u => !u.deactivated)) {
      const role = ["Owner", "Manager", "Admin", "Staff"].includes(user.role) ? user.role : "Staff";
      const allowed = role !== "Staff" || user.canViewAttendance;
      const { row, details, actions } = createUserAccountRow(user.username, role, allowed ? "Attendance allowed" : "Attendance blocked", allowed);
      details.dataset.account = user.uid;
      details.open = expanded.has(user.uid);
      const action = (label, handler) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mini-btn";
        button.textContent = label;
        button.onclick = handler;
        actions.append(button);
      };
      if (role === "Staff") action(allowed ? "Block attendance" : "Allow attendance", () => toggleStaffAttendanceAccess(user.uid));
      if (role !== "Owner" || current.role === "Owner") action("Reset password", () => resetUserPass(user.uid));
      if (current.role === "Owner" && user.uid !== current.uid && ["Staff", "Manager"].includes(role)) {
        const nextRole = role === "Staff" ? "Manager" : "Staff";
        action("Make " + nextRole, () => {
          if (sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner") return;
          const updated = authUsers.map(account => account.uid === user.uid ? {
            ...account, role: nextRole, canViewAttendance: nextRole === "Manager", updatedAt: Date.now()
          } : account);
          if (!safeStorageSet("tc_auth_users", updated)) return;
          authUsers = updated;
          renderLoginUsersTable();
          showToast(user.username + " is now " + nextRole + ".");
        });
      }
      if (current.role === "Owner" && user.uid !== current.uid && role !== "Owner") {
        action("Deactivate", async () => {
          if (getLoggedAccount().role !== "Owner" || !(await confirmDeactivation(user.username)) || sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner") return;
          const updated = authUsers.map(account => account.uid === user.uid ? {...account, deactivated: true, updatedAt: Date.now()} : account);
          if (safeStorageSet("tc_auth_users",updated)) { authUsers=updated; renderLoginUsersTable(); logMajorAction("Deactivated "+user.username); }
        });
      }
      list.append(row);
    }
    const inactive = $r("deactivatedLocalUsers");
    inactive.replaceChildren();
    if (current.role !== "Owner") return;
    for (const user of authUsers.filter(u => u.deactivated && u.role !== "Owner")) {
      const {row, actions} = createUserAccountRow(user.username, user.role, "Sign-in blocked", false);
      for (const [label, remove] of [["Restore access",false],["Delete ID",true]]) {
        const button = document.createElement("button");
        button.type = "button"; button.className = "mini-btn"; button.textContent = label;
        if (remove) button.classList.add("delete-login-id");
        button.onclick = async () => {
          if (sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner") return;
          if (remove && !(await confirmTeamDeletion(user.username))) return;
          if (sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner" || !authUsers.some(u => u.uid === user.uid && u.deactivated && u.role !== "Owner")) return;
          const next = remove ? authUsers.filter(u => u.uid !== user.uid) : authUsers.map(u => u.uid === user.uid ? {...u, deactivated:false, updatedAt:Date.now()} : u);
          if (remove) {
            const tombstones = [...new Set([...deletedUserIds,user.uid])];
            if (!safeStorageSet("tc_deleted_user_ids",tombstones)) return;
            deletedUserIds = tombstones;
          }
          if (!safeStorageSet("tc_auth_users",next)) return;
          authUsers=next; renderLoginUsersTable(); logMajorAction(label+": "+user.username); showToast(remove ? "Login ID deleted. Past records retained." : "Access restored.");
        };
        actions.append(button);
      }
      inactive.append(row);
    }
  };

  /* ---------- 2. Delete PIN (hashed, owner-set, no hardcoded value) ---------- */
  const PIN_KEY = "tc_pin_hash";
  const deletePinPattern = /^\d{4}$/;
  const pinHash = p => hashPw(p);

  window.confirmDeleteWithPin = async function () {
    const entered = $r("billDeletePinInput").value.trim();
    const acc = getLoggedAccount();
    const target = pendingDeleteTarget;
    if (!target || sessionStorage.getItem("tc_session_logged") !== "1" || !acc.isOwnerOrMgr) return;
    const sessionUid = sessionStorage.getItem("tc_logged_uid");
    const stillConfirming = () => pendingDeleteTarget === target && sessionStorage.getItem("tc_session_logged") === "1"
      && sessionStorage.getItem("tc_logged_uid") === sessionUid;
    const stored = localStorage.getItem(PIN_KEY);
    if (!stored) {
      if (acc.role !== "Owner") return showToast("Owner must set the Delete PIN first (Settings)");
      if (!deletePinPattern.test(entered)) return showToast("Enter a new 4-digit PIN to set it");
      const hash = await pinHash(entered);
      if (!stillConfirming() || localStorage.getItem(PIN_KEY)) return;
      localStorage.setItem(PIN_KEY, hash);
      updatePinSettings();
      $r("billDeletePinInput").value = "";
      return showToast("✅ Delete PIN saved — enter it again to delete");
    }
    const valid = deletePinPattern.test(entered) && await verifyPw(entered, stored, "pin");
    if (!stillConfirming() || localStorage.getItem(PIN_KEY) !== stored) return;
    if (!valid) {
      showToast("Wrong PIN. If you have an old 6-digit PIN, change it in Settings → Delete PIN.");
      $r("billDeletePinInput").value = ""; $r("billDeletePinInput").focus(); return;
    }
    const { type, uid } = target;
    if (type === "bill") {
      closePinModal();return openCancellationDialog(uid);
    } else if (type === "expense") {
      expenses = expenses.filter(e => e.uid !== uid);
      if (!deletedExpenseIds.includes(uid)) deletedExpenseIds.push(uid);
      safeStorageSet("tc_expenses", expenses); safeStorageSet("tc_deleted_expense_ids", deletedExpenseIds);
      closePinModal(); renderExpenses(); if (activeTabName === "summary") renderSummary(); showToast("🗑️ Expense deleted & synced!");
    } else if (type === "user") {
      const t = authUsers.find(u => u.uid === uid);
      if (t?.role === "Owner" && acc.role !== "Owner") return showToast("Only the Owner can delete an Owner account");
      if (t?.role === "Owner" && authUsers.filter(u => u.role === "Owner").length <= 1) return showToast("Cannot delete the last Owner account");
      authUsers = authUsers.filter(u => u.uid !== uid);
      if (!deletedUserIds.includes(uid)) deletedUserIds.push(uid);
      safeStorageSet("tc_auth_users", authUsers); safeStorageSet("tc_deleted_user_ids", deletedUserIds);
      closePinModal(); renderLoginUsersTable(); showToast(`🗑️ Login ID "${t ? t.username : ""}" deleted & synced!`);
    }
    triggerBackgroundSync();
  };

  const pinSettings = $r("deletePinSettings");
  const pinForm = $r("deletePinForm");
  const currentPinInput = $r("deletePinCurrent");
  const pinStatus = $r("deletePinStatus");
  const isPinOwner = () => primaryOwnerControls();

  function updatePinSettings() {
    pinSettings.hidden = !isPinOwner();
    const hasPin = Boolean(localStorage.getItem(PIN_KEY));
    $r("deletePinCurrentLabel").hidden = !hasPin;
    currentPinInput.required = hasPin;
  }

  pinSettings.addEventListener("toggle", () => {
    if (pinSettings.open) {
      updatePinSettings();
    } else {
      pinForm.reset();
      pinStatus.textContent = "";
    }
  });

  pinForm.addEventListener("submit", async event => {
    event.preventDefault();
    const save = pinForm.querySelector("button");
    if (save.disabled || !isPinOwner()) return;
    const sessionUid = sessionStorage.getItem("tc_logged_uid");
    const current = currentPinInput.value.trim();
    const next = $r("deletePinNew").value.trim();
    if (!deletePinPattern.test(next)) {
      pinStatus.textContent = "Enter exactly 4 digits.";
      return;
    }
    if (next !== $r("deletePinRepeat").value.trim()) {
      pinStatus.textContent = "The new PINs do not match.";
      return;
    }
    save.disabled = true;
    pinStatus.textContent = "Saving…";
    try {
      const stored = localStorage.getItem(PIN_KEY);
      if (stored && !(await verifyPw(current, stored, "pin"))) {
        pinStatus.textContent = "Current PIN is incorrect.";
        currentPinInput.focus();
        return;
      }
      const hash = await pinHash(next);
      if (!isPinOwner() || sessionStorage.getItem("tc_logged_uid") !== sessionUid) return;
      if (localStorage.getItem(PIN_KEY) !== stored) {
        updatePinSettings();
        pinStatus.textContent = "The PIN changed. Enter the current PIN and try again.";
        return;
      }
      localStorage.setItem(PIN_KEY, hash);
      pinForm.reset();
      updatePinSettings();
      pinStatus.textContent = "Delete PIN saved on this device.";
    } catch (error) {
      console.error("Could not save Delete PIN", error);
      pinStatus.textContent = "Could not save the PIN. Please try again.";
    } finally {
      save.disabled = false;
    }
  });

  /* ---------- 5. Unique bill numbers across devices ---------- */
  function devCode() {
    let c = localStorage.getItem("tc_dev_code");
    if (!c) { c = Array.from(crypto.getRandomValues(new Uint8Array(4))).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(); localStorage.setItem("tc_dev_code", c); }
    return c;
  }
  let lastSequence=0, sequenceSource;
  window.billSequenceAppended = (previous, next) => {
    if(sequenceSource===previous)sequenceSource=next;
  };
  window.getNextBillNo = function () {
    let max = Number(localStorage.getItem("tc_last_bill_seq")) || 100;
    if (sequenceSource !== bills) {
      for (const b of bills) {
        const m = String(b.billNo || "").match(/^TC-(\d+)/);
        if (m) lastSequence = Math.max(lastSequence,Number(m[1]));
      }
      sequenceSource = bills;
    }
    max = Math.max(max,lastSequence);
    const n = lastSequence = max + 1; localStorage.setItem("tc_last_bill_seq", String(n));
    return "TC-" + n + "-" + devCode();
  };

  /* ---------- 8 & 9. Sync merge fixes ---------- */
  const origMerge = window.mergeTwoWayData;
  window.mergeTwoWayData = async function (remote) {
    if (!remote || typeof remote !== "object") return;
    (remote.menu || []).forEach(m => { m.name = cl(m.name); m.cat = cl(m.cat); });
    (remote.bills || []).forEach(b => { b.customer = cl(b.customer); b.staff = cl(b.staff); (b.items || []).forEach(i => i.name = cl(i.name)); });
    (remote.expenses || []).forEach(e => { e.note = cl(e.note); e.cat = cl(e.cat); });
    (remote.attendance || []).forEach(a => { a.name = cl(a.name); });
    (remote.authUsers || []).forEach(u => { u.username = cl(u.username); });
    const prev = { ...settings };

    const re = new Map((remote.expenses || []).map(e => [e.uid, e]));
    await origMerge(remote);
    const pick = (loc, map, key, dead) => {
      const r = map.get(key(loc));
      return r && !dead.includes(key(loc)) && (r.updatedAt || 0) > (loc.updatedAt || 0) ? r : loc;
    };

    expenses = expenses.map(e => pick(e, re, x => x.uid, deletedExpenseIds));
    ["name", "phone", "address", "upi", "gstin"].forEach(k => { if (!settings[k] && prev[k]) settings[k] = prev[k]; });
    safeStorageSet("tc_settings", settings);
    safeStorageSet("tc_expenses",expenses);
    return migrateUsers().then(() => { if (activeTabName === "settings") renderLoginUsersTable(); });
  };

  /* ---------- 6. Extra role guards (UI-level; real enforcement needs a server) ---------- */
  ["toggleStaffAttendanceAccess", "promptDeleteLoginUser"].forEach(n => {
    const o = window[n];
    window[n] = function () { if (sessionStorage.getItem("tc_session_logged") !== "1" || getLoggedAccount().role !== "Owner") return showToast("Owner / Manager mattum dhaan!"); return o.apply(this, arguments); };
  });

  /* ---------- Startup ---------- */
  saleStore.loaded.then(()=>{sanitizeAll(); saveAll();});
  migrateUsers().then(() => { renderLoginUsersTable(); renderCategories(); renderMenu(); }).catch(e => console.error('Login initialization failed', e));
  const applyRolePermissions = window.applyRolePermissionsUI;
  window.applyRolePermissionsUI = function () {
    applyRolePermissions();
    pinForm.reset();
    pinStatus.textContent = "";
    pinSettings.open = false;
    updatePinSettings();
  };
  updatePinSettings();
  const sync = window.syncNowBothWays;
  window.syncNowBothWays = async function (notify) {
    try {
      await saleStore.loaded;
      if(!saleStore.available())return;
      await migrateUsers();
      return await sync(notify);
    } catch (error) {
      console.error("Could not prepare accounts for cloud backup", error);
      if (notify) showToast("Cloud backup paused. Account storage is unavailable.");
    }
  };
  if (sessionStorage.getItem("tc_session_logged") === "1" && settings.gdriveUrl) syncNowBothWays(false);
  RaviCloud.init(openSession);
})();
