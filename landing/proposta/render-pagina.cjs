const { chromium } = require("playwright");
const path = require("node:path");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2.1 });
  await p.goto("file://" + path.join(__dirname, "pagina-integracoes.html"));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(__dirname, "pagina-integracoes.png") });
  await b.close();
})();
