"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Car, ChevronLeft, ChevronRight } from "lucide-react";
type TurnstileClient = Window & {
  turnstile?: {
    render: (container: HTMLElement, config: { sitekey: string; action: string; theme: "auto" }) => string;
    remove: (widgetId: string) => void;
  };
};

function BloomVerification({ siteKey }: { siteKey?: string }) {
  const placeholder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = placeholder.current;
    if (!element || !siteKey) return;
    const client = window as TurnstileClient;
    const render = () => {
      if (element.dataset.turnstileWidget || !client.turnstile) return;
      element.dataset.turnstileWidget = client.turnstile.render(element, {
        sitekey: siteKey, action: "turnstile-spin-v1", theme: "auto",
      });
    };
    window.addEventListener("dealer-turnstile-ready", render);
    render();
    return () => {
      window.removeEventListener("dealer-turnstile-ready", render);
      const widget = element.dataset.turnstileWidget;
      if (widget) client.turnstile?.remove(widget);
      delete element.dataset.turnstileWidget;
    };
  }, [siteKey]);
  return <div ref={placeholder} />;
}
import { estimateMonthlyInstallment } from "./kinetic-shared";
import type { PublicVehicle, ThemeProps } from "./theme-props";

type Copy = (ar: string, en: string) => string;
type LeadType = "contact" | "trade_in" | "test_drive";

export function BloomLeadForm({ props, copy, type, vehicle }: {
  props: ThemeProps; copy: Copy; type: LeadType; vehicle?: PublicVehicle;
}) {
  const { form, setForm } = props;
  const update = (key: keyof typeof form, value: string) => setForm({ ...form, [key]: value });
  const action = type === "trade_in" ? copy("اطلب التقييم", "Request valuation")
    : type === "test_drive" ? copy("اطلب تجربة قيادة", "Request a test drive") : props.t.sendMessage;

  function submit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const details = type === "trade_in" ? [
      [copy("السيارة والموديل", "Make and model"), data.get("tradeVehicle")],
      [copy("سنة الصنع", "Year"), data.get("tradeYear")],
      [copy("العداد (كم)", "Odometer (km)"), data.get("tradeMileage")],
    ] : type === "test_drive" ? [[copy("التاريخ المفضل", "Preferred date"), data.get("driveDay")]] : [];
    const message = [
      ...details.filter(([, value]) => typeof value === "string" && value.trim())
        .map(([label, value]) => label + ": " + String(value).trim()),
      form.message.trim(),
    ].filter(Boolean).join("\n");
    props.onSubmit(event, type, { vehicleId: vehicle?.id, message });
  }

  if (props.formSuccess === type) return <div className="empty" role="status">
    <h3>{props.t.thankYou}</h3><p>{props.t.messageReceived}</p>
    <button type="button" className="btn out" onClick={() => props.setFormSuccess(null)}>{props.t.sendAnother}</button>
  </div>;

  return <form onSubmit={submit}>
    {type === "trade_in" && <>
      <label className="fld"><span>{copy("السيارة والموديل", "Make and model")}</span><input name="tradeVehicle" required maxLength={120} /></label>
      <div className="two">
        <label className="fld"><span>{copy("سنة الصنع", "Year")}</span><input name="tradeYear" type="number" min={1900} max={2100} required /></label>
        <label className="fld"><span>{copy("العداد (كم)", "Odometer (km)")}</span><input name="tradeMileage" type="number" min={0} required /></label>
      </div>
    </>}
    {type === "test_drive" && <label className="fld"><span>{copy("التاريخ المفضل", "Preferred date")}</span><input name="driveDay" type="date" required /></label>}
    <label className="fld"><span>{copy("الاسم", "Name")}</span><input autoComplete="given-name" value={form.firstName}
      onChange={event => update("firstName", event.currentTarget.value)} required maxLength={80} /></label>
    <label className="fld"><span>{copy("رقم الهاتف", "Phone number")}</span><input type="tel" dir="ltr" autoComplete="tel" value={form.phone}
      onChange={event => update("phone", event.currentTarget.value)} required maxLength={32} /></label>
    {type === "contact" && <label className="fld"><span>{copy("الرسالة", "Message")}</span><textarea rows={4} value={form.message}
      onChange={event => update("message", event.currentTarget.value)} maxLength={800} /></label>}
    {props.isPreviewMode ? <p className="fine">{props.t.previewBanner}</p> : <BloomVerification siteKey={props.turnstileSiteKey} />}
    <button type="submit" className="btn pri" disabled={props.isSubmitting || props.isPreviewMode || !props.turnstileSiteKey}>{action}</button>
  </form>;
}

