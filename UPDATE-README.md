# RAVI POS — Team Access source replacement

Base: Takencafe branch `work/ravi-staff-pin-flow`, prior signed APK workflow commit 636647be3f54ed469dd9304d192f5d933258e252. This is a replacement-file package, not an installer or a full project. The attached HTML prototype was the visual reference; the repository supplied the existing app source. Keep all unchanged project files and icons.

## Safe update sequence
1. Before production changes, export/backup each device and the existing cloud backup/Google Sheet. Retain the old installer, signing key, Apps Script deployment URL, project properties, and old project folder. Do not clear site/app data or uninstall.
2. Extract this archive into a **copy** of the downloaded repository, preserving the relative paths (including .github). Replace only the included files. No live repository, device storage, or Apps Script was modified by preparing this package.
3. Deploy the included `google-apps-script/Code.gs` as a new version of the SAME existing Apps Script deployment. Keep its Script Properties, Drive folder, existing JSON file and Sheet. Root Code.gs is identical; do not paste both versions. The embedded copy in ravi-cloud.js is updated too.
4. Build using existing GitHub signing secrets. Android application ID remains `com.takencafe.ravi.fresh`; the previous workflow generated versionCode 1 and the replacement sets 2, versionName 1.1.0. Confirm the installed APK's versionCode and certificate fingerprint before updating; if it already has versionCode >= 2, raise the new value to one higher. The production keystore is not included.
5. Test an in-place update on a spare device / copied test data first; compare record counts, bill totals, menu, owner access, and sync. Use the same origin/app identity. Never clear storage to resolve a login or update problem.

## Changed files
- index.html: additive settings defaults, bill attribution, Team Access and Home cards, four manager toggles, owner identity, deactivation dialog, credential controls, shift tally, attendance, menu guards, live cart badges, checkout label, report placement, initial cloud read before first write.
- ui.css: post-login scoped slate/card design and day/dark overrides; existing login CSS retained.
- ravi-fixes.js: cloud Manager signs in via existing Staff Login, local deactivation keeps records, authorization and audit hooks.
- ravi-cloud.js: distinct manager role, manager-only API calls, cloud permissions and role refresh, owner credential changes, account list, embedded backend.
- Code.gs / google-apps-script/Code.gs: same backend; role/permission/credential validation, manager operations, audit attribution, record merges preserving absent settings fields.
- sw.js: shell cache revision; does not clear localStorage or IndexedDB.
- manifest.json, desktop/package.json, desktop/main.cjs: RAVI POS display name; existing Electron app ID and prior data directory retained. The previous directory is selected if detected.
- .github/workflows/build-apk.yml: unchanged package ID and signing secret names; versionCode increment plus generated name/manifest checks.
- .github/workflows/build-desktop.yml, build-mac.command: renamed macOS bundle/executable verification.
- tests/team-access-mock.cjs: offline mock Apps Script regression checks. Run from project root with node tests/team-access-mock.cjs.

## Data schema audit and limitations
Existing app uses localStorage (tc_settings, tc_menu, tc_bills, tc_expenses, tc_shop_entries, tc_attendance, tc_auth_users, deletion tombstones, appearance and printer keys); no IndexedDB schema was found in the inspected sources. Apps Script keeps credential hashes and roles in Script Properties and merges JSON backup records by stable ID/revision. New fields are additive; legacy staff values are used for bill attribution when possible. Local broker credentials and actual passwords are not uploaded in backup data. New manager permissions default OFF; owner explicitly grants access. Existing Co-Owners remain Co-Owners.

Mock tests passed for Staff PIN promotion, denied/allowed manager menu write, cash and attendance, PIN/password rotation, staff deactivation, preservation of prior bill totals/settings/menu. All JS syntax and YAML/JSON parsing checks passed; login markup byte-for-byte unchanged. No live shop, full device/browser rendering, actual signing, installer build, or zero-data-loss upgrade was verified. The provided native Chromium launcher could not start. This is a prototype-inspired integration, not a pixel-verified replica of every screen. Existing billing-first login behavior is retained, with Home accessible from navigation. Manager menu edits currently support adding/editing; removing/restoring defaults remains Owner-only. Existing storage and full-backup sync design remains; live cart updates avoid rebuilding the menu on every quantity change, but large-history scalability was not load tested. Major action history is device-local; cloud records include actor attribution for supported operations. Offline devices cannot receive immediate remote deactivation or permission-change notices; online requests enforce changes and periodic sync refreshes the session. Do not treat this as a fully tested production release.
