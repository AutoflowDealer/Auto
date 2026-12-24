"use client";
import { useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { FirstField } from "@/components/settings/FirstField";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { typedOver } from "@/components/settings/typedOver";
import { ChoiceField, NoteField, TextField } from "@/components/tasks/TaskFields";
import { interpolate } from "@/lib/i18n/interpolate";
import { choicesIn, KINDS, newFieldKey, TYPES, type Field, type FieldType, type Kind } from "./fieldRecord";

export type NewField = Readonly<{
  entityType: Kind;
  fieldName: string;
  fieldKey: string;
  fieldType: FieldType;
  isRequired: boolean;
  options?: string[];
}>;
export type FieldChange = Partial<Pick<Field, "fieldName" | "isRequired" | "options">>;

const isSame = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();
/** Two of one form with the same name could not be told apart. */
const isTaken = (name: string, kind: Kind | null, fields: readonly Field[]) =>
  fields.some((field) => field.entityType === kind && isSame(field.fieldName, name));

/** What still needs an answer, under its field. */
type Problems = { kind?: string; name?: string; type?: string; choices?: string };
const isFine = (problems: Problems) => Object.values(problems).every((problem) => !problem);

export function AddFieldDialog({ fields, startKind, onAdd, onClose }: Readonly<{
  fields: readonly Field[];
  /** Where it shows, when the page is already on cars, customers or leads. */
  startKind: Kind | null;
  onAdd: (field: NewField) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const [kind, setKind] = useState(startKind);
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType | null>(null);
  const [choices, setChoices] = useState("");
  const [star, setStar] = useState(false);
  const [problems, setProblems] = useState<Problems>({});

  async function save() {
    const fieldName = name.trim();
    const options = type === "select" ? choicesIn(choices) : undefined;
    const found: Problems = {
      kind: kind ? undefined : t("SetFieldWhereNeed"),
      name: nameProblem(fieldName),
      type: type ? undefined : t("SetFieldWhatNeed"),
      choices: options?.length === 0 ? t("SetFieldChoicesNeed") : undefined,
    };
    setProblems(found);
    if (!kind || !type || !isFine(found)) return false;
    const used = fields.filter((field) => field.entityType === kind).map((field) => field.fieldKey);
    await onAdd({ entityType: kind, fieldName, fieldKey: newFieldKey(fieldName, used), fieldType: type, isRequired: star, options });
    return interpolate(t("SetListAdded"), { name: inText(fieldName) });
  }
  function nameProblem(fieldName: string) {
    if (!fieldName) return t("SetListNeedName");
    return isTaken(fieldName, kind, fields) ? t("SetListTakenName") : undefined;
  }

  return (
    <SettingsDialog title={t("SetFieldAdd")} ok={t("SetFieldAddOk")} onSave={save} onClose={onClose}>
      <FirstField>
        <ChoiceField
          wide
          label={t("SetFieldWhere")}
          value={kind}
          onChange={setKind}
          options={KINDS.map((one) => [one, t(`SetFieldA_${one}`)] as const)}
          error={problems.kind}
        />
        <div className="sm:col-span-full">
          <TextField label={t("SetFieldName")} value={name} onChange={setName} error={problems.name} />
        </div>
        <ChoiceField
          wide
          label={t("SetFieldWhat")}
          value={type}
          onChange={setType}
          options={TYPES.map((one) => [one, t(`SetFieldType_${one}`)] as const)}
          error={problems.type}
        />
        {type === "select" && <NoteField label={t("SetFieldChoicesLabel")} value={choices} onChange={setChoices} error={problems.choices} />}
        <StarField value={star} onChange={setStar} />
      </FirstField>
    </SettingsDialog>
  );
}

type FieldEdit = { name: string; star: boolean; choices: string };
/** The values as they would be saved. */
const cleanEdit = ({ name, star, choices }: FieldEdit): FieldEdit => ({ name: name.trim(), star, choices: choicesIn(choices).join("\n") });

export function EditFieldDialog({ field, fields, onSave, onClose }: Readonly<{
  field: Field;
  fields: readonly Field[];
  onSave: (change: FieldChange) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const stored: FieldEdit = { name: field.fieldName, star: field.isRequired, choices: (field.options ?? []).join("\n") };
  const [opened] = useState(stored);
  // Only what was typed here: what a colleague changes meanwhile in another part is shown, and not put back.
  const [typed, setTyped] = useState<Partial<FieldEdit>>({});
  const [problems, setProblems] = useState<Problems>({});
  const isChoice = field.fieldType === "select";
  const { name, star, choices } = { ...stored, ...typed };
  const now = cleanEdit(stored);
  const wanted = cleanEdit(typedOver(stored, opened, typed, cleanEdit));
  const options = choicesIn(wanted.choices);
  const gone = isChoice ? (field.options ?? []).filter((option) => option.trim() && !options.includes(option.trim())) : [];

  async function save() {
    const fieldName = wanted.name;
    const found: Problems = {
      name: nameProblem(fieldName),
      choices: isChoice && options.length === 0 ? t("SetFieldChoicesNeed") : undefined,
    };
    setProblems(found);
    if (!isFine(found)) return false;
    const change: FieldChange = {
      ...(fieldName === now.name ? {} : { fieldName }),
      ...(wanted.star === now.star ? {} : { isRequired: wanted.star }),
      ...(wanted.choices === now.choices ? {} : { options }),
    };
    if (Object.keys(change).length === 0) return null;
    await onSave(change);
    return interpolate(t("SetFieldSaved"), { name: inText(fieldName) });
  }
  function nameProblem(fieldName: string) {
    if (!fieldName) return t("SetListNeedName");
    const others = fields.filter((one) => one._id !== field._id);
    const isNew = !isSame(fieldName, field.fieldName);
    return isNew && isTaken(fieldName, field.entityType, others) ? t("SetListTakenName") : undefined;
  }

  return (
    <SettingsDialog
      title={t("SetFieldEditTitle")}
      name={field.fieldName}
      note={t(isChoice ? "SetFieldEditChoiceNote" : "SetFieldEditNote")}
      ok={t("SetFieldSave")}
      onSave={save}
      onClose={onClose}
    >
      <FirstField>
        <div className="sm:col-span-full">
          <TextField
            label={t("SetListNewName")}
            value={name}
            onChange={(next) => setTyped((before) => ({ ...before, name: next }))}
            error={problems.name}
          />
        </div>
        {isChoice && (
          <div className="sm:col-span-full">
            <NoteField
              label={t("SetFieldChoicesLabel")}
              value={choices}
              onChange={(next) => setTyped((before) => ({ ...before, choices: next }))}
              error={problems.choices}
            />
            <p role="status" className="mt-1.5 font-semibold text-(--show-amber-text) empty:hidden">
              {gone.length > 0 && interpolate(t(`SetFieldGone_${field.entityType}`), { choices: gone.map(inText).join(t("SetFieldComma")) })}
            </p>
          </div>
        )}
        <StarField value={star} onChange={(next) => setTyped((before) => ({ ...before, star: next }))} />
      </FirstField>
    </SettingsDialog>
  );
}

/** Nothing on the server or in the forms asks for an answer: a star is all this does, and the page says so. */
function StarField({ value, onChange }: Readonly<{ value: boolean; onChange: (star: boolean) => void }>) {
  const { t } = useLanguage();
  return (
    <div className="sm:col-span-full">
      <ChoiceField
        label={t("SetFieldStar")}
        value={value ? "yes" : "no"}
        onChange={(answer) => onChange(answer === "yes")}
        options={[
          ["no", t("SetFieldStarNo")],
          ["yes", t("SetFieldStarYes")],
        ]}
      />
      <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">{t("SetFieldStarNote")}</p>
    </div>
  );
}

/** Deleting takes away what the team wrote, so it needs one more answer than the button. */
export function DeleteFieldDialog({ field, onDelete, onClose }: Readonly<{
  field: Field;
  onDelete: () => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const [sure, setSure] = useState<"yes" | null>(null);
  const [problem, setProblem] = useState<string>();
  return (
    <SettingsDialog
      title={t("SetFieldDeleteTitle")}
      name={field.fieldName}
      note={t(field.isActive ? "SetFieldDeleteNote" : "SetFieldDeleteHiddenNote")}
      ok={t("SetFieldDeleteOk")}
      onSave={async () => {
        setProblem(sure ? undefined : t("SetFieldDeleteNeed"));
        if (!sure) return false;
        await onDelete();
        return interpolate(t("SetListDeleted"), { name: inText(field.fieldName) });
      }}
      onClose={onClose}
    >
      <ChoiceField
        wide
        label={t("SetFieldDeleteSure")}
        value={sure}
        onChange={setSure}
        options={[["yes", t("SetFieldDeleteYes")]]}
        error={problem}
      />
    </SettingsDialog>
  );
}
