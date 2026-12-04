// filter.js — removes files nobody should review from the diff before the AI sees it:
// lockfiles, build output, minified code, binaries, snapshots.
// Saves tokens, keeps big PRs under the size limit, and avoids pointless comments.

export const DEFAULT_IGNORE = [
  // Dependency lockfiles
  '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/bun.lockb',
  '**/Cargo.lock', '**/poetry.lock', '**/Pipfile.lock', '**/Gemfile.lock',
  '**/composer.lock', '**/go.sum',
  // Build output and dependencies
  '**/dist/**', '**/build/**', '**/out/**', '**/.next/**', '**/coverage/**',
  '**/node_modules/**', '**/vendor/**',
  // Minified, bundled and generated code
  '**/*.min.js', '**/*.min.css', '**/*.map', '**/*.generated.*', '**/*.pb.go',
  // Test snapshots
  '**/__snapshots__/**', '**/*.snap',
  // Images, fonts and other binaries
  '**/*.{png,jpg,jpeg,gif,ico,webp,pdf,zip,gz,woff,woff2,ttf,eot,mp4,mp3}',
];

/** Convert a glob like "**\/dist/**" or "*.{png,jpg}" into a RegExp. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      // "**/" matches zero or more folders; a trailing "**" matches anything.
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '{') {
      const end = glob.indexOf('}', i);
      re += `(?:${glob.slice(i + 1, end).split(',').map(escape).join('|')})`;
      i = end;
    } else re += escape(ch);
  }
  return new RegExp(`^${re}$`);
}

function escape(s) {
  return s.replace(/[.+^$()|[\]\\]/g, '\\$&');
}

/** Extra patterns from the REVIEW_IGNORE setting, comma or newline separated. */
export function patternsFromEnv(value = process.env.REVIEW_IGNORE) {
  return (value || '').split(/[,\n]/).map((p) => p.trim()).filter(Boolean);
}

/**
 * Split a diff into per-file chunks and drop the ignored ones.
 * @returns {{ diff: string, skipped: string[] }}
 */
export function filterDiff(diff, extraPatterns = []) {
  const matchers = [...DEFAULT_IGNORE, ...extraPatterns].map(globToRegExp);
  const chunks = diff.split(/^(?=diff --git )/m);
  const kept = [];
  const skipped = [];

  for (const chunk of chunks) {
    const header = chunk.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (!header) { kept.push(chunk); continue; } // text before the first file, if any
    const path = header[2];
    const binary = /^Binary files .* differ$/m.test(chunk);
    if (binary || matchers.some((m) => m.test(path))) skipped.push(path);
    else kept.push(chunk);
  }

  return { diff: kept.join(''), skipped };
}
