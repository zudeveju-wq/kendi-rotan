import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const SVG_PATH = path.join(ROOT, "public", "icons", "kendi-rotan-mark.svg");
const FAVICON_ICO_PATH = path.join(ROOT, "public", "favicon.ico");

const TARGETS = [
  {
    name: "favicon-32.png",
    outPath: path.join(ROOT, "public", "icons", "favicon-32.png"),
    size: 32,
    maskableScale: 1,
  },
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
    // Master SVG zaten 0.88 güvenli çerçeve taşır; 0.92 ek ölçekle Android Adaptive Icon %62 çemberi içinde kalır
    maskableScale: 0.92,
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

/**
 * Standart çoklu boyutlu PNG-gömülü ICO (favicon.ico) tamponu üretir.
 */
function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  let offset = headerSize + dirEntrySize * entries.length;
  const dirBuffers = [];
  const dataBuffers = [];

  for (const entry of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1);
    dir.writeUInt8(0, 2);
    dir.writeUInt8(0, 3);
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    offset += entry.png.length;
    dirBuffers.push(dir);
    dataBuffers.push(entry.png);
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

async function renderPngBuffer(browser, svgMarkup, size, maskableScale) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(buildRenderHtml(svgMarkup, size, maskableScale));
    return await page.screenshot({ type: "png", omitBackground: false });
  } finally {
    await page.close();
  }
}

async function main() {
  if (!fs.existsSync(SVG_PATH)) {
    throw new Error(`Master SVG bulunamadi: ${SVG_PATH}`);
  }
  const svgMarkup = fs.readFileSync(SVG_PATH, "utf8");
  const browser = await chromium.launch({ headless: true });

  try {
    let png32 = null;
    for (const target of TARGETS) {
      const png = await renderPngBuffer(browser, svgMarkup, target.size, target.maskableScale);
      fs.writeFileSync(target.outPath, png);
      if (target.size === 32) {
        png32 = png;
      }
      console.log(`Uretildi: ${target.name} (${target.size}x${target.size})`);
    }

    const png16 = await renderPngBuffer(browser, svgMarkup, 16, 1);
    const ico = buildIcoBuffer([
      { size: 16, png: png16 },
      { size: 32, png: png32 ?? (await renderPngBuffer(browser, svgMarkup, 32, 1)) },
    ]);
    fs.writeFileSync(FAVICON_ICO_PATH, ico);
    console.log("Uretildi: favicon.ico (16x16 + 32x32)");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
