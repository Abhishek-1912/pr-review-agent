// diff.js — understands unified diffs so we can comment on exact lines.
//
// GitHub only accepts inline comments on lines that appear in the PR's diff.
// This parser records, for every file, which new-file line numbers are visible
// (added "+" lines and unchanged context lines), and builds an annotated copy
// of the diff with those line numbers so the AI can point at real lines.

/**
 * @param {string} diff - unified diff text (like `git diff` output)
 * @returns {{ files: Array<{ path: string, lines: Map<number, string>, added: Set<number> }>, annotated: string }}
 */
export function parseDiff(diff) {
  const files = [];
  const out = [];
  let file = null;
  let newLine = 0;
  let remaining = 0; // lines left in the current hunk (old + new side counts)

  for (let raw of diff.replace(/\r\n/g, '\n').split('\n')) {
    // A blank context line should be " ", but some tools strip the space.
    if (raw === '' && file && remaining > 0) raw = ' ';
    if (raw.startsWith('diff --git ')) {
      file = null;
      continue;
    }
    if (raw.startsWith('+++ ')) {
      const target = raw.slice(4).trim();
      if (target === '/dev/null') {
        file = null; // deleted file: nothing on the new side to comment on
      } else {
        file = { path: target.replace(/^b\//, ''), lines: new Map(), added: new Set() };
        files.push(file);
        out.push(`\n### File: ${file.path}`);
      }
      continue;
    }
    if (!file) continue;

    const hunk = raw.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      newLine = Number(hunk[2]);
      remaining = Number(hunk[1] ?? 1) + Number(hunk[3] ?? 1);
      out.push(raw);
      continue;
    }

    if (raw.startsWith('+')) {
      file.lines.set(newLine, raw.slice(1));
      file.added.add(newLine);
      out.push(`${String(newLine).padStart(5)} + ${raw.slice(1)}`);
      newLine++;
      remaining -= 1;
    } else if (raw.startsWith('-')) {
      out.push(`      - ${raw.slice(1)}`);
      remaining -= 1;
    } else if (raw.startsWith(' ')) {
      file.lines.set(newLine, raw.slice(1));
      out.push(`${String(newLine).padStart(5)}   ${raw.slice(1)}`);
      newLine++;
      remaining -= 2; // a context line counts on both the old and new side
    }
    // Anything else ("\ No newline at end of file", "index ...", "---") is skipped.
  }

  return { files, annotated: out.join('\n').trim() };
}

/** Is (path, line) a line GitHub will accept an inline comment on? */
export function isCommentable(parsed, path, line) {
  const file = parsed.files.find((f) => f.path === path);
  return Boolean(file && file.lines.has(line));
}
