import type { PublicVehicle } from "./theme-props";
import type { useKineticStrings } from "./kinetic-shared";
import { inventorySearchText } from "./inventory-search";

type Filters = {
  ceiling: number;
  makes: string[];
  k: ReturnType<typeof useKineticStrings>;
  search: string;
  setSearch: (value: string) => void;
  make: string;
  setMake: (value: string) => void;
  maxPrice: number | null;
  setMaxPrice: (value: number | null) => void;
};

type SearchableVehicle = Pick<PublicVehicle, "year" | "make" | "model" | "trim" | "price">;

export function filterKineticInventory<T extends SearchableVehicle>(
  vehicles: T[], search: string, make: string, maxPrice: number | null,
) {
  const query = inventorySearchText(search);
  const makes = Array.from(new Set(vehicles.map(v => v.make))).sort((a, b) => a.localeCompare(b));
  const ceiling = Math.ceil(Math.max(0, ...vehicles.map(v => v.price ?? 0)));
  const selectedMake = makes.includes(make) ? make : "all";
  const priceLimit = maxPrice != null && maxPrice < ceiling ? maxPrice : null;
  const results = vehicles.filter(v => {
    if (selectedMake !== "all" && v.make !== selectedMake) return false;
    if (priceLimit != null && (v.price == null || v.price > priceLimit)) return false;
    return !query || inventorySearchText([v.make, v.model, v.trim, v.year].join(" ")).includes(query);
  });
  return { results, controls: {makes, ceiling, make: selectedMake, maxPrice: priceLimit} };
}

export function KineticFilters({makes, ceiling, k, search, setSearch, make, setMake, maxPrice, setMaxPrice}: Readonly<Filters>) {
  const current = maxPrice ?? ceiling;
  const active = search !== "" || make !== "all" || maxPrice != null;

  return (
    <aside className="flex flex-col lg:h-[calc(100vh-80px)] lg:sticky lg:top-20 lg:w-80 lg:shrink-0 bg-surface-container-lowest lg:border-e border-outline-variant lg:overflow-y-auto px-6 py-5 lg:py-8 gap-4 lg:gap-7">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-headline-lg text-lg flex items-center gap-2">
          <span aria-hidden="true" className="material-symbols-outlined text-luxury-gold">filter_list</span>
          {k.filterInventory}
        </h3>
        <button type="button" className="text-sm underline disabled:opacity-50" disabled={!active}
          onClick={() => {setSearch(""); setMake("all"); setMaxPrice(null);}}>
          {k.resetFilters}
        </button>
      </div>
      <input className="w-full px-4 py-3 bg-surface-container rounded-xl focus:ring-2 focus:ring-luxury-gold"
        type="search" aria-label={k.searchPlaceholder} placeholder={k.searchPlaceholder} value={search}
        onChange={event => setSearch(event.target.value)} />
      <label className="flex flex-col gap-1">
        <span className="font-label-caps text-label-caps">{k.makeLabel}</span>
        <select className="bg-surface-container rounded-lg focus:ring-luxury-gold p-3"
          value={make} onChange={event => setMake(event.target.value)}>
          <option value="all">{k.allMakes}</option>
          {makes.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      {ceiling > 0 && (
        <label className="flex flex-col gap-2">
          <span className="font-label-caps text-label-caps flex justify-between gap-2">
            {k.priceRangeLabel} <bdi>{current.toLocaleString()} JOD</bdi>
          </span>
          <input className="w-full accent-luxury-gold" min={0} max={ceiling} type="range"
            aria-label={k.priceRangeLabel} value={current} onChange={event => {
              const value = event.target.valueAsNumber;
              setMaxPrice(value === ceiling ? null : value);
            }} />
        </label>
      )}
    </aside>
  );
}
