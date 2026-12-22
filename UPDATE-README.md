# RAVI POS 1.1.2 — unified notification palette
The app retains the existing POS functionality, storage keys, cloud schema, signing identity and login markup. The changes in 1.1.2 are post-login UI and notification presentation only.

## Changes since 1.1.1
- Header R keeps its shape and now uses navy/mint colors, matching the post-login theme. Existing login and launcher artwork are unchanged.
- All web-app toast states and header sync, shift, inbox and expiry alerts use shared semantic Day/Dark tokens. Success is emerald, information slate-blue, warnings soft amber and errors rose-red. Icons and labels convey the state in addition to color. Notification permissions, stored data and cloud logic are not changed.
- Native Android notification appearance is controlled by Android. No change to system notification permissions or delivery behavior.
- Version 1.1.2 / Android versionCode 4 / shell cache v51; same app IDs and signing configuration.

## Changes from 1.1.0 to 1.1.1
- index.html: five primary bottom navigation buttons; Home landing with prototype-style grouped cards, existing secondary functions accessible from Home; Team Access reordered to user accounts, permissions, ownership, and account creation; explicit Co-Owner selection; desktop checkout footer and measured counter height.
- ui.css: scoped Day/Dark layout, responsive cards, bottom navigation, mobile live bill bar above navigation, desktop Save button anchored inside the visible card.
- ravi-fixes.js: successful sign-in opens Home instead of Billing; original login markup is unchanged.
- ravi-cloud.js: dedicated existing-account Co-Owner action using the existing server role API, with authorization and confirmation. No backend schema change.
- desktop/package.json: version 1.1.1; same app ID and existing data directory.
- .github/workflows/build-apk.yml: versionCode 3 and versionName 1.1.1, same Android applicationId com.takencafe.ravi.fresh and same signing key configuration.
- sw.js: app-shell cache revision v50; no localStorage/IndexedDB deletion.
- tests/team-access-browser.cjs: isolated mock browser verification including layouts, billing, team accounts, and 80 screen/theme combinations.

## Safe upgrade
Back up device and cloud records first; install the new version over the existing signed app, without uninstalling or clearing app data. Retain the same Google Apps Script deployment, Drive file, Sheet, and properties. The previous Team Access Apps Script update is still required if it was not deployed yet; no new Apps Script code changes are needed for 1.1.2. Do not replace or reset the live backup.

## Verification
Tested 80 rendered combinations (5 viewport sizes, 2 themes, 8 screen paths) with mock shop data. No horizontal overflow; fixed bottom navigation and desktop checkout fit verified. Co-owner promotion retained the primary owner and old bill totals; manager permission updates, legacy migration, PIN/password rotation, deactivation and checkout passed mock tests. Original sign-in markup was compared byte-for-byte. The app matches the prototype's requested navigation and card flows with existing production functionality; this is a responsive adaptation, not a literal pixel copy of the mobile demo frame. Actual device in-place installation, production Google Apps Script sync, physical printer and complete large-history stress testing still require a safe real-device test. No live shop data was touched.

## 1.1.3
Unified navy/orange login, app UI and all launcher icons. Deactivate then Delete ID removes online account credentials only, keeps a reserved ID to prevent historical attribution collisions, and preserves all shop records. Update the existing Apps Script deployment using Code.gs (do not reset properties or create a replacement spreadsheet). Android applicationId and signing workflow unchanged; versionCode 5.

## 1.1.5 — manual shifts, drawer and reports
- Sign-in help is borderless; login presentation is independent of the post-login Light/Dark setting. No demo quick-fill controls.
- Login never creates attendance. Explicit Punch In / Punch Out only; existing attendance remains untouched.
- Drawer balance is clamped to zero, with a separate positive shortfall badge. Cash deposits use the existing shop-entry array and sync, not an extra database.
- Today's total sales, digital sales, and expenses open drill-down cards; expenses can be added directly.
- Only Light/Dark remains in Appearance; legacy palette metadata is discarded without changing shop records. Tablet header status badges wrap.
- Android versionCode 7, desktop 1.1.5; unchanged application ID and signing configuration. Use the updated Code.gs in the existing Apps Script project, deploy a new version of the existing web app, and keep the existing endpoint and data. Install over the existing app; never uninstall or clear storage.

