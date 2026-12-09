import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const SVG_PATH = path.join(ROOT, "public", "icons", "kendi-rotan-mark.svg");

const TARGETS = [
  {
    name: "icon-192.png",
    outPath: path.join(ROOT, "public", "icons", "icon-192.png"),
    size: 192,
    maskableScale: 1,
  },
  {
    name: "icon-512.png",
    outPath: path.join(ROOT, "public", "icons", "icon-512.png"),
    size: 512,
    maskableScale: 1,
  },
  {
    name: "icon-maskable-512.png",
    outPath: path.join(ROOT, "public", "icons", "icon-maskable-512.png"),
    size: 512,
    // Android Adaptive Icon %62 güvenli çember içinde tam kalması için merkezde ölçekli yerleşim
    maskableScale: 0.84,
  },
  {
    name: "apple-touch-icon.png",
    outPath: path.join(ROOT, "public", "apple-touch-icon.png"),
    size: 180,
    maskableScale: 1,
  },
];

function buildRenderHtml(svgMarkup, size, maskableScale) {
  const transformedSvg =
    maskableScale === 1
      ? svgMarkup
      : svgMarkup.replace(
          '<g id="kilitli-rota-sembol">',
          `<g id="kilitli-rota-sembol" transform="translate(256 256) scale(${maskableScale}) translate(-256 -256)">`,
        );
  return `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: ${size}px;
        height: ${size}px;
        overflow: hidden;
        background: #0F172A;
      }
      svg {
        display: block;
        width: ${size}px;
        height: ${size}px;
      }
    </style>
  </head>
  <body>${transformedSvg}</body>
</html>`;
}

async function main() {
  if (!fs.existsSync(SVG_PATH)) {
    throw new Error(`Master SVG bulunamadi: ${SVG_PATH}`);
  }
  const svgMarkup = fs.readFileSync(SVG_PATH, "utf8");
  const browser = await chromium.launch({ headless: true });

  try {
    for (const target of TARGETS) {
      const page = await browser.newPage({
        viewport: { width: target.size, height: target.size },
        deviceScaleFactor: 1,
      });
      await page.setContent(buildRenderHtml(svgMarkup, target.size, target.maskableScale));
      await page.screenshot({
        path: target.outPath,
        type: "png",
        omitBackground: false,
      });
      await page.close();
      console.log(`Uretildi: ${target.name} (${target.size}x${target.size})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
