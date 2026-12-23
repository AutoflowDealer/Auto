"use client";

import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";

/** `checking` until the browser has been asked, which happens after the first render. */
export type PushSupportState = "checking" | "unsupported" | "no-vapid-key" | "default" | "granted" | "denied";

/** VAPID public keys are base64url; pushManager.subscribe() needs raw bytes. */
function urlBase64ToUint8Array(base64Url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** What the server knows this device under, or null when it is not signed up. */
type Registration = Id<"pushSubscriptions"> | null;

const WORKER_TIMEOUT_MS = 10_000;

/**
 * The page's service worker once it can receive. `ready` never settles when the worker cannot start,
 * so waiting for it has a limit. Registering again is cheap: the browser keeps the same worker.
 */
async function worker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The service worker did not start")), WORKER_TIMEOUT_MS);
  });
  return Promise.race([navigator.serviceWorker.ready, tooLong]).finally(() => clearTimeout(timer));
}

/**
 * Manages this device's Web Push subscription for the active org. It never requests
 * notification permission or subscribes without an explicit user action, since browsers
 * ignore/penalize permission prompts that aren't tied to a user gesture.
 */
export function usePushNotifications(orgId: Id<"organizations"> | null) {
  const [state, setState] = useState<PushSupportState>("checking");
  /**
   * Whether alerts of `orgId` reach this device. Being allowed to notify is not being signed up, and a
   * subscription in the browser is not enough either: it is on once the server has it for this dealership,
   * under `registration`, and only while that stays in the live list, since another tab can take it off.
   */
  const [known, setKnown] = useState<{ orgId: Id<"organizations">; registration: Registration | "failed" } | null>(null);
  const [busy, setBusy] = useState(false);
  const devices = useQuery(api.pushSubscriptions.listMyDevices, orgId ? { orgId } : "skip");

  const subscribeMutation = useMutation(api.pushSubscriptions.subscribe);
  const unsubscribeMutation = useMutation(api.pushSubscriptions.unsubscribe);

  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  // Deliberately deferred to an effect rather than computed during render:
  // browser/Notification support can't be evaluated during SSR, so the
  // "checking" default must render first and this syncs the real value in
  // after mount — computing it inline would produce a client/server mismatch.
  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;

    let next: PushSupportState;
    if (!supported) {
      next = "unsupported";
    } else if (!vapidPublicKey) {
      next = "no-vapid-key";
    } else {
      next = Notification.permission === "granted" ? "granted" : Notification.permission === "denied" ? "denied" : "default";
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(next);
  }, [vapidPublicKey]);

  const syncSubscription = useCallback(
    async (subscription: PushSubscription, org: Id<"organizations">) => {
      const json = subscription.toJSON();
      if (!json.keys?.p256dh || !json.keys?.auth) throw new Error("The push subscription has no keys");
      return await subscribeMutation({
        orgId: org,
        endpoint: subscription.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        userAgent: navigator.userAgent,
      });
    },
    [subscribeMutation]
  );

  // Keeps Convex in sync with whatever subscription the browser currently
  // considers current — covering both a fresh foreground load (row's
  // lastSeenAt/keys refreshed) and the aftermath of a `pushsubscriptionchange`
  // event, where the service worker already re-subscribed at the platform
  // level but had no way to persist the new endpoint itself (no Convex auth
  // context inside a service worker — see public/sw.js).
  // `busy`: turning it on or off gives its own answer.
  const settled = known?.orgId === orgId;
  useEffect(() => {
    if (state !== "granted" || !orgId || busy || settled) return;
    let current = true;
    (async () => {
      const { pushManager } = await worker();
      const subscription = await pushManager.getSubscription();
      if (!current) return;
      const registration = subscription && (await syncSubscription(subscription, orgId));
      if (current) setKnown({ orgId, registration });
    })().catch((error) => {
      console.error(error);
      if (current) setKnown({ orgId, registration: "failed" });
    });
    return () => {
      current = false;
    };
  }, [state, orgId, busy, settled, syncSubscription]);

  /** Runs a change. When it fails nobody knows which of its steps were taken, so it has to be checked again. */
  const change = useCallback(async (org: Id<"organizations">, run: () => Promise<Registration | undefined>) => {
    setBusy(true);
    try {
      const registration = await run();
      if (registration !== undefined) setKnown({ orgId: org, registration });
    } catch (error) {
      setKnown({ orgId: org, registration: "failed" });
      throw error;
    } finally {
      setBusy(false);
    }
  }, []);

  const enable = useCallback(async () => {
    if (!orgId || !vapidPublicKey) return;
    await change(orgId, async () => {
      const permission = await Notification.requestPermission();
      setState(permission === "granted" ? "granted" : permission === "denied" ? "denied" : "default");
      if (permission !== "granted") return undefined;

      const registration = await worker();
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        }));

      return await syncSubscription(subscription, orgId);
    });
  }, [orgId, vapidPublicKey, syncSubscription, change]);

  const disable = useCallback(async () => {
    if (!orgId) return;
    await change(orgId, async () => {
      const registration = await worker();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await unsubscribeMutation({ orgId, endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      return null;
    });
  }, [orgId, unsubscribeMutation, change]);

  /** After a failed check. */
  const retry = useCallback(() => setKnown(null), []);

  const registration = settled ? known?.registration : undefined;
  let on: boolean | "failed" | undefined;
  if (registration === "failed") on = "failed";
  else if (registration === null) on = false;
  else if (registration) on = devices?.some(({ _id, enabled }) => _id === registration && enabled);

  return { state, on, busy, enable, disable, retry };
}
