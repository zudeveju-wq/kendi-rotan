import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT_DIR, "src");
const EXPLANATION_DIR = path.join(SRC_DIR, "components", "explanation");

function collectFiles(dir: string, extRe: RegExp): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, extRe));
    else if (extRe.test(entry.name)) out.push(full);
  }
  return out;
}

function collectDefinedCssClasses(): Set<string> {
  const cssFiles = collectFiles(path.join(SRC_DIR, "app"), /\.css$/);
  const defined = new Set<string>();
  const selectorRe = /\.((?:\\.|[A-Za-z0-9_-])+)(?=[\s{>,.:[\]+~]|$)/g;
  for (const file of cssFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const match of content.matchAll(selectorRe)) {
      defined.add(match[1].replace(/\\/g, ""));
    }
  }
  return defined;
}

function splitTokens(raw: string, out: Set<string>): void {
  for (const token of raw.trim().split(/\s+/)) {
    if (!token) continue;
    if (/^[a-zA-Z0-9!:@/_.\-[\]()%]+$/.test(token) && /[a-zA-Z]/.test(token)) {
      out.add(token);
    }
  }
}

// Sınır: Yardımcı işlev ve dinamik değişkenle üretilen sınıflar statik olarak yakalanmaz.
function extractClassesFromExpr(
  node: ts.Node,
  out: Set<string>,
  constTables: Map<string, ts.Node>,
): void {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    splitTokens(node.text, out);
  } else if (ts.isTemplateExpression(node)) {
    splitTokens(node.head.text, out);
    for (const span of node.templateSpans) {
      extractClassesFromExpr(span.expression, out, constTables);
      splitTokens(span.literal.text, out);
    }
  } else if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const tbl = constTables.get(node.expression.text);
    if (tbl && ts.isObjectLiteralExpression(tbl)) {
      for (const prop of tbl.properties) {
        if (ts.isPropertyAssignment(prop)) extractClassesFromExpr(prop.initializer, out, constTables);
      }
    }
  } else if (ts.isConditionalExpression(node)) {
    extractClassesFromExpr(node.whenTrue, out, constTables);
    extractClassesFromExpr(node.whenFalse, out, constTables);
  } else if (ts.isBinaryExpression(node)) {
    extractClassesFromExpr(node.right, out, constTables);
  } else if (ts.isParenthesizedExpression(node)) {
    extractClassesFromExpr(node.expression, out, constTables);
  }
}

function extractClassNamesFromTsx(filePath: string): Set<string> {
  const source = fs.readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set<string>();
  const constTables = new Map<string, ts.Node>();

  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (ts.isObjectLiteralExpression(node.initializer)) {
        constTables.set(node.name.text, node.initializer);
      }
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "className" && node.initializer) {
      if (ts.isStringLiteral(node.initializer)) {
        splitTokens(node.initializer.text, found);
      } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
        extractClassesFromExpr(node.initializer.expression, found, constTables);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return found;
}

