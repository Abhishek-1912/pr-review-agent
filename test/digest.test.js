import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { classify, buildDigest, renderMarkdown, renderSlack } from '../src/digest.js';
import { readSummaryData } from '../src/format.js';
import { sendToSlack, sendToTeams } from '../src/notify.js';

const now = new Date('2026-12-10T09:00:00Z');
const pr = (over = {}) => ({
  number: 1, title: 'Add login', url: 'https://github.com/o/r/pull/1', author: 'dev',
  draft: false, createdAt: '2026-12-09T09:00:00Z', updatedAt: '2026-12-10T08:00:00Z', headSha: 'abc',
  agent: { verdict: 'approve', counts: { critical: 0, major: 0, minor: 0 }, sha: 'abc' }, humanReview: null,
  ...over,
});

test('classify puts each PR in the right group', () => {
  assert.equal(classify(pr({ draft: true, humanReview: 'approved' })), 'draft');
  assert.equal(classify(pr({ agent: { verdict: 'request_changes', counts: {} } })), 'needs_fixes');
  assert.equal(classify(pr({ humanReview: 'changes_requested' })), 'needs_fixes');
  assert.equal(classify(pr({ humanReview: 'approved' })), 'ready');
  assert.equal(classify(pr({ agent: null })), 'waiting');
});

test('buildDigest flags stale PRs and outdated AI reviews, oldest first', () => {
  const d = buildDigest([
    pr({ number: 1 }),
    pr({ number: 2, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z', headSha: 'new' }),
  ], { now, staleDays: 3 });
  const items = d.groups.find((g) => g.key === 'waiting').items;
  assert.deepEqual(items.map((i) => i.number), [2, 1]);
  assert.equal(items[0].stale, true);
  assert.equal(items[0].agentOutdated, true);
  assert.equal(items[1].stale, false);
  assert.equal(d.staleCount, 1);
});

test('renderMarkdown shows groups, AI counts and human state', () => {
  const md = renderMarkdown(buildDigest([
    pr({ agent: { verdict: 'request_changes', counts: { critical: 1, major: 2, minor: 0 }, sha: 'abc' } }),
    pr({ number: 2, title: 'Fix [bug]', humanReview: 'approved' }),
  ], { now }), 'o/r', now);
  assert.match(md, /### 🔴 Needs fixes \(1\)/);
  assert.match(md, /AI: 🔴1 🟠2 · no human review/);
  assert.match(md, /### ✅ Ready to merge \(1\)/);
  assert.match(md, /Fix \\\[bug\\\]/); // brackets escaped so the link still works
  assert.doesNotMatch(md, /Drafts/); // empty groups are hidden
});

test('empty repo gives a friendly message', () => {
  assert.match(renderMarkdown(buildDigest([], { now }), 'o/r', now), /No open pull requests/);
});

test('renderSlack uses Slack link syntax and escapes < >', () => {
  const s = renderSlack(buildDigest([pr({ title: 'Use <T> generics' })], { now }), 'o/r', now);
  assert.match(s, /<https:\/\/github\.com\/o\/r\/pull\/1\|#1 Use &lt;T&gt; generics>/);
});

test('readSummaryData reads old comments without hidden data', () => {
  const old = '### 🤖 AI Code Review\n**Found 3 issue(s):** 🔴 1 critical · 🟠 2 major · 🟡 0 minor\n**Verdict:** ❌ **Request changes**';
  assert.deepEqual(readSummaryData(old), { verdict: 'request_changes', counts: { critical: 1, major: 2, minor: 0 }, sha: null });
  assert.equal(readSummaryData('just a normal comment'), null);
});

test('Slack and Teams webhooks receive the right payloads', async () => {
  const received = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c)).on('end', () => { received.push(JSON.parse(body)); res.end('ok'); });
  });
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await sendToSlack(url, '*hello*');
    await sendToTeams(url, '## Title\n- item');
  } finally {
    server.close();
  }
  assert.deepEqual(received[0], { text: '*hello*', unfurl_links: false });
  const card = received[1].attachments[0];
  assert.equal(card.contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(card.content.body[0].text, '**Title**\n- item'); // headings become bold for Teams
});
