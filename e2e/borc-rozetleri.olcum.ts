import { expect, type Page } from "@playwright/test";

export async function expectDebtLayout(page: Page) {
  const layout = await page.getByTestId("debt-section").evaluate((section) => {
    const badButtons: Array<{ text: string; w: number; h: number }> = [];
    for (const button of Array.from(section.querySelectorAll("button"))) {
      const style = getComputedStyle(button);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const box = button.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.width < 48 || box.height < 48) {
        badButtons.push({ text: (button.textContent ?? "").trim().slice(0, 40), w: box.width, h: box.height });
      }
    }
    const rows = Array.from(section.querySelectorAll("li[data-testid^='debt-row-']"));
    const tabular = rows.every((row) =>
      Array.from(row.querySelectorAll(".kr-tabular")).every((node) =>
        getComputedStyle(node).fontVariantNumeric.includes("tabular-nums"),
      ),
    );
    const rowOverflow = rows.some((row) => row.scrollWidth - row.clientWidth > 1);
    return {
      badButtons,
      tabular,
      rowOverflow,
      sectionOverflow: section.scrollWidth - section.clientWidth > 1,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(layout.badButtons).toEqual([]);
  expect(layout.tabular).toBe(true);
  expect(layout.rowOverflow).toBe(false);
  expect(layout.sectionOverflow).toBe(false);
  expect(layout.docOverflow).toBeLessThanOrEqual(1);
}

export async function measurePartialBadge(page: Page) {
  const badge = page.getByTestId("debt-row-cc-partial").locator("span.rounded-full", { hasText: "Kısmi ödendi" });
  await badge.scrollIntoViewIfNeeded();
  return badge.evaluate((el) => {
    function readColor(cssColor: string) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { r: 0, g: 0, b: 0, a: 0 };
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0, 0, 0, 0)";
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      return { r: data[0] ?? 0, g: data[1] ?? 0, b: data[2] ?? 0, a: data[3] ?? 0 };
    }
    function over(
      src: { r: number; g: number; b: number; a: number },
      dst: { r: number; g: number; b: number; a: number },
    ) {
      const a = src.a / 255;
      const da = dst.a / 255;
      const outA = a + da * (1 - a);
      if (outA === 0) return { r: 0, g: 0, b: 0, a: 0 };
      const mix = (sc: number, dc: number) => Math.round((sc * a + dc * da * (1 - a)) / outA);
      return { r: mix(src.r, dst.r), g: mix(src.g, dst.g), b: mix(src.b, dst.b), a: Math.round(outA * 255) };
    }
    function channel(value: number) {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }
    function contrast(fg: { r: number; g: number; b: number }, bg: { r: number; g: number; b: number }) {
      const l1 = 0.2126 * channel(fg.r) + 0.7152 * channel(fg.g) + 0.0722 * channel(fg.b);
      const l2 = 0.2126 * channel(bg.r) + 0.7152 * channel(bg.g) + 0.0722 * channel(bg.b);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    }
    function stackBehind(node: Element) {
      const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
      let parent = node.parentElement;
      while (parent) {
        layers.push(readColor(getComputedStyle(parent).backgroundColor));
        parent = parent.parentElement;
      }
      let acc = { r: 0, g: 0, b: 0, a: 255 };
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        const layer = layers[index];
        if (layer) acc = over(layer, acc);
      }
      return acc;
    }
    const behind = stackBehind(el);
    const fg = readColor(getComputedStyle(el).color);
    const bg = readColor(getComputedStyle(el).backgroundColor);
    const composited = over(bg, behind);
    const card = el.closest("li");
    const cardBg = card ? readColor(getComputedStyle(card).backgroundColor) : behind;
    const pageBg = readColor(getComputedStyle(document.documentElement).backgroundColor);
    return {
      ratio: contrast(fg, composited),
      fontPx: Number.parseFloat(getComputedStyle(el).fontSize),
      fg,
      bg,
      composited,
      cardBg,
      pageBg,
      cardAlpha: cardBg.a,
    };
  });
}
