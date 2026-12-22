/**
 * SCRUM-1151 step 3: the checks that keep regression/feature-map.json true.
 * Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 *
 * A page is either mapped (`features`) or listed in `pending`; there is no third state. For access, the
 * permission rule is the source of truth. The role lists are only what the DEFAULT role templates derive
 * from it: a dealership can define its own roles, so verification decides by permission, never by name.
 */
import ts from "typescript";

const TEST_ROOTS = new Set(["test", "it", "setup"]);
/** Modifiers that still declare a test which runs (`describe` only groups). */
const TEST_MODIFIERS = new Set(["only", "each", "fail", "concurrent", "sequential"]);
/** A call named with one of these, and everything inside it, is not proof. */
const NOT_RUN = new Set(["skip", "fixme", "todo", "skipIf", "runIf"]);

/** `test.each(rows)` gives ["test", "each"]. */
function calleeNames(node) {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) return [...calleeNames(node.expression), node.name.text];
  if (ts.isCallExpression(node)) return calleeNames(node.expression);
  if (ts.isTaggedTemplateExpression(node)) return calleeNames(node.tag);
  return [];
}

/**
 * The literal titles of the tests a file declares. Read from the syntax only: a test skipped while it
 * runs (`test.skip(condition)`), one declared through another name, and a computed title are not seen.
 */
export function testTitles(file, source) {
  const titles = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const [root, ...modifiers] = calleeNames(node.expression);
      if (modifiers.some((m) => NOT_RUN.has(m))) return;
      const [title] = node.arguments;
      if (TEST_ROOTS.has(root) && modifiers.every((m) => TEST_MODIFIERS.has(m)) && title && ts.isStringLiteralLike(title)) {
        titles.add(title.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return titles;
}

/** The URL a page file serves: route groups dropped, dynamic segments kept. */
export function routeForPage(pageFile) {
  const segments = pageFile.split("/").slice(1, -1).filter((s) => !(s.startsWith("(") && s.endsWith(")")));
  return `/${segments.join("/")}`;
}

/** `dir/**` is a prefix, `*` stays inside one segment, anything else is a literal path. Brackets are literal. */
export function sourceMatches(source, file) {
  if (source.endsWith("/**")) return file.startsWith(source.slice(0, -2));
  const escaped = source.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${escaped.join("[^/]*")}$`).test(file);
}

function holds(rule, template) {
  if (rule.ownerOnly) return template.name === "OWNER";
  if (rule.any) return rule.any.some((p) => template.permissions.includes(p));
  return rule.all.every((p) => template.permissions.includes(p));
}

function accessProblems({ id, access }, templates) {
  const notLists = ["all", "any", "allowed", "denied"].filter((k) => access[k] !== undefined && !Array.isArray(access[k]));
  if (notLists.length) return [`${id}: access ${notLists.join(", ")} must be a list`];
  const kinds = ["all", "any", "ownerOnly"].filter((kind) => access[kind] !== undefined);
  if (kinds.length !== 1) return [`${id}: access needs exactly one of all, any or ownerOnly`];
  const known = new Set(templates.flatMap((t) => t.permissions));
  const unknown = (access.all ?? access.any ?? []).filter((p) => !known.has(p));
  if (unknown.length) return [`${id}: unknown permission ${unknown.join(", ")}`];
  return ["allowed", "denied"].flatMap((list) => {
    const derived = templates.filter((t) => holds(access, t) === (list === "allowed")).map((t) => t.name);
    return String(access[list]) === String(derived) ? [] : [`${id}: ${list} must be ${derived.join(", ") || "empty"}`];
  });
}

/** The access rule a navigation item states, in the shape the map uses. */
function navRule(item) {
  if (item.ownerOnly) return { ownerOnly: true };
  if (item.anyPermission) return { any: item.anyPermission };
  return { all: item.permission ? [item.permission] : [] };
}

/** Navigation and the map must name the same rule for the same screen. */
function navProblems({ id, route, access }, navItems) {
  const item = navItems.find((n) => `/[orgId]${n.href}` === route);
  if (!item) return [];
  const nav = navRule(item);
  const agrees = ["all", "any", "ownerOnly"].every((kind) => String(access[kind]) === String(nav[kind]));
  return agrees ? [] : [`${id}: access differs from lib/navigation.ts`];
}

/** `read(file)` returns the file's text, or null when it does not exist. */
function proofProblems({ id, money, proof }, read) {
  const problems = money && !proof.length ? [`${id}: a money screen needs a proof`] : [];
  for (const { file, testName, gap } of proof) {
    const source = read(file);
    if (source === null) problems.push(`${id}: proof file ${file} does not exist`);
    else if (testName === null) {
      if (!gap) problems.push(`${id}: a proof without a test name must state its gap`);
    } else if (!testTitles(file, source).has(testName)) {
      problems.push(`${id}: no test named "${testName}" in ${file}`);
    }
  }
  return problems;
}

/** What one mapped screen says about the repository, checked against it. */
function screenProblems(feature, languagesOffered, { files, read }) {
  const { id, route, pageFile, sources, entryPoints, languages } = feature;
  const problems = [];
  if (route !== routeForPage(pageFile)) problems.push(`${id}: route must be ${routeForPage(pageFile)}`);
  if (!sources.some((s) => sourceMatches(s, pageFile))) problems.push(`${id}: sources do not cover its page`);
  for (const source of sources) {
    if (!files.some((f) => sourceMatches(source, f))) problems.push(`${id}: source ${source} matches no file`);
  }
  for (const { from } of entryPoints) {
    if (read(from) === null) problems.push(`${id}: entry point ${from} does not exist`);
  }
  if (!languages.length || languages.some((l) => !languagesOffered.includes(l))) problems.push(`${id}: bad languages`);
  return problems;
}

/**
 * @param {object} map parsed regression/feature-map.json
 * @param {{ files: string[], templates: {name: string, permissions: string[]}[], navItems: object[],
 *   read: (file: string) => string | null }} repo
 * @returns {string[]} one line per problem; empty when the map is true
 */
export function featureMapProblems(map, { files, templates, navItems, read }) {
  const pages = files.filter((f) => /^app\/(.*\/)?page\.(tsx|ts|jsx|js)$/.test(f));
  const listed = [...map.features.map((f) => f.pageFile), ...map.pending];
  const problems = [
    ...pages.filter((p) => !listed.includes(p)).map((p) => `${p}: neither mapped nor pending`),
    ...listed.filter((p) => !pages.includes(p)).map((p) => `${p}: listed but there is no such page`),
    ...listed.filter((p, i) => listed.indexOf(p) !== i).map((p) => `${p}: listed twice`),
  ];
  if (String(map.roles) !== String(templates.map((t) => t.name))) problems.push("roles differ from the default templates");
  for (const feature of map.features) {
    problems.push(...screenProblems(feature, map.languages, { files, read }));
    problems.push(...accessProblems(feature, templates), ...navProblems(feature, navItems), ...proofProblems(feature, read));
  }
  return problems;
}
