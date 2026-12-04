// Runs every example (build-examples/<name>/main.js, compiled from examples/<name>/main.ts by tsconfig.examples.json)
// one after the other, against the mock site of examples/_mock unless EXPONENTIAL_URL names a real one. An example
// asserts what it prints, so a run that exits 0 is a pass.
//
//   npm run examples            all of them
//   npm run examples -- 03      the ones whose directory name contains "03"
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const dir = 'build-examples';
const filter = process.argv[2] ?? '';
const names = readdirSync('examples', { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('_') && e.name.includes(filter))
  .map((e) => e.name)
  .sort();
if (names.length === 0) {
  console.error('FAIL: no examples');
  process.exit(1);
}
let failed = 0;
for (const name of names) {
  const main = join(dir, name, 'main.js');
  if (!existsSync(main)) {
    console.error(`FAIL ${name}: no main.ts`);
    failed++;
    continue;
  }
  const started = Date.now();
  const run = spawnSync(process.execPath, [main], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, EXAMPLES_QUIET: '1' } });
  const ms = Date.now() - started;
  if (run.status === 0) {
    console.log(`PASS ${name} (${ms} ms)`);
  } else {
    failed++;
    console.error(`FAIL ${name} (exit ${run.status}${run.signal ? ', ' + run.signal : ''})\n${run.stdout}\n${run.stderr}`);
  }
}
if (failed > 0) {
  console.error(`FAIL: ${failed} of ${names.length} examples`);
  process.exit(1);
}
console.log(`PASS: ${names.length} examples`);
