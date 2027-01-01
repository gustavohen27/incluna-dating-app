"use client";

import type { ProfileFieldDefinition } from "@/lib/profile-fields";
import { useProfileChanges } from "./profile-changes";
import { updateProfileSexuality } from "./actions";

export function ProfileFieldEditor({ field }: { field: ProfileFieldDefinition }) {
  const { values, visibility, setFieldValue, setFieldVisibility, isSaving } = useProfileChanges();
  const value = values[field.id] ?? "";
  const currentVisibility = visibility[field.id] === "public" ? "public" : "private";
  const isKnownOption = field.options?.includes(value) ?? true;
  const isLocationManaged = field.id === "basics.city";

  // Sexuality uses the same field layout as other profile attributes. Its
  // sensitive-data handling remains enforced server-side and documented in
  // the Terms; it is never made public unless the user explicitly chooses so.
  if (field.id === "basics.sexuality") {
    return (
      <article className="profile-field" key={field.id}>
        <div className="profile-field-heading">
          <span className="profile-field-title">{field.label}</span>
          <small>{value ? "Private unless you choose Public" : "Optional · private by default"}</small>
        </div>
        <div className="profile-field-controls">
          <div className="profile-field-editor">
            <form action={updateProfileSexuality} className="profile-sexuality-form">
              <input type="hidden" name="consent" value="on" />
              <select name="value" value={value} required disabled={isSaving} aria-label="Sexuality"
                onChange={(event) => setFieldValue(field.id, event.target.value)}>
                <option value="" disabled>Select an option</option>
                {field.options?.map((option) => <option value={option} key={option}>{field.optionLabels?.[option] ?? option}</option>)}
              </select>
              <div className="profile-field-footer">
                <small className="profile-field-save-state">Saved when you click “Save changes”</small>
                <button type="submit" disabled={isSaving}>Save changes</button>
              </div>
            </form>
          </div>
          <div className="profile-field-privacy">
            <button className={"visibility-switch " + currentVisibility} type="button" role="switch"
              aria-checked={currentVisibility === "public"} disabled={isSaving || !value}
              onClick={() => setFieldVisibility(field.id, currentVisibility === "public" ? "private" : "public")}
              aria-label={"Change " + field.label + " to " + (currentVisibility === "public" ? "private" : "public")}
              title="The change will be applied when saved">
              <span className="visibility-switch-option private-option">Private</span>
              <span className="visibility-switch-option public-option">Public</span>
              <span className="visibility-switch-thumb" aria-hidden="true" />
            </button>
          </div>
        </div>
      </article>
    );
  }

  if (isLocationManaged) return null;

  return (
    <article className="profile-field" key={field.id}>
      <div className="profile-field-heading">
        <span className="profile-field-title">{field.label}</span>
        <small>{currentVisibility === "public" ? "Visible on your public profile" : "Only you can see this"}</small>
      </div>
      <div className="profile-field-controls">
        <div className="profile-field-editor">
          {field.type === "select" ? (
            <select id={`profile-${field.id}`} value={value} required={field.required} disabled={isSaving}
              onChange={(event) => setFieldValue(field.id, event.target.value)} aria-label={field.label}>
              {!field.required && <option value="">Not provided</option>}
              {value && !isKnownOption && <option value={value}>{value} (current value)</option>}
              {field.options?.map((option) => <option value={option} key={option}>{field.optionLabels?.[option] ?? option}</option>)}
            </select>
          ) : (
            <input id={`profile-${field.id}`} type={field.type} value={value} disabled={isSaving}
              onChange={(event) => setFieldValue(field.id, event.target.value)} min={field.min} max={field.max}
              minLength={field.type === "text" ? field.min : undefined} maxLength={field.type === "text" ? field.max : undefined}
              required={field.required} placeholder={field.type === "text" ? "Enter your answer" : undefined} aria-label={field.label} />
          )}
          <div className="profile-field-footer">
            {field.required && <small className="profile-field-required">Required</small>}
            <small className="profile-field-save-state">Saved when you click “Save changes”</small>
          </div>
        </div>
        <div className="profile-field-privacy">
          <button className={"visibility-switch " + currentVisibility} type="button" role="switch"
            aria-checked={currentVisibility === "public"} disabled={isSaving}
            onClick={() => setFieldVisibility(field.id, currentVisibility === "public" ? "private" : "public")}
            aria-label={"Change " + field.label + " to " + (currentVisibility === "public" ? "private" : "public")}
            title="The change will be applied when saved">
            <span className="visibility-switch-option private-option">Private</span>
            <span className="visibility-switch-option public-option">Public</span>
            <span className="visibility-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