## 1.1.6 — dashboard and operations
Home KPIs, management tabs, owner activity filters/export, per-manager overrides of the existing four permissions, session tracking, reports drill-down and analytics, cash deposits/withdrawal/counts, payment-aware expenses and advance repayment, cross-device manual shift actions, message history/replies, notification filters and synced read state, Android Open/Save/Share native export. New Android versionCode 8, same applicationId and signing configuration. Install in place and deploy the updated existing Apps Script without changing its link or storage.
Historical cash expense records without payment metadata remain treated as cash; historical advances without payment metadata are not deducted a second time. Opening cash carries forward from the latest explicitly recorded counted closing; no invented historic opening balance. Old duplicate shift rows remain visible for manual closure. Cross-device punches require a network connection. Remote session sign-out applies to 1.1.6 clients; older versions must be updated for enforcement. No live data changed during tests.
Individual manager permissions now also include read-only daily sales totals and Add Expenses. Denied expense records stay queued locally instead of being deleted. Stock threshold may be set per menu item. New activity records are scoped to the current shop before syncing; legacy activity records remain local.

## 1.1.7 — Live Drive storage
Deploy the updated Code.gs to the existing Apps Script version/deployment (do not create a new script or reset Script Properties). Sync devices before changing storage. In Settings > Cloud & Sync, the primary Owner can paste a private folder link and save it as live storage. A verified live JSON copy and a unique migration backup are created before the active pointer changes. The old folder and data remain untouched. A destination with existing live POS data is rejected. Existing credentials stay in Script Properties. Reports regenerate in the selected folder; allow five minutes. The dashboard exposes active folder, live save and report/backup status, record counts, previous folder, backup history and manual JSON download. JSON backup is an export, not an automatic restore. If a switch request times out, refresh the active storage status before retrying. Do not delete old folders or uninstall existing apps.

## 1.1.8 — Shop profile, counter and manual shift cleanup
Separate GSTIN/FSSAI, optional compressed receipt logo (system/USB printing), footer and QR controls, live paper-size preview, printer test without creating a sale. Optional per-shop Hold & Resume (unpaid drafts stored by shop/user on that device, not synced) and KOT with order note (system/USB print only). Existing bill register searches customer/table or bill number; no extra register. Login/sync no longer show previous-day or legacy auto-punch shifts as active; they remain pending OUT with explicit closure. New day manual punch can start while earlier rows remain pending. No historical records deleted. Existing credentials and package identity retained. Update the existing Apps Script deployment for sync of new receipt preferences and server manual-shift guards.

## 1.1.9 — Bill cancellation and peak billing hours
- Deploy the matching Code.gs as a new version of the existing Apps Script Web App; keep its URL and existing storage.
- Staff and Managers can request cancellation of their own bills; Owners approve/reject after entering their current online Owner credential. Original bills remain in the register.
- Cancelled sales are excluded from sales totals. Record the actual refund manually (cash portion deducted once) and returned stock separately. Both actions are audited.
- Peak billing windows use AM/PM time ranges ranked by sales value, with bill count.
- Android application ID and signing configuration unchanged; versionCode 11, versionName 1.1.9.

## 1.2.0 — Optional shop tools
Deploy matching Code.gs as a new version of the same existing deployment, retaining its URL, folder and spreadsheet. Optional Features in Settings starts with every added module off. Online Owner changes use server revisions; staff use the existing login. No automatic punch, no bill deletion, no default data overwrite.
- Menu item options (variants/add-ons), combo composition, ingredient recipes and purchase/wastage ledger.
- Owner-configured table names and shared kitchen order status; held drafts remain on the originating device. Orders close on synced bills. Undo last added item.
- Daily target, monthly comparison, average bill and pre-expense gross margin for cost-known bills; older uncosted sales are not estimated.
- Customer reference, purchase history, credit payments allocated to bills, loyalty points derived from noncancelled bills. Manual refund handles only amounts actually collected.
- Primary Owner payroll settlement, overtime calculator, advances deductions, upcoming schedule and audited attendance-hour corrections. No automatic salary payment or punch.
- Optional online Owner reauthentication for staff discounts over the configured INR threshold. Offline approval is not allowed.
- Backup history has a missing-record-only restore preview; active shifts and deleted IDs are excluded. Existing records/settings remain unchanged.
- Android package ID and signing configuration unchanged, versionCode 12, versionName 1.2.0. Native iOS build not included.

