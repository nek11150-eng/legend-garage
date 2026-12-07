// Сборка архива для Playgama: node tools/build-playgama.mjs
// Источник (index.html) общий для всех площадок (GitHub Pages / Telegram, Яндекс, VK, Playgama).
// Для Playgama сборка:
//  - вставляет Playgama Bridge первым скриптом в <head> (Required step 2) и bridge.gameVersion;
//  - вырезает блоки Telegram/AdsGram (<!--<tg>-->…<!--</tg>-->, /*<tg>*/…/*</tg>*/): внешние ресурсы и сторонняя реклама (1.2.5, 2.1.1);
//  - вырезает localStorage (/*<local>*/…/*</local>*/): сохранения только через Bridge storage (3.2.1);
//  - ставит <title>Legend Garage</title> и lang="en" (3.5.1, 3.4.1);
//  - кладёт playgama-bridge-config.json, fonts/, sounds/ (без legal/ и tools/);
//  - проверяет результат и собирает dist/legend-garage-<версия>.zip.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const version = (src.match(/<meta name="game-version" content="([^"]+)"/) || [])[1];
if (!version) throw new Error('нет <meta name="game-version">');
const TITLE = 'Legend Garage';
const BRIDGE = 'https://bridge.playgama.com/v2/stable/playgama-bridge.js';

let html = src
  .replace(/<!--<tg>-->[\s\S]*?<!--<\/tg>-->/g, '')
  .replace(/\/\*<tg>\*\/[\s\S]*?\/\*<\/tg>\*\//g, '')
  .replace(/\/\*<local>\*\/[\s\S]*?\/\*<\/local>\*\//g, '')
  .replace(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>\n<script src="${BRIDGE}"></script>\n<script>try{bridge.gameVersion='${version}'}catch(e){}</script>`)
  .replace(/<html lang="[^"]*">/, '<html lang="en">');

/* ---------- проверки ---------- */
const errors = [];
const head = html.split(/<\/head>/i)[0];
const firstScript = (head.match(/<script\b[^>]*>/i) || [''])[0];
if (!firstScript.includes(BRIDGE) || /\b(async|defer)\b/.test(firstScript)) errors.push('Bridge не первый скрипт в <head>: ' + firstScript);
const code = html.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
for (const [re, why] of [
  [/localStorage|sessionStorage|indexedDB|document\.cookie/, '3.2.1 хранилище в обход Bridge'],
  [/telegram\.org|adsgram|Telegram\.WebApp\.(openTelegramLink|CloudStorage)/i, '1.2.5/2.1.1 Telegram/AdsGram'],
  [/navigator\.languages?\b/, '3.4.2 язык из браузера'],
  [/<!--<|\/\*<\/?(tg|local)>/, 'остались маркеры сборки']
]) if (re.test(code)) errors.push(why);
const ext = [...code.matchAll(/https?:\/\/[^\s"'`)<]+/g)].map(m => m[0]).filter(u => u !== BRIDGE && !u.startsWith('http://www.w3.org/'));
if (ext.length) errors.push('1.2.5 внешние URL: ' + ext.join(', '));
if (/\p{Extended_Pictographic}/u.test(html.replace(/[©®™]/g, ''))) errors.push('4.3.2 эмодзи в index.html');
if (!html.includes(`<title>${TITLE}</title>`)) errors.push('3.5.1 title');
try { new Function(html.split('<script>').slice(-1)[0].split('</script>')[0]); } catch (e) { errors.push('синтаксис JS после вырезания блоков: ' + e.message); }
const sounds = [...src.matchAll(/'sounds\/'\+n\+'\.mp3'/g)].length ? null : 'нет загрузки звуков';
if (sounds) errors.push(sounds);
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'playgama-bridge-config.json'), 'utf8'));
const ids = t => ((cfg.advertisement || {})[t] || {}).placements?.map(p => p.id) || [];
for (const m of html.matchAll(/rewarded\('([\w-]+)'/g)) if (!ids('rewarded').includes(m[1])) errors.push('плейсмент rewarded не в конфиге: ' + m[1]);
for (const m of html.matchAll(/inter\('([\w-]+)'\)/g)) if (!ids('interstitial').includes(m[1])) errors.push('плейсмент interstitial не в конфиге: ' + m[1]);
if (errors.length) { console.error('FAIL\n- ' + errors.join('\n- ')); process.exit(1); }

/* ---------- сборка ---------- */
const name = `legend-garage-${version}`;
const out = path.join(root, 'dist', name);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(root, 'playgama-bridge-config.json'), path.join(out, 'playgama-bridge-config.json'));
for (const d of ['fonts', 'sounds']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
// все звуки, которые грузит игра, на месте
const sfx = (src.match(/const SFX=\[([^\]]+)\]/) || [])[1].match(/'(\w+)'/g).map(s => s.slice(1, -1)).concat('music');
const miss = sfx.filter(n => !fs.existsSync(path.join(out, 'sounds', n + '.mp3')));
if (miss.length) { console.error('FAIL нет звуков: ' + miss.join(', ')); process.exit(1); }
const zip = path.join(root, 'dist', name + '.zip');
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-r', '-q', '-X', zip, '.'], { cwd: out });
const size = fs.statSync(zip).size;
const startKB = Math.round((Buffer.byteLength(html) + fs.readdirSync(path.join(out, 'fonts')).filter(f => f.endsWith('.woff2')).reduce((a, f) => a + fs.statSync(path.join(out, 'fonts', f)).size, 0)) / 1024);
console.log(`OK ${path.relative(root, zip)} — ${(size / 1024).toFixed(0)} КБ (до game_ready грузится ~${startKB} КБ: index.html + шрифты; звуки после старта)`);
