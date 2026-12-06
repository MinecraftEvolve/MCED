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
#Level
#Range: 1 ~ 10
level = 99
`);
fs.writeFileSync(path.join(dir, 'config', 'removedmod-common.toml'), 'old = 1\n');
fs.mkdirSync(path.join(dir, '.mced'), { recursive: true });
fs.writeFileSync(path.join(dir, '.mced', 'recommendations.json'), JSON.stringify({ version: 1, mods: { testmod: [{ file: 'testmod-common.toml', key: 'maxPower', value: 400, reason: 'pack balance' }] } }));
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
  console.log('problems badge:', await page.getByText(/\d+ problems?/).count());
  if (await mod.count()) { await mod.click(); await page.waitForTimeout(2500); }
  await page.getByText('Review & save').scrollIntoViewIfNeeded();
  await page.evaluate(() => { document.querySelector('main:last-of-type, main').scrollTo(0, 99999); document.querySelectorAll('main').forEach(m => m.scrollTo(0, 99999)); }); await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/3-editor.png' });
  // edit: toggle first switch-like control, then check chips/undo/review
  const fogBox = await page.getByText('Render fog').first().boundingBox(); await page.mouse.click(1285, fogBox.y + 8); await page.waitForTimeout(600);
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
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.getByText('Apply all').click(); await page.waitForTimeout(500);
  console.log('after Apply all, unsaved shown:', await page.getByText('Unsaved changes').count());
  await page.screenshot({ path: OUT + '/8-suggestion-applied.png' });
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
  await page.getByText('Raw', { exact: true }).click(); await page.waitForTimeout(2500);
  await page.getByText('Compare with mod default').click(); await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '/9-raw-diff.png' });
  await page.getByText('Visual', { exact: true }).click(); await page.waitForTimeout(800);
  await page.getByText('Tools').click(); await page.getByText('Pack Problems').click(); await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/10-pack-problems.png' });
  await page.keyboard.press('Escape'); await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Modpack Update Assistant').click(); await page.waitForTimeout(500);
  await page.getByText('Save snapshot').click(); await page.waitForTimeout(4000);
  await page.getByText('Compare with snapshot').click(); await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/11-update-assistant.png' });
  console.log('snapshot exists:', fs.existsSync(INST + '/.mced/update-snapshot.json'));
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Pack Changes').click(); await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/12-pack-changes.png' });
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Pack Problems').click(); await page.waitForTimeout(4000);
  await page.getByText(/Fix \d+ automatically/).click(); await page.waitForTimeout(4000);
  console.log('after auto-fix:', fs.readFileSync(INST + '/config/testmod-common.toml', 'utf8').match(/level = .*/)[0]);
  await page.screenshot({ path: OUT + '/13-after-fix.png' });
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Config Profiles').click(); await page.waitForTimeout(500);
  await page.getByPlaceholder('Name for the current settings').fill('low-end');
  await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/14-profiles.png' });
  console.log('profile file:', fs.existsSync(INST + '/.mced/profiles/low-end.json'));
  await page.getByRole('button', { name: 'Preview', exact: true }).click(); await page.waitForTimeout(600);
  console.log('preview shown:', await page.getByText(/would change/).count());
  await page.screenshot({ path: OUT + '/14b-preview.png' });
  await page.getByRole('button', { name: 'Apply', exact: true }).click(); await page.waitForTimeout(3000);
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.locator('[title$="this setting"]').first().click({ force: true }); await page.waitForTimeout(800);
  console.log('pins file:', fs.existsSync(INST + '/.mced/pins.json') && fs.readFileSync(INST + '/.mced/pins.json', 'utf8').replace(/\s+/g, ' '));
  await page.getByText('Tools').click(); await page.getByText('Pinned Settings').click(); await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + '/15-pinned.png' });
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Leftover Configs').click(); await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '/16-leftover.png' });
  await page.getByText('removedmod-common.toml').click();
  await page.getByText('Archive selected').click(); await page.waitForTimeout(2500);
  console.log('leftover archived:', fs.existsSync(INST + '/.mced/archive/removedmod-common.toml'), 'original gone:', !fs.existsSync(INST + '/config/removedmod-common.toml'));
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  console.log('sidebar problem dot:', await page.locator('[title*="outside the allowed range"]').count());
  await page.getByText('Reset section').first().click(); await page.waitForTimeout(500);
  console.log('after reset section, unsaved:', await page.getByText('Unsaved changes').count());
  await page.getByText('Raw', { exact: true }).click(); await page.waitForTimeout(2500);
  await page.getByText('Compare with backup').click(); await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '/17-backup-diff.png' });
  await page.getByText('Visual', { exact: true }).click(); await page.waitForTimeout(800);
  await page.getByText('Tools').click(); await page.getByText('Recommendations', { exact: true }).click(); await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + '/18-recommendations.png' });
  console.log(errors.filter(e => !/modrinth/.test(e)).join('\n') || 'no errors');
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  await page.getByText('Tools').click(); await page.getByText('Recently Changed Configs').click(); await page.waitForTimeout(2500);
  console.log('recent rows:', await page.getByText(/ago$|just now/).count());
  await page.screenshot({ path: OUT + '/19-recent.png' });
  await page.mouse.click(5, 450); await page.waitForTimeout(400);
  console.log('mod subtitle:', await page.getByText(/settings/).first().textContent().catch(() => 'none'));
  await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, OUT + '/configs-export.zip');
  page.once('dialog', (d) => d.accept());
  await page.getByText('Tools').click(); await page.getByText('Export Configs as .zip').click(); await page.waitForTimeout(2500);
  console.log('zip exported:', fs.existsSync(OUT + '/configs-export.zip'), fs.existsSync(OUT + '/configs-export.zip') && fs.statSync(OUT + '/configs-export.zip').size);
  await page.keyboard.press('Control+f'); await page.waitForTimeout(400);
  await page.keyboard.type('mod:testmod type:boolean'); await page.waitForTimeout(700);
  console.log('operator search rows:', await page.getByText('enableFog').count());
  await page.screenshot({ path: OUT + '/20-operators.png' });
  await page.keyboard.press('Escape');
  // closing with unsaved edits now asks first (by design), so end the process directly
  app.process().kill(); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
