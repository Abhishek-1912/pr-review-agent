// Run with: npm test   (uses Node's built-in test runner, no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseDiff, isCommentable } from '../src/diff.js';
import { parseJson, normalizeReview } from '../src/review.js';
import { formatInlineComment, formatSummary } from '../src/format.js';

const sample = await readFile(new URL('../examples/sample.diff', import.meta.url), 'utf8');

test('parseDiff numbers new-file lines correctly', () => {
  const { files } = parseDiff(sample);
  assert.equal(files.length, 1);
  assert.equal(files[0].path, 'src/routes/users.js');
  assert.equal(files[0].lines.get(1), "const express = require('express');"); // context
  assert.equal(files[0].lines.get(5), "const JWT_SECRET = 'supersecret123';"); // added
  assert.match(files[0].lines.get(14), /i <= users\.rows\.length/);           // the off-by-one
  assert.ok(files[0].added.has(5));
  assert.ok(!files[0].added.has(1));
});

test('removed lines and lines outside the diff are not commentable', () => {
  const parsed = parseDiff(sample);
  assert.ok(isCommentable(parsed, 'src/routes/users.js', 8));
  assert.ok(!isCommentable(parsed, 'src/routes/users.js', 999));
  assert.ok(!isCommentable(parsed, 'other/file.js', 8));
  assert.match(parsed.annotated, /^      - .*\$1', \[req\.params\.id\]/m); // removed line shown without a number
});

test('blank context lines with stripped whitespace keep numbering right', () => {
  const stripped = sample.replace(/^ $/m, '');
  assert.equal(parseDiff(stripped).files[0].lines.get(5), "const JWT_SECRET = 'supersecret123';");
});

test('deleted files are skipped', () => {
  const diff = 'diff --git a/old.js b/old.js\n--- a/old.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n';
  assert.equal(parseDiff(diff).files.length, 0);
});

test('parseJson recovers JSON wrapped in text or code fences', () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJson('Here you go:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => parseJson('no json here'), /valid JSON/);
});

test('normalizeReview splits inline vs general and cleans bad fields', () => {
  const parsed = parseDiff(sample);
  const review = normalizeReview({
    summary: 'Adds routes',
    verdict: 'approve',
    comments: [
      { path: 'src/routes/users.js', line: 14, severity: 'major', category: 'bug', title: 'Off by one', explanation: 'Use <', suggestion: '  for (let i = 0; i < users.rows.length; i++) {' },
      { path: 'src/routes/users.js', line: 999, severity: 'weird', category: '??', title: 'Bad line', explanation: 'x', suggestion: null },
      { path: 'src/routes/users.js', line: 8, severity: 'critical', category: 'security', title: 'SQL injection', explanation: 'Parameterise', suggestion: null },
      { title: 'missing explanation' },
    ],
  }, parsed);

  assert.deepEqual(review.inline.map((c) => c.line), [8, 14]);   // sorted critical first
  assert.equal(review.general.length, 1);
  assert.equal(review.general[0].severity, 'minor');              // invalid severity -> minor
  assert.equal(review.general[0].category, 'bug');
  assert.equal(review.verdict, 'request_changes');                // critical overrides "approve"
});

test('formatting includes a GitHub suggestion block and a verdict', () => {
  const c = { path: 'a.js', line: 1, severity: 'major', category: 'bug', title: 'T', explanation: 'E', suggestion: 'fixed();' };
  assert.match(formatInlineComment(c), /```suggestion\nfixed\(\);\n```/);
  const summary = formatSummary({ summary: 'S', verdict: 'request_changes', inline: [c], general: [] }, 'mock');
  assert.match(summary, /Request changes/);
  assert.match(summary, /`a\.js:1`/);
});

test('suggestions inherit the original line indentation', () => {
  const parsed = parseDiff(sample);
  const review = normalizeReview({
    comments: [{ path: 'src/routes/users.js', line: 8, severity: 'critical', category: 'security', title: 'SQLi', explanation: 'x',
      suggestion: "const user = await db.query('SELECT * FROM users WHERE id = $1', [req.params.id]);" }],
  }, parsed);
  assert.equal(review.inline[0].suggestion, "  const user = await db.query('SELECT * FROM users WHERE id = $1', [req.params.id]);");
});
