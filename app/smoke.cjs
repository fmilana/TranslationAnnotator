// Run with a separate web worktree as the first argument.
const { _electron, chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const JSZip = require('jszip');
const http = require('node:http');
const web = path.resolve(process.argv[2] || '../../TranslationAnnotator-web');

async function exercise(page, desktop) {
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => errors.push(err.message));
  page.on('dialog', async dialog => { errors.push(dialog.message()); await dialog.dismiss(); });
  if (!desktop) await page.locator('#welcomePopup button').click();
  await page.waitForSelector('td:nth-child(3) [data-index]');
  const first = page.locator('td:nth-child(3) [data-index]').first();
  await first.hover();
  await page.waitForSelector('td:first-child .highlight-text');
  await first.click();
  await page.waitForSelector('#explanationPopup .explanation-content');
  await page.click('#explanationPopup button');
  await page.click('#darkModeToggle');
  await page.waitForSelector('body.bg-dark');
  await page.click('#darkModeToggle');
  await page.waitForSelector('body:not(.bg-dark)');
  const choose = async (type, index) => {
    await page.click('#' + type + 'Dropdown');
    await page.locator('.' + type + '-item').nth(index).click();
    await page.waitForSelector('#loadingScreen', {state:'hidden'});
  };
  let checked = 0;
  for (const [m, model] of ['gpt','claude','gemini'].entries()) {
    await choose('model', m);
    for (const [t, translator] of ['knight','behn','glanvill'].entries()) {
      await choose('translator', t);
      for (const [i, tag] of ['IIM','SC','LS','RW','UP','NCE'].entries()) {
        await choose('tag', i);
        const data = require('./data/cache/' + model + '/' + translator + '_' + tag + '.json');
        await page.waitForFunction(count => document.querySelector('#aiCount').textContent === count,
          data.counts.ai + ' highlighted of ' + data.counts.proposed + ' proposed');
        assert.equal(await page.locator('#comparisonTableBody tr').count(), data.chunks.length);
        assert.equal(await page.locator('td:nth-child(3) [data-index]').count(), data.counts.ai);
        assert.equal(await page.locator('td:nth-child(2) .highlight-text').count(), data.counts.manual);
        if (translator === 'knight') {
          assert.equal(await page.locator('td:nth-child(3) em').count(), 1);
        }
        checked++;
      }
    }
  }
  console.log(checked, 'comparisons verified');
  let zip;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'annotator-smoke-'));
  try {
    if (desktop) {
      await desktop.evaluate(({dialog}, dir) => {
        dialog.showOpenDialog = async () => ({canceled:false, filePaths:[dir]});
      }, dir);
      await page.click('#saveButton');
      await page.waitForSelector('#saveButton:enabled');
    } else {
      const download = page.waitForEvent('download');
      await page.click('#saveButton');
      zip = await JSZip.loadAsync(await fs.readFile(await (await download).path()));
    }
    const root = path.join(__dirname, 'data/cache/extracted');
    const names = (await fs.readdir(root, {recursive:true})).filter(f => /\.(txt|xml)$/.test(f));
    assert.equal(names.length, 114);
    for (const name of names) {
      const got = zip ? await zip.file(name).async('nodebuffer')
        : await fs.readFile(path.join(dir, 'Translation Annotator Results', name));
      assert.ok(got.equals(await fs.readFile(path.join(root, name))), name);
    }
    assert.deepEqual(errors, []);
    console.log('All 114 files matched');
  } finally {
    await fs.rm(dir, {recursive:true, force:true});
  }
}

async function run() {
  const desktop = await _electron.launch({args:[__dirname]});
  try { await exercise(await desktop.firstWindow(), desktop); }
  finally { await desktop.close(); }
  const server = http.createServer(async (req, res) => {
    try {
      const file = path.resolve(web, '.' + req.url.split('?')[0]);
      if (!file.startsWith(web + path.sep)) throw Error();
      const types = {'.css':'text/css','.js':'text/javascript','.html':'text/html'};
      res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      res.end(await fs.readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const browser = await chromium.launch({channel: 'chrome'});
    try {
      const page = await browser.newPage({viewport:{width:1600,height:900}});
      await page.goto('http://127.0.0.1:' + server.address().port + '/index.html');
      await exercise(page);
    } finally { await browser.close(); }
  } finally { server.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