## 1.2.1 — Cancellation verification hotfix
Deploy Code.gs as a new version of the same existing Web App. Current online Owner PIN/password and legacy enrolled device PIN are supported; expired/rotated credentials remain invalid. A failed Google Sheet refresh no longer turns a durable bill cancellation into a false owner-key error. Refund and restock retries are idempotent. If any action has an uncertain result, sync and check status before retrying. Android versionCode 13; package and signing key unchanged.

## 1.2.2 — Clear cancellation and refund UI
Bill management now shows separate bill, refund and optional stock-return states. Choose an action before entering the Owner credential; cancellation reason is only requested for cancellation. The original bill stays in history. Refund records actual money returned; stock return is optional and only for physically returned items. Completed actions cannot be repeated via the UI. Same Code.gs as 1.2.1; no new Apps Script deployment required if already deployed. Android versionCode 14, same application ID and signing key.


## 2.0.0 — manual delivery-platform billing preview
- Retains the 1.2.2 cloud-v2 authentication, application ID, signing identity, existing shop data and permissions.
- Select Swiggy or Zomato at checkout, enter the platform order ID in the customer/reference field, then add menu items. Payment is always Platform (not cash, UPI or customer credit). Existing order KOT shows the platform and order reference. New server rejects duplicate platform order references across devices; retain conflicting local records for owner reconciliation.
- Owner Reports > Online orders: optional default commission rates, actual commission base/rate, other deductions, optional food cost, separately recorded partial bank settlements and pending balance, platform comparison and Excel export. A settlement reference cannot be reused for the same bill; fees and settlements are audited, append-only. Verify statements before recording; correction/reversal and cancelled-order refund reconciliation require manual review. Contribution is only computed for cost-known orders, before overhead; not full net profit. No automatic bank verification or delivery API.
- Kitchen display uses existing shared kitchen orders and polls every 15 seconds while open; opening a KOT alone does not create a synced kitchen order. Supplier summary groups recorded purchase entries; it is not a supplier payable system. Campaign tool copies an opt-in customer message, not automated messaging.
- For shared reconciliation, back up the live shop and deploy the matching google-apps-script/Code.gs as a new version of the SAME existing Apps Script web-app deployment, preserving /exec URL, Script Properties, folder and sheets. Do not reset or create new credentials. Old cloud-v2 sign-in remains available; ledger actions are disabled until the server advertises support. Do not uninstall the signed app or clear storage. Android versionCode 15, versionName 2.0.0.
- Multi-branch isolation, supplier payable workflows and direct aggregator/payment API integration are not part of this preview. Build/test results must be reviewed before production use; physical printer, real account login and live settlement reconciliation are not established by mock tests.

## 2.0.1 — Supplier payments and delivery-order profit

- **Stock > Recipe inventory > Supplier invoices and payments:** Tick **Track unpaid supplier invoice** on a new purchase to record an outstanding supplier balance. Supplier name, invoice number and a positive purchase amount are required. Record actual partial payments with a reference and method. A cash payment is recorded once as a drawer withdrawal. Bank and UPI payments do not change the cash drawer. Legacy purchases remain in purchase totals without creating liabilities.
- **Reports > Online orders:** Enter overhead allocated to each Swiggy or Zomato order after recording its platform fees. An explicit zero is allowed. Estimated net after overhead uses only orders with known food cost, fees and allocated overhead, with GST excluded. The report and Excel export show incomplete coverage instead of estimating missing costs. Overhead revisions retain the previous record for audit and check for concurrent edits.
- Deploy the matching `google-apps-script/Code.gs` as a new version of the existing Apps Script web app to activate both workflows. Keep the current URL, Script Properties, Drive data and credentials. Android versionCode 16 uses the existing package ID and signing configuration.


