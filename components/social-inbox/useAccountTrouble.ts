import { useCallback, useRef, useState } from "react";
import type { Account, Accounts } from "./AccountsCheck";
import { PLATFORMS, type Platform } from "./conversation";

/** `off`: not connected to the dealership. `signin`: its sign-in has expired or was taken away. */
export type AccountTrouble = "off" | "signin";
type Found = Readonly<Partial<Record<Platform, AccountTrouble>>>;

const same = (a: Account, b: Account) => a.connected === b.connected && a.name === b.name;

/**
 * What a refused send showed about an account. The account check reads only whether an account is
 * linked, so this is the one place where an expired sign-in is learned. The same account connected
 * again looks no different here, so this only warns and never closes a box. It goes when a reply
 * goes out, the reader closes it or the account check gives another answer.
 */
export function useAccountTrouble() {
  const [trouble, setTrouble] = useState<Found>({});
  const seen = useRef<Partial<Record<Platform, Account>>>({});

  const works = useCallback((platform: Platform) => {
    setTrouble((now) => (now[platform] ? { ...now, [platform]: undefined } : now));
  }, []);
  const found = useCallback((platform: Platform, why: AccountTrouble) => {
    setTrouble((now) => ({ ...now, [platform]: why }));
  }, []);
  /** A first answer is no change: only one that differs from an earlier answer is. */
  const accountsSeen = useCallback(
    (accounts: Accounts) => {
      if (!accounts) return;
      for (const platform of PLATFORMS) {
        const before = seen.current[platform];
        if (before && !same(before, accounts[platform])) works(platform);
        seen.current[platform] = accounts[platform];
      }
    },
    [works],
  );
  return { trouble, works, found, accountsSeen };
}
