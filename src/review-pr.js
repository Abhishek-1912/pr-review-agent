// review-pr.js — the full agent run: read PR -> AI review -> post inline comments + summary.
//
// In GitHub Actions it reads the repo and PR number from the event automatically.
// Locally you can pass them yourself:
//   npm run review:pr -- owner/repo 123            (posts to the PR; needs GITHUB_TOKEN)
//   npm run review:pr -- owner/repo 123 --dry-run  (only prints the review)
import { readFile } from 'node:fs/promises';
import {
  getPullRequest,
  getPullRequestDiff,
  upsertReviewComment,
  deleteOldInlineComments,
  createInlineReview,
} from './github.js';
import { reviewDiff } from './review.js';
import { formatSummary, formatInlineComment, formatConsole } from './format.js';
import { currentProvider } from './ai.js';
import { loadRulesFromBase, rulesPath } from './rules.js';

async function getTarget() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (args.length >= 2) return { repo: args[0], number: Number(args[1]) };

  // Inside GitHub Actions: the triggering event is saved as a JSON file.
  if (process.env.GITHUB_EVENT_PATH) {
    const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
    if (event.pull_request) {
      return { repo: process.env.GITHUB_REPOSITORY, number: event.pull_request.number };
    }
  }
  throw new Error('No PR given. Usage: npm run review:pr -- owner/repo <pr-number> [--dry-run]');
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const { repo, number } = await getTarget();
  console.log(`Reviewing ${repo}#${number} with provider: ${currentProvider()}`);

  const pr = await getPullRequest(repo, number);
  if (pr.draft) {
    console.log('PR is a draft, skipping review.');
    return;
  }

  const diff = await getPullRequestDiff(repo, number);
  console.log(`Fetched diff: ${diff.length} characters`);

  // Rules come from the base branch, so a PR cannot rewrite the rules it is judged by.
  const rules = await loadRulesFromBase(repo, pr.base.sha);
  console.log(rules ? `Using team rules from ${rulesPath()} (base branch)` : 'No team rules file found');

  const review = await reviewDiff(diff, { rules });
  console.log(`AI found ${review.inline.length} inline + ${review.general.length} general issue(s)\n`);
  console.log(formatConsole(review));

  if (dryRun) {
    console.log('--- Dry run: nothing posted to GitHub. ---');
    return;
  }

  const removed = await deleteOldInlineComments(repo, number);
  if (removed) console.log(`Removed ${removed} inline comment(s) from the previous run`);

  if (review.inline.length) {
    const comments = review.inline.map((c) => ({ path: c.path, line: c.line, body: formatInlineComment(c) }));
    const url = await createInlineReview(repo, number, pr.head.sha, comments);
    console.log(`Inline review posted: ${url}`);
  }

  const result = await upsertReviewComment(repo, number, formatSummary(review, currentProvider(), pr.head.sha));
  console.log(`Summary comment ${result.action}: ${result.url}`);
}

main().catch((err) => {
  console.error(`Review failed: ${err.message}`);
  process.exit(1);
});
