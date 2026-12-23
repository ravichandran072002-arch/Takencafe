const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..');
const expected={
  "icon.png": "02f82b18aa7f1f0cadb6299b12507fb72c0b98b0",
  "icons/icon-192.png": "5fc4fe465aafd67adef1dc255f1f5dc64013de56",
  "icons/icon-512.png": "02f82b18aa7f1f0cadb6299b12507fb72c0b98b0",
  "icons/icon-maskable-512.png": "0d90d594a324855f9d6e9b071db0e8d9992406c6",
  "icons/apple-touch-icon.png": "a2b779dd1cd1140aeede9894db03aac883561eeb",
  "icons/icon.svg": "25d1443d56a63b743bb208cd163c035fed38e0e4"
};
function gitBlobHash(b){return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
for(const [name,sha] of Object.entries(expected)){assert.equal(gitBlobHash(fs.readFileSync(path.join(root,name))),sha,'Original RAVI artwork mismatch: '+name);}
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
assert.equal(manifest.name,'RAVI POS');for(const icon of manifest.icons)assert.ok(expected[icon.src]);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(html,/class="r-monogram-lg" src="\.\/icons\/icon\.svg"/);assert.match(html,/class="r-logo-badge" src="\.\/icons\/icon\.svg"/);
console.log('PASS RAVI cherry/white artwork exact Git blob hashes; login, header and PWA reference matching assets');
