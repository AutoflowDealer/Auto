import type { Infer } from "convex/values";
import type { adDetail, signalEvidence } from "@/convex/schema/ads.schema";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { adDetails } from "@/lib/i18n/domains/adDetails";

type Detail = Infer<typeof adDetail>;
type Advice = Infer<typeof signalEvidence>;
type Words = typeof adDetails.en;
type Money = (minor: number) => string;

function label(words: Words, key: string) {
  return Object.hasOwn(words, key) ? words[key as keyof Words] : key.replaceAll("_", " ");
}

function Facts({ rows, words }: Readonly<{ rows: [string, string][]; words: Words }>) {
  if (!rows.length) return <p className="text-muted-foreground">{words.unavailable}</p>;
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 @min-[480px]:grid-cols-2 @min-[860px]:grid-cols-3">
      {rows.map(([key, value]) => (
        <div key={key} className="min-w-0 [overflow-wrap:anywhere]">
          <dt className="text-xs text-muted-foreground"><bdi>{label(words, key)}</bdi></dt>
          <dd className="font-semibold tabular-nums"><bdi>{value}</bdi></dd>
        </div>
      ))}
    </dl>
  );
}

function Trial({ item, phone, words, ar }: Readonly<{ item: Advice; phone: boolean; words: Words; ar: boolean }>) {
  if (!item.experiment || !item.copy) return null;
  const model = item.experiment === "model";
  const example = model ? "arabian-automobiles-company-bm-success-story" : "kia-italy-bm-success-story";
  const messaging = model ? words.testModel : item.experiment === "appointment" ? words.testAppointment : words.testQuote;
  const method = phone ? words.testPhone : messaging;
  const source = phone ? "https://www.invoca.com/customers/christian-brothers-automotive" :
    "https://business.facebook.com/business/success/" + example;
  return (
    <section className="space-y-2 border-t py-3">
      <h4 className="font-bold">{words.experiment}</h4>
      <p>{ar ? item.copy.ar : item.copy.en}</p>
      <p>{method}</p>
      <p className="font-medium">{words.caution}</p>
      <p className="text-muted-foreground">{phone ? words.invoca : model ? words.nissan : words.kia}{" "}
        <a className="underline underline-offset-4" target="_blank" rel="noopener noreferrer"
          href={source}>{phone ? words.phoneSource : words.example}</a>
      </p>
    </section>
  );
}

function displaySetting(key: string, value: string, words: Words, money: Money) {
  if ((key.endsWith("_budget") || key === "set_bid_amount") && /^\d{1,15}$/.test(value)) return money(Number(value));
  if (key === "genders") return value.split(", ").map(v => v === "1" ? words.male : v === "2" ? words.female : v).join(", ");
  if (key === "advantage_audience") return value === "1" ? words.on : value === "0" ? words.off : value;
  if (key.endsWith("name") || key.endsWith("_id")) return value;
  return value.split(", ").map(v => label(words, v)).join(", ");
}

const costs = new Set(["cpc", "cpm", "cpp", "social_spend", "cost_per_inline_link_click", "cost_per_unique_click"]);
const rates = new Set(["ctr", "unique_ctr", "inline_link_click_ctr"]);

const callKeys = ["click_to_call_native_call_placed", "click_to_call_native_20s_call_connect",
  "click_to_call_native_60s_call_connect"];

function AdResults({ ad, currency, words, locale, money }: Readonly<{
  ad: Detail; currency: string; words: Words; locale: string; money: Money;
}>) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const price = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 5 });
  const format = (key: string, n: number) => costs.has(key) ? price.format(n) : number.format(n) + (rates.has(key) ? "%" : "");
  const events = Object.entries(ad.events ?? {});
  const calls = callKeys.filter(k => ad.events?.[k] != null);
  const actions = events.filter(([key]) => !callKeys.includes(key) && Object.hasOwn(words, key));
  const codes = events.filter(([key]) => !Object.hasOwn(words, key));
  const platforms = Array.isArray(ad.platforms) ? ad.platforms : [];
  return (
    <section className="space-y-3 border-t py-4 [overflow-wrap:anywhere]">
      <h4 className="flex flex-wrap justify-between gap-2 font-bold">
        <bdi>{ad.settings?.name || words.ad + " " + ad.adId}</bdi><bdi>{money(ad.spendMinor)}</bdi>
      </h4>
      <div className="text-xs text-muted-foreground">{words.campaign} <bdi>{ad.metaCampaignId}</bdi> · {words.ad} <bdi>{ad.adId}</bdi></div>
      {calls.length > 0 && <>
        <h5 className="font-bold">{words.phone}</h5>
        <Facts words={words} rows={calls.map(k => [k, number.format(ad.events[k])])} />
        <p className="text-xs text-muted-foreground">{words.phoneNote}</p>
      </>}
      <h5 className="font-bold">{words.results}</h5>
      <Facts words={words} rows={Object.entries(ad.metrics ?? {}).map(([key, n]) => [key, format(key, n)])} />
      {platforms.length > 0 && <h5 className="font-bold">{words.platform}</h5>}
      {platforms.map(p => (
        <div key={p.name} className="flex flex-wrap gap-x-5 gap-y-1">
          <strong>{label(words, p.name)}</strong><bdi>{money(p.spendMinor)}</bdi>
          {(["impressions", "clicks", "starts"] as const).map(k => p[k] == null ? null :
            <span key={k}>{words[k]} <bdi>{number.format(p[k])}</bdi></span>)}
        </div>
      ))}
      <h5 className="font-bold">{words.setup}</h5>
      <p className="text-xs text-muted-foreground">{words.change}</p>
      <Facts words={words} rows={Object.entries(ad.settings ?? {}).filter(([k]) => k !== "name")
        .map(([k, value]) => [k, displaySetting(k, value, words, money)])} />
      {actions.length > 0 && <>
        <h5 className="font-bold">{words.events}</h5>
        <p className="text-xs text-muted-foreground">{words.note}</p>
        <Facts words={words} rows={actions.map(([key, n]) => [key, number.format(n)])} />
      </>}
      {codes.length > 0 && <details>
        <summary className="cursor-pointer py-2 font-medium">{words.more}</summary>
        <p className="pb-2 text-xs text-muted-foreground">{words.alias}</p>
        <Facts words={words} rows={codes.map(([key, n]) => [key, number.format(n)])} />
      </details>}
    </section>
  );
}

export function MetaDetails({ ads, suggestion, currency, money, fetchedAt }: Readonly<{
  ads?: Detail[]; suggestion?: { item: Advice; phone: boolean }; currency: string; money: Money; fetchedAt: number;
}>) {
  const { isRtl } = useLanguage();
  const locale = isRtl ? "ar" : "en-US";
  const words = isRtl ? adDetails.ar : adDetails.en;
  return (
    <div className="min-w-0 space-y-2 pb-3 ps-6 text-sm">
      {suggestion && <Trial item={suggestion.item} phone={suggestion.phone} words={words} ar={isRtl} />}
      {Array.isArray(ads) && ads.length ? <>
        {Number.isFinite(fetchedAt) && <p className="text-xs text-muted-foreground">{words.timeline} <bdi>{new Date(fetchedAt).toLocaleString(locale)}</bdi></p>}
        {ads.map(ad => <AdResults key={ad.adId} ad={ad} currency={currency} words={words} locale={locale} money={money} />)}
      </> : <p className="text-muted-foreground">{words.missing}</p>}
    </div>
  );
}
