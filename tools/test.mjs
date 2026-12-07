// QA «Гаража легенд»: node tools/test.mjs [--dist] [--sdk путь/к/playgama-bridge.js]
//   без --dist — исходник index.html (демо-режим без Bridge, как на GitHub Pages);
//   --dist     — собранный архив dist/legend-garage-<версия>/ (сначала node tools/build-playgama.mjs);
//   --sdk      — локальная копия Playgama Bridge (npm @playgama/bridge, dist/playgama-bridge.js) вместо CDN:
//                игра работает на mock-платформе Bridge (storage, язык, game_ready), реклама — демо-заглушка.
// Скриншоты: tools/shots/. Код выхода 0 — всё OK.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const argv = process.argv.slice(2);
const DIST = argv.includes('--dist');
const sdk = argv.includes('--sdk') ? path.resolve(argv[argv.indexOf('--sdk') + 1]) : null;
const version = (fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/name="game-version" content="([^"]+)"/) || [])[1];
const dir = DIST ? path.join(root, 'dist', `legend-garage-${version}`) : root;
if (!fs.existsSync(path.join(dir, 'index.html'))) { console.error('Нет ' + dir + ' — сначала node tools/build-playgama.mjs'); process.exit(1); }
const shots = path.join(root, 'tools', 'shots'); fs.mkdirSync(shots, { recursive: true });
const tag = DIST ? 'dist' : 'src';

