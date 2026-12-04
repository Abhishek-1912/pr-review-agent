// review-local.js — try the reviewer on your machine, no GitHub needed.
// Usage:
//   npm run review:local                      -> reviews examples/sample.diff
//   npm run review:local -- path/to/file.diff -> reviews any diff file
//   git diff | npm run review:local -- -      -> reviews diff from stdin
import { readFile } from 'node:fs/promises';
import { reviewDiff } from './review.js';
import { formatConsole } from './format.js';
import { currentProvider } from './ai.js';
import { loadRulesFromDisk, rulesPath } from './rules.js';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

const arg = process.argv[2] || 'examples/sample.diff';
const diff = arg === '-' ? await readStdin() : await readFile(arg, 'utf8');

const rules = await loadRulesFromDisk();
console.log(`Reviewing with provider: ${currentProvider()}${rules ? ` (team rules: ${rulesPath()})` : ''}\n`);
try {
  console.log(formatConsole(await reviewDiff(diff, { rules })));
} catch (err) {
  console.error(`Review failed: ${err.message}`);
  process.exit(1);
}
