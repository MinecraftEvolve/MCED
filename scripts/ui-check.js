/**
 * End-to-end UI check against the real Electron app (run with a display: `xvfb-run -a node scripts/ui-check.js`).
 * Needs `npx vite` running on :5173 and `npm run build:main` done. Builds a fake NeoForge instance, opens it,
 * edits a setting, reviews and saves it, and exercises global search. Screenshots land in the output dir.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const AdmZip = require('adm-zip');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mced-ui-'));
const INST = path.join(OUT, 'instance');
function makeInstance(dir) {
const AdmZip = require('adm-zip');

fs.rmSync(dir, { recursive: true, force: true });
for (const d of ['mods', 'config']) fs.mkdirSync(path.join(dir, d), { recursive: true });
const z = new AdmZip();
z.addFile('META-INF/neoforge.mods.toml', Buffer.from('modLoader="javafml"\nloaderVersion="[1,)"\nlicense="MIT"\n[[mods]]\nmodId="testmod"\nversion="1.0.0"\ndisplayName="Test Mod"\ndescription="A mod for the UI check"\n'));
z.addFile('assets/testmod/lang/en_us.json', Buffer.from(JSON.stringify({ 'testmod.configuration.maxPower': 'Maximum Power', 'testmod.configuration.maxPower.tooltip': 'Upper limit of the machine', 'testmod.configuration.enableFog': 'Render fog' })));
z.addFile('config/testmod-common.toml', Buffer.from('maxPower = 100\nenableFog = true\n'));
z.writeZip(path.join(dir, 'mods', 'testmod-1.0.0.jar'));
fs.writeFileSync(path.join(dir, 'config', 'testmod-common.toml'),
`#Max power of machines
#Range: 1 ~ 500
maxPower = 250
#Fog
enableFog = false
#Name
label = "hello"
tags = ["a", "b"]
`);
fs.writeFileSync(path.join(dir, 'mmc-pack.json'), JSON.stringify({ formatVersion: 1, components: [{ uid: 'net.minecraft', version: '1.21.1' }, { uid: 'net.neoforged', version: '21.1.1' }] }));


}

makeInstance(INST);
(async () => {
  const pw = require('playwright');
  const app = await pw._electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' } });
  await app.firstWindow(); await new Promise(r => setTimeout(r, 3000));
  const page = app.windows().find(w => w.url().includes('localhost:5173'));
  const errors = [];
  page.on('requestfailed', r => errors.push('REQFAIL ' + r.url()));
  page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 200)); });
  await page.setViewportSize({ width: 1400, height: 900 });
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, INST);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + '/1-landing.png' });
  const btn = page.getByText(/open (an )?(instance|folder)|browse|select/i).first();
  console.log('landing button:', await btn.textContent().catch(() => 'none'));
  await btn.click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/2-after-open.png' });
  const mod = page.getByText('Test Mod').first();
  if (await mod.count()) { await mod.click(); await page.waitForTimeout(2500); }
  await page.getByText('Review & save').scrollIntoViewIfNeeded();
  await page.evaluate(() => { document.querySelector('main:last-of-type, main').scrollTo(0, 99999); document.querySelectorAll('main').forEach(m => m.scrollTo(0, 99999)); }); await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/3-editor.png' });
  // edit: toggle first switch-like control, then check chips/undo/review
  await page.mouse.click(1285, 394); await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/4-edited.png' });
  await page.getByText('Review & save').click(); await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/5-review.png' });
  await page.getByText('Cancel').click();
  await page.getByPlaceholder(/Search settings/).fill('power'); await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/6-search.png' });

  await page.getByPlaceholder(/Search settings/).fill('');
  await page.getByText('Review & save').click(); await page.getByText('Save changes').click(); await page.waitForTimeout(1200);
  console.log('SAVED FILE:\n' + fs.readFileSync(INST + '/config/testmod-common.toml', 'utf8'));
  console.log('BAK exists:', fs.existsSync(INST + '/config/testmod-common.toml.bak'));
  await page.keyboard.press('Control+f'); await page.waitForTimeout(400);
  await page.keyboard.type('fog'); await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/7-global.png' });
  console.log(errors.filter(e => !/modrinth/.test(e)).join('\n') || 'no errors');
  await app.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
