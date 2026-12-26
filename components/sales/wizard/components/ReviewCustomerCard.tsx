"use client";

import { Doc } from "@/convex/_generated/dataModel";
import { User, Phone, Mail, CreditCard } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/providers/LanguageProvider";

interface ReviewCustomerCardProps {
  customer: Doc<"customers">;
  className?: string;
}

export default function ReviewCustomerCard({
  customer,
  className,
}: ReviewCustomerCardProps) {
  const { t } = useLanguage();

  return (
    <div className={cn("min-w-0 space-y-2 [overflow-wrap:anywhere]", className)}>
      {/* Header */}
      <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
        <User className="w-3.5 h-3.5" />
        {t("Customer")}
      </div>

      {/* Name */}
      <div>
        <p className="text-lg font-extrabold">
          {customer.firstName} {customer.lastName}
        </p>
      </div>

      {/* Contact details */}
      <div className="space-y-1.5 text-sm">
        {customer.phone && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Phone className="w-3.5 h-3.5" />
            <bdi dir="ltr">{customer.phone}</bdi>
          </div>
        )}

        {customer.email && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Mail className="w-3.5 h-3.5" />
            <bdi dir="ltr">{customer.email}</bdi>
          </div>
        )}

        {customer.nationalId && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <CreditCard className="w-3.5 h-3.5" />
            <bdi dir="ltr">{customer.nationalId}</bdi>
          </div>
        )}
      </div>
    </div>
  );
}
