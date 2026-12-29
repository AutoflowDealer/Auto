/**
 * The page's money windows. They stand apart from what was read, so an answer that changes the page does not take one
 * away. What was typed and the identity of a command whose answer was lost stay here, whichever window is open.
 */
import { useRef, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import type { Said } from "../page/said";
import { AddPartner, NO_PARTNER } from "./AddPartner";
import { MoveMoney, NO_MONEY, type MoneyDraft } from "./MoveMoney";
import type { MoneyKind } from "./PartnerRows";
import type { Partner, PartnerPages } from "./partnersView";
import { SettlementWindows, type SettlementDrafts, type SettlementWindow } from "./SettlementWindows";
import type { SettlementReads } from "./useSettlementReads";

export type PartnersWindow = Readonly<{ kind: "add" } | { kind: "move"; partner: Partner; move: MoneyKind }> | SettlementWindow;

export function PartnerWindows({ orgId, said, pages, settlement, opened, onClose }: Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  pages: PartnerPages;
  settlement: SettlementReads;
  opened: PartnersWindow | null;
  onClose: (window: PartnersWindow) => void;
}>) {
  const [added, setAdded] = useState(NO_PARTNER);
  const [drafts, setDrafts] = useState<Readonly<Record<string, MoneyDraft>>>({});
  const [settling, setSettling] = useState<SettlementDrafts>({});
  const command = useCommandIdentity();
  const lostKeys = useRef(new Set<string>());
  if (opened?.kind === "add") {
    return (
      <AddPartner
        orgId={orgId}
        said={said}
        draft={added}
        onDraft={setAdded}
        command={command}
        lostKeys={lostKeys}
        onClose={() => onClose(opened)}
      />
    );
  }
  if (opened?.kind === "move") {
    const { partner, move } = opened;
    const own = `${partner._id}:${move}`;
    return (
      <MoveMoney
        key={own}
        orgId={orgId}
        said={said}
        pages={pages}
        partner={partner}
        kind={move}
        draft={drafts[own] ?? NO_MONEY}
        onDraft={(next) => setDrafts((all) => ({ ...all, [own]: next(all[own] ?? NO_MONEY) }))}
        command={command}
        lostKeys={lostKeys}
        onClose={() => onClose(opened)}
      />
    );
  }
  if (!opened) return null;
  return (
    <SettlementWindows
      orgId={orgId}
      said={said}
      reads={settlement}
      opened={opened}
      drafts={settling}
      onDrafts={setSettling}
      command={command}
      lostKeys={lostKeys}
      onClose={() => onClose(opened)}
    />
  );
}
