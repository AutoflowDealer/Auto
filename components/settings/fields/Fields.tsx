"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CarShape } from "@/components/page-kit/CarShape";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { EmptyList, ListBones, RowActions, SettingsList, SettingsRow } from "@/components/settings/SettingsList";
import { ShowHideButton } from "@/components/settings/ShowHideButton";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { AddFieldDialog, DeleteFieldDialog, EditFieldDialog } from "./FieldDialogs";
import { inPageOrder, KINDS, type Field, type Kind } from "./fieldRecord";

type Only = Kind | "all";
type Asking = { what: "add" } | { what: "edit" | "hide" | "delete"; row: Field };

/** The dealership's own fields on cars, customers and leads. It sits in a <SettingsFrame>. */
export function Fields({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const stored = useQuery(api.orgCustomFields.list, { orgId });
  const update = useMutation(api.orgCustomFields.update);
  const [only, setOnly] = useState<Only>("all");
  const [asking, setAsking] = useState<Asking | null>(null);

  const fields = stored && inPageOrder(stored);
  const isEmpty = fields?.length === 0;
  const listed = fields?.filter((field) => only === "all" || field.entityType === only) ?? [];
  const addButton = (
    <button type="button" onClick={() => setAsking({ what: "add" })} className={mainButton}>
      {t("SetFieldAdd")}
    </button>
  );
  return (
    <>
      <PageHead title={t("SetFieldsTitle")} note={t("SetFieldsNote")} action={fields && !isEmpty ? addButton : undefined} />
      {!fields && <ListBones />}
      {isEmpty && (
        <EmptyList
          picture={<CarShape shape="box" tone="outline" className="w-24" />}
          title={t("SetFieldsEmptyTitle")}
          note={t("SetFieldsEmptyNote")}
        >
          {addButton}
        </EmptyList>
      )}
      {fields && !isEmpty && (
        <div className="space-y-4">
          <KindFilter fields={fields} only={only} onChange={setOnly} />
          {listed.length === 0 && only !== "all" ? (
            <p className="border-y px-1 py-5 text-muted-foreground">{t(`SetFieldsNoneOf_${only}`)}</p>
          ) : (
            <SettingsList>
              {listed.map((field) => (
                <FieldRow
                  key={field._id}
                  field={field}
                  onAsk={(what) => setAsking({ what, row: field })}
                  onShow={() => update({ orgId, fieldId: field._id, isActive: true })}
                />
              ))}
            </SettingsList>
          )}
        </div>
      )}
      {/* Last in every state, so a dialog stays when the first field turns an empty page into a list. */}
      {fields && asking && (
        <Dialog
          orgId={orgId}
          asking={asking}
          fields={fields}
          only={only}
          // A new field that the filter hides would look lost.
          onAdded={(kind) => setOnly((now) => (now === kind ? now : "all"))}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

function KindFilter({ fields, only, onChange }: Readonly<{ fields: readonly Field[]; only: Only; onChange: (only: Only) => void }>) {
  const { t } = useLanguage();
  const choices = [
    { id: "all" as const, name: t("SetFieldsAll"), count: fields.length },
    ...KINDS.map((kind) => ({
      id: kind,
      name: t(`SetFieldsOf_${kind}`),
      count: fields.filter((field) => field.entityType === kind).length,
    })),
  ];
  return (
    <div role="group" aria-label={t("SetFieldsWhich")} className="flex flex-wrap gap-2">
      {choices.map(({ id, name, count }) => (
        <button key={id} type="button" aria-pressed={only === id} onClick={() => onChange(id)} className={cn(outlineButton, pressed, "gap-2 px-4")}>
          {name} <span className="font-semibold opacity-75">{count}</span>
        </button>
      ))}
    </div>
  );
}

/** More than this many choices would push the other fields off a phone's screen. The dialog lists them all. */
const CHOICES_IN_ROW = 5;

function FieldRow({ field, onAsk, onShow }: Readonly<{
  field: Field;
  onAsk: (what: "edit" | "hide" | "delete") => void;
  onShow: () => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const place = t(`SetFieldOn_${field.entityType}`);
  return (
    <SettingsRow
      name={field.fieldName}
      note={
        <>
          <span className="block">{useWhatGoesIn(field)}</span>
          {field.isRequired && <span className="block">{t("SetFieldStarred")}</span>}
        </>
      }
      status={
        field.isActive ? { tone: "good", text: place } : { tone: "quiet", text: interpolate(t("SetFieldHiddenOn"), { place }) }
      }
    >
      {!field.isActive && <p className="text-muted-foreground">{t("SetFieldHiddenNow")}</p>}
      <RowActions>
        <button type="button" onClick={() => onAsk("edit")} className={outlineButton}>
          {t("SetFieldEdit")}
        </button>
        <ShowHideButton name={field.fieldName} shown={field.isActive} onHide={() => onAsk("hide")} onShow={onShow} />
        <button type="button" onClick={() => onAsk("delete")} className={outlineButton}>
          {t("SetListDelete")}
        </button>
      </RowActions>
    </SettingsRow>
  );
}

function useWhatGoesIn(field: Field): string {
  const { t } = useLanguage();
  const options = field.options ?? [];
  if (field.fieldType !== "select" || options.length === 0) return t(`SetFieldType_${field.fieldType}`);
  const choices = options.slice(0, CHOICES_IN_ROW).map(inText).join(t("SetFieldComma"));
  const more = options.length - CHOICES_IN_ROW;
  return more > 0 ? interpolate(t("SetFieldChoicesMore"), { choices, n: more }) : interpolate(t("SetFieldChoices"), { choices });
}

function Dialog({ orgId, asking, fields, only, onAdded, onClose }: Readonly<{
  orgId: Id<"organizations">;
  asking: Asking;
  fields: readonly Field[];
  only: Only;
  onAdded: (kind: Kind) => void;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const create = useMutation(api.orgCustomFields.create);
  const update = useMutation(api.orgCustomFields.update);
  const remove = useMutation(api.orgCustomFields.remove);

  if (asking.what === "add")
    return (
      <AddFieldDialog
        fields={fields}
        startKind={only === "all" ? null : only}
        onAdd={async (field) => {
          await create({ orgId, ...field });
          onAdded(field.entityType);
        }}
        onClose={onClose}
      />
    );
  // A field a colleague deleted meanwhile keeps its dialog: saving gets the server's refusal, said there.
  const field = fields.find((one) => one._id === asking.row._id) ?? asking.row;
  const fieldId = field._id;
  switch (asking.what) {
    case "edit":
      return <EditFieldDialog field={field} fields={fields} onSave={(change) => update({ orgId, fieldId, ...change })} onClose={onClose} />;
    case "hide":
      return (
        <SettingsDialog
          title={t("SetFieldHideTitle")}
          name={field.fieldName}
          note={t("SetFieldHideNote")}
          ok={t("SetListHide")}
          onSave={async () => {
            await update({ orgId, fieldId, isActive: false });
            return interpolate(t("SetListHid"), { name: inText(field.fieldName) });
          }}
          onClose={onClose}
        />
      );
    case "delete":
      return <DeleteFieldDialog field={field} onDelete={() => remove({ orgId, fieldId })} onClose={onClose} />;
  }
}
