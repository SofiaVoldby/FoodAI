// Renders public/icons/icon.svg to the PNG sizes the manifest and iOS need (Kit). Dev-only, human-run:
// `npm run icons`, then commit the PNGs. Uses Playwright's Chromium (no image library needed).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
const exe = process.env.CHROMIUM_PATH || (await import('node:fs')).existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage();
const render = async (size, file, { maskable = false, radius = 0 } = {}) => {
  await page.setViewportSize({ width: size, height: size });
  // Maskable: keep the artwork inside the 80% safe zone; the full-bleed green background fills the rest.
  const inner = maskable ? Math.round(size * 0.8) : size;
  await page.setContent(`<html><body style="margin:0;background:#1f6f43;display:grid;place-items:center;width:${size}px;height:${size}px;overflow:hidden">
    <div style="width:${inner}px;height:${inner}px;border-radius:${radius}px;overflow:hidden">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await page.screenshot({ path: new URL(`../public/icons/${file}`, import.meta.url).pathname, omitBackground: false });
  console.log('wrote', file);
};
await render(192, 'icon-192.png');
await render(512, 'icon-512.png');
await render(512, 'icon-maskable-512.png', { maskable: true });
await render(180, 'apple-touch-icon.png');
await render(32, 'favicon-32.png');
await browser.close();
