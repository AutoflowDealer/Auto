"use client";

import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { mainButton, outlineButton, pageColours } from "@/components/page-kit/styles";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/errors";
import { dropDraft, useKeptForm, type KeptForm } from "@/hooks/useKeptForm";
import { useTestDriveAccess } from "@/hooks/useTestDriveAccess";

const testDriveSchema = z.object({
  customerId: z.string().min(1, "Customer is required"),
  salespersonId: z.string().min(1, "Salesperson is required"),
  demoPlateNumber: z.string().optional(),
  notes: z.string().optional(),
});

export type TestDriveFormValues = z.infer<typeof testDriveSchema>;

interface TestDriveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: Id<"vehicles">;
  testDrive?: any | null; // Pass null for new test drive
  /** Where the typing and "being sent" live when they must outlive this window. */
  kept?: KeptForm<TestDriveFormValues>;
  /** Asked when a finished drive is about to be sent: the reason not to, or null. */
  whyNotComplete?: () => string | null;
}

export function TestDriveDialog({ open, onOpenChange, vehicleId, testDrive, kept, whyNotComplete }: TestDriveDialogProps) {
  const { activeOrgId } = useOrg();
  const { t, isRtl } = useLanguage();

  // This dialog stays mounted while closed, so the lists are read only once it is open,
  // and only by someone the server would answer.
  const { isLoading: permissionsLoading, canReadCustomers, canReadStaff, canLog, canComplete } = useTestDriveAccess();
  // The same right as the button that opened the dialog, which can be withdrawn while it is open.
  const allowed = testDrive ? canComplete : canLog;
  const { results: customers, status: customersStatus, loadMore: moreCustomers } = usePaginatedQuery(
    api.customers.list,
    open && activeOrgId && canReadCustomers ? { orgId: activeOrgId } : "skip",
    { initialNumItems: 100 }
  );
  const { results: memberships, status: staffStatus, loadMore: moreStaff } = usePaginatedQuery(
    api.memberships.list,
    open && activeOrgId && canReadStaff ? { orgId: activeOrgId, forTestDrive: true } : "skip",
    { initialNumItems: 100 }
  );
  function pickerPage(
    readable: boolean,
    status: typeof staffStatus,
    loadMore: (count: number) => void,
    moreLabel: string,
  ) {
    const partial = status === "CanLoadMore" || status === "LoadingMore";
    const loading = permissionsLoading || (readable && (status === "LoadingFirstPage" || status === "LoadingMore"));
    const hint = partial ? t("DrivePickerPartial") : undefined;
    return {
      loading,
      loadingLabel: t("Loading"),
      searchPlaceholder: t("Search"),
      emptyLabel: readable ? hint ?? t("DrivePickerEmpty") : t("NoAccess"),
      noResultsLabel: readable ? hint ?? t("DrivePickerNoMatches") : t("NoAccess"),
      renderFooter: () => !testDrive && allowed && readable && partial ? (
        <div className="border-t p-2">
          <button
            type="button"
            className={`${outlineButton} w-full text-sm disabled:opacity-50`}
            disabled={loading}
            onClick={() => loadMore(100)}
          >
            {moreLabel}
          </button>
        </div>
      ) : null,
    };
  }

  const createTestDrive = useMutation(api.test_drives.create);
  const completeTestDrive = useMutation(api.test_drives.complete);

  const form = useForm<z.infer<typeof testDriveSchema>>({
    resolver: zodResolver(testDriveSchema as any),
    defaultValues: {
      customerId: "",
      salespersonId: "",
      demoPlateNumber: "",
      notes: "",
    },
  });

  const [isSubmitting, setIsSubmitting] = useKeptForm(form, open, kept);
  const draftRef = kept?.draftRef;
  // A window opened again while the first one is still being sent empties once that one is saved.
  const keptSending = kept?.sending;

  useEffect(() => {
    if (!open) return;
    form.reset(
      draftRef?.current ?? {
        customerId: testDrive?.customerId ?? "",
        salespersonId: testDrive?.salespersonId ?? "",
        demoPlateNumber: testDrive?.demoPlateNumber || "",
        notes: testDrive?.notes || "",
      },
    );
  }, [testDrive, open, form, draftRef, keptSending]);

  const [customerId, salespersonId] = useWatch({ control: form.control, name: ["customerId", "salespersonId"] });

  // Draft IDs can outlive the page that showed them. A saved drive uses its own stored choices.
  function missingChoice(customer: string, salesperson: string) {
    if (testDrive) return false;
    return (Boolean(customer) && !customers?.some(row => row._id === customer)) ||
      (Boolean(salesperson) && !memberships?.some(row => row.userId === salesperson));
  }

  const restoreChoice = missingChoice(customerId, salespersonId);

  const onSubmit = async (values: TestDriveFormValues) => {
    if (!activeOrgId || isSubmitting || !allowed || missingChoice(values.customerId, values.salespersonId)) return;
    const reason = testDrive ? whyNotComplete?.() : null;
    if (reason) {
      toast.error(reason);
      return;
    }
    setIsSubmitting(true);
    try {
      if (testDrive && !testDrive.endTime) {
        // Complete the test drive
        await completeTestDrive({
          orgId: activeOrgId,
          testDriveId: testDrive._id,
          endTime: Date.now(),
          notes: values.notes,
        });
        toast.success(t("TestDriveCompletedSuccess" as any));
      } else if (!testDrive) {
        // Create new
        await createTestDrive({
          orgId: activeOrgId,
          vehicleId,
          customerId: values.customerId as Id<"customers">,
          salespersonId: values.salespersonId as Id<"users">,
          startTime: Date.now(),
          demoPlateNumber: values.demoPlateNumber,
          notes: values.notes,
        });
        toast.success(t("TestDriveStartedSuccess" as any));
      }
      dropDraft(draftRef);
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        tall
        closeLabel={t("Close")}
        dir={isRtl ? "rtl" : "ltr"}
        className={`${pageColours} max-w-md rounded-[18px] bg-(--show-page) p-5 sm:rounded-[22px] sm:p-6`}
      >
        <DialogHeader>
          <DialogTitle>{testDrive ? (t("CompleteDrive" as any)) : (t("LogTestDrive" as any))}</DialogTitle>
          <DialogDescription>
            {testDrive
              ? (t("CompleteTestDriveDesc" as any))
              : (t("LogTestDriveDesc" as any))}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="customerId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("Customer" as any)}</FormLabel>
                  <FormControl>
                    <SearchableSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      placeholder={t("SelectACustomer" as any)}
                      disabled={!!testDrive}
                      options={customers?.map((c) => ({
                        value: c._id,
                        label: `${c.firstName} ${c.lastName}`,
                        subLabel: c.phone || undefined,
                      })) ?? []}
                      ariaLabel={t("Customer")}
                      {...pickerPage(canReadCustomers, customersStatus, moreCustomers, t("LoadMoreCustomers"))}
                      // A saved drive names its own customer while the list cannot.
                      selectedFallbackLabel={testDrive?.customerName}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="salespersonId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("Salesperson" as any)}</FormLabel>
                  <FormControl>
                    <SearchableSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      placeholder={t("SelectSalesperson" as any)}
                      disabled={!!testDrive}
                      options={memberships?.map((m) => ({
                        value: m.userId,
                        label: m.userName || m.userEmail,
                        subLabel: m.roleName || undefined,
                      })) ?? []}
                      ariaLabel={t("Salesperson")}
                      {...pickerPage(canReadStaff, staffStatus, moreStaff, t("LoadMoreStaff"))}
                      selectedFallbackLabel={testDrive?.salespersonName}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="demoPlateNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("DemoPlate" as any)}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("Optional" as any)} {...field} disabled={!!testDrive} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("DescriptionNotes" as any)}</FormLabel>
                  <FormControl>
                    <Textarea placeholder={t("AnyIssuesReported" as any)} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {allowed && restoreChoice && (
              <p role="status" className="text-sm text-muted-foreground">{t("DrivePickerRestore")}</p>
            )}
            {!permissionsLoading && !allowed && (
              <p role="status" className="text-sm text-muted-foreground">{t("AccessNotAllowedActionDescription")}</p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-4">
              <button type="button" className={outlineButton} onClick={() => onOpenChange(false)}>
                {t("Cancel" as any)}
              </button>
              <button type="submit" className={`${mainButton} disabled:opacity-50`} disabled={isSubmitting || !allowed || restoreChoice}>
                {isSubmitting ? (t("Saving" as any)) : testDrive ? (t("CompleteDrive" as any)) : (t("StartDrive" as any))}
              </button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
