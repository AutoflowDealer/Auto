import { normalizePhone } from "./dedup";

/**
 * Every way a typed phone number may be stored. A Jordanian mobile is written 07..., +9627...,
 * 009627... or 9627..., and stored numbers keep whichever was typed. Text that is not a phone
 * number gives nothing; any other number gives its normalized form only.
 */
export function phoneForms(typed: string): string[] {
  if (!/^\+?[\d\s()-]+$/.test(typed.trim())) return [];
  const normalized = normalizePhone(typed);
  const mobile = /^(?:00962|962|0)?(7\d{8})$/.exec(normalized.replace(/\D/g, ""))?.[1];
  return mobile ? [`0${mobile}`, `+962${mobile}`, `00962${mobile}`, `962${mobile}`] : [normalized];
}
