// review.js — the core agent step: diff in, review out.
import { askAI } from './ai.js';
import { REVIEW_SYSTEM_PROMPT, buildReviewMessage } from './prompt.js';

export async function reviewDiff(diff) {
  if (!diff || !diff.trim()) return 'No code changes to review.';
  return askAI(REVIEW_SYSTEM_PROMPT, buildReviewMessage(diff));
}
