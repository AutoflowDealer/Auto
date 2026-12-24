/**
 * SCRUM-1151 step 3: the checks that keep regression/feature-map.json true.
 * Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 *
 * A page is either mapped (`features`) or listed in `pending`; there is no third state. For access, the
 * permission rule is the source of truth. The role lists are only what the DEFAULT role templates derive
 * from it: a dealership can define its own roles, so verification decides by permission, never by name.
 */
import ts from "typescript";
import { backendReads } from "./backendReads.mjs";

const TEST_ROOTS = new Set(["test", "it", "setup"]);
/** Modifiers that still declare a test which runs. */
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

/** `describe` groups tests; a group that is switched off runs none of them. */
const GROUPS = new Set(["describe", "suite"]);

/** An option that cannot switch a test off: anything but `skip` or `todo`, or one of those set to `false`. */
function leavesOn(property) {
  const { name } = property;
  // A spread or a computed name could hold anything.
  if (!name || !(ts.isIdentifier(name) || ts.isStringLiteralLike(name))) return false;
  if (name.text !== "skip" && name.text !== "todo") return true;
  return ts.isPropertyAssignment(property) && property.initializer.kind === ts.SyntaxKind.FalseKeyword;
}

/**
 * Whether the arguments of a declaration let it run. Vitest takes options second, `(name, options, body)`;
 * options third are refused by Vitest 4, and a name without a body is a todo. Options that cannot be
 * read from the syntax count as switched off.
 */
function switchedOn([, second, third]) {
  if (!second) return false;
  if (ts.isObjectLiteralExpression(second)) return third !== undefined && second.properties.every(leavesOn);
  // A name or a call here could be options, so only a body written in place shows there are none.
  const inPlace = ts.isArrowFunction(second) || ts.isFunctionExpression(second);
  return inPlace && !(third && ts.isObjectLiteralExpression(third));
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
      const declares =
        (TEST_ROOTS.has(root) || GROUPS.has(root)) && modifiers.every((m) => TEST_MODIFIERS.has(m) || GROUPS.has(m));
      if (declares && title) {
        if (!switchedOn(node.arguments)) return;
        const isTest = TEST_ROOTS.has(root) && !modifiers.some((m) => GROUPS.has(m));
        if (isTest && ts.isStringLiteralLike(title)) titles.add(title.text);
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
  // Most sources are literal, and the census asks this of every source and every file.
  if (!source.includes("*")) return source === file;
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

/** A permission that decides about money or other people's requests, such as `approve:requests`. */
const DECIDES = /(^|[.:])(approve|confirm|manage)([.:]|$)/;

/** `read(file)` returns the file's text, or null when it does not exist. */
function proofProblems({ id, money, access, proof }, read) {
  const problems = [];
  const decides = money || [...(access.all ?? []), ...(access.any ?? [])].some((p) => DECIDES.test(p));
  const answered = proof.some((p) => p.covers === "interaction" && (p.testName !== null || p.gap));
  if (decides && !answered) problems.push(`${id}: needs an interaction proof or a stated interaction gap`);
  for (const { file, testName, gap } of proof) {
    if (testName === null && !gap) problems.push(`${id}: a proof without a test name must state its gap`);
    // A stated gap may have no file: there is no test to point at.
    if (testName === null && file === undefined) continue;
    const source = read(file);
    if (source === null) problems.push(`${id}: proof file ${file} does not exist`);
    else if (testName !== null && !testTitles(file, source).has(testName)) {
      problems.push(`${id}: no test named "${testName}" in ${file}`);
    }
  }
  return problems;
}

/** Every backend module the screen's imports reach must be among its sources, or a change skips the screen. */
function backendProblems({ id, pageFile, sources }, { files, read }) {
  const known = new Set(files);
  const { modules, unread } = backendReads(pageFile, read);
  const uncovered = new Set();
  const problems = unread.map(({ text, file }) => `${id}: cannot read the backend reference \`${text}\` in ${file}`);
  for (const { name, text, file } of modules) {
    const target = [".ts", ".tsx", ".js"].map((extension) => `convex/${name}${extension}`).find((f) => known.has(f));
    if (!target) problems.push(`${id}: cannot read the backend reference \`${text}\` in ${file}`);
    else if (!sources.some((s) => sourceMatches(s, target))) uncovered.add(target);
  }
  // The message names the fix: it is often another team's query on a mapped page that trips this.
  const missing = [...uncovered]
    .sort((a, b) => (a < b ? -1 : 1))
    .map(
      (target) =>
        `${id}: reads ${target}, which no source covers. Add "${target}" to the sources of "${id}" in regression/feature-map.json`,
    );
  return [...problems, ...missing];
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

/** `/${orgId}/deals` gives "/[orgId]/deals"; an address that is not written out gives its own source text. */
function writtenAddress(node) {
  if (!node) return "";
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return node.getText();
  return node.head.text + node.templateSpans.map((span) => `[${span.expression.getText()}]${span.literal.text}`).join("");
}

const returns = (node) => ts.isReturnStatement(node) || Boolean(ts.forEachChild(node, returns));

/**
 * Where a page forwards to, or undefined. A page forwards when its function ends in `redirect(...)` and
 * returns nothing before that; a page that also renders content of its own is judged at its own address.
 */
function forwardOf(file, source) {
  const { statements } = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const isDefault = ({ modifiers }) => modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword);
  const page = statements.find((node) => ts.isFunctionDeclaration(node) && isDefault(node));
  const body = page?.body?.statements ?? [];
  const last = body.at(-1);
  if (!last || !(ts.isExpressionStatement(last) || ts.isReturnStatement(last)) || body.slice(0, -1).some(returns)) return undefined;
  const call = last.expression;
  const forwards = call && ts.isCallExpression(call) && calleeNames(call.expression).join(".") === "redirect";
  return forwards ? writtenAddress(call.arguments[0]) : undefined;
}

/** A page that only forwards is judged where it lands: a mapped screen that the same roles may open. */
function landingProblems({ id, pageFile, landsOn, access }, features, read) {
  const forward = forwardOf(pageFile, read(pageFile) ?? "");
  if (forward === undefined) return landsOn === undefined ? [] : [`${id}: landsOn is set, but its page does not forward`];
  if (landsOn !== forward) return [`${id}: its page forwards, so landsOn must be ${forward}`];
  const target = features.find(({ route }) => route === forward.split("?")[0]);
  if (!target) return [`${id}: it forwards to ${forward}, which is not a mapped screen`];
  const sameRoles = String(target.access.allowed) === String(access.allowed);
  return sameRoles ? [] : [`${id}: it forwards to ${forward}, which other roles may open`];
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
    problems.push(...screenProblems(feature, map.languages, { files, read }), ...backendProblems(feature, { files, read }));
    problems.push(...landingProblems(feature, map.features, read));
    problems.push(...accessProblems(feature, templates), ...navProblems(feature, navItems), ...proofProblems(feature, read));
  }
  return problems;
}
