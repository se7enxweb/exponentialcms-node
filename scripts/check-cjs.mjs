// Requires every entry point of the CommonJS build by the package's own name (after npm run build), so a broken
// require() build fails here and not in an app.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { name, exports: entries } = require('../package.json');

let failed = false;
for (const key of Object.keys(entries)) {
  if (key === './package.json') continue;
  const id = key === '.' ? name : `${name}/${key.slice(2)}`;
  try {
    const names = Object.keys(require(id));
    if (names.length === 0) throw new Error('no exports');
    console.log(`ok ${id}: ${names.join(', ')}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${id}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
process.exit(failed ? 1 : 0);
