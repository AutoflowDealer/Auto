/**
 * The path of a transcript record: the record that it names as its parent, that
 * record's parent, and so on, up to a record that names none. Claude Code sends a
 * model the records of this path, so a text on another branch was not held. Only
 * the texts of calls that ran together lie beside the path (`wasSent`).
 */
import { normSkill } from "./policy.mjs";

/** True for the record in which Claude Code lists, after a compaction, the skills that were invoked before it. */
export const isReminder = (record) => record?.type === "attachment" && record.attachment?.type === "invoked_skills";

/** True for a reminder that only names skills to reload and holds no text. */
const isReloadList = ({ attachment: { skills, skillsToReload: names } }) =>
  Array.isArray(skills) && skills.length === 0 && Array.isArray(names) && names.length > 0 &&
  names.every((name) => typeof name === "string" && /^\/?[^\s/]\S*$/.test(name));

/**
 * The reminder that decides on the skill `name`, given the nearest one above a call. When that one is a reload list
 * that does not name the skill, the reminder that is its direct parent decides.
 */
export function reminderFor(nearest, name, paths) {
  if (!nearest || !isReloadList(nearest)) return nearest;
  if (nearest.attachment.skillsToReload.some((n) => normSkill(n).toLowerCase() === name.toLowerCase())) return nearest;
  const parent = paths.parentOf(nearest);
  return isReminder(parent) ? parent : undefined;
}

/** True when both records belong to the same session, and both or neither to a side chain. */
const sameChain = (a, b) => a.sessionId === b.sessionId && Boolean(a.isSidechain) === Boolean(b.isSidechain);

/** Reads the links of the records, which are in the order of the file. */
export function recordPaths(records) {
  const places = new Map();
  for (const [at, { uuid }] of records.entries()) {
    if (uuid) places.set(uuid, places.has(uuid) ? undefined : at);
  }

  /** The parent, or undefined unless one earlier record of the same chain has that id. An id that two records have names neither. */
  function parentOf(record) {
    const up = places.get(record.parentUuid);
    return up < places.get(record.uuid) && sameChain(records[up], record) ? records[up] : undefined; // False for an unknown place.
  }

  /** The records above this one, nearest first. Empty unless every link holds, up to a record that names no parent. */
  function above(record) {
    const path = [];
    for (let at = record; (at.parentUuid ?? null) !== null; path.push(at)) {
      at = parentOf(at);
      if (!at) return [];
    }
    return path;
  }

  /** True when each record is the direct parent of the next one. */
  const isLine = (line) => line.every((record, i) => record && (i === 0 || parentOf(record) === line[i - 1]));

  /** True when a loaded text is the direct child of its call's result, or of the typed command. `results` is by call id. */
  const follows = ({ start, record }, results) =>
    isLine(start.typed ? [start.record, record] : [start.record, results.get(start.id)?.record, record]);

  /**
   * True when Claude Code sent the model `text`, which `call` loaded, together with `record`. Either the text is on the
   * path of `record`, or `call` ran together with other calls of one answer (`message.id`). Then the path goes on from
   * `call` with the next record of that answer, and the text came before the path's next answer.
   */
  function wasSent(text, call, record) {
    const path = above(record);
    if (path.includes(text)) return true;
    const below = [record, ...path].slice(0, path.indexOf(call) + 1).reverse();
    const ofAnswer = (r) => r.type === "assistant" && r.message?.id === call.message?.id;
    const next = below.find((r) => r.type === "assistant" && !ofAnswer(r));
    return Boolean(call.message?.id && next) && ofAnswer(below[0]) && records.indexOf(text) < records.indexOf(next);
  }

  return { parentOf, above, isLine, follows, wasSent };
}