export function BloomFinance({ props, copy }: { props: ThemeProps; copy: Copy }) {
  const company = props.site.financeCompany;
  const maxTerm = company?.maxTermMonths ?? 60;
  const grace = company?.gracePeriodMonths ?? 0;
  const minTerm = Math.min(maxTerm, grace + 1);
  const [price, setPrice] = useState(20_000);
  const [percentage, setPercentage] = useState(20);
  const [term, setTerm] = useState(Math.min(60, maxTerm));
  const adjustedTerm = Math.min(maxTerm, Math.max(minTerm, term));
  const downPayment = Math.round(price * percentage / 100);
  const estimate = estimateMonthlyInstallment({ financeCompany: company, vehiclePrice: price, downPayment, termMonths: adjustedTerm });
  return <div className="panel calc" id="finance">
    <header><h2>{copy("احسب قسطك", "Estimate your payment")}</h2></header>
    <div className="ctl">
      <div><label htmlFor="bloom-fin-price"><span>{copy("سعر السيارة", "Car price")}</span><output>{props.formatPrice(price)}</output></label>
        <input type="range" id="bloom-fin-price" min={1000} max={100000} step={100} value={price} onChange={event => setPrice(event.currentTarget.valueAsNumber)} /></div>
      <div><label htmlFor="bloom-fin-down"><span>{copy("الدفعة الأولى", "Down payment")}</span><output><bdi>{percentage}%</bdi></output></label>
        <input type="range" id="bloom-fin-down" min={0} max={60} step={5} value={percentage} onChange={event => setPercentage(event.currentTarget.valueAsNumber)} /></div>
      <div><label htmlFor="bloom-fin-term"><span>{copy("المدة بالأشهر", "Term in months")}</span><output>{adjustedTerm}</output></label>
        <input type="range" id="bloom-fin-term" min={minTerm} max={maxTerm} value={adjustedTerm} onChange={event => setTerm(event.currentTarget.valueAsNumber)} /></div>
    </div>
    <div className="res" aria-live="polite">
      <span>{copy("القسط الشهري التقديري", "Estimated monthly payment")}</span>
      {estimate ? <strong><bdi>{props.formatPrice(Math.round(estimate.monthlyInstallment))}</bdi></strong>
        : <p>{copy("التقدير غير متاح بهذه المدخلات.", "An estimate is unavailable for these inputs.")}</p>}
      {estimate && <dl>
        <div className="kv"><dt>{copy("الدفعة الأولى", "Down payment")}</dt><dd>{props.formatPrice(downPayment)}</dd></div>
        <div className="kv"><dt>{copy("مبلغ التمويل", "Amount financed")}</dt><dd>{props.formatPrice(Math.round(estimate.financedAmount))}</dd></div>
        <div className="kv"><dt>{copy("مجموع الربح", "Total profit")}</dt><dd>{props.formatPrice(Math.round(estimate.totalProfit))}</dd></div>
      </dl>}
    </div>
    <p className="fine">{copy("تقدير للتوضيح. العرض النهائي وموافقة التمويل من جهة التمويل.", "Illustrative estimate. The financing provider determines the final offer and approval.")}</p>
  </div>;
}

