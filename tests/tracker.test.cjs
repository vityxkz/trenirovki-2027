// Автотесты трекера в настоящем браузере. Запуск: node --test tests/tracker.test.cjs
// Нужен Playwright: npm i --no-save playwright && npx playwright install chromium
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..'), KEY = 'trenirovki-2027';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let server, browser, url;

before(async () => {
  server = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });

// 8 марта 2027 — понедельник: отжимания и пресс
async function open(t, { date = '2027-03-08', width = 390, store, sw = 'block' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: sw, reducedMotion: 'reduce' });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.clock.setFixedTime(new Date(date + 'T12:00:00'));
  if (store !== undefined) await page.addInitScript(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, [KEY, store]);
  await page.goto(url);
  await ready(page);
  return page;
}
const ready = p => p.waitForFunction(() => !document.getElementById('note').disabled);
const ex = (p, e) => p.locator(`#list [data-a="x-${e}"]`);
const pressed = (p, e) => ex(p, e).getAttribute('aria-pressed');
const day = (p, d) => p.evaluate(([k, d]) => JSON.parse(localStorage.getItem(k) || '{}').days?.[d]?.v, [KEY, d]);
const opts = { concurrency: 4, timeout: 45000 };

test('трекер', opts, async t => {
  const jobs = [];
  const it = (name, fn) => jobs.push(t.test(name, fn));

  it('открывается без ошибок и показывает план дня', async t => {
    const p = await open(t);
    assert.equal(await p.textContent('#dname'), '8 марта');
    assert.match(await ex(p, 'push').innerText(), /3 подхода по 19/);
    assert.match(await p.textContent('#dsub'), /Понедельник.*Сделано 0 из 2/);
    assert.deepEqual(p.errors, []);
  });

  it('отметка сохраняется после перезагрузки, отмена её снимает', async t => {
    const p = await open(t);
    await ex(p, 'push').click();
    await p.reload(); await ready(p);
    assert.equal(await pressed(p, 'push'), 'true');
    assert.deepEqual((await day(p, '2027-03-08')).push, [19, 19, 19]);
    await ex(p, 'abs').click();
    assert.match(await p.textContent('#dsub'), /Всё сделано/);
    await p.click('#undo');
    assert.equal(await pressed(p, 'abs'), 'false');
    assert.equal(await pressed(p, 'push'), 'true');
  });

  it('старт 3×10: при максимуме 10 не опускается, с ростом максимума растёт', async t => {
    const store = push => JSON.stringify({ days: {}, tests: { '2026-12-26': { v: { push }, u: 1 } } });
    const [a, b] = await Promise.all([open(t, { date: '2027-01-01', store: store(10) }), open(t, { date: '2027-01-04', store: store(15) })]);
    for (const e of ['push', 'abs']) assert.match(await ex(a, e).innerText(), /3 подхода по 10/);
    for (let i = 0; i < 3; i++) await a.click('[data-a="w7"]');
    const d = await open(t, { date: '2027-01-05', store: JSON.stringify({ days: {}, tests: { '2026-12-26': { v: { dips: 5, pull: 5 }, u: 1 } } }) });
    assert.match(await ex(d, 'dips').innerText(), /3 подхода по 10/);
    assert.match(await ex(d, 'pull').innerText(), /3 подхода по 3/);
    assert.match(await ex(a, 'push').innerText(), /3 подхода по 10/);
    assert.match(await ex(b, 'push').innerText(), /3 подхода по 10/);
    for (let i = 0; i < 3; i++) await b.click('[data-a="w7"]');
    assert.match(await ex(b, 'push').innerText(), /3 подхода по 1[12]/);
  });

  it('клавиши: пробел ставит галочку, стрелки листают дни', async t => {
    const p = await open(t, { width: 1300 });
    await p.keyboard.press('Space');
    assert.equal(await pressed(p, 'push'), 'true');
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.textContent('#dname'), '9 марта');
    await p.keyboard.press('KeyT');
    assert.equal(await p.textContent('#dname'), '8 марта');
  });

  it('пробежка: шаг полкилометра, не меньше 0,5', async t => {
    const p = await open(t);
    await ex(p, 'run').click();
    await p.click('[data-a="r+"]');
    assert.equal((await day(p, '2027-03-08')).run, 2.5);
    for (let i = 0; i < 6; i++) await p.click('[data-a="r-"]');
    assert.equal((await day(p, '2027-03-08')).run, 0.5);
  });

  it('план растёт от максимума и упирается в 80%', async t => {
    const p = await open(t);
    await p.click('[data-a="p-push"]');
    assert.match(await ex(p, 'push').innerText(), /4 подхода по 10/);
    await p.click('[data-a="w7"]');
    assert.match(await ex(p, 'push').innerText(), /4 подхода по 12/);
    for (let i = 0; i < 6; i++) await p.click('[data-a="w7"]');
    assert.match(await ex(p, 'push').innerText(), /4 подхода по 16/);
  });

  it('перенос на другое устройство складывает отметки', async t => {
    const [a, b] = await Promise.all([open(t), open(t)]);
    await ex(a, 'push').click();
    await ex(b, 'abs').click();
    const code = await a.evaluate(k => btoa(localStorage.getItem(k)), KEY);
    await b.click('#mvo'); await b.fill('#mvt', code); await b.click('#mvl');
    assert.match(await b.textContent('#mvm'), /обновлено записей: 1/);
    assert.equal(await pressed(b, 'push'), 'true');
    assert.equal(await pressed(b, 'abs'), 'true');
  });

  it('неверный код не портит данные', async t => {
    const p = await open(t);
    await ex(p, 'push').click();
    await p.click('#mvo'); await p.fill('#mvt', 'не код'); await p.click('#mvl');
    assert.match(await p.textContent('#mvm'), /Код не подошёл/);
    assert.equal(await pressed(p, 'push'), 'true');
  });

  it('заметка остаётся у своего дня, если сразу уйти на другой', async t => {
    const p = await open(t);
    await p.fill('#note', 'Легко <b>пошло</b>');
    await p.click('[data-a="d2027-03-09"] >> nth=0');
    assert.equal(await p.inputValue('#note'), '');
    assert.equal((await day(p, '2027-03-08')).note, 'Легко <b>пошло</b>');
  });

  it('испорченное хранилище не ломает страницу', async t => {
    const p = await open(t, { store: '{сломано' });
    await ex(p, 'push').click();
    assert.equal(await pressed(p, 'push'), 'true');
    assert.deepEqual(p.errors, []);
  });

  it('границы года и дни теста максимума', async t => {
    const p = await open(t, { date: '2026-12-26' });
    assert.equal(await p.textContent('#dname'), '1 января');
    assert.match(await p.textContent('#dsub'), /До старта 6 дней/);
    await p.keyboard.press('ArrowLeft');
    assert.equal(await p.textContent('#dname'), '1 января');
    assert.equal(await p.locator('#map button').count(), 365);
    await p.locator('#map [data-a="d2027-01-29"]').click();
    assert.equal(await ex(p, 'test').count(), 1);
    await p.locator('#map [data-a="d2027-01-28"]').click();
    assert.match(await p.textContent('#dsub'), /День отдыха/);
  });

  for (const width of [320, 390, 800, 1300]) it(`нет горизонтальной прокрутки при ширине ${width}`, async t => {
    const p = await open(t, { width });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  it('работает без интернета', async t => {
    const p = await open(t, { sw: 'allow' });
    await ex(p, 'push').click();
    await p.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
    await p.context().setOffline(true);
    await p.reload(); await ready(p);
    assert.equal(await pressed(p, 'push'), 'true');
  });

  await Promise.all(jobs);
});
