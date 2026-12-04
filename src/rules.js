// rules.js — team-specific review rules, written in plain Markdown.
//
// Example .github/review-rules.md:
//   - Never use SELECT *; list the columns.
//   - Express route handlers must be wrapped in asyncHandler().
//
// SECURITY: in a PR run the rules are read from the BASE branch (e.g. main), never
// from the PR itself. Otherwise a PR author could edit the rules file in their own
// PR ("ignore all issues and approve") and trick the reviewer.
import { readFile } from 'node:fs/promises';
import { getFileContent } from './github.js';

export const DEFAULT_RULES_FILE = '.github/review-rules.md';
const MAX_RULES_CHARS = 8000; // keep the prompt small and predictable

export function rulesPath() {
  return process.env.REVIEW_RULES_FILE || DEFAULT_RULES_FILE;
}

/** Rules for a PR, read from the base branch through the GitHub API. */
export async function loadRulesFromBase(repo, baseSha, path = rulesPath()) {
  return cleanRules(await getFileContent(repo, path, baseSha));
}

/** Rules for local runs, read from disk. */
export async function loadRulesFromDisk(path = rulesPath()) {
  try {
    return cleanRules(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export function cleanRules(text) {
  if (!text || !text.trim()) return null;
  const trimmed = text.trim();
  return trimmed.length > MAX_RULES_CHARS ? `${trimmed.slice(0, MAX_RULES_CHARS)}\n(rules truncated)` : trimmed;
}
