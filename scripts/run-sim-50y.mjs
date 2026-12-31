import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const relOut = process.argv[2] ?? path.join('docs', 'BALANCE_SIM_50Y_BASELINE.md');
const outFile = path.isAbsolute(relOut) ? relOut : path.join(root, relOut);
const reportTitle =
  process.argv[3] ?? '13 勢力全 AI 50 年平衡模擬報表';

const server = await createServer({
  root,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const mod = await server.ssrLoadModule('/scripts/sim-50y-balance.ts');
  console.log('[Sim] Starting 13-faction AI vs AI 50-year simulation (1,200 half-month turns)...');
  const report = mod.runBalanceSimulation({ years: 50, lifespanMode: 'historical' });
  const md = mod.formatSimReportMarkdown(report, reportTitle);
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, md, 'utf8');
  console.log(`[Sim] Done in ${(report.durationMs / 1000).toFixed(1)}s -> ${outFile}`);
  console.log(
    `[Sim] Battles: field=${report.fieldBattles} siege=${report.siegeBattles} skipped=${report.skippedBattles} captures=${report.cityCaptures} eliminations=${report.eliminations.length}`
  );
  if (report.warnings.length > 0) {
    console.log('[Sim] Warnings:');
    for (const w of report.warnings) console.log(`  - ${w}`);
  }
  if (report.error) {
    console.error('[Sim] Error:', report.error);
    process.exitCode = 1;
  }
} finally {
  await server.close();
}
