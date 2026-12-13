// Usage: node flow_grab.mjs <outDir> [list]
// Connects to the Flow Chrome (CDP 9222), lists generated images on the open project page,
// and saves them (newest first) as PNG/JPEG files.
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path';
const require = createRequire('C:/Users/Ziffler/mcp-servers/google-flow-mcp/package.json');
const { chromium } = require('playwright');
const outDir = process.argv[2]; const mode = process.argv[3] || 'list';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const pages = browser.contexts().flatMap(c => c.pages());
const page = pages.find(p => p.url().includes('flow')) || pages[0];
const imgs = await page.evaluate(() => [...document.querySelectorAll('img')]
  .filter(i => i.naturalWidth > 300)
  .map(i => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, alt: i.alt })));
console.log(JSON.stringify({ url: page.url(), count: imgs.length, imgs: imgs.map(i => ({ ...i, src: i.src.slice(0, 140) })) }, null, 1));
if (mode !== 'list') {
  const n = parseInt(mode, 10); // save first n
  fs.mkdirSync(outDir, { recursive: true });
  for (let k = 0; k < Math.min(n, imgs.length); k++) {
    const b64 = await page.evaluate(async (src) => {
      const r = await fetch(src, { credentials: 'include' }); const b = await r.blob();
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    }, imgs[k].src);
    const [meta, data] = b64.split(',');
    const ext = meta.includes('png') ? 'png' : meta.includes('webp') ? 'webp' : 'jpg';
    const f = path.join(outDir, `grab_${k}.${ext}`); fs.writeFileSync(f, Buffer.from(data, 'base64'));
    console.log('saved', f, imgs[k].w + 'x' + imgs[k].h);
  }
}
await browser.close().catch(() => {}); process.exit(0);
