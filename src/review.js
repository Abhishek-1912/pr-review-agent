// review.js — the core agent step: diff in, structured review out.
import { askAI } from './ai.js';
import { REVIEW_SYSTEM_PROMPT, buildReviewMessage } from './prompt.js';
import { parseDiff, isCommentable } from './diff.js';
import { filterDiff, patternsFromEnv } from './filter.js';

const SEVERITIES = ['critical', 'major', 'minor'];
const CATEGORIES = ['bug', 'security', 'performance', 'readability', 'convention'];
const VERDICTS = ['approve', 'approve_with_suggestions', 'request_changes'];

/**
 * @returns {Promise<{ summary: string, verdict: string, inline: object[], general: object[], skipped: string[] }>}
 *   inline  = comments GitHub will accept on a specific line
 *   general = valid issues whose line is not in the diff (shown in the summary instead)
 *   skipped = files left out of the review (lockfiles, build output, ...)
 */
export async function reviewDiff(diff, { rules = null } = {}) {
  const { diff: filtered, skipped } = filterDiff(diff || '', patternsFromEnv());
  const parsed = parseDiff(filtered);
  if (!parsed.files.length) {
    const summary = skipped.length
      ? 'Only generated or ignored files changed, so there is no code to review.'
      : 'No code changes to review.';
    return { summary, verdict: 'approve', inline: [], general: [], skipped };
  }

  const reply = await askAI(REVIEW_SYSTEM_PROMPT, buildReviewMessage(parsed.annotated, rules), { json: true });
  return { ...normalizeReview(parseJson(reply), parsed), skipped, usedRules: Boolean(rules) };
}

/** Models sometimes wrap JSON in text or ``` fences; recover the object if so. */
export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch { /* fall through */ }
    }
    throw new Error(`AI did not return valid JSON. Reply started with: ${text.slice(0, 200)}`);
  }
}

/** Never trust AI output blindly: clean every field and check lines against the diff. */
export function normalizeReview(raw, parsed) {
  const comments = (Array.isArray(raw?.comments) ? raw.comments : [])
    .filter((c) => c && typeof c.title === 'string' && typeof c.explanation === 'string')
    .map((c) => {
      const path = String(c.path || '').replace(/^b\//, '');
      const line = Number.parseInt(c.line, 10);
      const existing = parsed.files.find((f) => f.path === path)?.lines.get(line);
      let suggestion = typeof c.suggestion === 'string' && c.suggestion.trim() ? c.suggestion : null;
      if (suggestion !== null && typeof existing === 'string') {
        // Models often drop indentation; reuse the original line's so the fix applies cleanly.
        if (!/^\s/.test(suggestion)) suggestion = existing.match(/^\s*/)[0] + suggestion;
        if (suggestion === existing) suggestion = null; // "fix" identical to the code
      }
      return {
        path,
        line,
        severity: SEVERITIES.includes(c.severity) ? c.severity : 'minor',
        category: CATEGORIES.includes(c.category) ? c.category : 'bug',
        title: c.title.trim(),
        explanation: c.explanation.trim(),
        suggestion,
      };
    })
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));

  const inline = comments.filter((c) => isCommentable(parsed, c.path, c.line));
  const general = comments.filter((c) => !isCommentable(parsed, c.path, c.line));

  let verdict = VERDICTS.includes(raw?.verdict) ? raw.verdict : 'approve_with_suggestions';
  if (comments.some((c) => c.severity === 'critical')) verdict = 'request_changes';

  return {
    summary: typeof raw?.summary === 'string' ? raw.summary.trim() : '',
    verdict,
    inline,
    general,
  };
}
