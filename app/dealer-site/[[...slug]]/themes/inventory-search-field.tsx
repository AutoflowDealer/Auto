import { useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import type { PublicVehicle } from "./theme-props";
import { inventorySearchText } from "./inventory-search";

type Props = Readonly<{
  vehicles: PublicVehicle[];
  ar: boolean;
  emptyLabel: string;
  children: (matches: PublicVehicle[], empty: string) => ReactNode;
}>;

export function InventorySearch({ vehicles, ar, emptyLabel, children }: Props) {
  const [query, setQuery] = useState("");
  if (!vehicles.length) return children(vehicles, emptyLabel);
  const term = inventorySearchText(query);
  const matches = term ? vehicles.filter(car =>
    inventorySearchText([car.make, car.model, car.year, car.trim].join(" ")).includes(term)
  ) : vehicles;
  const label = ar ? "ابحث عن ماركة أو موديل أو سنة" : "Search make, model or year";
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex min-w-0 flex-[1_1_16rem] items-center gap-3 rounded-lg border border-current/25 px-4 py-3 focus-within:ring-2">
          <Search size={18} aria-hidden="true" />
          <input type="search" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-current/70"
            aria-label={label} placeholder={label} value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <span role="status">{ar ? "النتائج" : "Results"} ({matches.length})</span>
        {query && <button className="min-h-11 px-2 underline" type="button" onClick={() => setQuery("")}>
          {ar ? "مسح" : "Clear"}
        </button>}
      </div>
      {children(matches, ar ? "لا توجد سيارات مطابقة" : "No matching cars")}
    </>
  );
}
