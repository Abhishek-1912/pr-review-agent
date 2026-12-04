import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { globToRegExp, filterDiff, patternsFromEnv } from '../src/filter.js';
import { reviewDiff } from '../src/review.js';

const sample = await readFile(new URL('../examples/sample.diff', import.meta.url), 'utf8');
const fileDiff = (path, body = '+x') =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n${body}\n`;

test('globs match files at any depth', () => {
  assert.ok(globToRegExp('**/package-lock.json').test('package-lock.json'));
  assert.ok(globToRegExp('**/package-lock.json').test('apps/web/package-lock.json'));
  assert.ok(globToRegExp('**/dist/**').test('dist/app.js'));
  assert.ok(globToRegExp('**/dist/**').test('packages/ui/dist/index.js'));
  assert.ok(globToRegExp('**/*.min.js').test('public/jquery.min.js'));
  assert.ok(globToRegExp('**/*.{png,jpg}').test('img/logo.png'));
});

test('globs do not over-match real source files', () => {
  assert.ok(!globToRegExp('**/dist/**').test('src/distance.js'));
  assert.ok(!globToRegExp('**/*.min.js').test('src/admin.js'));
  assert.ok(!globToRegExp('**/build/**').test('src/buildQuery.js'));
  assert.ok(!globToRegExp('**/*.map').test('src/map.js'));
});

test('filterDiff drops noise files and keeps source files', () => {
  const diff = fileDiff('package-lock.json') + sample + fileDiff('dist/bundle.min.js') + fileDiff('src/app.js');
  const { diff: kept, skipped } = filterDiff(diff);
  assert.deepEqual(skipped, ['package-lock.json', 'dist/bundle.min.js']);
  assert.match(kept, /src\/routes\/users\.js/);
  assert.match(kept, /src\/app\.js/);
  assert.doesNotMatch(kept, /package-lock/);
});

test('binary files are skipped', () => {
  const diff = 'diff --git a/logo.bin b/logo.bin\nnew file mode 100644\nBinary files /dev/null and b/logo.bin differ\n' + sample;
  assert.deepEqual(filterDiff(diff).skipped, ['logo.bin']);
});

test('custom patterns from REVIEW_IGNORE are applied', () => {
  assert.deepEqual(patternsFromEnv('docs/**, *.md\n legacy/**'), ['docs/**', '*.md', 'legacy/**']);
  const { skipped } = filterDiff(fileDiff('legacy/old.js') + sample, patternsFromEnv('legacy/**'));
  assert.deepEqual(skipped, ['legacy/old.js']);
});

test('a PR with only noise files is approved without calling the AI', async () => {
  const review = await reviewDiff(fileDiff('package-lock.json') + fileDiff('yarn.lock'));
  assert.equal(review.verdict, 'approve');
  assert.deepEqual(review.skipped, ['package-lock.json', 'yarn.lock']);
  assert.match(review.summary, /Only generated or ignored files/);
});
