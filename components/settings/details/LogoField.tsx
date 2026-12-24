"use client";
import { useState, type ChangeEvent } from "react";
import { useMutation } from "convex/react";
import { Upload } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { uploadedStorageId } from "@/lib/uploadedStorageId";
import { cn } from "@/lib/utils";

/** The logo saves by itself as soon as it is uploaded, apart from the rest of the form. */
export function LogoField({ orgId, hasLogo }: Readonly<{ orgId: Id<"organizations">; hasLogo: boolean }>) {
  const { t } = useLanguage();
  const slot = useMutation(api.orgSettings.generateLogoUploadUrl);
  const upsert = useMutation(api.orgSettings.upsert);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || isBusy) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      const url = await slot({ orgId });
      const answer = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      const logoStorageId = await uploadedStorageId(answer);
      await upsert({ orgId, logoStorageId });
      toast.success(t("SetDetLogoSaved"));
    } catch (error) {
      console.error("The logo was not saved", error);
      setHasFailed(true);
    } finally {
      setIsBusy(false);
      // So that the same file can be picked again.
      input.value = "";
    }
  }
  return (
    <div className="min-w-0 sm:col-span-full">
      <p id="logo-label" className="mb-1.5 font-bold">
        {t("SetDetLogo")}
      </p>
      <label
        className={cn(
          "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-(--show-pill) bg-(--show-page) px-5 py-1.5 font-bold transition-colors hover:border-(--show-pill-hover) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--show-accent-text)",
          isBusy && "cursor-default opacity-70",
        )}
      >
        <Upload aria-hidden className="size-[18px]" />
        <span id="logo-button">{t(isBusy ? "SetDetLogoBusy" : "SetDetLogoPick")}</span>
        <input
          id="logo-upload"
          type="file"
          accept="image/*"
          disabled={isBusy}
          aria-labelledby="logo-label logo-button"
          aria-describedby="logo-hint"
          onChange={upload}
          className="sr-only"
        />
      </label>
      <p id="logo-hint" className="mt-1 text-[0.9375rem] text-muted-foreground">
        {hasLogo && `${t("SetDetLogoHave")} `}
        {t("SetDetLogoAlone")}
      </p>
      {hasFailed && (
        <p role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">
          {t("SetDetLogoFailed")}
        </p>
      )}
    </div>
  );
}
