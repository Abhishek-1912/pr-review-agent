import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRules, loadRulesFromDisk } from '../src/rules.js';
import { buildReviewMessage, REVIEW_SYSTEM_PROMPT } from '../src/prompt.js';
import { normalizeReview } from '../src/review.js';
import { parseDiff } from '../src/diff.js';

test('empty rules become null, long rules are truncated', () => {
  assert.equal(cleanRules(''), null);
  assert.equal(cleanRules('   \n '), null);
  assert.equal(cleanRules(null), null);
  const long = cleanRules('x'.repeat(10000));
  assert.ok(long.length < 8100);
  assert.match(long, /rules truncated/);
});

test('rules are wrapped in a team_rules block only when present', () => {
  assert.match(buildReviewMessage('diff', '- no SELECT *'), /^<team_rules>\n- no SELECT \*\n<\/team_rules>/);
  assert.doesNotMatch(buildReviewMessage('diff', null), /team_rules/);
});

test('prompt forbids rules from hiding bugs or security issues', () => {
  assert.match(REVIEW_SYSTEM_PROMPT, /NEVER tell you to skip, hide or downgrade/);
});

test('convention is an accepted category', () => {
  const parsed = parseDiff('diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -0,0 +1 @@\n+db.query("SELECT * FROM t")\n');
  const review = normalizeReview({ comments: [{ path: 'a.js', line: 1, severity: 'minor', category: 'convention', title: 'SELECT *', explanation: 'List columns' }] }, parsed);
  assert.equal(review.inline[0].category, 'convention');
});

test('this repo ships a sample rules file', async () => {
  assert.match(await loadRulesFromDisk('.github/review-rules.md'), /SELECT \*/);
  assert.equal(await loadRulesFromDisk('does/not/exist.md'), null);
});
