// run-digest.js — collects open PRs and sends the daily digest.
//
// In GitHub Actions (on a schedule) it uses the current repo automatically.
// Locally:  npm run digest -- owner/repo --dry-run
//
// Where it goes:
//   - always: the workflow run's summary page (GITHUB_STEP_SUMMARY), when in Actions
//   - Slack:  if SLACK_WEBHOOK_URL is set
//   - Teams:  if TEAMS_WEBHOOK_URL is set
import { appendFile } from 'node:fs/promises';
import { listOpenPulls, findSummaryComment, getHumanReviewState } from './github.js';
import { readSummaryData } from './format.js';
import { buildDigest, renderMarkdown, renderSlack } from './digest.js';
import { sendToSlack, sendToTeams } from './notify.js';

async function collect(repo) {
  const pulls = await listOpenPulls(repo);
  return Promise.all(pulls.map(async (p) => {
    const [summary, humanReview] = await Promise.all([
      findSummaryComment(repo, p.number),
      getHumanReviewState(repo, p.number),
    ]);
    return {
      number: p.number,
      title: p.title,
      url: p.html_url,
      author: p.user.login,
      draft: p.draft,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      headSha: p.head.sha,
      agent: readSummaryData(summary?.body),
      humanReview,
    };
  }));
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const repo = process.argv.slice(2).find((a) => !a.startsWith('--')) || process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('No repo given. Usage: npm run digest -- owner/repo [--dry-run]');

  const staleDays = Number(process.env.STALE_DAYS) || 3;
  const digest = buildDigest(await collect(repo), { staleDays });
  const markdown = renderMarkdown(digest, repo);
  console.log(markdown);

  if (dryRun) {
    console.log('\n--- Dry run: nothing sent. ---');
    return;
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
    console.log('\nWrote digest to the workflow summary page');
  }
  if (process.env.SLACK_WEBHOOK_URL) {
    await sendToSlack(process.env.SLACK_WEBHOOK_URL, renderSlack(digest, repo));
    console.log('Sent digest to Slack');
  }
  if (process.env.TEAMS_WEBHOOK_URL) {
    await sendToTeams(process.env.TEAMS_WEBHOOK_URL, markdown);
    console.log('Sent digest to Teams');
  }
}

main().catch((err) => {
  console.error(`Digest failed: ${err.message}`);
  process.exit(1);
});
