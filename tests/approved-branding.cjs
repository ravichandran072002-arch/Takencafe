const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..');
const expected={
  "icon.png": "ed2b996ac69c758b163dc49982fd0eb36770f771",
  "icons/icon-192.png": "f1fbfa58bc53d11219e164dcbddc7718a683d29e",
  "icons/icon-512.png": "ed2b996ac69c758b163dc49982fd0eb36770f771",
  "icons/icon-maskable-512.png": "e2bdbfa108bc486c2582fbe8852e9a1401fb3ef9",
  "icons/apple-touch-icon.png": "90e5ddcacb264fba8dfc739a6d1760f3f8c805f2",
  "icons/icon.svg": "806094cb8d38295971b486ed1a70917d88d0af3c"
};
function gitBlobHash(b){return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
for(const [name,sha] of Object.entries(expected)){assert.equal(gitBlobHash(fs.readFileSync(path.join(root,name))),sha,'Original RAVI artwork mismatch: '+name);}
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
assert.equal(manifest.name,'RAVI POS');for(const icon of manifest.icons)assert.ok(expected[icon.src]);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(html,/class="r-monogram-lg" src="\.\/icons\/icon\.svg"/);assert.match(html,/class="r-logo-badge" src="\.\/icons\/icon\.svg"/);
console.log('PASS original November 29 RAVI orange/navy artwork exact Git blob hashes; login, header and PWA reference matching assets');
