/**
 * Whether the tested source's `applications:confirmDisbursement` args declare a
 * `bankAccountId`. Pure text analysis of the candidate's source as DATA; it never
 * imports or runs it. Returns undefined when the command block cannot be found, so
 * the caller treats "unknown" as UNPROVEN rather than as "legacy".
 */
export function candidateCommandNamesBank(source, command) {
  if (typeof source !== "string") return undefined;
  const at = source.indexOf(`export const ${command} = mutation({`);
  if (at < 0) return undefined;
  // Bound everything to the target declaration so shared args (`args: sharedArgs`) can
  // never borrow a later declaration's inline args, exported or not. The body is
  // indented; it ends at the first column-0 line after the header that is not a
  // closing `}` / `)` (the next statement, export or comment).
  const headerEnd = source.indexOf("\n", at);
  if (headerEnd < 0) return undefined;
  const afterHeader = source.slice(headerEnd + 1);
  const nextTopLevel = afterHeader.search(/^[^\s})\]]/m);
  const declaration = source.slice(at, nextTopLevel < 0 ? source.length : headerEnd + 1 + nextTopLevel);
  const argsAt = declaration.indexOf("args: {");
  const handlerAt = declaration.indexOf("handler:", argsAt);
  if (argsAt < 0 || handlerAt < 0) return undefined;
  return /^[ \t]*bankAccountId[ \t]*:/m.test(declaration.slice(argsAt, handlerAt));
}

export function candidateNamesReceiptBank(source) {
  return candidateCommandNamesBank(source, "confirmDisbursement");
}
