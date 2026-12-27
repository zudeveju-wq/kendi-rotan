import path from "node:path";
import { runBaselineUpdate } from "./sinirDosyalari";

function parseTargetRoot(argv: readonly string[]): string {
  const idx = argv.indexOf("--root");
  if (idx !== -1 && argv[idx + 1]) {
    return path.resolve(argv[idx + 1]);
  }
  return process.cwd();
}

async function main(): Promise<void> {
  const targetRoot = parseTargetRoot(process.argv.slice(2));
  const result = await runBaselineUpdate(targetRoot);
  if (!result.updated) {
    console.error("Karmaşıklık sınırı artışı tespit edildi; hiçbir dosya güncellenmedi:");
    for (const item of result.increases) {
      console.error(`  - ${item}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log("Karmaşıklık sınırları güncellendi (yalnız düşüş uygulandı).");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
