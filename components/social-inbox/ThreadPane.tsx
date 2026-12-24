"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { Car } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useNow, When } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { usePlatformName, type Accounts } from "./AccountsCheck";
import { CarDialog } from "./CarDialog";
import { CarName } from "./CarName";
import { instagramProfile, outsideUrl, type Conversation } from "./conversation";
import { FacebookHistory } from "./FacebookHistory";
import { OutsideLink, ReplyBox } from "./ReplyBox";
import {
  answerable, answerOf, bubblesOf, carsOf, commentToAnswer, facebookBubbles, type Bubble, type OurReply, type SocialEvent,
} from "./thread";
import { useNewestInView } from "./useNewestInView";
import { isShown, mayHaveArrived, replyKey, type Replies } from "./useReplies";

export type Can = Readonly<{ reply: boolean; addLead: boolean; chooseCar: boolean; settings: boolean }>;
type ThreadProps = Readonly<{
  orgId: Id<"organizations">;
  conversation: Conversation;
  can: Can;
  accounts: Accounts;
  replies: Replies;
}>;

function ThreadBones() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">{t("Loading")}</p>
      <div aria-hidden className="space-y-4 pt-2">
        <div className={cn(skeletonBar, "h-6 w-1/3")} />
        <div className={cn(skeletonBar, "h-12 w-3/5")} />
        <div className={cn(skeletonBar, "ms-auto h-12 w-1/2")} />
      </div>
    </div>
  );
}

/** Who, where, about which car, and the ways out of here. */
function ThreadHead({ orgId, conversation, events, name, outside, can, onChooseCar }: Readonly<{
  orgId: string;
  conversation: Conversation;
  events: readonly SocialEvent[];
  name: string;
  outside: string | null;
  can: Can;
  onChooseCar: () => void;
}>) {
  const { t } = useLanguage();
  const leadId = events.findLast((event) => event.leadId)?.leadId;
  const cars = carsOf(events);
  const without = events.some((event) => !event.vehicleId);
  const lastCar = cars.at(-1);
  return (
    <>
      {/* Stays right under the top bar (on a phone, under the way back), so that a long conversation always shows whose it is. */}
      <header className="sticky top-[calc(var(--soc-top)+2.6875rem)] z-10 border-b bg-(--show-page) pb-2.5 [overflow-wrap:anywhere] @min-[860px]:top-(--soc-top) @min-[860px]:pt-1">
        <h2 className="text-lg font-extrabold leading-snug"><bdi>{name}</bdi></h2>
        <p className="text-[0.9375rem] text-muted-foreground">{t(`SocWhere_${conversation.platform}_${conversation.kind}`)}</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-2.5">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-[0.9375rem] [overflow-wrap:anywhere]">
          <Car aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
          {lastCar ? (
            <span className="min-w-0">
              {t("SocAbout")}{" "}
              <b>
                <CarName car={lastCar} others={cars.length - 1} />
              </b>
            </span>
          ) : (
            <span className="min-w-0 text-muted-foreground">{t("SocNoCar")}</span>
          )}
          {can.chooseCar && without && (
            <button
              type="button"
              onClick={onChooseCar}
              className="min-h-11 rounded-lg font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              {t(lastCar ? "SocChooseCarRest" : "SocChooseCar")}
            </button>
          )}
        </p>
        <div className="flex flex-wrap gap-2.5 empty:hidden">
          {leadId ? (
            <Link href={`/${orgId}/leads/${leadId}`} className={outlineButton}>{t("SocOpenLead")}</Link>
          ) : (
            can.addLead && (
              <Link href={`/${orgId}/leads?customerId=${encodeURIComponent(conversation.customerId)}`} className={outlineButton}>
                {t("SocAddLead")}
              </Link>
            )
          )}
          {outside && <OutsideLink href={outside} platform={conversation.platform} />}
        </div>
      </div>
    </>
  );
}

