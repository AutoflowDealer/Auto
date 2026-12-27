import { Mail } from "lucide-react";
import type { FormState, SiteStrings } from "./theme-props";

export function LeadFields({
  form,
  setForm,
  t,
}: {
  form: FormState;
  setForm: (form: FormState) => void;
  t: SiteStrings;
}) {
  return (
    <div className="wf-fields">
      <div className="wf-field-row wf-field-row--two">
        <input
          required
          dir="auto"
          value={form.firstName}
          onChange={(event) => setForm({ ...form, firstName: event.target.value })}
          placeholder={t.placeholderFirstName}
        />
        <input
          dir="auto"
          value={form.lastName}
          onChange={(event) => setForm({ ...form, lastName: event.target.value })}
          placeholder={t.placeholderLastName}
        />
      </div>
      <div className="wf-field-row wf-field-row--three">
        <input
          type="email"
          dir="auto"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
          placeholder={t.placeholderEmail}
        />
        <input
          dir="auto"
          value={form.phone}
          onChange={(event) => setForm({ ...form, phone: event.target.value })}
          placeholder={t.placeholderPhone}
        />
        <input
          dir="auto"
          value={form.whatsapp}
          onChange={(event) => setForm({ ...form, whatsapp: event.target.value })}
          placeholder={t.placeholderWhatsApp}
        />
      </div>
      <textarea
        dir="auto"
        value={form.message}
        onChange={(event) => setForm({ ...form, message: event.target.value })}
        placeholder={t.placeholderMessage}
        rows={4}
      />
      <p className="wf-form-hint">
        <Mail size={13} />
        {t.contactMethodHint}
      </p>
    </div>
  );
}
