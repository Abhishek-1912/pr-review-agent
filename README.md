# 🤖 PR Review Agent

An AI agent that automatically reviews GitHub pull requests. When a PR is opened or updated, it reads the code changes, asks an LLM to review them like a senior engineer, and posts the feedback as a comment on the PR.

It flags **bugs, security issues, performance problems and readability concerns**, tags each with a severity (`critical` / `major` / `minor`), and gives a verdict.

## How it works

```
PR opened/updated
      │
      ▼
GitHub Actions ──► fetch PR diff (GitHub API)
                          │
                          ▼
                  LLM review (Groq / Claude)
                          │
                          ▼
             post or update PR comment (GitHub API)
```

- **Provider-agnostic AI layer:** switch between `mock`, `groq` (free tier) and `anthropic` (Claude) with one setting.
- **No spam:** on new pushes it updates its own earlier comment instead of adding a new one.
- **Skips draft PRs**, truncates very large diffs, and uses a least-privilege `GITHUB_TOKEN`.
- **Zero dependencies:** plain Node.js 20+ with built-in `fetch`.

## Project structure

| File | Role |
|---|---|
| `src/ai.js` | Talks to the configured LLM provider |
| `src/prompt.js` | Reviewer instructions and output format |
| `src/review.js` | Core step: diff in → review out |
| `src/github.js` | GitHub tools: get PR, get diff, post/update comment |
| `src/review-pr.js` | Full agent run for a PR (used by GitHub Actions) |
| `src/review-local.js` | Review a local diff file, no GitHub needed |
| `.github/workflows/pr-review.yml` | Runs the agent on every PR |

## Setup on your repo

1. Copy `src/`, `package.json` and `.github/workflows/pr-review.yml` into your repo.
2. Get a free Groq key at https://console.groq.com/keys.
3. In your repo: **Settings → Secrets and variables → Actions → New repository secret**, name `GROQ_API_KEY`.
4. Open a pull request. The review appears as a comment within a minute.

To use Claude instead: add an `ANTHROPIC_API_KEY` secret and a repository **variable** `AI_PROVIDER=anthropic`.

> Note: GitHub does not give secrets to workflows triggered by PRs from forks, so the review runs only on PRs from branches in the same repo.

## Run locally

```bash
cp .env.example .env     # then fill in your key and set AI_PROVIDER
npm run review:local                                   # review examples/sample.diff
git diff | npm run review:local -- -                   # review your own changes
npm run review:pr -- owner/repo 123 --dry-run          # review a real PR, print only
```

## Example

`examples/sample.diff` contains three planted bugs (SQL injection, hardcoded secret, off-by-one crash). The agent catches all three and returns **Request changes**.

## Roadmap

- [ ] Inline comments on specific lines
- [ ] Ignore generated files (lockfiles, build output)
- [ ] Repo-specific review rules from a config file