function Message({ bubble, name, now, car, answer }: Readonly<{
  bubble: Bubble;
  name: string;
  now: number;
  /** Said over the message where the car changes, in a conversation about more than one. */
  car: string | null;
  answer?: { chosen: boolean; choose: () => void };
}>) {
  const { t } = useLanguage();
  const ours = bubble.from === "us";
  const profile = bubble.event?.platform === "instagram" && bubble.event.kind === "comment" ? bubble.event.senderHandle : null;
  const who = ours ? (bubble.automatic ? t("SocAutoReply") : bubble.by || t("SocYourSide")) : name;
  return (
    <>
      {car && (
        <p className="flex items-center justify-center gap-2 text-sm font-bold text-muted-foreground">
          <Car aria-hidden className="size-4 shrink-0" />
          <bdi>{car}</bdi>
        </p>
      )}
      <div className={cn("flex max-w-[85%] flex-col @min-[640px]:max-w-[70%]", ours ? "items-end self-end" : "items-start self-start")}>
        <p
          dir="auto"
          className={cn(
            "max-w-full whitespace-pre-wrap rounded-[18px] px-4 py-2.5 [overflow-wrap:anywhere]",
            ours ? "rounded-ee-md bg-foreground text-(--show-page)" : "rounded-es-md bg-(--show-panel)",
          )}
        >
          {bubble.text || <i>{t("SocNoText")}</i>}
        </p>
        <p className="mt-1 px-1 text-sm text-muted-foreground">
          <bdi className={cn(!ours && "sr-only")}>{who}</bdi>
          {ours && " · "}
          <When at={bubble.at} now={now} />
        </p>
        <div className="flex flex-wrap items-center gap-x-3 text-[0.9375rem] empty:hidden">
          {answer && (
            <button
              type="button"
              aria-pressed={answer.chosen}
              onClick={answer.choose}
              className="min-h-11 rounded-lg px-1 font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) aria-pressed:text-(--show-accent-text) aria-pressed:no-underline"
            >
              {t("SocAnswerThis")}
            </button>
          )}
          {profile && (
            <a
              href={instagramProfile(profile)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={interpolate(t("SocProfile"), { handle: profile })}
              className="inline-flex min-h-11 min-w-0 items-center rounded-lg px-1 text-muted-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              <bdi dir="ltr" className="min-w-0 [overflow-wrap:anywhere]">@{profile}</bdi>
            </a>
          )}
        </div>
      </div>
    </>
  );
}

/** In place of the box when every comment has its reply. */
function NothingToAnswer({ conversation, outside }: Readonly<{ conversation: Conversation; outside: string | null }>) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  return (
    <div className="mb-3 mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t pt-4">
      <p className="min-w-0 flex-[1_1_15rem] text-muted-foreground">
        {t("SocCommentsAnswered")}
        {outside && ` ${interpolate(t("SocAnotherReply"), { platform: platformName(conversation.platform) })}`}
      </p>
      {outside && <OutsideLink href={outside} platform={conversation.platform} />}
    </div>
  );
}

