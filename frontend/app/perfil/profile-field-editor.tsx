"use client";

import type { ProfileFieldDefinition } from "@/lib/profile-fields";
import { useProfileChanges } from "./profile-changes";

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

  // A localização é gerenciada exclusivamente pelo campo único da seção Localização.
  // Mantemos o campo no modelo interno para compatibilidade com dados e validações existentes.
  if (isLocationManaged) return null;

  return (
    <article className="profile-field" key={field.id}>
      <div className="profile-field-heading">
        <span className="profile-field-title">{field.label}</span>
        <small>{currentVisibility === "public" ? "Visível no perfil público" : "Somente você pode ver"}</small>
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
              {!field.required && <option value="">Não informado</option>}
              {value && !isKnownOption && <option value={value}>{value} (valor atual)</option>}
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
              placeholder={field.type === "text" ? "Digite sua resposta" : undefined}
              aria-label={field.label}
            />
          )}
          <div className="profile-field-footer">
            {field.required && <small className="profile-field-required">Obrigatório</small>}
            <small className="profile-field-save-state">{isLocationManaged ? "Atualize cidade e região na seção Localização." : "Salvo ao clicar em “Salvar alterações”"}</small>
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
            aria-label={"Alterar " + field.label + " para " + (currentVisibility === "public" ? "privado" : "público")}
            title="A alteração será aplicada ao salvar"
          >
            <span className="visibility-switch-option private-option">Privado</span>
            <span className="visibility-switch-option public-option">Público</span>
            <span className="visibility-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
