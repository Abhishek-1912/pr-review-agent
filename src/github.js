// github.js — the agent's "tools" for GitHub: read a PR's diff, write a comment.
// Uses the GitHub REST API directly with fetch, so there are no dependencies.

const API = 'https://api.github.com';

// A hidden marker inside our comment, so on later pushes we can find and
// update our own comment instead of posting a new one every time.
const MARKER = '<!-- pr-review-agent -->';

function headers(accept = 'application/vnd.github+json') {
  const h = {
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'pr-review-agent',
  };
  // A token is required to post comments; public PRs can be read without one.
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function gh(path, options = {}) {
  const res = await fetch(`${API}${path}`, options);
  if (!res.ok) throw new Error(`GitHub API ${options.method || 'GET'} ${path} failed: ${res.status} ${await res.text()}`);
  return res;
}

/** Get basic PR info (title, author, draft status). */
export async function getPullRequest(repo, number) {
  const res = await gh(`/repos/${repo}/pulls/${number}`, { headers: headers() });
  return res.json();
}

/** Read a file's text at a specific commit. Returns null if the file does not exist. */
export async function getFileContent(repo, path, ref) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${API}/repos/${repo}/contents/${encoded}?ref=${ref}`, {
    headers: headers('application/vnd.github.raw+json'),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API GET contents/${path} failed: ${res.status} ${await res.text()}`);
  return res.text();
}

/** Get the PR's changes as a unified diff (the same format as `git diff`). */
export async function getPullRequestDiff(repo, number) {
  const res = await gh(`/repos/${repo}/pulls/${number}`, {
    headers: headers('application/vnd.github.diff'),
  });
  return res.text();
}

/** Post the review as a PR comment, or update our earlier comment if one exists. */
export async function upsertReviewComment(repo, number, body) {
  const fullBody = `${MARKER}\n${body}`;

  const res = await gh(`/repos/${repo}/issues/${number}/comments?per_page=100`, { headers: headers() });
  const comments = await res.json();
  const existing = comments.find((c) => c.body?.includes(MARKER));

  const options = {
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: fullBody }),
  };

  if (existing) {
    await gh(`/repos/${repo}/issues/comments/${existing.id}`, { ...options, method: 'PATCH' });
    return { action: 'updated', url: existing.html_url };
  }
  const created = await gh(`/repos/${repo}/issues/${number}/comments`, { ...options, method: 'POST' });
  return { action: 'created', url: (await created.json()).html_url };
}

// Marker for our inline (line-level) comments, so re-runs can clean them up.
const INLINE_MARKER = '<!-- pr-review-agent:inline -->';

/** Delete inline comments from our previous run (e.g. before reviewing a new push). */
export async function deleteOldInlineComments(repo, number) {
  const res = await gh(`/repos/${repo}/pulls/${number}/comments?per_page=100`, { headers: headers() });
  const old = (await res.json()).filter((c) => c.body?.includes(INLINE_MARKER));
  for (const c of old) {
    await gh(`/repos/${repo}/pulls/comments/${c.id}`, { method: 'DELETE', headers: headers() });
  }
  return old.length;
}

/**
 * Post inline comments as a single PR review, like a human reviewer would.
 * @param {string} commitId - the PR head commit the line numbers refer to
 * @param {Array<{ path: string, line: number, body: string }>} comments
 */
export async function createInlineReview(repo, number, commitId, comments) {
  const res = await gh(`/repos/${repo}/pulls/${number}/reviews`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      commit_id: commitId,
      // COMMENT (not REQUEST_CHANGES) so the bot gives feedback without blocking merges.
      event: 'COMMENT',
      body: `${INLINE_MARKER}\n🤖 AI review: ${comments.length} inline comment(s). The summary is in the conversation tab.`,
      comments: comments.map((c) => ({
        path: c.path,
        line: c.line,
        side: 'RIGHT', // the new version of the file
        body: `${INLINE_MARKER}\n${c.body}`,
      })),
    }),
  });
  return (await res.json()).html_url;
}

// ---------- Used by the daily digest ----------

/** All open PRs in the repo (up to 100, plenty for a daily digest). */
export async function listOpenPulls(repo) {
  const res = await gh(`/repos/${repo}/pulls?state=open&per_page=100&sort=created&direction=asc`, { headers: headers() });
  return res.json();
}

/** The agent's summary comment on a PR, or null if it has not reviewed it. */
export async function findSummaryComment(repo, number) {
  const res = await gh(`/repos/${repo}/issues/${number}/comments?per_page=100`, { headers: headers() });
  return (await res.json()).find((c) => c.body?.includes(MARKER)) || null;
}

/** Overall human review state: changes_requested beats approved; bots are ignored. */
export async function getHumanReviewState(repo, number) {
  const res = await gh(`/repos/${repo}/pulls/${number}/reviews?per_page=100`, { headers: headers() });
  const latestByUser = new Map();
  for (const r of await res.json()) {
    if (r.user?.type === 'Bot') continue;
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) latestByUser.set(r.user.login, r.state);
  }
  const states = [...latestByUser.values()];
  if (states.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (states.includes('APPROVED')) return 'approved';
  return null;
}
