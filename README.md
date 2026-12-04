# 🤖 PR Review Agent

[![Tests](https://github.com/Abhishek-1912/pr-review-agent/actions/workflows/test.yml/badge.svg)](https://github.com/Abhishek-1912/pr-review-agent/actions/workflows/test.yml)

An AI agent that automatically reviews GitHub pull requests. When a PR is opened or updated, it reads the code changes, asks an LLM to review them like a senior engineer, and posts **inline comments on the exact lines** with problems, plus a summary comment.

It flags **bugs, security issues, performance problems and readability concerns**, tags each with a severity (`critical` / `major` / `minor`), suggests one-click fixes, and gives a verdict.

## How it works

```
PR opened/updated
      │
      ▼
GitHub Actions ──► fetch PR diff (GitHub API)
                          │
                          ▼
        annotate diff with line numbers (parser)
                          │
                          ▼
           LLM review as JSON (Groq / Claude)
                          │
                          ▼
      validate every comment against the diff
                          │
                          ▼
   inline review comments + summary comment (GitHub API)
```

- **Inline comments with one-click fixes:** each issue lands on its exact line, with a GitHub `suggestion` block where a one-line fix applies.
- **Never trusts AI output blindly:** the model returns structured JSON; every file/line is checked against the diff before posting (GitHub rejects the whole review if one line is wrong). Issues on invalid lines fall back to the summary.
- **Provider-agnostic AI layer:** switch between `mock`, `groq` (free tier) and `anthropic` (Claude) with one setting.
- **No spam:** on new pushes it updates its summary comment and replaces its old inline comments.
- **Skips noise files** (lockfiles, `dist/`/`build/`, minified code, source maps, snapshots, binaries) before the AI sees them: fewer tokens, no pointless comments. Add your own patterns with `REVIEW_IGNORE`.
- **Team review rules** in plain Markdown, read from the base branch so a PR can't rewrite them.
- **Daily PR digest:** every weekday morning, a summary of open PRs grouped into *needs fixes / waiting / ready / drafts*, with stale-PR warnings. Shown in GitHub, and sent to Slack or Teams if you add a webhook.
- **Reusable GitHub Action:** install in any repo with `uses: Abhishek-1912/pr-review-agent@v1`.
- **Skips draft PRs**, truncates very large diffs, and uses a least-privilege `GITHUB_TOKEN`.
- **Zero dependencies:** plain Node.js 20+ with built-in `fetch`.

## Project structure

| File | Role |
|---|---|
| `src/ai.js` | Talks to the configured LLM provider |
| `src/prompt.js` | Reviewer instructions and JSON output format |
| `src/filter.js` | Drops lockfiles, build output and other generated files from the diff |
| `src/rules.js` | Loads team review rules (from the base branch in PR runs) |
| `src/digest.js` | Groups open PRs and renders the daily digest (Markdown / Slack) |
| `src/run-digest.js` | Collects open PRs and sends the digest |
| `src/notify.js` | Slack and Teams webhook senders |
| `src/diff.js` | Parses unified diffs: line numbers and which lines can take comments |
| `src/review.js` | Core step: diff in → validated, structured review out |
| `src/format.js` | Renders the review as GitHub Markdown or terminal text |
| `src/github.js` | GitHub tools: get PR, get diff, post inline review, post/update summary |
| `src/review-pr.js` | Full agent run for a PR (used by GitHub Actions) |
| `src/review-local.js` | Review a local diff file, no GitHub needed |
| `action.yml` | Makes the agent a reusable GitHub Action |
| `.github/workflows/pr-review.yml` | Runs the agent on this repo's PRs (via `uses: ./`) |
| `.github/workflows/pr-digest.yml` | Daily PR digest, weekdays at 09:00 IST |
| `.github/workflows/test.yml` | Runs the unit tests on every push and PR |
| `.github/review-rules.md` | Example team review rules |
| `test/` | Unit tests (`npm test`, Node's built-in runner) |

## Use it in your repo

1. Get a free Groq key at https://console.groq.com/keys.
2. In your repo: **Settings → Secrets and variables → Actions → New repository secret**, name `GROQ_API_KEY`.
3. Add `.github/workflows/pr-review.yml`:

```yaml
name: AI PR Review
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: Abhishek-1912/pr-review-agent@v1
        with:
          groq-api-key: ${{ secrets.GROQ_API_KEY }}
```

4. Open a pull request. Inline comments and a summary appear within a minute.

### Options

| Input | Default | What it does |
|---|---|---|
| `ai-provider` | `groq` | `groq`, `anthropic` or `mock` |
| `groq-api-key` / `anthropic-api-key` | | API key for the chosen provider |
| `groq-model` / `anthropic-model` | `openai/gpt-oss-120b` / `claude-sonnet-5-5` | Model to use |
| `review-ignore` | | Extra globs to skip, e.g. `docs/**, legacy/**` |
| `rules-file` | `.github/review-rules.md` | Your team's review rules |
| `mode` | `review` | `review` for PRs, `digest` for the daily summary |
| `slack-webhook-url` / `teams-webhook-url` | | Where to send the digest |
| `stale-days` | `3` | Digest: flag PRs idle this many days |

> GitHub does not give secrets to workflows triggered by PRs from forks, so the review runs only on PRs from branches in the same repo.

### Team review rules

Write your team's conventions in plain Markdown in `.github/review-rules.md` (see [this repo's example](.github/review-rules.md)). The agent flags violations in changed code with the category `convention`.

- **Tamper-proof:** rules are always read from the PR's **base branch**, so a PR can't edit the rules it is judged by.
- **Can't silence real issues:** the prompt forbids rules from hiding or downgrading bugs and security problems.

## Daily PR digest

Add `.github/workflows/pr-digest.yml` (full example: [examples/workflows/pr-digest.yml](examples/workflows/pr-digest.yml)):

```yaml
on:
  schedule:
    - cron: '30 3 * * 1-5'   # 09:00 IST, Mon-Fri (cron is in UTC)
  workflow_dispatch:
permissions:
  contents: read
  pull-requests: read
jobs:
  digest:
    runs-on: ubuntu-latest
    steps:
      - uses: Abhishek-1912/pr-review-agent@v1
        with:
          mode: digest
          slack-webhook-url: ${{ secrets.SLACK_WEBHOOK_URL }}   # optional
          teams-webhook-url: ${{ secrets.TEAMS_WEBHOOK_URL }}   # optional
```

Each open PR is placed in one group:

| Group | When |
|---|---|
| 🔴 Needs fixes | the AI verdict is *Request changes*, or a reviewer requested changes |
| 👀 Waiting for review | no approval yet |
| ✅ Ready to merge | approved by a reviewer |
| 📝 Drafts | draft PRs |

It also shows the AI's issue counts, flags PRs with no activity for `stale-days` (default 3), and notes when the AI review is outdated because new commits were pushed. The digest uses no AI calls, so it costs nothing to run.

## Run locally

```bash
cp .env.example .env     # then fill in your key and set AI_PROVIDER
npm run review:local                                   # review examples/sample.diff
git diff | npm run review:local -- -                   # review your own changes
npm run review:pr -- owner/repo 123 --dry-run          # review a real PR, print only
npm run digest -- owner/repo --dry-run                 # print the PR digest
npm test                                               # run unit tests
```

## Example

`examples/sample.diff` contains three planted bugs (SQL injection, hardcoded secret, off-by-one crash). The agent catches all three and returns **Request changes**.

## Roadmap

- [x] Inline comments on specific lines
- [x] Ignore generated files (lockfiles, build output)
- [x] Repo-specific review rules
- [x] Reusable GitHub Action
- [x] Daily digest of open PRs to Slack/Teams
