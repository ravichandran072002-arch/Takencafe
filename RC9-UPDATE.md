# RAVI POS 3.0.0 RC9

## One update per shop and device

1. Pause new orders and use **Sync now** on each device. Download a backup in Owner settings. If a device shows pending sales, keep it installed with its app data intact.
2. Save a copy of the shop's current Apps Script. In the **existing shop project**, replace only the contents of **Code.gs** with this release's Code.gs and save. Use **Deploy → Manage deployments → existing web app → Edit → New version → Deploy**. Keep the same URL, access settings, Script Properties and Drive folders. No manual Run or new deployment is required.
3. Update the current installation in place on each device. RC4 through RC8 can go directly to RC9 when the package ID and signing key match. Android uses build 43. If Android offers only a new installation or reports a conflict, stop and check the old package and signing key. Uninstalling or clearing data can erase unsynced sales.
4. Open RAVI POS and let the first local history check finish. Log in with your existing account and tap **Sync now**. Compare today's total and bill count. Check **Settings → Team Access → Devices** and each staff member's **My Bills**. Keep backups until you confirm the figures.

## What changed

* Includes the Cherry White and Cherry Dark interface and R logo. Under Menu, choose Edit next to an item and set a unique shortcut alongside the price. In Billing, type the code and press Enter to find the item even in another category.

* Devices groups recent connections by account, identifies this device and puts signed-out or inactive sessions in History. Last sync indicates recent contact, not proof of attendance. A disconnected counter receives sign-out on reconnect.
* Staff see only their own current shop-day bills across counters. Owner sync keeps staff attribution, including after an account switch. Shift review, payroll checks, cloud reconciliation, cash movement and tablet tools from RC6 are included.
* The Owner inbox includes manual Punch In, Punch Out, login and logout. Old messages stop appearing at the day change in India. Phone push while the app is closed is outside this update.
* Punch Out checks the local bill queue first. When another counter closes a shift while this one is offline, the app locks on reconnect. The sign-in screen flags remaining sales. Sign in on that device as the original Staff ID or connected shop Owner to upload them. A signed-out session cannot upload data.
* Expiry warnings count remaining stock per received batch. Sold-out batches drop out of expiry warnings. Low and out-of-stock alerts remain available.
* Conflicting Swiggy and Zomato references stay on the originating counter for review and are excluded from sales and stock deductions. Unrelated bills keep syncing. Sign in as Owner on that counter, sync and open the alert. Confirm only when the original matches. The duplicate stays locally for audit.
* Checkout records a sale and its upload status together. Older histories move to IndexedDB after a verification step. Startup replays unfinished writes. Repeated sync sends new bill rows when possible. First login, a changed history or an old server can require a full refresh. Drive still stores a full backup. Network speed, quotas and report generation affect sync time.

## Files changed from the RC6 staging branch, including the RC8 Android shortcut changes

* icon.png, icons/apple-touch-icon.png, icons/icon-192.png, icons/icon-512.png, icons/icon-maskable-512.png, icons/icon.svg and manifest.json
* index.html, ui.css, ravi-cloud.js, ravi-fixes.js and sw.js
* Code.gs and google-apps-script/Code.gs
* desktop/package.json
* .github/workflows/build-apk.yml, .github/workflows/build-desktop.yml, .github/workflows/build-ios.yml and .github/workflows/qa-team-access.yml
* tests/approved-branding.cjs, tests/team-access-browser.cjs, tests/station-browser.cjs and RC9-UPDATE.md
