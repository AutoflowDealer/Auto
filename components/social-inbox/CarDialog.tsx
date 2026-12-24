"use client";
import { useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SelectField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Conversation } from "./conversation";
import type { SocialEvent } from "./thread";

type Choice = Readonly<{ orgId: Id<"organizations">; vehicleId: string; onChoose: (vehicleId: string) => void; error?: string }>;

/** Cars the server found in the customer's words or in the post, and the whole list. */
function CarChoice({ orgId, events, vehicleId, onChoose, error }: Choice & { events: readonly SocialEvent[] }) {
  const { t } = useLanguage();
  const vehicles = useQuery(api.vehicles.listAll, { orgId });
  if (vehicles === undefined) return <div aria-hidden className={cn(skeletonBar, "h-11 sm:col-span-full")} />;
  const suggestion = events.findLast((event) => !event.vehicleId && event.vehicleSuggestion?.candidates?.length)?.vehicleSuggestion;
  if (!vehicles?.length) return <p role="status" className="sm:col-span-full">{t("SocCarsNone")}</p>;
  return (
    <>
      {suggestion && (
        <div className="sm:col-span-full">
          <p className="mb-1.5 font-bold">{t(suggestion.source === "post" ? "SocCarFromPost" : "SocCarFromMessage")}</p>
          <div className="flex flex-wrap gap-2">
            {suggestion.candidates.map((candidate) => (
              <button
                key={candidate.vehicleId}
                type="button"
                aria-pressed={vehicleId === candidate.vehicleId}
                onClick={() => onChoose(candidate.vehicleId)}
                className={cn(
                  outlineButton,
                  "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)",
                )}
              >
                <bdi>{candidate.summary}</bdi>
              </button>
            ))}
          </div>
        </div>
      )}
      <SelectField
        wide
        label={t("SocCarField")}
        value={vehicleId}
        onChange={onChoose}
        error={error}
        options={[
          ["", t("SocCarPick")],
          ...vehicles.map(({ _id, year, make, model }) => [_id, `${year} ${make} ${model}`] as const),
        ]}
      />
    </>
  );
}

/** Whose conversation it is, where, and the newest of its messages that will get the car. */
function About({ conversation, name, events }: Readonly<{ conversation: Conversation; name: string; events: readonly SocialEvent[] }>) {
  const { t } = useLanguage();
  const newest = events.findLast((event) => !event.vehicleId);
  return (
    <span className="block [overflow-wrap:anywhere]">
      <b><bdi>{name}</bdi></b>
      {" · "}
      {t(`SocWhere_${conversation.platform}_${conversation.kind}`)}
      {newest && <bdi className="line-clamp-2">{newest.text || t("SocNoText")}</bdi>}
    </span>
  );
}

/**
 * Says which car a conversation is about, on those of its messages that have none. The server's
 * answer to the change has nothing in it, so the messages themselves are read before and after.
 */
export function CarDialog({ orgId, conversation, name, events, onClose }: Readonly<{
  orgId: Id<"organizations">;
  conversation: Conversation;
  name: string;
  events: readonly SocialEvent[];
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const convex = useConvex();
  const save = useMutation(api.socialInbox.setConversationVehicle);
  const [vehicleId, setVehicleId] = useState("");
  const [error, setError] = useState<string>();
  const [refused, setRefused] = useState<string>();

  const readNow = () =>
    convex.query(api.socialInbox.listEventsForConversation, {
      orgId,
      customerId: conversation.customerId,
      platform: conversation.platform,
      conversationKind: conversation.kind,
      conversationPostId: conversation.postId ?? undefined,
    });

  /** How many of the messages without a car got this one. Null when that could not be read. */
  async function countSaved(without: ReadonlySet<string>): Promise<number | null> {
    try {
      return (await readNow()).filter((event) => without.has(event._id) && event.vehicleId === vehicleId).length;
    } catch (failure) {
      console.error("Checking the saved car failed", failure);
      return null;
    }
  }

  async function submit(): Promise<boolean> {
    setRefused(undefined);
    setError(vehicleId ? undefined : t("SocCarNeeded"));
    if (!vehicleId) return false;
    try {
      const without = new Set<string>((await readNow()).flatMap((event) => (event.vehicleId ? [] : [event._id])));
      if (without.size === 0) {
        setRefused(t("SocCarMoved"));
        return false;
      }
      await save({
        orgId,
        customerId: conversation.customerId,
        vehicleId: vehicleId as Id<"vehicles">,
        platform: conversation.platform,
        conversationKind: conversation.kind,
        conversationPostId: conversation.postId ?? undefined,
      });
      const saved = await countSaved(without);
      if (saved === null) toast.warning(interpolate(t("SocCarUnchecked"), { name }));
      else if (saved > 0) toast.success(interpolate(t("SocCarSaved"), { name }));
      else {
        setRefused(t("SocCarNothing"));
        return false;
      }
      return true;
    } catch (failure) {
      console.error("Saving the car failed", failure);
      setRefused(getCodedErrorMessage(failure, t) ?? t("UnexpectedError"));
      return false;
    }
  }
  return (
    <WorkDialog
      title={t("SocCarTitle")}
      about={<About conversation={conversation} name={name} events={events} />}
      note={t("SocCarNote")}
      ok={t("SocCarSave")}
      onSubmit={submit}
      onClose={onClose}
    >
      <LoadBoundary failed={t("SocCarsFailed")}>
        <CarChoice
          orgId={orgId}
          events={events}
          vehicleId={vehicleId}
          error={error}
          onChoose={(chosen) => {
            setVehicleId(chosen);
            setError(undefined);
          }}
        />
      </LoadBoundary>
      {refused && (
        <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">
          {refused}
        </p>
      )}
    </WorkDialog>
  );
}
