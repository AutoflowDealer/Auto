import { useEffect, useState } from "react";

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** Whether a read is let go of just now, and the way to do it. While it is, the read must not be asked for. */
export function useLetGo() {
  const [letGo, setLetGo] = useState(false);
  useEffect(() => {
    if (!letGo) return;
    const timer = setTimeout(() => setLetGo(false), LET_GO_MS);
    return () => clearTimeout(timer);
  }, [letGo]);
  return [letGo, () => setLetGo(true)] as const;
}
