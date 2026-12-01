"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS_BY_ID } from "@/lib/profile-fields";
import { PHOTO_CONSENT_VERSION } from "@/lib/auth/constants";

export async function updateBasicFieldVisibility(formData: FormData) {
  const fieldId = String(formData.get("field_id") ?? "");
  const visibility = String(formData.get("visibility") ?? "");

  if (!PROFILE_FIELDS_BY_ID.has(fieldId) || !["public", "private"].includes(visibility)) {
    redirect("/perfil?error=validation");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { error } = await supabase.rpc("update_my_visibility", {
    p_settings: { [fieldId]: visibility },
  });

  if (error) redirect("/perfil?error=save");

  revalidatePath("/perfil");
  redirect("/perfil?saved=1");
}


export async function updateProfileField(formData: FormData) {
  const fieldId = String(formData.get("field_id") ?? "");
  const rawValue = String(formData.get("value") ?? "").trim();
  const field = PROFILE_FIELDS_BY_ID.get(fieldId);

  if (!field) redirect("/perfil?error=validation");

  let value: string | number | null = rawValue || null;

  if (field.required && value === null) {
    redirect("/perfil?error=validation");
  }

  if (field.type === "number") {
    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < (field.min ?? 0) || parsed > (field.max ?? 100)) {
      redirect("/perfil?error=validation");
    }
    value = parsed;
  } else if (field.type === "text") {
    if (value !== null && (
      value.length < (field.min ?? 1) ||
      value.length > (field.max ?? 200)
    )) {
      redirect("/perfil?error=validation");
    }
  } else if (field.type === "select") {
    if (value !== null && (typeof value !== "string" || (value !== "Don't know" && !field.options?.includes(value)))) {
      redirect("/perfil?error=validation");
    }
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { error } = await supabase.rpc("update_my_profile_field", {
    p_field_id: fieldId,
    p_value: value,
  });

  if (error) redirect("/perfil?error=save");

  revalidatePath("/perfil");
  redirect("/perfil?saved=1");
}


export async function updatePhotoVisibility(formData: FormData) {
  const photoIdRaw = String(formData.get("photo_id") ?? "");
  const isPublicRaw = String(formData.get("is_public") ?? "");

  if (!/^[0-9]+$/.test(photoIdRaw) || !["true", "false"].includes(isPublicRaw)) {
    redirect("/perfil?photo_error=visibility");
  }

  const photoId = Number(photoIdRaw);
  if (!Number.isSafeInteger(photoId) || photoId < 1) {
    redirect("/perfil?photo_error=visibility");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError || !profile) redirect("/perfil?photo_error=visibility");

  const { data: updatedPhoto, error } = await supabase
    .from("profile_photos")
    .update({ is_public: isPublicRaw === "true" })
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .select("id")
    .maybeSingle();

  if (error || !updatedPhoto) redirect("/perfil?photo_error=visibility");

  revalidatePath("/perfil");
  redirect("/perfil?saved=1");
}


export async function grantPhotoConsentForUpload(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false };

  const { error } = await supabase.rpc("record_profile_consent", {
    p_consent_type: "photos",
    p_granted: true,
    p_version: PHOTO_CONSENT_VERSION,
  });
  if (error) return { ok: false };

  revalidatePath("/perfil");
  return { ok: true };
}

export async function setPhotoConsent(formData: FormData) {
  const grantedRaw = String(formData.get("granted") ?? "");
  if (!["true", "false"].includes(grantedRaw)) redirect("/perfil?photo_error=consent");
  const granted = grantedRaw === "true";

  if (granted && (
    formData.get("ownership_confirmed") !== "yes" ||
    formData.get("processing_consent") !== "yes"
  )) {
    redirect("/perfil?photo_error=consent");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { error } = await supabase.rpc("record_profile_consent", {
    p_consent_type: "photos",
    p_granted: granted,
    p_version: granted ? PHOTO_CONSENT_VERSION : null,
  });

  if (error) redirect("/perfil?photo_error=consent");
  revalidatePath("/perfil");
  redirect(granted ? "/perfil?photo_consent=active" : "/perfil?photo_consent=revoked");
}

export async function deleteProfilePhoto(formData: FormData) {
  const photoIdRaw = String(formData.get("photo_id") ?? "");
  if (!/^[0-9]+$/.test(photoIdRaw)) redirect("/perfil?photo_error=delete");
  const photoId = Number(photoIdRaw);
  if (!Number.isSafeInteger(photoId) || photoId < 1) {
    redirect("/perfil?photo_error=delete");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError || !profile) redirect("/perfil?photo_error=delete");

  const { data: photo, error: photoError } = await supabase
    .from("profile_photos")
    .select("id, path")
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .maybeSingle();
  if (photoError || !photo || !photo.path.startsWith(user.id + "/")) {
    redirect("/perfil?photo_error=delete");
  }

  // Remove the private object first. If the metadata delete fails, retrying is
  // safe because Storage removal of an already absent path is idempotent.
  const { error: storageError } = await supabase.storage
    .from("photos")
    .remove([photo.path]);
  if (storageError) redirect("/perfil?photo_error=delete");

  const { data: deletedPhoto, error: deleteError } = await supabase
    .from("profile_photos")
    .delete()
    .eq("id", photoId)
    .eq("profile_id", profile.id)
    .select("id")
    .maybeSingle();
  if (deleteError || !deletedPhoto) redirect("/perfil?photo_error=delete");

  revalidatePath("/perfil");
  redirect("/perfil?photo_deleted=1");
}


export async function setPrimaryProfilePhoto(formData: FormData) {
  const photoIdRaw = String(formData.get("photo_id") ?? "");
  if (!/^[0-9]+$/.test(photoIdRaw)) redirect("/perfil?photo_error=primary");
  const photoId = Number(photoIdRaw);
  if (!Number.isSafeInteger(photoId) || photoId < 1) {
    redirect("/perfil?photo_error=primary");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { error } = await supabase.rpc("set_my_primary_profile_photo", {
    p_photo_id: photoId,
  });

  if (error) redirect("/perfil?photo_error=primary");
  revalidatePath("/perfil");
  redirect("/perfil?photo_primary=1");
}
