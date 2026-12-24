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

// A `git` is only text when it is an argument to one of these, as in
// `echo git commit` or `grep 'git push' notes`. Anything else counts: do, then,
// else, timeout, nice, !, sudo -u x, env, command and bash -c all reach git.
const TEXT_COMMANDS = new Set(["echo", "printf", "grep", "egrep", "fgrep", "rg"]);
const SEGMENT_BREAK = /[;&|\n(){`]/g;
const FIRST_WORD = /\s*(\S*)/y;

/** Each `git` that is not only text: where it starts and where its options start. @returns {Map<number, number>} */
export function gitWords(text) {
  const breaks = [...text.matchAll(SEGMENT_BREAK)].map((m) => m.index + 1);
  const words = new Map();
  let start = 0;
  let next = 0;
  for (const { index, 0: word } of text.matchAll(GIT)) {
    while (breaks[next] <= index) start = breaks[next++];
    if (!TEXT_COMMANDS.has(matchAt(FIRST_WORD, text, start)[1])) words.set(index, index + word.length);
  }
  return words;
}

/**
 * Where each commit and push word ends that can follow a `git` and its options, over every reading
 * of the option values. Each position is read once, whichever way it was reached, so many options
 * do not multiply the readings.
 */
export function gitStepEnds(text) {
  const open = [...gitWords(text).values()];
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
  return steps;
}
