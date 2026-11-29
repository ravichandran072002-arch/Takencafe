# RAVI POS 1.1.1 — prototype layout completion
The app retains the existing POS functionality, storage keys, cloud schema, signing identity and login markup. The changes in 1.1.1 are post-login UI and existing-account actions only.

## Changes since 1.1.0
- index.html: five primary bottom navigation buttons; Home landing with prototype-style grouped cards, existing secondary functions accessible from Home; Team Access reordered to user accounts, permissions, ownership, and account creation; explicit Co-Owner selection; desktop checkout footer and measured counter height.
- ui.css: scoped Day/Dark layout, responsive cards, bottom navigation, mobile live bill bar above navigation, desktop Save button anchored inside the visible card.
- ravi-fixes.js: successful sign-in opens Home instead of Billing; original login markup is unchanged.
- ravi-cloud.js: dedicated existing-account Co-Owner action using the existing server role API, with authorization and confirmation. No backend schema change.
- desktop/package.json: version 1.1.1; same app ID and existing data directory.
- .github/workflows/build-apk.yml: versionCode 3 and versionName 1.1.1, same Android applicationId com.takencafe.ravi.fresh and same signing key configuration.
- sw.js: app-shell cache revision v50; no localStorage/IndexedDB deletion.
- tests/team-access-browser.cjs: isolated mock browser verification including layouts, billing, team accounts, and 80 screen/theme combinations.

## Safe upgrade
Back up device and cloud records first; install the new version over the existing signed app, without uninstalling or clearing app data. Retain the same Google Apps Script deployment, Drive file, Sheet, and properties. The previous Team Access Apps Script update is still required if it was not deployed yet; no new Apps Script code changes are needed for 1.1.1. Do not replace or reset the live backup.

## Verification
Tested 80 rendered combinations (5 viewport sizes, 2 themes, 8 screen paths) with mock shop data. No horizontal overflow; fixed bottom navigation and desktop checkout fit verified. Co-owner promotion retained the primary owner and old bill totals; manager permission updates, legacy migration, PIN/password rotation, deactivation and checkout passed mock tests. Original sign-in markup was compared byte-for-byte. The app matches the prototype's requested navigation and card flows with existing production functionality; this is a responsive adaptation, not a literal pixel copy of the mobile demo frame. Actual device in-place installation, production Google Apps Script sync, physical printer and complete large-history stress testing still require a safe real-device test. No live shop data was touched.