## 2.0.10 — RAVI POS 3.0 staging increment (not final release)
- Department-oriented Shop tools with existing role checks, shortcuts to payroll, kitchen, campaign drafts, supplier records, finance and cloud settings.
- Supplier comparison uses latest recorded purchase amount/quantity per ingredient and supplier, sorted by historical unit cost. Not a live quote or purchase ordering integration. No new cloud fields, no shop data reset.
- App display name RAVI POS; existing Android/iOS identifiers, Electron package and userData directory, signing configuration and shop name remain unchanged. Staging workflows produce candidate builds only; iOS IPA is unsigned.
- Pending: task assignment, leave, purchase orders, automatic campaign sending, full offline KOT/reconciliation and production real-device QA. Do not install on the live shop before regression and migration verification.


## 2.0.11 — Staging: menu shortcodes and tax register
- Owner can configure unique menu shortcodes on existing item options, synced through existing ops config. Requires matching Apps Script deployment (same URL, data, credentials). Old server hides shortcode input. Exact code + Enter uses existing add-to-cart/options flow. No change to pricing or tax calculation.
- Owner can export a date-filtered Excel register of saved tax, amounts and cancellation states; not a statutory GST return. Existing historical tax not recalculated. Customer/table or platform reference shown on print preview. Finance includes expense shortcut. Dynamic web manifest branding RAVI POS.
- Existing package IDs, signing configuration and shop storage unchanged. Still pending: configurable taxes, true split bills, terminal management, staff tasks/leave, purchase orders, direct aggregator and marketing APIs, offline payment/KOT verification and device QA. Staging only.


## 2.0.12 — Consistent in-app icon system (staging)
- Original solid local SVG glyphs, consistent grid sizing, colored modules with light/dark contrast, icons on department cards and settings navigation, same functional handlers and accessibility labels. Native select options use text rather than platform-dependent emoji. Some legacy dynamic status/notification glyphs remain unchanged. Launcher icon, package IDs, signing and shop data unchanged. No external icon dependency. Browser regression and platform build verification required before installation.


## 2.0.13 — Isolated fresh-install onboarding (staging)
- Existing installation storage is not reset; fresh installations start with an empty menu and blank cloud link/address, and no Takencafe default menu restore. First local setup requires shop name and replacement ID/password before billing. Fresh devices can explicitly join an existing cloud shop with its link and issued login. Shared local bootstrap credentials are not cloud credentials. One shop per storage profile, no in-place switching of populated shops. New cloud deployments must use separate folders, script and keys. Added fresh setup and credential rotation browser coverage; real-device migration/performance still pending.


## 2.0.14 — Printer reliability (staging)
- Prevent overlapping Bluetooth prints/pairing, handle interrupted writes and disconnected printers, distinguish supported write modes, and recheck receipt/account after pairing. No automatic reprint or bill mutation. Successful write is described as sent, not physical print confirmation.
- Browser mock regression covers duplicate print tap, write rejection, retry state and saved bill preservation. Physical printer and OS Web Bluetooth support still require real-device verification; use System / USB Print where unsupported. iOS IPA remains unsigned. No production cloud changes.


## 2.0.15 — Reports design and original logo matching (staging)
- Reports overview gets a burgundy header, icon-led KPI cards, grouped date/staff filters and Excel exports, separated analytics panels, and themed tables. Existing report calculations, role restrictions and underlying records unchanged. Original coffee-cup icon artwork and launcher assets retained; header/login logo surface matches warm cream/burgundy UI. Adds responsive report screenshot coverage and structure assertions in existing QA. No production data or cloud change.


## 2.0.16 — Restore existing RAVI POS R monogram in UI (staging)
- Login/header use the original repository `icons/icon.svg` navy/gold R monogram (unchanged artwork), paired with the RAVI POS name and a contrasting dark background/gold outline, preserving the burgundy report theme. Corrects the failed logo foreground/background contrast assertion from 2.0.15 without weakening the contrast requirement. Launcher assets unchanged; latest wordmark variants not substituted without a confirmed choice. No business data changes.


