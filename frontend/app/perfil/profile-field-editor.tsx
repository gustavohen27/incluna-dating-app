import {
  PROFILE_UNKNOWN_VALUE,
  type ProfileFieldDefinition,
} from "@/lib/profile-fields";
import {
  updateBasicFieldVisibility,
  updateProfileField,
} from "./actions";

export function ProfileFieldEditor({
  field,
  profileData,
  visibility,
}: {
  field: ProfileFieldDefinition;
  profileData: Record<string, unknown>;
  visibility: Record<string, string>;
}) {
  const rawValue = profileData[field.key];
  const currentValue = rawValue === null || rawValue === undefined ? "" : String(rawValue);
  const currentVisibility = visibility[field.id] === "public" ? "public" : "private";
  const isKnownOption = (field.options?.includes(currentValue) ?? true) || currentValue === PROFILE_UNKNOWN_VALUE;

  return (
    <article className="profile-field" key={field.id}>
      <form action={updateProfileField} className="profile-field-editor">
        <input type="hidden" name="field_id" value={field.id} />
        <label className="profile-field-copy" htmlFor={`profile-${field.id}`}>
          <span>{field.label}</span>
          <strong>{currentValue || "Não informado"}</strong>
          <small>{field.required ? "Obrigatório" : "Opcional"}</small>
        </label>
        {field.type === "select" ? (
          <select id={`profile-${field.id}`} name="value" defaultValue={currentValue} required={field.required}>
            {!field.required && <option value="">Não informado</option>}
            {currentValue && !isKnownOption && <option value={currentValue}>{currentValue} (valor atual)</option>}
            {!field.required && <option value={PROFILE_UNKNOWN_VALUE}>Não sei</option>}
            {field.options?.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        ) : (
          <input
            id={`profile-${field.id}`}
            name="value"
            type={field.type}
            defaultValue={currentValue}
            min={field.min}
            max={field.max}
            minLength={field.type === "text" ? field.min : undefined}
            maxLength={field.type === "text" ? field.max : undefined}
            required={field.required}
            placeholder={field.type === "text" ? "Digite sua resposta" : undefined}
          />
        )}
        <button className="profile-save-button" type="submit" disabled title="Aguardando a ativação segura do salvamento no banco">Salvar</button>
      </form>
      <div className="profile-field-privacy">
        <small>{currentVisibility === "public" ? "Visível no perfil público" : "Somente você pode ver"}</small>
        <form action={updateBasicFieldVisibility}>
          <input type="hidden" name="field_id" value={field.id} />
          <input type="hidden" name="visibility" value={currentVisibility === "public" ? "private" : "public"} />
          <button
            className={"visibility-switch " + currentVisibility}
            type="submit"
            role="switch"
            aria-checked={currentVisibility === "public"}
            aria-label={"Alterar " + field.label + " para " + (currentVisibility === "public" ? "privado" : "público")}
            title="A alteração é salva automaticamente"
          >
            <span className="visibility-switch-option private-option">Privado</span>
            <span className="visibility-switch-option public-option">Público</span>
            <span className="visibility-switch-thumb" aria-hidden="true" />
          </button>
        </form>
      </div>
    </article>
  );
}
