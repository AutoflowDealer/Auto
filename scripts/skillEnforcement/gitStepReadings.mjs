/**
 * An option value with its quoted parts, up to the next space. A backslash escapes a quote, but not
 * a space, because a Windows path can end in one. No character fits two parts of the pattern, so a
 * long value has one reading and cannot make the match slow.
 */
export const QUOTED_VALUE = String.raw`(?:\\(?:["'\\]|(?!["'\\]))|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|[^\s"'\\])+(?!\S)`;
/** As Bash reads it, with escaped spaces. */
const BASH_VALUE = String.raw`(?:\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|[^\s"'\\])+(?!\S)`;
/** Without escapes, for PowerShell and for quotes that are escaped inside other quotes. */
const PLAIN_VALUE = String.raw`(?:"[^"]*"|'[^']*'|[^\s"'])+(?!\S)`;

const GIT = /\bgit(?:\.\w+)?\b/gi;
const STEP = /\s+(commit|push)\b/iy;
// `-C ""` has no value left once its quotes are removed, so `-C` can also stand alone.
const FLAG = /\s+-[\w-]+/y;
// Text inside other quotes does not show which quote opens the value, so each reading counts.
const VALUES = [BASH_VALUE, PLAIN_VALUE, String.raw`\S+`].map(
  (value) => new RegExp(String.raw`\s+(?:-[Cc]\s+|-[\w-]+=)(?:${value})`, "y"),
);

const matchAt = (pattern, text, index) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};

/**
 * How many commit and push words can follow a `git` and its options, over every reading of the
 * option values. `isText(index)` tells that the `git` there is only text. Each position is read
 * once, whichever way it was reached, so many options do not multiply the readings.
 */
export function countGitSteps(text, isText) {
  const open = [...text.matchAll(GIT)].filter((m) => !isText(m.index)).map((m) => m.index + m[0].length);
  const read = new Set();
  const steps = { commit: new Set(), push: new Set() };
  while (open.length > 0) {
    const at = open.pop();
    if (read.has(at)) continue;
    read.add(at);
    const step = matchAt(STEP, text, at);
    if (step) steps[step[1].toLowerCase()].add(at + step[0].length);
    for (const option of [FLAG, ...VALUES]) {
      const found = matchAt(option, text, at);
      if (found) open.push(at + found[0].length);
    }
  }
  return { commit: steps.commit.size, push: steps.push.size };
}
