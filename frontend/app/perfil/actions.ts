"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS_BY_ID } from "@/lib/profile-fields";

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
