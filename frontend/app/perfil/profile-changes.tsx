"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_FIELDS, PROFILE_UNKNOWN_VALUE } from "@/lib/profile-fields";

type ProfilePhotoSetting = { id: number; isPublic: boolean; position: number };

type ChangeContextValue = {
  values: Record<string, string>;
  visibility: Record<string, string>;
  isDiscoverable: boolean;
  photoSettings: ProfilePhotoSetting[];
  setPhotoVisibility: (photoId: number, value: boolean) => void;
  setPrimaryPhoto: (photoId: number) => void;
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
  photoSettings: initialPhotoSettings,
  children,
}: {
  profileData: Record<string, unknown>;
  visibility: Record<string, string>;
  isDiscoverable: boolean;
  photoSettings: ProfilePhotoSetting[];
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
  const [photoSettings, setPhotoSettings] = useState(initialPhotoSettings);
  const [savedPhotoSettings, setSavedPhotoSettings] = useState(initialPhotoSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");

  // router.refresh() can update the server-rendered gallery without remounting
  // this provider. Reconcile the authoritative photo records so newly uploaded
  // photos can be changed immediately, without requiring a full page reload.
  useEffect(() => {
    setPhotoSettings(initialPhotoSettings);
    setSavedPhotoSettings(initialPhotoSettings);
  }, [initialPhotoSettings]);

  useEffect(() => {
    function handleLocationUpdated(event: Event) {
      const detail = (event as CustomEvent<{ city?: string }>).detail;
      if (!detail?.city) return;
      setValues((current) => ({ ...current, "basics.city": detail.city ?? "" }));
      setSavedValues((current) => ({ ...current, "basics.city": detail.city ?? "" }));
    }
    window.addEventListener("incluna:profile-location-updated", handleLocationUpdated);
    return () => window.removeEventListener("incluna:profile-location-updated", handleLocationUpdated);
  }, []);

  const isDirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(savedValues)
      || JSON.stringify(fieldVisibility) !== JSON.stringify(savedVisibility)
      || discoverable !== savedDiscoverable
      || JSON.stringify(photoSettings) !== JSON.stringify(savedPhotoSettings),
    [values, savedValues, fieldVisibility, savedVisibility, discoverable, savedDiscoverable, photoSettings, savedPhotoSettings],
  );

  const setFieldValue = useCallback((fieldId: string, value: string) => {
    setValues((current) => ({ ...current, [fieldId]: value }));
    if (fieldId === "basics.sexuality" && value.trim() === "") {
      setFieldVisibilityState((current) => ({ ...current, [fieldId]: "private" }));
    }
    setStatus("There are changes waiting to be saved.");
  }, []);

  const setFieldVisibility = useCallback((fieldId: string, value: "public" | "private") => {
    setFieldVisibilityState((current) => ({ ...current, [fieldId]: value }));
    setStatus("There are changes waiting to be saved.");
  }, []);

  const setDiscoverable = useCallback((value: boolean) => {
    setDiscoverableState(value);
    setStatus("There are changes waiting to be saved.");
  }, []);

  const setPhotoVisibility = useCallback((photoId: number, value: boolean) => {
    setPhotoSettings((current) => current.map((photo) => photo.id === photoId ? { ...photo, isPublic: value } : photo));
    setStatus("There are changes waiting to be saved.");
  }, []);

  const setPrimaryPhoto = useCallback((photoId: number) => {
    setPhotoSettings((current) => {
      const sorted = [...current].sort((a, b) => a.position - b.position);
      const selectedIndex = sorted.findIndex((photo) => photo.id === photoId);
      if (selectedIndex <= 0) return current;
      const first = sorted[0];
      const selected = sorted[selectedIndex];
      sorted[0] = { ...selected, position: first.position };
      sorted[selectedIndex] = { ...first, position: selected.position };
      return sorted;
    });
    setStatus("There are changes waiting to be saved.");
  }, []);

  const save = useCallback(async () => {
    if (!isDirty || isSaving) return;

    if (discoverable) {
      // Location is optional; Discover only requires a valid, public name and age.
      const requiredIds = ["basics.display_name", "basics.age"];
      for (const id of requiredIds) {
        if (!values[id]?.trim()) {
          setStatus("Enter your name and age before enabling Discover.");
          return;
        }
      }
    }

    const pendingValues: Record<string, string | number | null> = {};
    for (const field of PROFILE_FIELDS) {
      if (field.id === "basics.sexuality" || values[field.id] === savedValues[field.id]) continue;
      const raw = values[field.id] ?? "";
      pendingValues[field.id] = raw.trim() === ""
        ? null
        : field.type === "number" ? Number(raw) : raw.trim();
    }

    const sexualityChanged = values["basics.sexuality"] !== savedValues["basics.sexuality"];
    const pendingVisibility: Record<string, string> = {};
    for (const [fieldId, value] of Object.entries(fieldVisibility)) {
      if (fieldId === "basics.sexuality" && !values[fieldId]?.trim()) continue;
      if (value !== savedVisibility[fieldId]) pendingVisibility[fieldId] = value;
    }
    // The consent RPC resets sexuality to private when its value changes.
    // Reapply the owner's current choice in the same transaction.
    if (sexualityChanged && values["basics.sexuality"]?.trim()) {
      pendingVisibility["basics.sexuality"] = fieldVisibility["basics.sexuality"] === "public" ? "public" : "private";
    }
    setIsSaving(true);
    setStatus("Saving all changes...");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("save_my_profile_changes_with_sexuality", {
        p_values: pendingValues,
        p_visibility: pendingVisibility,
        p_is_discoverable: discoverable,
        p_photos: photoSettings.map((photo) => ({ id: photo.id, is_public: photo.isPublic, position: photo.position })),
        p_update_sexuality: sexualityChanged,
        p_sexuality: values["basics.sexuality"]?.trim() || null,
      });
      if (error) {
        setStatus(error.message.includes("Name and age")
          ? "To appear in Discover, your name, age, and city must be filled in and public."
          : "Could not save. No changes were applied.");
        return;
      }
      setSavedValues(values);
      setSavedVisibility(fieldVisibility);
      setSavedDiscoverable(discoverable);
      setSavedPhotoSettings(photoSettings);
      setStatus("Changes saved successfully.");
    } catch {
      setStatus("Could not save. No changes were applied.");
    } finally {
      setIsSaving(false);
    }
  }, [isDirty, isSaving, values, savedValues, fieldVisibility, savedVisibility, discoverable, photoSettings]);

  const contextValue = useMemo(() => ({
    values,
    visibility: fieldVisibility,
    isDiscoverable: discoverable,
    photoSettings,
    setPhotoVisibility,
    setPrimaryPhoto,
    setFieldValue,
    setFieldVisibility,
    setDiscoverable,
    isDirty,
    isSaving,
    status,
    save,
  }), [values, fieldVisibility, discoverable, setFieldValue, setFieldVisibility, setDiscoverable, photoSettings, setPhotoVisibility, setPrimaryPhoto, isDirty, isSaving, status, save]);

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
        <span className="eyebrow">PRIVACY CONTROLS</span>
        <h2 id="profile-discovery-visibility-title">Appear in Discover</h2>
        <p>When enabled, your profile can be discovered. Your name, age, and city must each be filled in and public. All other fields and photos keep their own settings.</p>
      </div>
      <button
        type="button"
        className={"visibility-switch " + (isDiscoverable ? "public" : "private")}
        role="switch"
        aria-checked={isDiscoverable}
        onClick={() => setDiscoverable(!isDiscoverable)}
        disabled={isSaving}
        aria-label="Allow my profile to appear in Discover"
      >
        <span className="visibility-switch-option private-option">Private</span>
        <span className="visibility-switch-option public-option">Public</span>
        <span className="visibility-switch-thumb" aria-hidden="true" />
      </button>
      <div className="profile-batch-save">
        <p role="status" aria-live="polite">{status || (isDirty ? "There are unsaved changes." : "All changes are saved.")}</p>
        <button type="button" onClick={() => void save()} disabled={!isDirty || isSaving}>
          {isSaving ? "Saving..." : "Save changes"}
        </button>
      </div>
    </section>
  );
}