## 2.0.17 — Logo-led navy and gold theme (staging)
- Removes mismatching burgundy branding tokens; original navy/gold R artwork remains unchanged. Navy headers/home/report panels, amber-gold primary actions, gold active states, light neutral workspace and deep navy dark mode. Semantic warning/error/success and module icon colors remain distinct. PWA metadata and offline SVG caching aligned. Adds computed palette assertions; existing business functions and records untouched.


## 3.0.0 beta 1 — Staff workflows and purchase orders (staging)
- Cloud-authenticated task assignment, staff completion, owner review/reopen/cancel; staff leave request, overlap check and owner approve/decline; single-item supplier purchase order draft/ordered/received/cancelled. Append-only changes with stale-state and replay protection; staff see only their own workflows and never purchase costs/orders. No automatic stock receipt, payment or payroll change. Record actual purchases separately. New modules require matching Apps Script deployment on same existing URL and storage; no automatic third-party integrations. Beta only: configurable GST, true split bills, full terminal and offline reconciliation, API automation and device QA remain release gates. iOS candidate unsigned. Existing data untouched.


## 3.0.0 beta 2 — Tax profiles, counter attribution and campaign reminders
- Shared order-type GST rates (Dine-in, Takeaway, Delivery, manual Swiggy/Zomato), inclusive/exclusive prices; unchanged 5% fallback and saved tax snapshots in receipts/register. Tax is optional and existing rounding retained. Item-specific mixed GST and statutory returns not implemented. Owner configures applicable rates.
- Owner-defined counter names, per-installation counter assignment, distinct invoice reference suffix when counters enabled, counter-wise sales report. Existing shared menu, stock and kitchen sync retained; does not independently guarantee disconnected terminals have current stock or table state. No new payment API.
- Shared scheduled campaign drafts with due reminders, manual copy/send and mark completed; no automated external sending or customer consent registry. Existing API-free workflows unchanged. Matching existing Apps Script deployment required, no reset. Remaining release gates: item-level GST, true split invoices, QR offline/private generation, full offline KOT/conflict reconciliation, terminal enrollment/routing, customer opt-in tracking and device tests. All work staging only.


## 3.0.0 RC1 — release candidate (not production certified)
- Optional individual menu tax overrides, grouped rate calculations with proportional discount allocation, saved item tax snapshots and tax register details. Same rates in staff cloud validation; packing uses order-type rate; existing rounded grand totals retained. Accountant must verify applicability.
- Split unsent local bills by item quantity into current bill and a separate unpaid held draft; no financial write. Requires held-bill feature, no table/KOT or platform order, no existing packing/discount, and no resumed draft. Each invoice is checked out separately. This is not atomic multi-party checkout for a shared table.
- Counter-tagged kitchen tickets with filtering, idempotent open retries do not regress status. Owner marketing consent log with opt-in evidence, withdrawal and re-opt-in. No automated message API.
- Full offline KOT queue/reconciliation and live device/printer/terminal validation remain blockers to declaring a final production release. Existing cloud deployment must be upgraded without resetting data or changing URL. iOS unsigned. No production branch or data change.


## 3.0.0 RC2 — pending KOT recovery
- On updated cloud, persist kitchen attempt as held draft before network request. Pending draft is recoverable on same device; retry uses stable order ID without regressing status. Checkout is blocked while that draft is unresolved. Explicit cancellation on server creates durable tombstone, preventing delayed open replay. No automatic offline kitchen delivery, no automatic stock/payment change; reconnect and resolve manually. Offline print is local only. Confirm real-device behavior, recovery on storage errors, and mixed-version rollout before production. Matching same-URL Apps Script deployment needed. Release candidate remains unsigned on iOS and unverified on real shop devices.


## 3.0.0 RC3 — Restore original Android RAVI branding only
Restore the exact November 29 2026 navy/orange R PNG files from commit 896e810cacd1302ffea33c5d647dc14b44e82017, replacing the later coffee-cup PNGs. Existing matching SVG, current dashboard, colored module icons, reports layout, themes, billing, application IDs, authentication, cloud configuration, and all business logic untouched. Cross-platform prebuild checks pin original artwork hashes; Android APK check verifies embedded PNG/SVG and native launcher pixels. Cache/version increment only. No new feature or redesign.