export function BloomDetail({ props, copy, vehicle, contact, listHref, financeHref, driveEnabled, related }: {
  props: ThemeProps; copy: Copy; vehicle: PublicVehicle; contact: ReactNode; listHref: string; financeHref: string;
  driveEnabled: boolean; related: ReactNode[];
}) {
  const [photo, setPhoto] = useState(0);
  const [booking, setBooking] = useState(false);
  const [galleryTab, setGalleryTab] = useState<"images" | "wear">("images");
  const imagesTab = useRef<HTMLButtonElement>(null);
  const wearTab = useRef<HTMLButtonElement>(null);
  const photos = vehicle.imageUrls ?? [];
  const index = Math.min(photo, Math.max(0, photos.length - 1));
  const showPhoto = (offset: number) => photos.length && setPhoto((index + offset + photos.length) % photos.length);
  const title = [vehicle.make, vehicle.model, vehicle.year].join(" ");
  const previous = props.isArabic ? ChevronRight : ChevronLeft;
  const next = props.isArabic ? ChevronLeft : ChevronRight;
  const Previous = previous;
  const Next = next;
  const specs = [
    [copy("اللون", "Colour"), vehicle.exteriorColor],
    [copy("الوقود", "Fuel"), vehicle.fuelType],
    [copy("ناقل الحركة", "Transmission"), vehicle.transmission],
    [copy("سنة الصنع", "Model year"), vehicle.year],
    [copy("العداد", "Mileage"), vehicle.mileage == null ? null : vehicle.mileage.toLocaleString("en-US") + copy(" كم", " km")],
    [copy("عدد المالكين السابقين", "Previous owners"), vehicle.ownerCount],
  ].filter(([, value]) => value != null && value !== "");
  const inspected = vehicle.inspectionStatus === "PARTNER_VERIFIED" || vehicle.inspectionStatus === "SELF_REPORTED";
  const electric = /electric|hybrid|كهرب|(?:هايبرد|هجين)/i.test(vehicle.fuelType ?? "");

  function chooseGalleryTab(nextTab: "images" | "wear", focus = false) {
    setGalleryTab(nextTab);
    if (focus) (nextTab === "images" ? imagesTab : wearTab).current?.focus();
  }

  return <main><div className="wrap crumb"><Link className="link" href={listHref}>{copy("كل السيارات", "All cars")}</Link></div>
    <div className="wrap cp"><div className="main"><div className="media">
      <div className="tabs" role="tablist" aria-label={copy("معرض السيارة", "Vehicle gallery")} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nextTab = event.key === "Home" ? "images" : event.key === "End" ? "wear" : galleryTab === "images" ? "wear" : "images";
        chooseGalleryTab(nextTab, true);
      }}>
        <button ref={imagesTab} type="button" id="bloom-images-tab" role="tab" aria-selected={galleryTab === "images"}
          aria-controls="bloom-images" tabIndex={galleryTab === "images" ? 0 : -1} onClick={() => chooseGalleryTab("images")}>{copy("الصور", "Photos")} <bdi>({photos.length})</bdi></button>
        <button ref={wearTab} type="button" id="bloom-wear-tab" role="tab" aria-selected={galleryTab === "wear"}
          aria-controls="bloom-wear" tabIndex={galleryTab === "wear" ? 0 : -1} onClick={() => chooseGalleryTab("wear")}>{copy("العيوب", "Wear and marks")}</button>
      </div>
      <div className="gal" id="bloom-images" role="tabpanel" aria-labelledby="bloom-images-tab" hidden={galleryTab !== "images"} tabIndex={0}>
        {photos[index] ? <><div className="strip"><figure><img src={photos[index]} alt={title + " " + (index + 1)} /></figure></div>
        {photos.length > 1 && <><div className="gbar"><span><bdi>{index + 1} / {photos.length}</bdi></span><div>
          <button type="button" className="icon" aria-label={copy("الصورة السابقة", "Previous photo")} onClick={() => showPhoto(-1)}><Previous className="i" /></button>
          <button type="button" className="icon" aria-label={copy("الصورة التالية", "Next photo")} onClick={() => showPhoto(1)}><Next className="i" /></button></div></div>
          <div className="thumbs">{photos.map((source, number) => <button key={source + number} type="button"
            aria-current={index === number} aria-label={copy("صورة ", "Photo ") + (number + 1)} onClick={() => setPhoto(number)}>
            <img src={source} alt="" loading="lazy" /></button>)}</div></>}
        </> : <div className="empty"><Car className="i" /><p>{copy("لا توجد صور منشورة", "No published photos")}</p></div>}
      </div>
      <div className="empty" id="bloom-wear" role="tabpanel" aria-labelledby="bloom-wear-tab" hidden={galleryTab !== "wear"} tabIndex={0}>
        <p>{copy("لا توجد صور منشورة للعيوب. اسأل المعرض عن حالة السيارة.", "No wear photos are published. Ask the dealership about the vehicle’s condition.")}</p>
      </div>
    </div>
    {electric && <section className="blk"><div className="batt">
      <h2>{copy("صحة البطارية", "Battery health")}</h2>
      <p>{copy("اسأل المعرض عن تقرير البطارية ومواصفات الشحن لهذه السيارة.", "Ask the dealership for the battery report and charging specifications for this vehicle.")}</p>
    </div></section>}
    <section className="blk"><h2>{copy("المواصفات والأوراق", "Specifications and papers")}</h2><dl className="papers sp">
      {specs.map(([label, value]) => <div className="kv" key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}
    </dl></section>
    {(inspected || vehicle.accidentDisclosed != null || vehicle.dealerGuarantee) && <section className="blk">
      <h2>{copy("الفحص والكفالة", "Inspection and warranty")}</h2><ul className="chk">
        {inspected && <li>{vehicle.inspectionStatus === "PARTNER_VERIFIED" ? copy("فحص موثّق من شريك", "Partner-verified inspection") : copy("الفحص حسب إفادة المعرض", "Dealer-reported inspection")}</li>}
        {vehicle.accidentDisclosed != null && <li>{vehicle.accidentDisclosed ? copy("تم الإفصاح عن حادث", "Accident disclosed") : copy("لا حوادث حسب إفادة المعرض", "No accidents reported by dealer")}</li>}
        {vehicle.dealerGuarantee && <li>{copy("اسأل المعرض عن شروط الكفالة", "Ask the dealer about warranty terms")}</li>}
      </ul></section>}
    </div>
    <aside className="buy"><p className={vehicle.status === "SOLD" ? "state sold" : "state on"}>
      {vehicle.status === "SOLD" ? copy("مباعة", "Sold")
        : vehicle.status === "AVAILABLE" ? copy("متوفرة", "Available") : copy("تواصل لمعرفة التوفر", "Confirm availability")}</p>
      <h1><bdi>{title}</bdi></h1>
      {vehicle.websiteCondition && <p className="meta">{vehicle.websiteCondition === "new" ? copy("جديدة", "New") : copy("مستعملة", "Used")}</p>}
      <p className="price"><bdi>{props.formatPrice(vehicle.price)}</bdi></p>
      {contact}
      {driveEnabled && vehicle.status === "AVAILABLE" && <button className="btn pri full" type="button" aria-expanded={booking} onClick={() => setBooking(!booking)}>
        {copy("احجز تجربة قيادة", "Book a test drive")}</button>}
      {vehicle.price != null && props.site.sections?.["finance.calculator"] === true && <Link className="btn out full" href={financeHref}>{copy("احسب التمويل", "Work out finance")}</Link>}
      {booking && driveEnabled && vehicle.status === "AVAILABLE" && <BloomLeadForm props={props} copy={copy} vehicle={vehicle} type="test_drive" />}
    </aside></div>
    {related.length > 0 && <section className="sec tint"><div className="wrap"><h2>{copy("سيارات مشابهة", "Similar cars")}</h2><div className="cars">{related}</div></div></section>}
  </main>;
}
