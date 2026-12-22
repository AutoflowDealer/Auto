/**
 * SCRUM-1151 step 3: the checks that keep regression/feature-map.json true.
 * Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 *
 * A page is either mapped (`features`) or listed in `pending`; there is no third state. For access, the
 * permission rule is the source of truth. The role lists are only what the DEFAULT role templates derive
 * from it: a dealership can define its own roles, so verification decides by permission, never by name.
 */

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

/** Navigation and the map must name the same rule for the same screen. */
function navProblems({ id, route, access }, navItems) {
  const item = navItems.find((n) => `/[orgId]${n.href}` === route);
  if (!item) return [];
  const nav = item.ownerOnly ? { ownerOnly: true } : item.anyPermission ? { any: item.anyPermission }
    : { all: item.permission ? [item.permission] : [] };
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
    } else if (![`"${testName}"`, `'${testName}'`].some((quoted) => source.includes(quoted))) {
      problems.push(`${id}: no test named "${testName}" in ${file}`);
    }
  }
  return problems;
}

/**
 * @param {object} map parsed regression/feature-map.json
 * @param {{ files: string[], templates: {name: string, permissions: string[]}[], navItems: object[],
 *   read: (file: string) => string | null }} repo
 * @returns {string[]} one line per problem; empty when the map is true
 */
export function featureMapProblems(map, { files, templates, navItems, read }) {
  const pages = files.filter((f) => /^app\/(.*\/)?page\.tsx$/.test(f));
  const listed = [...map.features.map((f) => f.pageFile), ...map.pending];
  const problems = [
    ...pages.filter((p) => !listed.includes(p)).map((p) => `${p}: neither mapped nor pending`),
    ...listed.filter((p) => !pages.includes(p)).map((p) => `${p}: listed but there is no such page`),
    ...listed.filter((p, i) => listed.indexOf(p) !== i).map((p) => `${p}: listed twice`),
  ];
  if (String(map.roles) !== String(templates.map((t) => t.name))) problems.push("roles differ from the default templates");
  for (const feature of map.features) {
    const { id, route, pageFile, sources, entryPoints, languages } = feature;
    if (route !== routeForPage(pageFile)) problems.push(`${id}: route must be ${routeForPage(pageFile)}`);
    if (!sources.some((s) => sourceMatches(s, pageFile))) problems.push(`${id}: sources do not cover its page`);
    for (const source of sources) {
      if (!files.some((f) => sourceMatches(source, f))) problems.push(`${id}: source ${source} matches no file`);
    }
    for (const { from } of entryPoints) {
      if (read(from) === null) problems.push(`${id}: entry point ${from} does not exist`);
    }
    if (!languages.length || languages.some((l) => !map.languages.includes(l))) problems.push(`${id}: bad languages`);
    problems.push(...accessProblems(feature, templates), ...navProblems(feature, navItems), ...proofProblems(feature, read));
  }
  return problems;
}
