/**
 * The other ways a Jordanian mobile may be stored: 07..., +9627..., 009627... and 9627.... Only a
 * number typed in one of those four ways gives anything; text, another country's number or a number
 * with no prefix gives nothing.
 */
export function phoneForms(typed: string): string[] {
  if (!/^\+?[\d\s()-]+$/.test(typed.trim())) return [];
  const mobile = /^(?:\+962|00962|962|0)(7\d{8})$/.exec(typed.replace(/[\s()-]/g, ""))?.[1];
  return mobile ? [`0${mobile}`, `+962${mobile}`, `00962${mobile}`, `962${mobile}`] : [];
}
