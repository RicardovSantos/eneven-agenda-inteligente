// Gera integracoes.png a partir de integracoes.html (1600x1000, nítido em telas retina).
// Uso: node landing/integracoes/render.cjs
const { chromium } = require("playwright");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto("file://" + path.join(__dirname, "integracoes.html"));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(__dirname, "integracoes.png") });
  await browser.close();
})();
