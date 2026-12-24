/**
 * The path of a transcript record: the record that it names as its parent, that
 * record's parent, and so on. Claude Code sends a model exactly the records of
 * this path, so a text outside it, such as one on another branch, was not held.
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

  /** The records above this one, nearest first, up to the first link that does not hold. */
  function above(record) {
    const path = [];
    for (let up = parentOf(record); up; up = parentOf(up)) path.push(up);
    return path;
  }

  /** True when `record` is below `ancestor`. */
  function isUnder(record, ancestor) {
    let up = parentOf(record);
    while (up && up !== ancestor) up = parentOf(up);
    return up !== undefined;
  }

  return { parentOf, above, isUnder };
}
