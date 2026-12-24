"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useAuth } from "@clerk/nextjs";
import { forgetUnsent } from "@/components/messages/unsentMessages";

const connect = () => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
/** The connection in use, the one it replaced, and how many there have been. */
type Connection = Readonly<{ client: ConvexReactClient; retired: ConvexReactClient | null; count: number }>;
const first: Connection = { client: connect(), retired: null, count: 0 };

/**
 * When a person signs out, or another takes their place, nothing they wrote stays behind. Here and not in
 * the dashboard, which may be gone from the page before the change is known.
 *
 * A client keeps a write it could not send and sends it as whoever is signed in by then, whatever happens
 * to the sign-in in between. So a client with such a write is not handed on: the next person gets a new one.
 */
function ForgetTheLastPerson({ now: { client, count }, replace }: Readonly<{ now: Connection; replace: (next: Connection) => void }>) {
  const { isLoaded, userId } = useAuth();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!isLoaded) return;
    const person = userId ?? null;
    if (last.current !== null && last.current !== person) {
      forgetUnsent();
      if (client.connectionState().inflightMutations > 0) replace({ client: connect(), retired: client, count: count + 1 });
    }
    last.current = person;
  }, [isLoaded, userId, client, count, replace]);
  return null;
}

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [connection, setConnection] = useState(first);
  const { client, retired, count } = connection;

  // Closed only once nothing on the page uses it: a closed client throws at whoever still asks it.
  useEffect(() => {
    if (retired) void retired.close();
  }, [retired]);

  // The key builds the page again on the new connection, so nothing in it still holds the old one.
  return (
    <ConvexProviderWithClerk key={count} client={client} useAuth={useAuth}>
      <ForgetTheLastPerson now={connection} replace={setConnection} />
      {children}
    </ConvexProviderWithClerk>
  );
}
