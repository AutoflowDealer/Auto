import Link from "../dealer-link";
import type { ThemeProps } from "./theme-props";

/** A published switch can turn off the form while leaving the page and its navigation available. */
export function RequestAlternative({ t, contact, id }: Pick<ThemeProps, "t"> & { contact?: boolean; id?: string }) {
  return (
    <div id={id} className="my-6">
      <Link className="inline-block rounded-md border px-4 py-3 font-semibold underline underline-offset-4"
        href={contact ? "/inventory" : "/contact"}>
        {contact ? t.browseInventory : t.contactSales}
      </Link>
    </div>
  );
}