function Thread({ events, facebook, ...props }: ThreadProps & {
  events: readonly SocialEvent[];
  /** What Facebook itself keeps of a private conversation. */
  facebook: readonly Bubble[] | null;
}) {
  const { t } = useLanguage();
  const { orgId, conversation, can, accounts, replies } = props;
  const now = useNow();
  const thread = useNewestInView(true);
  const [chosen, setChosen] = useState<string | null>(null);
  // It is kept here, so that the window goes away together with the conversation it changes.
  const [choosingCar, setChoosingCar] = useState(false);
  const isComment = conversation.kind === "comment";
  const name = events.at(-1)?.senderDisplayName || t("UnknownCustomer");
  const outside = outsideUrl(conversation, events.findLast(({ senderHandle }) => senderHandle)?.senderHandle);
  const bubbles = facebook?.length ? facebook : bubblesOf(events, conversation.kind);
  const inUse = ({ _id }: SocialEvent) => {
    const { text, failure } = replies.of(replyKey(conversation, _id));
    return text.trim() !== "" || mayHaveArrived(failure);
  };
  const candidates = isComment ? answerable(events, inUse) : [];
  const comment = commentToAnswer(candidates, chosen, inUse);
  const answer = answerOf(comment ?? undefined);
  const lastWritten = bubbles.findLast(({ from }) => from === "customer")?.at ?? 0;
  // A send that got no answer went out after all once its text is among the replies here.
  const ours: [string, readonly OurReply[]][] = isComment
    ? events.map((event) => [replyKey(conversation, event._id), [answerOf(event)].flatMap((reply) => reply ?? [])])
    : [[replyKey(conversation, null), bubbles.filter(({ from, automatic }) => from === "us" && !automatic)]];
  const arrivedKey = ours.find(([key, shown]) => isShown(replies.of(key).failure, shown))?.[0];
  const { itArrived } = replies;
  useEffect(() => {
    if (arrivedKey) itArrived(arrivedKey);
  }, [arrivedKey, itArrived]);
  const severalCars = carsOf(events).length > 1;
  return (
    <section ref={thread} aria-label={name} className="flex min-w-0 flex-col [overflow-anchor:none] @min-[860px]:min-h-[60vh]">
      <ThreadHead
        orgId={orgId}
        conversation={conversation}
        events={events}
        name={name}
        outside={outside}
        can={can}
        onChooseCar={() => setChoosingCar(true)}
      />
      {choosingCar && can.chooseCar && (
        <CarDialog orgId={orgId} conversation={conversation} name={name} events={events} onClose={() => setChoosingCar(false)} />
      )}
      {facebook && can.reply && (
        <FacebookHistory orgId={orgId} customerId={conversation.customerId} empty={facebook.length === 0} />
      )}
      <div role="log" aria-label={t("SocMessages")} className="flex flex-1 flex-col justify-end gap-3.5 pt-5">
        {bubbles.map((bubble, index) => {
          const before = bubbles.slice(0, index).findLast(({ car }) => car)?.car;
          return (
            <Message
              key={bubble.id}
              bubble={bubble}
              name={name}
              now={now}
              car={severalCars && bubble.car && bubble.car !== before ? bubble.car : null}
              // With one comment to answer the box can only be about that one.
              answer={
                can.reply && candidates.length > 1 && candidates.some(({ _id }) => _id === bubble.event?._id)
                  ? { chosen: bubble.event?._id === comment?._id, choose: () => setChosen(bubble.event?._id ?? null) }
                  : undefined
              }
            />
          );
        })}
      </div>
      {isComment && !comment && can.reply ? (
        <NothingToAnswer conversation={conversation} outside={outside} />
      ) : (
        <ReplyBox
          // A box of its own for each comment: a second Enter cannot post what waits for another one.
          key={replyKey(conversation, comment?._id ?? null)}
          orgId={orgId}
          target={{
            conversation,
            eventId: comment?._id ?? null,
            name: comment?.senderDisplayName || name,
            answering: lastWritten,
            lastAt: bubbles.reduce((last, { at }) => Math.max(last, at), 0),
          }}
          comment={comment && { text: comment.text ?? "", answer }}
          outside={outside}
          canReply={can.reply}
          canSettings={can.settings}
          accounts={accounts}
          replies={replies}
          onWriting={() => setChosen(comment?._id ?? null)}
        />
      )}
    </section>
  );
}

function FacebookThread(props: ThreadProps & { events: readonly SocialEvent[] }) {
  const { orgId, conversation } = props;
  const messages = useQuery(api.facebookEngagement.listFbMessages, { orgId, customerId: conversation.customerId });
  if (messages === undefined) return <ThreadBones />;
  return <Thread {...props} facebook={facebookBubbles(messages ?? [])} />;
}

/** One conversation: what was said, and the box to answer it. */
export function ThreadPane(props: ThreadProps) {
  const { t } = useLanguage();
  const { orgId, conversation } = props;
  const events = useQuery(api.socialInbox.listEventsForConversation, {
    orgId,
    customerId: conversation.customerId,
    platform: conversation.platform,
    conversationKind: conversation.kind,
    conversationPostId: conversation.postId ?? undefined,
  });
  if (events === undefined) return <ThreadBones />;
  if (!events?.length) return <p role="status" className="text-lg font-bold">{t("SocThreadGone")}</p>;
  return conversation.platform === "facebook" && conversation.kind === "dm" ? (
    <FacebookThread {...props} events={events} />
  ) : (
    <Thread {...props} events={events} facebook={null} />
  );
}
