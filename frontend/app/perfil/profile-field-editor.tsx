"use client";

import type { ProfileFieldDefinition } from "@/lib/profile-fields";
import { useProfileChanges } from "./profile-changes";
import { updateProfileSexuality, revokeProfileSexualityConsent } from "./actions";

export function ProfileFieldEditor({
  field,
}: {
  field: ProfileFieldDefinition;
}) {
  const { values, visibility, setFieldValue, setFieldVisibility, isSaving } = useProfileChanges();
  const value = values[field.id] ?? "";
  const currentVisibility = visibility[field.id] === "public" ? "public" : "private";
  const isKnownOption = field.options?.includes(value) ?? true;
  const isLocationManaged = field.id === "basics.city";

  if (field.id === "basics.sexuality") {
    return (
      <article className="profile-field profile-field-sensitive" key={field.id}>
        <div className="profile-field-heading">
          <span className="profile-field-title">{field.label}</span>
          <small>{value ? "Consent active · private unless you choose Public" : "Optional sensitive information · explicit consent required"}</small>
        </div>
        <div className="profile-field-controls">
          <div className="profile-field-editor">
            <form action={updateProfileSexuality} className="profile-sexuality-form">
              <select name="value" defaultValue={value} required aria-label="Sexuality">
                <option value="" disabled>Select an option</option>
                {field.options?.map((option) => <option value={option} key={option}>{field.optionLabels?.[option] ?? option}</option>)}
              </select>
              <label className="profile-sexuality-consent profile-consent-checkbox">
                <input type="checkbox" name="consent" defaultChecked={Boolean(value)} required />
                <span>I explicitly consent to providing and processing this sensitive profile information. It remains private unless I choose to make it public.</span>
              </label>
              <button type="submit">{value ? "Update with consent" : "Save with consent"}</button>
            </form>
            {value && <form action={revokeProfileSexualityConsent} className="profile-sexuality-revoke-form"><button type="submit">Revoke consent and remove sexuality</button></form>}
          </div>
          {value && <div className="profile-field-privacy">
            <button className={"visibility-switch " + currentVisibility} type="button" role="switch" aria-checked={currentVisibility === "public"} disabled={isSaving}
              onClick={() => setFieldVisibility(field.id, currentVisibility === "public" ? "private" : "public")}
              aria-label={"Change " + field.label + " to " + (currentVisibility === "public" ? "private" : "public")} title="The change will be applied when saved">
              <span className="visibility-switch-option private-option">Private</span>
              <span className="visibility-switch-option public-option">Public</span>
              <span className="visibility-switch-thumb" aria-hidden="true" />
            </button>
          </div>}
        </div>
      </article>
    );
  }

  // Location is managed exclusively by the single field in the Location section.
  // Keep the field in the internal model for compatibility with existing data and validation.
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
            <select
              id={`profile-${field.id}`}
              value={value}
              required={field.required}
              disabled={isSaving}
              onChange={(event) => setFieldValue(field.id, event.target.value)}
              aria-label={field.label}
            >
              {!field.required && <option value="">Not provided</option>}
              {value && !isKnownOption && <option value={value}>{value} (current value)</option>}
              {field.options?.map((option) => <option value={option} key={option}>{field.optionLabels?.[option] ?? option}</option>)}
            </select>
          ) : (
            <input
              id={`profile-${field.id}`}
              type={field.type}
              value={value}
              disabled={isSaving}
              readOnly={isLocationManaged}
              onChange={(event) => { if (!isLocationManaged) setFieldValue(field.id, event.target.value); }}
              min={field.min}
              max={field.max}
              minLength={field.type === "text" ? field.min : undefined}
              maxLength={field.type === "text" ? field.max : undefined}
              required={field.required}
              placeholder={field.type === "text" ? "Enter your answer" : undefined}
              aria-label={field.label}
            />
          )}
          <div className="profile-field-footer">
            {field.required && <small className="profile-field-required">Required</small>}
            <small className="profile-field-save-state">{isLocationManaged ? "Update your city and region in the Location section." : "Saved when you click “Save changes”"}</small>
          </div>
        </div>
        <div className="profile-field-privacy">
          <button
            className={"visibility-switch " + currentVisibility}
            type="button"
            role="switch"
            aria-checked={currentVisibility === "public"}
            disabled={isSaving}
            onClick={() => setFieldVisibility(field.id, currentVisibility === "public" ? "private" : "public")}
            aria-label={"Change " + field.label + " to " + (currentVisibility === "public" ? "private" : "public")}
            title="The change will be applied when saved"
          >
            <span className="visibility-switch-option private-option">Private</span>
            <span className="visibility-switch-option public-option">Public</span>
            <span className="visibility-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
