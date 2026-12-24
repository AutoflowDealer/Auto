"use client";
import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import { DEFAULT_MOBILE_RECEIVED_AUTO_REPLY } from "@/convex/utils/socialMobileReply";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { ClashNote, SaveRow, TextArea } from "./ReplyFields";
import { MOST_READY, READY_FIELDS, type ReadyGroup } from "./useReplies";

/** The ready replies of one account, and what goes out when a message has a phone number in it. */
export function ReadyRow({ ready }: Readonly<{ ready: ReadyGroup }>) {
  const { t } = useLanguage();
  const platform = usePlatformName()(ready.platform);
  const id = useId();
  const { draft, stored, texts } = ready;
  const [emptied, setEmptied] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const isOn = stored.dms || stored.comments;

  function save() {
    const wanted = ready.wanted();
    const stops = isOn && wanted.length === 0;
    setEmptied(stops);
    if (!stops) void ready.save(wanted);
  }
  function remove(at: number) {
    ready.write(texts.filter((_, index) => index !== at));
    // The button that was pressed is gone.
    add.current?.focus();
  }

  return (
    <>
      <ol className="space-y-4">
        {texts.map((text, index) => (
          // Its place is all that tells one text from another.
          <li key={index} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <TextArea
                label={interpolate(t("SetSocReadyText"), { n: index + 1 })}
                dir="auto"
                value={text}
                locked={draft.locked}
                onChange={(next) => ready.write(texts.map((one, at) => (at === index ? next : one)))}
              />
            </div>
            {texts.length > 1 && (
              <button
                type="button"
                aria-label={interpolate(t("SetSocReadyRemove"), { n: index + 1 })}
                onClick={() => remove(index)}
                className="mt-7 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
              >
                <X aria-hidden className="size-5" />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          ref={add}
          type="button"
          aria-disabled={texts.length >= MOST_READY || undefined}
          onClick={() => texts.length < MOST_READY && ready.write([...texts, ""])}
          className={cn(outlineButton, "aria-disabled:opacity-60")}
        >
          {t("SetSocReadyAdd")}
        </button>
        {texts.length >= MOST_READY && <p className="text-muted-foreground">{t("SetSocReadyMax")}</p>}
      </div>
      <ClashNote draft={draft} field="messages" says={stored.messages.join("\n")} />
      <div className="border-t pt-4">
        <TextArea
          label={t("SetSocReadyNumber")}
          dir="auto"
          value={draft.value("afterNumber")}
          locked={draft.locked}
          onChange={(next) => draft.set("afterNumber", next)}
          describedBy={`${id}-number`}
        />
        <div id={`${id}-number`} className="mt-2 text-[0.9375rem] text-muted-foreground">
          <p>{t("SetSocReadyNumberNote")}</p>
          <p dir="auto" className="mt-1 whitespace-pre-wrap [unicode-bidi:plaintext]">
            {DEFAULT_MOBILE_RECEIVED_AUTO_REPLY}
          </p>
        </div>
        <ClashNote draft={draft} field="afterNumber" says={draft.stored.afterNumber} />
      </div>
      <SaveRow
        name={interpolate(t("SetSocRowReady"), { platform })}
        draft={draft}
        fields={READY_FIELDS}
        problem={emptied && ready.wanted().length === 0 && interpolate(t("SetSocReadyKeepOne"), { platform })}
        onSave={save}
      />
    </>
  );
}
