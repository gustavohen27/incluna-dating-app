"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_FIELDS, PROFILE_UNKNOWN_VALUE } from "@/lib/profile-fields";

type ChangeContextValue = {
  values: Record<string, string>;
  visibility: Record<string, string>;
  isDiscoverable: boolean;
  setFieldValue: (fieldId: string, value: string) => void;
  setFieldVisibility: (fieldId: string, value: "public" | "private") => void;
  setDiscoverable: (value: boolean) => void;
  isDirty: boolean;
  isSaving: boolean;
  status: string;
  save: () => Promise<void>;
};

const ProfileChangesContext = createContext<ChangeContextValue | null>(null);

function toInputValue(value: unknown): string {
  if (value === null || value === undefined || value === PROFILE_UNKNOWN_VALUE) return "";
  return String(value);
}

export function ProfileChangesProvider({
  profileData,
  visibility,
  isDiscoverable,
  children,
}: {
  profileData: Record<string, unknown>;
  visibility: Record<string, string>;
  isDiscoverable: boolean;
  children: ReactNode;
}) {
  const initialValues = useMemo(() => Object.fromEntries(
    PROFILE_FIELDS.map((field) => [field.id, toInputValue(profileData[field.key])]),
  ), [profileData]);
  const [values, setValues] = useState(initialValues);
  const [savedValues, setSavedValues] = useState(initialValues);
  const [fieldVisibility, setFieldVisibilityState] = useState(visibility);
  const [savedVisibility, setSavedVisibility] = useState(visibility);
  const [discoverable, setDiscoverableState] = useState(isDiscoverable);
  const [savedDiscoverable, setSavedDiscoverable] = useState(isDiscoverable);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");

  const isDirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(savedValues)
      || JSON.stringify(fieldVisibility) !== JSON.stringify(savedVisibility)
      || discoverable !== savedDiscoverable,
    [values, savedValues, fieldVisibility, savedVisibility, discoverable, savedDiscoverable],
  );

  const setFieldValue = useCallback((fieldId: string, value: string) => {
    setValues((current) => ({ ...current, [fieldId]: value }));
    setStatus("Há alterações aguardando salvamento.");
  }, []);

  const setFieldVisibility = useCallback((fieldId: string, value: "public" | "private") => {
    setFieldVisibilityState((current) => ({ ...current, [fieldId]: value }));
    setStatus("Há alterações aguardando salvamento.");
  }, []);

  const setDiscoverable = useCallback((value: boolean) => {
    setDiscoverableState(value);
    setStatus("Há alterações aguardando salvamento.");
  }, []);

  const save = useCallback(async () => {
    if (!isDirty || isSaving) return;

    if (discoverable) {
      const requiredIds = ["basics.display_name", "basics.age", "basics.city"];
      for (const id of requiredIds) {
        if (!values[id]?.trim()) {
          setStatus("Preencha nome, idade e cidade antes de ativar a descoberta.");
          return;
        }
      }
    }

    const pendingValues: Record<string, string | number | null> = {};
    for (const field of PROFILE_FIELDS) {
      if (values[field.id] === savedValues[field.id]) continue;
      const raw = values[field.id] ?? "";
      pendingValues[field.id] = raw.trim() === ""
        ? null
        : field.type === "number" ? Number(raw) : raw.trim();
    }

    const pendingVisibility: Record<string, string> = {};
    for (const [fieldId, value] of Object.entries(fieldVisibility)) {
      if (value !== savedVisibility[fieldId]) pendingVisibility[fieldId] = value;
    }

    setIsSaving(true);
    setStatus("Salvando todas as alterações...");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("save_my_profile_changes", {
        p_values: pendingValues,
        p_visibility: pendingVisibility,
        p_is_discoverable: discoverable,
      });
      if (error) {
        setStatus(error.message.includes("Name, age and city")
          ? "Para aparecer na descoberta, nome, idade e cidade precisam estar preenchidos e públicos."
          : "Não foi possível salvar. Nenhuma alteração foi aplicada.");
        return;
      }
      setSavedValues(values);
      setSavedVisibility(fieldVisibility);
      setSavedDiscoverable(discoverable);
      setStatus("Alterações salvas com sucesso.");
    } catch {
      setStatus("Não foi possível salvar. Nenhuma alteração foi aplicada.");
    } finally {
      setIsSaving(false);
    }
  }, [isDirty, isSaving, values, savedValues, fieldVisibility, savedVisibility, discoverable]);

  const contextValue = useMemo(() => ({
    values,
    visibility: fieldVisibility,
    isDiscoverable: discoverable,
    setFieldValue,
    setFieldVisibility,
    setDiscoverable,
    isDirty,
    isSaving,
    status,
    save,
  }), [values, fieldVisibility, discoverable, setFieldValue, setFieldVisibility, setDiscoverable, isDirty, isSaving, status, save]);

  return (
    <ProfileChangesContext.Provider value={contextValue}>
      {children}
    </ProfileChangesContext.Provider>
  );
}

export function useProfileChanges() {
  const value = useContext(ProfileChangesContext);
  if (!value) throw new Error("Profile field editor must be inside ProfileChangesProvider");
  return value;
}

export function ProfileChangesPanel() {
  const { isDiscoverable, setDiscoverable, isDirty, isSaving, status, save } = useProfileChanges();
  return (
    <section className="profile-discovery-visibility" aria-labelledby="profile-discovery-visibility-title">
      <div className="profile-discovery-visibility-copy">
        <span className="eyebrow">CONTROLE DE PRIVACIDADE</span>
        <h2 id="profile-discovery-visibility-title">Aparecer na descoberta</h2>
        <p>Quando ativado, seu perfil poderá ser encontrado. Nome, idade e cidade precisam estar preenchidos e públicos individualmente. Os demais campos e as fotos mantêm suas próprias configurações.</p>
      </div>
      <button
        type="button"
        className={"visibility-switch " + (isDiscoverable ? "public" : "private")}
        role="switch"
        aria-checked={isDiscoverable}
        onClick={() => setDiscoverable(!isDiscoverable)}
        disabled={isSaving}
        aria-label="Permitir que meu perfil apareça na descoberta"
      >
        <span className="visibility-switch-option private-option">Privado</span>
        <span className="visibility-switch-option public-option">Público</span>
        <span className="visibility-switch-thumb" aria-hidden="true" />
      </button>
      <div className="profile-batch-save">
        <p role="status" aria-live="polite">{status || (isDirty ? "Há alterações não salvas." : "Todas as alterações estão salvas.")}</p>
        <button type="button" onClick={() => void save()} disabled={!isDirty || isSaving}>
          {isSaving ? "Salvando..." : "Salvar alterações"}
        </button>
      </div>
    </section>
  );
}
