# 🤖 PR Review Agent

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
- **Skips draft PRs**, truncates very large diffs, and uses a least-privilege `GITHUB_TOKEN`.
- **Zero dependencies:** plain Node.js 20+ with built-in `fetch`.

## Project structure

| File | Role |
|---|---|
| `src/ai.js` | Talks to the configured LLM provider |
| `src/prompt.js` | Reviewer instructions and JSON output format |
| `src/filter.js` | Drops lockfiles, build output and other generated files from the diff |
| `src/diff.js` | Parses unified diffs: line numbers and which lines can take comments |
| `src/review.js` | Core step: diff in → validated, structured review out |
| `src/format.js` | Renders the review as GitHub Markdown or terminal text |
| `src/github.js` | GitHub tools: get PR, get diff, post inline review, post/update summary |
| `src/review-pr.js` | Full agent run for a PR (used by GitHub Actions) |
| `src/review-local.js` | Review a local diff file, no GitHub needed |
| `.github/workflows/pr-review.yml` | Runs the agent on every PR |
| `test/` | Unit tests (`npm test`, Node's built-in runner) |

## Setup on your repo

1. Copy `src/`, `package.json` and `.github/workflows/pr-review.yml` into your repo.
2. Get a free Groq key at https://console.groq.com/keys.
3. In your repo: **Settings → Secrets and variables → Actions → New repository secret**, name `GROQ_API_KEY`.
4. Open a pull request. The review appears as a comment within a minute.

To use Claude instead: add an `ANTHROPIC_API_KEY` secret and a repository **variable** `AI_PROVIDER=anthropic`.

To skip more files, add a repository **variable** `REVIEW_IGNORE` with comma-separated globs, e.g. `docs/**, legacy/**, **/*.sql`.

> Note: GitHub does not give secrets to workflows triggered by PRs from forks, so the review runs only on PRs from branches in the same repo.

## Run locally

```bash
cp .env.example .env     # then fill in your key and set AI_PROVIDER
npm run review:local                                   # review examples/sample.diff
git diff | npm run review:local -- -                   # review your own changes
npm run review:pr -- owner/repo 123 --dry-run          # review a real PR, print only
npm test                                               # run unit tests
```

## Example

`examples/sample.diff` contains three planted bugs (SQL injection, hardcoded secret, off-by-one crash). The agent catches all three and returns **Request changes**.

## Roadmap

- [x] Inline comments on specific lines
- [x] Ignore generated files (lockfiles, build output)
- [ ] Repo-specific review rules from a config file
