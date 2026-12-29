"use client";

import { useState, type CSSProperties } from "react";
import { ArrowUpRight, Car, Search } from "lucide-react";
import Link from "../dealer-link";
import type { PublicVehicle, ThemeProps } from "./theme-props";
import { heroDescription, mileageText, vehicleLabel } from "./vehicle-copy";
import "./standard-catalog.css";
import { inventorySearchText } from "./inventory-search";

type CatalogProps = Pick<ThemeProps, "site" | "vehicles" | "formatPrice" | "isArabic" | "primary" | "secondary" | "t"> & {
  templateId: string;
  home: boolean;
};

function Photo({ car, priority = false }: { car: PublicVehicle; priority?: boolean }) {
  const src = car.imageUrls?.[0];
  return src ? <img src={src} loading={priority ? "eager" : "lazy"} alt="" /> : <Car aria-hidden="true" size={42} />;
}

function Listing({ car, ar, price }: { car: PublicVehicle; ar: boolean; price: string }) {
  const label = vehicleLabel(car, ar);
  const distance = mileageText(car.mileage, ar);
  const specs = [car.trim, distance, car.fuelType, car.transmission].filter(Boolean);
  return (
    <Link className="dc-item" href={`/inventory/${car.slug}`}>
      <div className="dc-image"><Photo car={car} />{label && <span>{label}</span>}</div>
      <div className="dc-copy">
        <h3><bdi>{car.make} {car.model}</bdi> <small>{car.year}</small></h3>
        {specs.length > 0 && <p>{specs.join(" · ")}</p>}
      </div>
      <div className="dc-price"><bdi>{price}</bdi><ArrowUpRight aria-hidden="true" size={19} /></div>
    </Link>
  );
}

export function StandardCatalog({ templateId, home, site, vehicles, isArabic: ar, t, primary, secondary, formatPrice }: CatalogProps) {
  const { profile } = site;
  const [query, setQuery] = useState("");
  const [selectedMake, setMake] = useState("");
  const classic = templateId === "classic-inventory";
  const hero = vehicles.find(car => car.status === "AVAILABLE" && car.imageUrls?.[0]);
  const choices = [...new Set(vehicles.map(car => car.make).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, ar ? "ar" : "en"));
  const make = choices.includes(selectedMake) ? selectedMake : "";
  const term = inventorySearchText(query);
  const matches = vehicles.filter(car => (!make || car.make === make) &&
    (!term || inventorySearchText([car.make, car.model, car.year, car.trim].join(" ")).includes(term)));
  const featured = home && !classic;
  const shown = featured ? vehicles.slice(0, 6) : matches;
  const description = heroDescription(profile.heroSubtitle, t.inventorySub);
  const search = ar ? "ابحث عن ماركة أو موديل أو سنة" : "Search make, model or year";
  return (
    <div className="dealer-catalog" data-catalog={templateId} style={{ "--dc-primary": primary, "--dc-accent": secondary } as CSSProperties}>
      {home && <section className={"dc-hero" + (hero && !classic ? " has-photo" : "")}>
        <div className="dc-intro">
          <div className="dc-sign">{profile.dealershipName}</div>
          <h1>{profile.heroTitle ?? (ar ? "اختر سيارتك القادمة" : "Find your next car")}</h1>
          {description && <p>{description}</p>}
          <div className="dc-actions">
            <Link href="/inventory">{t.browseInventory}<ArrowUpRight size={18} aria-hidden="true" /></Link>
            <Link href="/contact">{t.contactSales}</Link>
          </div>
        </div>
        {hero && !classic && <Link className="dc-cover" href={`/inventory/${hero.slug}`}>
          <Photo car={hero} priority />
          <span><bdi>{hero.make} {hero.model} · {hero.year}</bdi><bdi>{formatPrice(hero.price)}</bdi></span>
        </Link>}
      </section>}
      <section className="dc-stock">
        <div className="dc-heading">
          {home ? <h2>{featured ? t.featuredVehicles : t.inventoryTitle}</h2> : <h1>{t.inventoryTitle}</h1>}
          {featured ? <Link href="/inventory">{t.viewAll} <ArrowUpRight size={18} aria-hidden="true" /></Link>
            : <span role="status">{ar ? "النتائج" : "Results"} ({shown.length})</span>}
        </div>
        {!featured && vehicles.length > 0 && <div className="dc-filter">
          <label><Search aria-hidden="true" size={19} /><input type="search" placeholder={search} aria-label={search} value={query} onChange={e => setQuery(e.target.value)} /></label>
          <select value={make} aria-label={ar ? "الماركة" : "Make"} onChange={e => setMake(e.target.value)}>
            <option value="">{ar ? "كل الماركات" : "All makes"}</option>
            {choices.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <button disabled={!make && !query} onClick={() => { setMake(""); setQuery(""); }}>{ar ? "مسح" : "Clear"}</button>
        </div>}
        {shown.length ? <div className="dc-grid">
          {shown.map(car => <Listing key={car.id} car={car} ar={ar} price={formatPrice(car.price)} />)}
        </div> : <p className="dc-empty">{vehicles.length ? (ar ? "لا توجد سيارات مطابقة" : "No matching cars") : t.noVehicles}</p>}
      </section>
    </div>
  );
}
