// digest.js — turns the list of open PRs into a daily "what needs attention" report.
// Pure functions only (no API calls), so they are easy to test.

const GROUPS = [
  { key: 'needs_fixes', title: '🔴 Needs fixes', hint: 'AI or a reviewer requested changes' },
  { key: 'waiting', title: '👀 Waiting for review', hint: 'no approval yet' },
  { key: 'ready', title: '✅ Ready to merge', hint: 'approved by a reviewer' },
  { key: 'draft', title: '📝 Drafts', hint: 'not ready yet' },
];

/**
 * @typedef {object} PrInfo
 * @property {number} number
 * @property {string} title
 * @property {string} url
 * @property {string} author
 * @property {boolean} draft
 * @property {string} createdAt      ISO time
 * @property {string} updatedAt      ISO time
 * @property {string} headSha
 * @property {{ verdict: string, counts: {critical:number, major:number, minor:number}, sha: string|null } | null} agent
 * @property {'approved'|'changes_requested'|null} humanReview
 */

/** Which group a PR belongs to. */
export function classify(pr) {
  if (pr.draft) return 'draft';
  if (pr.humanReview === 'changes_requested' || pr.agent?.verdict === 'request_changes') return 'needs_fixes';
  if (pr.humanReview === 'approved') return 'ready';
  return 'waiting';
}

/** Build the digest data: PRs grouped, with flags for stale and outdated reviews. */
export function buildDigest(prs, { now = new Date(), staleDays = 3 } = {}) {
  const items = prs
    .map((pr) => ({
      ...pr,
      group: classify(pr),
      ageDays: daysBetween(pr.createdAt, now),
      stale: daysBetween(pr.updatedAt, now) >= staleDays,
      agentMissing: !pr.agent,
      agentOutdated: Boolean(pr.agent?.sha && pr.agent.sha !== pr.headSha),
    }))
    .sort((a, b) => b.ageDays - a.ageDays); // oldest first: they need attention most

  return {
    total: items.length,
    staleCount: items.filter((i) => i.stale && i.group !== 'draft').length,
    groups: GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.key) })),
  };
}

function daysBetween(iso, now) {
  return Math.floor((now - new Date(iso)) / 86_400_000);
}

function age(days) {
  return days === 0 ? 'today' : `${days}d old`;
}

function agentText(i) {
  if (i.agentMissing) return 'AI: not reviewed';
  const { critical, major, minor } = i.agent.counts;
  const issues = critical + major + minor
    ? [critical && `🔴${critical}`, major && `🟠${major}`, minor && `🟡${minor}`].filter(Boolean).join(' ')
    : 'no issues';
  return `AI: ${issues}${i.agentOutdated ? ' (outdated, new commits since)' : ''}`;
}

function humanText(i) {
  if (i.humanReview === 'approved') return 'approved';
  if (i.humanReview === 'changes_requested') return 'changes requested';
  return 'no human review';
}

/** GitHub-flavoured Markdown (workflow summary page, Teams). */
export function renderMarkdown(digest, repo, date = new Date()) {
  const lines = [`## 📋 Daily PR digest: ${repo}`, `_${date.toDateString()}_`, ''];
  if (!digest.total) return [...lines, 'No open pull requests. 🎉'].join('\n');

  lines.push(`**${digest.total} open PR(s)**${digest.staleCount ? ` · ⚠️ ${digest.staleCount} stale (no activity for a while)` : ''}`, '');
  for (const g of digest.groups) {
    if (!g.items.length) continue;
    lines.push(`### ${g.title} (${g.items.length})`);
    for (const i of g.items) {
      const stale = i.stale && g.key !== 'draft' ? ' ⚠️ stale' : '';
      lines.push(`- [#${i.number} ${escapeMd(i.title)}](${i.url}) by @${i.author} · ${age(i.ageDays)}${stale}  \n  ${agentText(i)} · ${humanText(i)}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

/** Slack "mrkdwn" (its own flavour: *bold*, <url|text> links). */
export function renderSlack(digest, repo, date = new Date()) {
  const lines = [`*📋 Daily PR digest: ${repo}* (${date.toDateString()})`];
  if (!digest.total) return [...lines, 'No open pull requests. 🎉'].join('\n');

  lines.push(`${digest.total} open PR(s)${digest.staleCount ? ` · ⚠️ ${digest.staleCount} stale` : ''}`);
  for (const g of digest.groups) {
    if (!g.items.length) continue;
    lines.push('', `*${g.title} (${g.items.length})*`);
    for (const i of g.items) {
      const stale = i.stale && g.key !== 'draft' ? ' ⚠️ stale' : '';
      lines.push(`• <${i.url}|#${i.number} ${escapeSlack(i.title)}> by ${i.author} · ${age(i.ageDays)}${stale} · ${agentText(i)} · ${humanText(i)}`);
    }
  }
  return lines.join('\n');
}

function escapeMd(text) {
  return text.replace(/([[\]])/g, '\\$1');
}

function escapeSlack(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
