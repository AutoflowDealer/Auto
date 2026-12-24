"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { TranslationKey } from "@/lib/i18n/dictionaries";

/** One of a dealership's AI switches on the admin organization page. `stored` is undefined while it loads. */
export function OrgAiSwitch({ stored, save, link, text }: Readonly<{
  stored: boolean | undefined;
  save: (enabled: boolean) => Promise<unknown>;
  link: string;
  text: Record<"label" | "hint" | "link" | "turnedOn" | "turnedOff", TranslationKey>;
}>) {
  const { t } = useLanguage();
  const id = useId();
  // See AiMasterSwitchCard: the value being saved is shown until the save
  // settles, then the server's value (new on success, old on failure).
  const [pending, setPending] = useState<boolean | null>(null);

  async function handleToggle(next: boolean) {
    setPending(next);
    try {
      await save(next);
      toast.success(t(next ? text.turnedOn : text.turnedOff));
    } catch (error: unknown) {
      toast.error(error);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <Label htmlFor={id} className="font-medium text-foreground">
          {t(text.label)}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t(text.hint)}{" "}
          <Link href={link} className="text-primary underline-offset-2 hover:underline">
            {t(text.link)}
          </Link>
        </p>
      </div>
      <Switch
        id={id}
        checked={pending ?? stored ?? false}
        onCheckedChange={(next) => void handleToggle(next)}
        disabled={stored === undefined || pending !== null}
        aria-busy={stored === undefined}
      />
    </div>
  );
}
