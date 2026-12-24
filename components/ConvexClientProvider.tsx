"use client";

import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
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
    <OwnConnection key={count} client={client} person={person}>
      {children}
    </OwnConnection>
  );
}

/** The user a sign-in token was issued to. */
function personOf(token: string): string | null {
  try {
    const claims: { sub?: string } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return claims.sub ?? null;
  } catch (error) {
    console.error("Unreadable sign-in token", error);
    return null;
  }
}

/**
 * Signs one client in, and only as its own person. Clerk hands out the token of whoever is signed in when it
 * answers, so a client that asked just before the change of person could otherwise get the next one's.
 */
function OwnConnection({ client, person, children }: {
  client: ConvexReactClient;
  person: string | null;
  children: ReactNode;
}) {
  const auth = useAuth();
  const owner = useRef(person);
  // Before the provider below asks for a token, which it does in a plain effect.
  useLayoutEffect(() => {
    owner.current = person;
  }, [person]);
  const ownAuth = () => ({
    ...auth,
    getToken: async (options: Parameters<typeof auth.getToken>[0]) => {
      const token = await auth.getToken(options);
      return token && personOf(token) === owner.current ? token : null;
    },
  });
  return (
    <ConvexProviderWithClerk client={client} useAuth={ownAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
