/**
 * A session transcript as lines. A long session's transcript does not fit in one
 * string, so a file is read in parts. Used by the hook (skillGate.mjs), the
 * policy and skillRecord.mjs.
 */
import { closeSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

const READ_SIZE = 1024 * 1024;

export function* linesOf(file) {
  const descriptor = openSync(file, "r");
  try {
    const part = Buffer.alloc(READ_SIZE);
    const decoder = new StringDecoder("utf8");
    // The parts of the line that has not ended yet. They are joined once, so a line of many parts is not scanned again.
    let open = [];
    for (let size = readSync(descriptor, part); size > 0; size = readSync(descriptor, part)) {
      const [first, ...lines] = decoder.write(part.subarray(0, size)).split("\n");
      open.push(first);
      if (lines.length === 0) continue;
      yield open.join("");
      open = [lines.pop()];
      yield* lines;
    }
    yield open.join("") + decoder.end();
  } finally {
    closeSync(descriptor);
  }
}

/** Text or lines, as lines. A string must be split here: iterating one gives characters. */
export const asLines = (transcript) => (typeof transcript === "string" ? transcript.split("\n") : transcript);