const FROZEN_MISSING_CLASSES = new Set<string>([
  "-translate-y-1/2",
  "[scrollbar-width:none]",
  "align-top",
  "animate-pulse",
  "bg-amber-50/70",
  "bg-emerald-50",
  "bg-emerald-800",
  "bg-rose-50",
  "bg-rose-50/70",
  "bg-sky-100",
  "bg-sky-50",
  "bg-slate-50/40",
  "bg-slate-50/60",
  "bg-slate-50/70",
  "bg-white/10",
  "bg-white/15",
  "bg-white/20",
  "border-8",
  "border-amber-200",
  "border-collapse",
  "border-emerald-300",
  "border-emerald-800",
  "border-rose-200",
  "border-rose-400",
  "border-sky-200",
  "border-sky-300",
  "border-slate-200/70",
  "border-slate-400",
  "border-transparent",
  "border-white/15",
  "box-border",
  "break-all",
  "break-words",
  "col-span-2",
  "col-span-full",
  "cursor-pointer",
  "dark:bg-slate-700",
  "decoration-slate-300",
  "disabled:cursor-not-allowed",
  "disabled:opacity-50",
  "disabled:opacity-60",
  "flex-nowrap",
  "gap-y-2",
  "grid-cols-1",
  "group",
  "group-open:rotate-180",
  "h-10",
  "h-4",
  "h-5",
  "h-52",
  "h-6",
  "h-9",
  "h-[220px]",
  "hover:bg-amber-50",
  "hover:bg-rose-50",
  "hover:bg-slate-100/70",
  "hover:bg-slate-50",
  "hover:bg-slate-800",
  "hover:bg-white/10",
  "hover:text-slate-800",
  "hover:text-slate-900",
  "inset-y-0",
  "invisible",
  "items-stretch",
  "justify-start",
  "kr-action-toast--",
  "kr-route-note-card",
  "last:border-b-0",
  "leading-4",
  "leading-6",
  "leading-none",
  "leading-relaxed",
  "leading-snug",
  "leading-tight",
  "left-0",
  "lg:grid-cols-3",
  "lg:grid-cols-6",
  "list-none",
  "max-h-32",
  "max-h-40",
  "max-h-72",
  "max-w-[155px]",
  "max-w-[160px]",
  "max-w-md",
  "mb-1",
  "min-h-[36px]",
  "min-h-[40px]",
  "min-h-[64px]",
  "min-h-[70dvh]",
  "min-w-[140px]",
  "min-w-[180px]",
  "min-w-[200px]",
  "min-w-max",
  "mr-1",
  "mt-6",
  "my-2",
  "opacity-60",
  "opacity-70",
  "opacity-80",
  "opacity-85",
  "overflow-auto",
  "overflow-visible",
  "p-1",
  "p-2",
  "p-5",
  "pb-1",
  "pb-2",
  "pl-1",
  "pl-5",
  "pr-7",
  "pr-8",
  "pt-4",
  "px-1",
  "px-5",
  "py-10",
  "py-5",
  "right-0",
  "right-2",
  "right-2.5",
  "rounded-sm",
  "scroll-smooth",
  "shadow-lg",
  "shadow-sm",
  "sm:col-span-1",
  "sm:flex-wrap",
  "sm:gap-6",
  "sm:h-52",
  "sm:justify-between",
  "sm:p-3",
  "sm:p-4",
  "sm:p-5",
  "sm:text-xs",
  "space-y-5",
  "tabular-nums",
  "text-[10.5px]",
  "text-amber-700",
  "text-amber-900",
  "text-amber-950",
  "text-emerald-800",
  "text-emerald-900",
  "text-rose-700",
  "text-rose-900",
  "text-sky-900",
  "text-slate-300",
  "top-1/2",
  "tracking-tight",
  "tracking-wide",
  "tracking-wider",
  "transition-all",
  "transition-colors",
  "transition-opacity",
  "transition-transform",
  "underline",
  "underline-offset-2",
  "w-28",
  "w-32",
  "w-36",
  "w-5",
  "w-56",
  "w-60",
  "w-72",
  "w-9",
  "whitespace-normal",
  "whitespace-pre-wrap",
  "z-0",
  "z-20",
  "z-30",
  "z-40",
]);

describe("KR-HESAP-PANELI-01-EK1 · CSS sınıf tanımı kilidi", () => {
  it("src/components/explanation/ içindeki tüm className sınıfları CSS içinde tanımlıdır", () => {
    const defined = collectDefinedCssClasses();
    const files = collectFiles(EXPLANATION_DIR, /\.tsx$/);
    const missing: string[] = [];
    for (const file of files) {
      for (const cls of extractClassNamesFromTsx(file)) {
        if (!defined.has(cls)) missing.push(`${path.basename(file)}:${cls}`);
      }
    }
    expect(missing, `Tanımsız açıklama paneli sınıfları: ${missing.join(", ")}`).toEqual([]);
  });

  it("src/**/*.tsx genelinde tanımsız yeni className eklenemez (donmuş liste)", () => {
    const defined = collectDefinedCssClasses();
    const files = collectFiles(SRC_DIR, /\.tsx$/);
    const currentMissing = new Set<string>();
    for (const file of files) {
      for (const cls of extractClassNamesFromTsx(file)) {
        if (!defined.has(cls)) currentMissing.add(cls);
      }
    }
    const newlyAdded = Array.from(currentMissing).filter((c) => !FROZEN_MISSING_CLASSES.has(c)).sort();
    expect(newlyAdded, `Yeni tanımsız CSS sınıfları: ${newlyAdded.join(", ")}`).toEqual([]);
    expect(currentMissing.size).toBeLessThanOrEqual(FROZEN_MISSING_CLASSES.size);
  });
});
