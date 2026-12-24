"use client";

import { ReactNode, useEffect, useState } from "react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useAuth } from "@clerk/nextjs";
import { forgetUnsent } from "@/components/messages/unsentMessages";

const connect = () => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/** The connection in use and whose it is, the one it replaced, and how many there have been. */
type Connection = Readonly<{
  client: ConvexReactClient;
  person: string | null;
  retired: ConvexReactClient | null;
  count: number;
}>;
/** Made per mount and not once for the module, so a page mounted again never starts on a closed client. */
const firstConnection = (): Connection => ({ client: connect(), person: null, retired: null, count: 0 });

/**
 * A client keeps a write it could not send and sends it as whoever is signed in by then. So a client with
 * such a write is not handed on: when its person signs out or is replaced, the page gets a new one.
 */
function connectionFor(now: Connection, person: string | null): Connection {
  const waiting = now.person !== null && now.client.connectionState().inflightMutations > 0;
  return waiting ? { client: connect(), person, retired: now.client, count: now.count + 1 } : { ...now, person };
}

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { isLoaded, userId } = useAuth();
  const [connection, setConnection] = useState(firstConnection);
  // While rendering and not in an effect: the provider below must never hold the new person's sign-in
  // together with the old client.
  const person = isLoaded ? (userId ?? null) : connection.person;
  if (person !== connection.person) setConnection(connectionFor(connection, person));
  const { client, retired, count } = connection;

  // What one person wrote and did not send is not there for the next.
  useEffect(() => forgetUnsent, [connection.person]);

  // Closed only once nothing on the page uses it: a closed client throws at whoever still asks it.
  useEffect(() => {
    if (retired) void retired.close();
  }, [retired]);

  // The key builds the page again on the new client, so nothing in it still holds the old one.
  return (
    <ConvexProviderWithClerk key={count} client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
