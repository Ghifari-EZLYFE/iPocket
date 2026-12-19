import { chromium } from 'playwright';
import fs from 'fs';
const OUT = (process.env.GITHUB_WORKSPACE || '.') + '/gold.json';
const HRTA = process.env.HRTA_URL || 'https://hrtagold.id/en/gold-price';
const G24 = process.env.G24_URL || 'https://galeri24.co.id/harga-emas';
const num = s => Number(String(s || '').replace(/[^\d]/g, ''));
const wt = s => parseFloat(String(s || '').replace(',', '.').replace(/[^\d.]/g, ''));
const M = { januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6, juli: 7, agustus: 8, september: 9, oktober: 10, november: 11, desember: 12, january: 1, february: 2, march: 3, may: 5, june: 6, july: 7, august: 8, october: 10, december: 12 };
const isoDate = d => { if (!d) return null; const [dd, mm, yy] = d.trim().split(/\s+/); const m = M[(mm || '').toLowerCase()]; return m ? yy + '-' + String(m).padStart(2, '0') + '-' + String(dd).padStart(2, '0') : null; };
let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) {}
const b = await chromium.launch();
const out = { ...old };
let ok = 0;

// 1) BSI Gold = HRTA, series "Gold"
try {
  const p = await b.newPage();
  await p.goto(HRTA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('table tr td', { timeout: 45000 });
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('table tr')].map(tr => [...tr.querySelectorAll('td,th')].map(td => td.innerText.replace(/\s+/g, ' ').trim()));
    let sec = '', hit = [];
    for (const c of rows) {
      if (c.length === 1) { sec = c[0].toLowerCase(); continue; }
      if (sec === 'gold' && /^\d[\d.,]*\s*gr/i.test(c[0])) hit.push(c);
    }
    const t = document.body.innerText;
    const d = (t.match(/Tanggal\s*\n?\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/) || [])[1] || null;
    const j = (t.match(/Jam\s*\n?\s*(\d{1,2}[.:]\d{2})/) || [])[1] || null;
    return { hit, d, j };
  });
  const sizes = {};
  for (const c of r.hit) { const w = wt(c[0]), base = num(c[1]), buy = num(c[2]); if (w > 0 && buy > 0) sizes[String(w)] = { buy: Math.round(buy), sell: base || null }; }
  const one = sizes['1'];
  if (!one || !(one.buy > 500000 && one.buy < 20000000)) throw new Error('No 1 gram row in the Gold series');
  const date = isoDate(r.d);
  Object.assign(out, { source: 'HRTA Gold, series Gold (BSI Gold)', url: HRTA, buy: one.buy, base: one.sell, date, time: r.j });
  out.bsi = { name: 'BSI Gold', src: 'HRTA Gold', url: HRTA, date, time: r.j, sizes };
  ok++;
  await p.close();
} catch (e) { console.log('HRTA failed:', e.message); }

// 2) UBS, Antam, Galeri 24 = Galeri 24 (Pegadaian) price list
try {
  const p = await b.newPage();
  await p.goto(G24, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => /Harga UBS/.test(document.body.innerText), null, { timeout: 45000 });
  await p.waitForTimeout(1000);
  const r = await p.evaluate(() => {
    const want = { 'Harga UBS': 'ubs', 'Harga ANTAM': 'antam', 'Harga GALERI 24': 'g24' };
    const res = {};
    const leaves = [...document.querySelectorAll('div,span,p,h2,h3')].filter(el => el.children.length === 0);
    for (const el of leaves) {
      const t = el.textContent.replace(/\s+/g, ' ').trim();
      const key = want[t]; if (!key || res[key]) continue;
      let box = el.parentElement, rows = [];
      for (let up = 0; up < 3 && box && !rows.length; up++, box = box.parentElement) {
        rows = [...box.querySelectorAll('*')].filter(x => x.children.length === 3 && [...x.children].every(c => c.children.length === 0))
          .map(x => [...x.children].map(c => c.textContent.trim())).filter(c => /^\d[\d.,]*$/.test(c[0]));
      }
      const head = (box && box.innerText.match(/Diperbarui\s+\w+,\s*(\d{1,2}\s+\w+\s+\d{4})/)) || [];
      res[key] = { rows, d: head[1] || null };
    }
    return res;
  });
  const NAMES = { ubs: 'UBS', antam: 'Antam', g24: 'Galeri 24' };
  for (const [k, v] of Object.entries(r)) {
    const sizes = {};
    for (const c of v.rows) { const w = wt(c[0]), sell = num(c[1]), buy = num(c[2]); if (w > 0 && buy > 0) sizes[String(w)] = { buy, sell: sell || null }; }
    if (!sizes['1'] && !Object.keys(sizes).length) continue;
    out[k] = { name: NAMES[k], src: 'Galeri 24 (Pegadaian)', url: G24, date: isoDate(v.d), sizes };
    ok++;
  }
  if (!out.ubs || !r.ubs) throw new Error('No UBS table');
  await p.close();
} catch (e) { console.log('Galeri 24 failed:', e.message); }

await b.close();
if (!ok) throw new Error('Could not read any gold price');
const strip = o => { const { checked, ...x } = o; return JSON.stringify(x); };
if (strip(out) === strip(old)) { console.log('No change'); process.exit(0); }
out.checked = new Date().toISOString();
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