const types = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(dir, u);
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise(r => srv.on('listening', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();
let failed = 0;
const report = (ok, name, info) => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ': ' + info : ''}`); };

async function open(viewport, opts = {}) {
  const ctx = opts.ctx || await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: !!opts.touch, isMobile: !!opts.touch });
  const page = await ctx.newPage();
  const errors = [], external = [];
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_TUNNEL|net::/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
  await page.route(u => !u.href.startsWith(base), r => {
    const u = r.request().url();
    if (u.startsWith('https://bridge.playgama.com/') && sdk) return r.fulfill({ path: sdk, contentType: 'text/javascript' });
    if (!u.startsWith('https://bridge.playgama.com/')) external.push(u);
    return r.abort();
  });
  // журнал game_ready / прогресса загрузки: перехват window.bridge до того, как его создаст SDK
  await page.addInitScript(() => {
    window.__pg = []; let b;
    Object.defineProperty(window, 'bridge', { configurable: true, get: () => b, set: v => {
      b = v;
      const wrap = () => { try {
        const pr = v.platform && Object.getPrototypeOf(v.platform);
        if (pr && !pr.__w) { const o = pr.sendMessage; pr.sendMessage = function (n, d) { window.__pg.push({ t: n, ms: Math.round(performance.now()), ld: !!document.getElementById('ld') && document.getElementById('ld').classList.contains('on') }); return o.call(this, n, d); }; pr.__w = 1; }
        if (!v.__wp) { const p = v.setGameLoadingProgress.bind(v); v.setGameLoadingProgress = x => { window.__pg.push({ t: 'progress', x }); return p(x); }; v.__wp = 1; }
      } catch (e) {} };
      // оборачиваем после initialize(): обращение к модулям SDK до инициализации пишет ошибку в консоль
      const oi = v.initialize.bind(v); v.initialize = (...a) => Promise.resolve(oi(...a)).then(r => { wrap(); return r; });
    } });
  });
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(base + (opts.q || ''));
  await page.waitForFunction(() => window.__lg && document.body && !document.body.classList.contains('boot'), null, { timeout: 15000 });
  await page.waitForTimeout(opts.wait ?? 1800);   // mock-Bridge показывает свою заставку ~1,5 с
  return { page, ctx, errors, external };
}

/* ---------- 1. Экраны ---------- */
const screens = [
  ['phone', { width: 390, height: 844 }, true], ['small-phone', { width: 320, height: 568 }, true], ['square', { width: 640, height: 640 }],
  ['landscape-phone', { width: 844, height: 390 }, true], ['tablet-portrait', { width: 768, height: 1024 }, true],
  ['tablet-landscape', { width: 1024, height: 768 }, true], ['desktop-small-window', { width: 844, height: 390 }], ['desktop', { width: 1280, height: 720 }], ['desktop-fhd', { width: 1920, height: 1080 }]
];
for (const [name, vp, touch] of screens) {
  const { page, ctx, errors, external } = await open(vp, { touch });
  const lay = await page.evaluate(() => {
    const de = document.documentElement, vh = innerHeight, vw = innerWidth, bad = [];
    for (const sel of ['.top', '#goal', '.lot', '#buy', '.ads', '.navr']) {
      const e = document.querySelector(sel); if (!e || e.offsetParent === null) continue;
      const r = e.getBoundingClientRect(); if (r.bottom > vh + 1 || r.right > vw + 1 || r.left < -1 || r.top < -1) bad.push(sel);
    }
    // пересечения соседних блоков колонки
    const blocks = ['.top', '#rent', '#goal', '.lot', '#buy', '.ads', '.navr'].map(s => document.querySelector(s)).filter(e => e && e.offsetParent !== null && getComputedStyle(e).display !== 'none').map(e => e.getBoundingClientRect());
    for (let i = 1; i < blocks.length; i++) if (blocks[i].top < blocks[i - 1].bottom - 1) bad.push('overlap#' + i);
    const minFont = Math.min(...[...document.querySelectorAll('.app *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.offsetParent !== null).map(e => parseFloat(getComputedStyle(e).fontSize)));
    const rot = getComputedStyle(document.getElementById('rot')).display !== 'none';
    return { rot, scroll: de.scrollHeight > vh + 1 || de.scrollWidth > vw + 1, bad, minFont, lot: Math.round(document.querySelector('.lot').getBoundingClientRect().height) };
  });
  await page.screenshot({ path: path.join(shots, `${tag}-${name}.png`) });
  report(!errors.length && !(DIST && external.length) && !lay.scroll && !lay.bad.length && (lay.rot ? name === 'landscape-phone' : (lay.minFont >= 10 && lay.lot >= 120)), `screen ${name} ${vp.width}x${vp.height}`,
    JSON.stringify(lay) + (errors.length ? ' errors: ' + errors.join(' | ') : '') + (DIST && external.length ? ' external: ' + external.join(', ') : ''));
  await ctx.close();
}

/* ---------- 2. Bridge: порядок запуска (только с SDK) ---------- */
if (sdk) {
  const { page, ctx, errors } = await open({ width: 390, height: 844 }, { touch: true });
  const pg = await page.evaluate(() => window.__pg);
  const gr = pg.find(x => x.t === 'game_ready'), p100 = pg.findIndex(x => x.t === 'progress' && x.x === 100);
  report(!!gr && !gr.ld && p100 >= 0 && p100 < pg.indexOf(gr), 'bridge: прогресс до 100, game_ready после скрытия загрузки', JSON.stringify(pg));
  const title = await page.evaluate(() => [document.title, document.getElementById('ttl').textContent]);
  report(title[0] === 'Legend Garage' && /LEGEND\s*GARAGE/i.test(title[1]), 'title = Legend Garage (3.5.1)', title.join(' / '));
  report(!errors.length, 'bridge: консоль без ошибок', errors.join(' | '));
  await ctx.close();
}

/* ---------- 3. Новичок: первые 30 секунд ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const { page, errors } = await open(null, { ctx, touch: true, });
  const t0 = Date.now();
  const shot = n => page.screenshot({ path: path.join(shots, `${tag}-newbie-${n}.png`) });
  await shot('00s');
  while (Date.now() - t0 < 30000) {
    const m = await page.$('#modal.on #ok'); if (m) { await m.click(); continue; }
    if (await page.$('#modal.on')) { const b = await page.$('#modal.on .btn'); if (b) await b.click(); continue; }
    const gc = await page.$('#gcl'); if (gc) { await gc.click(); continue; }
    const pair = await page.evaluate(() => { const g = __lg.S.grid, br = __lg.S.broken; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) if (g[i] && g[i] === g[j] && !br[i] && !br[j] && !document.querySelector(`.slot[data-i="${i}"] .cap`)) return [i, j]; return null; });
    if (pair) { await page.tap(`.slot[data-i="${pair[0]}"]`); await page.tap(`.slot[data-i="${pair[1]}"]`); }
    else if (!(await page.$eval('#buy', e => e.disabled))) await page.click('#buy', { force: true });
    else await page.waitForTimeout(700);
    await page.waitForTimeout(250);
    if (Math.abs((Date.now() - t0) % 10000) < 400) await shot(Math.round((Date.now() - t0) / 1000) + 's');
  }
  await shot('30s');
  const st = await page.evaluate(() => ({ q: __lg.S.q, maxL: __lg.S.maxL, goals: __lg.calls.filter(c => c.t === 'goal').map(c => c.q), inter: __lg.calls.filter(c => c.t === 'interstitial').length }));
  report(st.q >= 4 && st.maxL >= 4 && !errors.length, 'newbie: за 30 с выполнено ≥4 целей и есть машина ур. 4', JSON.stringify(st) + (errors.length ? ' errors: ' + errors.join(' | ') : ''));
  report(st.inter === 0 || st.q >= 3, 'newbie: нет interstitial во время обучения', JSON.stringify(st));

  /* ---------- 4. Rewarded (демо) и interstitial на паузе ---------- */
  const before = await page.evaluate(() => __lg.S.boostUntil);
  const label = await page.$eval('#adBoost', e => e.textContent);
  await page.click('#adBoost');
  await page.waitForTimeout(400);
  const midAd = await page.evaluate(() => ({ modal: document.getElementById('modal').classList.contains('on'), boost: __lg.S.boostUntil }));
  await page.waitForTimeout(3600);
  const after = await page.evaluate(() => __lg.S.boostUntil);
  report(/Реклама|Ad/.test(label) && midAd.modal && midAd.boost === before && after > Date.now(), 'rewarded: кнопка помечена, награда только после показа', JSON.stringify({ label, midAd, after: after > Date.now() }));
  await page.click('#openC'); await page.waitForTimeout(300); await page.click('#cx'); await page.waitForTimeout(300);
  const it = await page.evaluate(() => __lg.calls.filter(c => c.t === 'interstitial').map(c => c.pl));
  report(it.includes('menu'), 'interstitial: вызывается при выходе из меню (частоту решает Bridge)', JSON.stringify(it));

  /* ---------- 5. Сохранение переживает перезагрузку ---------- */
  const saves = await page.evaluate(() => __lg.calls.filter(c => c.t === 'save').length);
  const keep = await page.evaluate(() => ({ maxL: __lg.S.maxL, q: __lg.S.q, seen: __lg.S.seen.length }));
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(800);
  if (DIST && !sdk) { report(true, 'save: пропущено (архив без Bridge не сохраняет — так и задумано)'); }
  else {
    await page.reload(); await page.waitForFunction(() => window.__lg && !document.body.classList.contains('boot'), null, { timeout: 15000 }); await page.waitForTimeout(1800);
    const got = await page.evaluate(() => ({ maxL: __lg.S.maxL, q: __lg.S.q, seen: __lg.S.seen.length }));
    report(got.maxL === keep.maxL && got.q === keep.q && got.seen === keep.seen, 'save: прогресс после перезагрузки', JSON.stringify({ keep, got }));
  }
  if (sdk) report(saves < 25, 'storage: записей немного (событийно, не каждый кадр)', 'записей Bridge storage за ~37 с игры новичка: ' + saves);
  await ctx.close();
}

/* ---------- 6. Миграция сохранения 1.2.x (исходник, демо: тот же norm(), что и для Bridge storage) ---------- */
if (!DIST) {
  const old = { coins: 5000, grid: [6, 5, 4, 3, 0, 0, 0, 0, 0, 0, 0, 0], buys: { 1: 9, 2: 5 }, maxL: 6, seen: [1, 2, 3, 4, 5, 6], g: 1, boostUntil: 0, tier: 0, freeAt: 0,
    last: Date.now(), rentAt: Date.now() + 100e3, rentN: 4, strikes: 0, peak: 30, rep: 1, season: 1, tut: 2, start: Date.now() - 900e3, best: 0,
    broken: Array(12).fill(0), nextBreak: Date.now() + 60e3, sponsor: 0, dly: { d: Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5), n: 1 }, inv: 0, sh: 0, mu: false };
  const { page, ctx, errors } = await open({ width: 390, height: 844 }, { init: `localStorage.setItem('garazh-v3', ${JSON.stringify(JSON.stringify(old))})` });
  const st = await page.evaluate(() => ({ v: __lg.S.v, q: __lg.S.q, qr: __lg.S.qr, coins: Math.round(__lg.S.coins), maxL: __lg.S.maxL, g: __lg.S.g, goal: document.getElementById('goal').innerText.replace(/\s+/g, ' ') }));
  await page.screenshot({ path: path.join(shots, 'src-migration.png') });
  report(st.v === 2 && st.q === 8 && !st.qr && st.coins < 5300 && st.maxL === 6 && st.g === 1 && !errors.length, 'migration: старое сохранение 1.2.x загружается, выполненные цели без награды', JSON.stringify(st) + (errors.length ? ' errors: ' + errors.join(' | ') : ''));
  await ctx.close();
}

await browser.close(); srv.close();
console.log(failed ? `\n${failed} FAIL` : '\nВсё OK');
process.exit(failed ? 1 : 0);
