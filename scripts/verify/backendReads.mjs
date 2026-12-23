/**
 * SCRUM-1151 step 3: the backend modules a screen can call, read from the syntax of its page and of every
 * local file the page imports. What cannot be read from the syntax is returned, never dropped.
 *
 * `scripts/contractSkew/importClosure.mjs` has a stricter scan for the same references. It is not exported,
 * reads from disk and follows the backend's own imports; this one stops at `convex/`.
 */
import path from "node:path";
import ts from "typescript";

const SCRIPT = /\.[cm]?[jt]sx?$/;
const SUFFIXES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
const GENERATED = /^convex\/_generated\/api(\.js)?$/;
/** Ways to name a function that do not go through the generated `api`. */
const UNTYPED = new Set(["anyApi", "makeFunctionReference"]);

/** The repository path an import names, or null for a package. `@/` is the only alias in tsconfig.json. */
function localPath(from, specifier) {
  if (specifier.startsWith("@/")) return specifier.slice(2);
  if (specifier.startsWith(".")) return path.posix.join(path.posix.dirname(from), specifier);
  return null;
}

/** `api.a.b` and `api["a"].b` give ["a", "b"]; `whole` is false when a key is computed. */
function memberChain(root) {
  const names = [];
  let top = root;
  for (;;) {
    const { parent } = top;
    const byKey = ts.isElementAccessExpression(parent);
    if (!(byKey || ts.isPropertyAccessExpression(parent)) || parent.expression !== top) return { names, whole: true, top };
    const key = byKey ? parent.argumentExpression : parent.name;
    if (byKey && !ts.isStringLiteralLike(key)) return { names, whole: false, top: parent };
    names.push(key.text);
    top = parent;
  }
}

/** What one file imports, which modules it names on the backend `api`, and what could not be read. */
function scan(file, source) {
  const found = { imports: [], modules: [], unread: [] };
  const bound = new Set();
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const unread = (node) => found.unread.push({ text: node.getText(tree), file });
  const generated = (specifier) => GENERATED.test(localPath(file, specifier) ?? "");

  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
    const specifier = statement.moduleSpecifier.text;
    const bindings = statement.importClause?.namedBindings;
    const elements = bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
    const namespace = Boolean(bindings && ts.isNamespaceImport(bindings));
    const untyped = elements.some((e) => UNTYPED.has((e.propertyName ?? e.name).text));
    // `server.anyApi` would not show as a name.
    if (untyped || (namespace && specifier === "convex/server")) unread(statement);
    if (!generated(specifier)) found.imports.push(specifier);
    else if (namespace) unread(statement);
    else {
      for (const e of elements) if (!e.isTypeOnly && (e.propertyName ?? e.name).text === "api") bound.add(e.name.text);
    }
  }

  const reference = (node) => {
    const { names, whole, top } = memberChain(node);
    // The last name is the function, the ones before it the module path.
    if (whole && names.length > 1) found.modules.push({ name: names.slice(0, -1).join("/"), text: top.getText(tree), file });
    else unread(top === node ? node.parent : top);
  };

  const visit = (node) => {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) return;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      if (node.isTypeOnly) return;
      const { exportClause } = node;
      const passesApiOn =
        !exportClause ||
        !ts.isNamedExports(exportClause) ||
        exportClause.elements.some((e) => (e.propertyName ?? e.name).text === "api");
      if (!generated(node.moduleSpecifier.text)) found.imports.push(node.moduleSpecifier.text);
      else if (passesApiOn) unread(node);
      return;
    }
    if (ts.isCallExpression(node)) {
      const lazy = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (lazy || (ts.isIdentifier(node.expression) && node.expression.text === "require")) {
        const [specifier] = node.arguments;
        // A load of the generated api hands it over under a name this does not follow.
        if (specifier && ts.isStringLiteralLike(specifier) && !generated(specifier.text)) found.imports.push(specifier.text);
        else unread(node);
      }
    }
    if (ts.isIdentifier(node) && bound.has(node.text)) {
      // `x.api`, `{ api: 1 }` and `{ api: x } = y` only reuse the word; `{ api }` and `export { api }` hand it on.
      const { parent } = node;
      const reuses = parent.name === node || parent.propertyName === node;
      const handsOn = ts.isShorthandPropertyAssignment(parent) || ts.isExportSpecifier(parent);
      if (!reuses || handsOn) reference(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/** A file is parsed once while its text stays the same: every screen reaches the shared ones. */
const scanned = new Map();
function scanOnce(file, source) {
  if (scanned.get(file)?.source !== source) scanned.set(file, { source, found: scan(file, source) });
  return scanned.get(file).found;
}

/**
 * @param {string} pageFile
 * @param {(file: string) => string | null} read
 * @returns {{ modules: {name: string, text: string, file: string}[], unread: {text: string, file: string}[] }}
 */
export function backendReads(pageFile, read) {
  const modules = [];
  const unread = [];
  const queue = [pageFile];
  const seen = new Set(queue);
  // The queue grows while it is walked.
  for (const file of queue) {
    const source = read(file);
    if (source === null) continue;
    const found = scanOnce(file, source);
    modules.push(...found.modules);
    unread.push(...found.unread);
    for (const specifier of found.imports) {
      const base = localPath(file, specifier);
      // Backend code and types the client shares are not the client's read.
      if (base === null || base.startsWith("convex/")) continue;
      const target = SUFFIXES.map((suffix) => base + suffix).find((candidate) => read(candidate) !== null);
      if (target === undefined) unread.push({ text: `import "${specifier}"`, file });
      // Stylesheets and data call nothing.
      else if (SCRIPT.test(target) && !seen.has(target)) {
        seen.add(target);
        queue.push(target);
      }
    }
  }
  return { modules, unread };
}
