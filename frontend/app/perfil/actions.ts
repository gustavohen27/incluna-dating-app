"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const ALLOWED_FIELDS = new Set([
  "basics.display_name",
  "basics.age",
  "basics.city",
  "basics.looking_for",
  "basics.relationship_status",
]);

export async function updateBasicFieldVisibility(formData: FormData) {
  const fieldId = String(formData.get("field_id") ?? "");
  const visibility = String(formData.get("visibility") ?? "");

  if (!ALLOWED_FIELDS.has(fieldId) || !["public", "private"].includes(visibility)) {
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
