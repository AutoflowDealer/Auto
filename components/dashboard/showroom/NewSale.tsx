import Link from "next/link";
import { Banknote, CreditCard, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { showroomLinks } from "./links";

const pill =
  "inline-flex min-h-11 items-center gap-2 rounded-full bg-(--show-button) px-5 font-bold text-white transition-colors hover:bg-(--show-button-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** Offers the sale types this dealership sells. One type needs no choice, none needs no button. */
export function NewSale({ orgId, enabledTypes }: Readonly<{ orgId: string; enabledTypes: readonly string[] }>) {
  const { t } = useLanguage();
  const choices = [
    { type: "CASH", kind: "cash", label: t("CashSale"), icon: Banknote },
    { type: "INSTALLMENT", kind: "installment", label: t("Installment"), icon: CreditCard },
  ] as const;
  const offered = choices.filter((choice) => enabledTypes.includes(choice.type));
  const [only] = offered;
  if (!only) return null;
  const content = (
    <>
      <Plus aria-hidden className="size-[18px]" />
      {t("ShowNewSale")}
    </>
  );
  if (offered.length === 1)
    return (
      <Link prefetch={false} href={showroomLinks.newSale(orgId, only.kind)} className={pill}>
        {content}
      </Link>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={pill}>{content}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 rounded-xl font-cairo p-1.5">
        {offered.map(({ kind, label, icon: Icon }) => (
          <DropdownMenuItem key={kind} asChild className="min-h-11 cursor-pointer gap-3 rounded-lg px-3 text-[0.9375rem]">
            <Link prefetch={false} href={showroomLinks.newSale(orgId, kind)}>
              <Icon aria-hidden />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
