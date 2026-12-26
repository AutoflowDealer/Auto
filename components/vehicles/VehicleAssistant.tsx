"use client";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useConvex, useQuery } from "convex/react";
import Image from "next/image";
import type { UseFormReturn } from "react-hook-form";
import { Camera, FileText } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import {
  equipment,
  type FieldChoice,
  type CarGuess,
  type CarVersion,
} from "@/lib/carIntake/fields";
import type { VehicleFormValues } from "./vehicle.schema";

export type Selection = FieldChoice & {
  fromCatalog?: boolean;
  name: string;
  existing: boolean;
  fieldId?: Id<"orgCustomFields">;
};
type Props = {
  form: UseFormReturn<VehicleFormValues>;
  orgId: Id<"organizations">;
  selected: Selection[];
  change: Dispatch<SetStateAction<Selection[]>>;
};
const labels = {
  make: ["Make", "الشركة"],
  model: ["Model", "الموديل"],
  year: ["Year", "سنة الصنع"],
  trim: ["Trim", "الفئة"],
  color: ["Color", "اللون"],
  fuelType: ["Fuel", "الوقود"],
  transmission: ["Transmission", "ناقل الحركة"],
  vin: ["VIN", "رقم الشاصي"],
} as const;
type Known = keyof typeof labels;
type Target = {
  code: number;
  name: string;
  blocked: boolean;
  existing: boolean;
  fieldId?: Id<"orgCustomFields">;
};
const images = "image/jpeg,image/png,image/webp";

export function VehicleAssistant(props: Props) {
  const { isRtl: ar } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <section
      className="col-span-full space-y-3 rounded-lg border p-3 text-sm"
      data-sentry-block=""
    >
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-2 font-medium text-primary"
        onClick={() => setOpen(!open)}
      >
        <FileText className="size-4" />
        {ar
          ? "قراءة رخصة أو صورة السيارة والبحث في الكتالوج"
          : "Read a licence or car photo and search the catalog"}
      </button>
      {open && <AssistantControls {...props} />}
    </section>
  );
}

