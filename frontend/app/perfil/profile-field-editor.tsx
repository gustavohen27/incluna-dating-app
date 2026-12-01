"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  PROFILE_UNKNOWN_VALUE,
  type ProfileFieldDefinition,
} from "@/lib/profile-fields";
import { updateBasicFieldVisibility } from "./actions";

type SaveState = "idle" | "waiting" | "saving" | "saved" | "error";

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
  const initialValue = rawValue === null || rawValue === undefined ? "" : String(rawValue);
  const [value, setValue] = useState(initialValue);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestValue = useRef(value);
  const savedValue = useRef(initialValue);
  const inFlight = useRef(false);
  const supabase = useRef(createClient());

  const currentVisibility = visibility[field.id] === "public" ? "public" : "private";
  const isKnownOption = (field.options?.includes(value) ?? true) || value === PROFILE_UNKNOWN_VALUE;

  async function saveLatestValue() {
    if (inFlight.current) {
      timer.current = setTimeout(() => void saveLatestValue(), 150);
      return;
    }
    const nextValue = latestValue.current;
    if (nextValue === savedValue.current) return;
    inFlight.current = true;
    setSaveState("saving");

    let payload: string | number | null = nextValue.trim() || null;
    if (field.type === "number" && nextValue.trim()) payload = Number(nextValue);

    const { error } = await supabase.current.rpc("update_my_profile_field", {
      p_field_id: field.id,
      p_value: payload,
    });

    inFlight.current = false;
    if (error) {
      setSaveState("error");
      return;
    }

    savedValue.current = nextValue;
    if (latestValue.current !== nextValue) {
      setSaveState("waiting");
      timer.current = setTimeout(() => void saveLatestValue(), 150);
    } else {
      setSaveState("saved");
    }
  }

  useEffect(() => {
    latestValue.current = value;
    if (value === savedValue.current) {
      setSaveState("idle");
      return;
    }

    setSaveState("waiting");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveLatestValue(), 750);

    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, field.id, field.type]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function retrySave() {
    setSaveState("waiting");
    const nextValue = latestValue.current;
    let payload: string | number | null = nextValue.trim() || null;
    if (field.type === "number" && nextValue.trim()) payload = Number(nextValue);
    void supabase.current.rpc("update_my_profile_field", {
      p_field_id: field.id,
      p_value: payload,
    }).then(({ error }) => {
      if (error) setSaveState("error");
      else {
        savedValue.current = nextValue;
        setSaveState("saved");
      }
    });
  }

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
              onChange={(event) => setValue(event.target.value)}
              aria-label={field.label}
            >
              {!field.required && <option value="">Não informado</option>}
              {value && !isKnownOption && <option value={value}>{value} (valor atual)</option>}
              {!field.required && <option value={PROFILE_UNKNOWN_VALUE}>Não sei</option>}
              {field.options?.map((option) => <option value={option} key={option}>{option}</option>)}
            </select>
          ) : (
            <input
              id={`profile-${field.id}`}
              type={field.type}
              value={value}
              onChange={(event) => setValue(event.target.value)}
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
            <small className={`profile-field-save-state ${saveState}`} aria-live="polite">
              {saveState === "waiting" ? "Aguardando…" :
               saveState === "saving" ? "Salvando…" :
               saveState === "saved" ? "Salvo" :
               saveState === "error" ? "Falha ao salvar" : ""}
            </small>
            {saveState === "error" && <button type="button" className="profile-field-retry" onClick={retrySave}>Tentar novamente</button>}
          </div>
        </div>
        <div className="profile-field-privacy">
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
      </div>
    </article>
  );
}
