"use client";

import Link from "next/link";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useTranslate } from "./shared";

type Context = FunctionReturnType<typeof api.supplierStatement.outstanding>["payable"]["rows"][number]["context"];
const timestampFormatters = {
  ar: new Intl.DateTimeFormat("ar-JO-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Amman" }),
  en: new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Amman" }),
};

function SourceLabel({ source }: Readonly<{ source: Context["source"] }>) {
  const translate = useTranslate();
  const href = source?.href;
  return <div className="break-words">
    {source && <span>{translate(`SuppliersRowSource${source.kind}`)}: </span>}
    {source && href ? <Link href={href} prefetch={false} className="-my-2 inline-block max-w-full py-2.5 font-bold text-foreground underline underline-offset-4"><bdi>{source.label}</bdi></Link> : <bdi>{source?.label || translate("SuppliersRowSourceUnavailable")}</bdi>}
  </div>;
}

/** Only what the account is for: its car, or the deal, expense or opening record behind it. Nothing when the server named none. */
export function SupplierRowSources({ context }: Readonly<{ context: Context | undefined }>) {
  if (!context?.source && !context?.vehicleSource) return null;
  return (
    <div className="min-w-0 text-[0.9375rem] font-medium text-muted-foreground">
      {context.source && <SourceLabel source={context.source} />}
      {context.vehicleSource && <SourceLabel source={context.vehicleSource} />}
    </div>
  );
}

/** Server chooses the source and href; reactive queries revalidate membership changes. */
export function SupplierRowDetails({ context }: Readonly<{ context: Context | undefined }>) {
  const translate = useTranslate();
  const { locale } = useLanguage();
  const date = context?.occurredAt;
  const instant = date === null || date === undefined ? null : new Date(date);
  const formatter = timestampFormatters[locale === "ar" ? "ar" : "en"];
  const timestamp = instant ? formatter.format(instant) : null;
  return (
    <div className="mt-1 min-w-0 space-y-1 text-[0.9375rem] font-medium text-muted-foreground">
      <SourceLabel source={context?.source ?? null} />
      {context?.vehicleSource && <SourceLabel source={context.vehicleSource} />}
      {context && <div className="flex flex-wrap gap-x-4 gap-y-1">
        <p>{translate(context.role === "AP" ? "SuppliersRowAP" : "SuppliersRowAR")}</p>
        <p className="min-w-0 break-words">{translate(context.role === "AP" ? "SuppliersRowPayee" : "SuppliersRowPayer")}: <bdi>{context.counterparty || translate("SuppliersRowUnknownParty")}</bdi></p>
        <p>{translate("SuppliersRowCreated")}: {timestamp && instant ? <time dateTime={instant.toISOString()}><bdi>{timestamp}</bdi></time> : translate("SuppliersRowUnknownTime")}</p>
      </div>}
    </div>
  );
}
