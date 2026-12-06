/**
 * Security smoke test for the Electron main process (run with a display, e.g. `xvfb-run -a node scripts/smoke-electron.js`).
 * Needs `npx vite` running on :5173 and `npm run build:main` done. Requires `playwright`.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const ROOT = path.resolve(__dirname, '..');
const inst = fs.mkdtempSync(path.join(os.tmpdir(), 'mced-smoke-'));
fs.mkdirSync(path.join(inst, 'config'));
fs.writeFileSync(path.join(inst, 'config', 'test-common.toml'), 'a = 1\n');
(async () => {
  let pw;
  try { pw = require('playwright'); } catch { console.error('This script needs Playwright, which is not a project dependency. Install it separately first: npm i --no-save playwright'); process.exit(2); }
  const app = await pw._electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' } });
  await app.firstWindow(); await new Promise(r=>setTimeout(r,3000)); const page = app.windows().find(w=>w.url().includes('localhost:5173')); if(!page) throw new Error('no app window: '+app.windows().map(w=>w.url()));
  await page.waitForLoadState('domcontentloaded');
  page.on('console', m => { if (m.type()==='error') console.log('CONSOLE', m.type(), m.text().slice(0,200)); });
    const r = {};
  r.apiKeys = await page.evaluate(() => Object.keys(window.api||{}).length);
  r.readOutside = await page.evaluate(() => window.api.readFile('/etc/hostname'));
  r.writeOutside = await page.evaluate(() => window.api.writeFile('/tmp/mced-evil.txt','x'));
  r.openExt = await page.evaluate(() => window.api.openExternal('file:///etc/passwd'));
  r.openEditor = await page.evaluate(() => window.api.openInEditor('/etc/passwd','code; touch /tmp/pwned'));
  r.getPath = await page.evaluate(() => window.api.getAppPath('exe'));
  r.readBefore = await page.evaluate((p) => window.api.readFile(p+'/config/test-common.toml'), inst);
  r.detect = await page.evaluate((p) => window.api.detectInstance(p), inst).then(x=>x.success);
  r.readAfter = await page.evaluate((p) => window.api.readFile(p+'/config/test-common.toml'), inst);
  r.writeBadExt = await page.evaluate((p) => window.api.writeFile(p+'/config/x.exe','x'), inst);
  r.writeOk = await page.evaluate((p) => window.api.writeFile(p+'/config/new.toml','b = 2'), inst);
  r.kubejsOutside = await page.evaluate(() => window.api.kubeJSDetect('/etc').catch(e=>'REJECTED: '+e.message.slice(0,80)));
  r.csp = await page.evaluate(() => document.querySelector('meta[http-equiv]').content.includes("'unsafe-inline'; style")|| document.querySelector('meta[http-equiv]').content.slice(0,60));
  r.title = await page.title();
  console.log(JSON.stringify(r, null, 1));
  const denied = (x) => x && x.success === false;
  const checks = [
    ['outside read denied', denied(r.readOutside)], ['outside write denied', denied(r.writeOutside)],
    ['file: URL blocked', denied(r.openExt)], ['editor injection blocked', denied(r.openEditor)],
    ['app path allowlist', denied(r.getPath)], ['read before detect denied', denied(r.readBefore)],
    ['read after detect ok', r.readAfter && r.readAfter.success], ['bad ext write denied', denied(r.writeBadExt)],
    ['config write ok', r.writeOk && r.writeOk.success], ['instance IPC scoped', String(r.kubejsOutside).startsWith('REJECTED')],
  ];
  const failed = checks.filter(([, ok]) => !ok);
  console.log(failed.length ? 'FAILED: ' + failed.map((c) => c[0]).join(', ') : 'ALL SECURITY CHECKS PASSED');
  if (failed.length) process.exitCode = 1;
  await app.close();
})().catch(e => { console.error('FAIL', e.message.slice(0,500)); process.exit(1); });