function AssistantControls({ form, orgId, selected, change }: Props) {
  const { isRtl: ar } = useLanguage();
  const client = useConvex();
  const copy = (en: string, arabic: string) => (ar ? arabic : en);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<string>();
  const photoAvailable =
    useQuery(api.vehicleAssist.photoAvailable, { orgId }) === true;
  const [guess, setGuess] = useState<CarGuess>();
  const [source, setSource] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [cars, setCars] = useState<CarVersion[]>([]);
  const [variant, setVariant] = useState("");
  const [lookupId, setLookupId] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [make, model, year, trim] = form.watch([
    "make",
    "model",
    "year",
    "trim",
  ]);
  const identity = JSON.stringify([make, model, year]);
  const current = cars[Number(variant)];
  const car =
    variant && identity === lookupId && current?.trim === trim
      ? current
      : undefined;
  const failed = copy(
    "Could not read this. Enter the details manually.",
    "تعذّرت القراءة. تقدر تدخل البيانات يدويًا.",
  );
  async function read(kind: "license" | "photo" | "catalog", file?: File) {
    if (busy) return;
    controller.current?.abort();
    const job = new AbortController();
    controller.current = job;
    setBusy(true);
    setMessage("");
    setPhoto(undefined);
    try {
      if (kind === "photo" && file) {
        const local = await import("@/lib/carIntake/localReader");
        const crop = await local.carPhoto(file);
        if (!job.signal.aborted) setPhoto(crop);
        return;
      }
      if (kind === "catalog") {
        const matches = await client.query(api.vehicleAssist.catalog, {
          orgId,
          make,
          model,
          year: Number(year),
          confirmed: true,
        });
        if (job.signal.aborted) return;
        const list = await client.query(api.vehicleAssist.targets, { orgId });
        if (
          job.signal.aborted ||
          JSON.stringify(form.getValues(["make", "model", "year"])) !== identity
        )
          return;
        setTargets(list ?? []);
        setVariant("");
        change((previous) => previous.filter((s) => !s.fromCatalog));
        setLookupId(identity);
        setCars(matches);
        if (!matches?.length)
          setMessage(
            copy(
              "No exact match. Continue manually.",
              "ما في تطابق دقيق. كمّل يدويًا.",
            ),
          );
      } else if (file || (photo && photoAvailable && kind === "photo")) {
        const local = await import("@/lib/carIntake/localReader");
        const jpeg = kind === "photo" ? photo : undefined;
        if (job.signal.aborted) return;
        const result =
          kind === "license" && file
            ? await local.readLicense(file, job.signal)
            : jpeg
              ? await client.action(api.vehicleAssist.identify, {
                  orgId,
                  jpeg,
                  carPhotoConfirmed: true,
                })
              : null;
        if (job.signal.aborted) return;
        if (
          !result ||
          (Object.keys(result).length === 1 && !result.fields?.length)
        ) {
          setMessage(failed);
          return;
        }
        const list = await client.query(api.vehicleAssist.targets, { orgId });
        if (job.signal.aborted) return;
        if (
          selected.length &&
          !window.confirm(
            copy(
              "Replace the selected vehicle fields with a new reading?",
              "استبدال حقول السيارة اللي اخترتها بقراءة جديدة؟",
            ),
          )
        )
          return;
        setTargets(list ?? []);
        setCars([]);
        setVariant("");
        change([]);
        setSource(
          kind === "license"
            ? copy("Licence · verify each value", "الرخصة · راجع كل قيمة")
            : copy("Photo · verify each guess", "الصورة · راجع كل اقتراح"),
        );
        setGuess(result);
      }
    } catch {
      if (!job.signal.aborted) setMessage(failed);
    } finally {
      if (!job.signal.aborted) setBusy(false);
    }
  }

  function suggestions(data?: CarGuess) {
    if (!data) return null;
    return (
      <div className="flex flex-wrap gap-2">
        {(Object.keys(labels) as Known[]).map((k) => {
          const value = data[k];
          if (!value) return null;
          const applied = String(form.watch(k)) === String(value);
          return (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || applied}
              key={k}
              onClick={() =>
                form.setValue(k, value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              {labels[k][ar ? 1 : 0]} · <bdi>{value}</bdi>
              {applied ? " ✓" : ""}
            </Button>
          );
        })}
      </div>
    );
  }
  function choices(title: string, items?: FieldChoice[]) {
    if (!items?.length) return null;
    return (
      <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 font-medium">{title}</legend>
        {items.map((item) => {
          const dest = targets.find((t) => t.code === item.code);
          const fromCatalog = items !== guess?.fields;
          const chosen = selected.find(
            (s) => s.code === item.code && s.fromCatalog === fromCatalog,
          );
          const checked = !!chosen;
          const targetName = dest?.existing
            ? dest.name
            : copy("Propose a custom field", "اقترح حقلًا مخصّصًا");
          return (
            <div key={item.code}>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={checked}
                  disabled={!dest || dest.blocked}
                  onChange={() => {
                    if (!dest || dest.blocked) return;
                    const keep = selected.filter((s) => s.code !== item.code);
                    change(
                      checked
                        ? keep
                        : [
                            ...keep,
                            {
                              ...item,
                              fromCatalog,
                              name: dest.name,
                              existing: dest.existing,
                              fieldId: dest.fieldId,
                            },
                          ],
                    );
                  }}
                />
                <span>
                  {equipment[item.code]?.[ar ? 1 : 0]}{" "}
                  {item.value !== "Yes" && <bdi>{item.value}</bdi>}
                  <span className="block text-xs text-muted-foreground">
                    {dest?.blocked
                      ? copy("Review in settings", "راجع إعدادات الحقل")
                      : targetName}
                  </span>
                </span>
              </label>
              {chosen && item.code >= 43 && (
                <input
                  type="text"
                  dir="ltr"
                  aria-label={equipment[item.code]?.[ar ? 1 : 0]}
                  value={chosen.value}
                  className="mt-1 w-full rounded-md border bg-background p-2"
                  onChange={(e) =>
                    change(
                      selected.map((s) =>
                        s === chosen ? { ...s, value: e.target.value } : s,
                      ),
                    )
                  }
                />
              )}
            </div>
          );
        })}
      </fieldset>
    );
  }
  const yes = (codes: number[]) =>
    codes.map((code) => ({ code, value: "Yes" }));
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {(["license", "photo"] as const)
          .filter((kind) => kind === "license" || photoAvailable)
          .map((kind) => (
            <label
              key={kind}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 focus-within:ring-2"
            >
              {kind === "license" ? (
                <FileText className="size-4" />
              ) : (
                <Camera className="size-4" />
              )}
              {kind === "license"
                ? copy("Read e-licence locally", "قراءة الرخصة محليًا")
                : copy("Car photo with AI", "صورة السيارة بالذكاء الاصطناعي")}
              <input
                className="sr-only"
                type="file"
                disabled={busy}
                accept={
                  kind === "license" ? images + ",application/pdf" : images
                }
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  void read(kind, f);
                }}
              />
            </label>
          ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {copy(
          "Jordanian e-licence · image or PDF up to 10 MB. Processed on this device. Select details to use, then review them in the form.",
          "رخصة أردنية إلكترونية · صورة أو PDF حتى ١٠ م.ب. تُقرأ على جهازك. اختر البيانات وراجعها في النموذج.",
        )}
      </p>
      {photo && photoAvailable && (
        <div className="space-y-2">
          <Image
            unoptimized
            width={380}
            height={240}
            className="max-h-60 w-auto rounded-md object-contain"
            src={"data:image/jpeg;base64," + photo}
            alt={copy("Photo to share", "الصورة التي ستُرسل")}
          />
          <p>
            {copy(
              "Confirm this is only a car photo. Sending it to the AI provider shares the picture.",
              "تأكّد إنها صورة السيارة فقط. رح تنرسل الصورة لمزوّد الذكاء الاصطناعي.",
            )}
          </p>
          <Button type="button" size="sm" onClick={() => void read("photo")}>
            {copy("Send car photo", "إرسال صورة السيارة")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setPhoto(undefined)}
          >
            {copy("Cancel", "إلغاء")}
          </Button>
        </div>
      )}
      <div role="status">
        {busy ? copy("Checking…", "جارٍ الفحص…") : message}
      </div>
      {guess && (
        <>
          <p className="font-medium">{source}</p>
          {suggestions(guess)}
          {choices(copy("Confirm details", "تأكيد التفاصيل"), guess.fields)}
        </>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-auto whitespace-normal"
        disabled={busy || !make?.trim() || !model?.trim() || !year}
        onClick={() => void read("catalog")}
      >
        {copy("Confirm and search catalog", "تأكيد وبحث في الكتالوج")} ·{" "}
        <bdi>
          {make} {model} {year}
        </bdi>
      </Button>
      {cars?.length > 0 && identity === lookupId && (
        <>
          <label className="block">
            {copy(
              "Choose the matching market and trim",
              "اختر السوق والفئة المطابقين",
            )}
            <select
              disabled={busy}
              className="mt-1 w-full min-w-0 rounded-md border bg-background p-2"
              value={car ? variant : ""}
              onChange={(e) => {
                const i = e.target.value;
                change((previous) => previous.filter((s) => !s.fromCatalog));
                setVariant(i);
                if (i && cars[Number(i)])
                  form.setValue("trim", cars[Number(i)].trim, {
                    shouldDirty: true,
                  });
              }}
            >
              <option value="">{copy("Choose a trim", "اختر فئة")}</option>
              {cars.map((v, i) => (
                <option key={i} value={i}>
                  {v.market} · {v.trim}{" "}
                  {v.facts?.find((f) => f.code === 45)?.value ?? ""}
                </option>
              ))}
            </select>
          </label>
          <small className="block text-muted-foreground">
            {copy("Adapted data", "بيانات مقتبسة ومعدّلة")} ·{" "}
            <a
              className="underline"
              href="https://github.com/swoiow/autohome/tree/vaults/vaults"
              target="_blank"
              rel="noreferrer"
            >
              PyLab.me
            </a>{" "}
            (
            <a
              className="underline"
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
            ) · Jonathan Nadeau (MIT)
          </small>
        </>
      )}
      {car && (
        <>
          {suggestions({
            fields: [],
            fuelType: car.fuelType,
            transmission: car.transmission,
          })}
          {choices(copy("Specifications", "المواصفات"), car.facts)}
          {choices(copy("Standard", "أساسي"), yes(car.standard ?? []))}
          {choices(
            copy("Optional · verify on the car", "اختياري · تأكّد من وجوده"),
            yes(car.optional ?? []),
          )}
          {choices(
            copy(
              "Unclassified · verify on the car",
              "غير مصنّف · تأكّد من وجوده",
            ),
            yes(car.listed ?? []),
          )}
        </>
      )}
    </>
  );
}
