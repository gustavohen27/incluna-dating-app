import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { ProfileFieldEditor } from "./profile-field-editor";
import { ProfileChangesPanel, ProfileChangesProvider } from "./profile-changes";
import { ProfilePhotoGallery } from "./profile-photo-gallery";
import { PROFILE_GROUPS } from "@/lib/profile-fields";
import { setPhotoConsent, updateProfileBio } from "./actions";
import { ProfileLocationPicker } from "@/app/components/profile-location-picker";




export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; photo_error?: string; photo_consent?: string; photo_deleted?: string; photo_primary?: string; location_error?: string; bio_error?: string; bio_saved?: string; sexuality_error?: string; sexuality_saved?: string; sexuality_revoked?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");

  if (profileError) {
    console.error("Could not securely load your profile", {
      code: profileError.code,
      message: profileError.message,
      details: profileError.details,
      hint: profileError.hint,
    });
    throw new Error("Could not securely load your profile. Check the server log for the database error details.");
  }
  const profile = (profileRows ?? [])[0] as {
    id: number;
    data: Record<string, unknown> | null;
    visibility: Record<string, string> | null;
    is_discoverable: boolean | null;
    is_verified: boolean | null;
  } | undefined;
  if (!profile) redirect("/onboarding");

  const profileData = (profile.data ?? {}) as Record<string, unknown>;
  const visibility = (profile.visibility ?? {}) as Record<string, string>;
  const { data: photoRows, error: photosError } = await supabase
    .from("profile_photos")
    .select("id, path, is_public, position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });

  if (photosError) throw new Error("Could not securely load your photos.");

  const { data: photoConsentActive, error: photoConsentError } = await supabase.rpc("has_active_photo_consent");
  if (photoConsentError) throw new Error("Could not verify photo consent.");

  const { data: savedLocationRows, error: savedLocationError } = await supabase.rpc("get_my_profile_location");
  if (savedLocationError) throw new Error("Could not load your saved location.");
  const savedLocation = ((savedLocationRows ?? []) as Array<{ city: string; state: string; country_code: string; source: "gps" | "manual" }>)[0] ?? null;
  const savedCountryName = savedLocation?.country_code
    ? new Intl.DisplayNames(["en"], { type: "region" }).of(savedLocation.country_code) ?? savedLocation.country_code
    : "Brazil";


  const photos = (photoRows ?? []).map((photo) => ({
    id: photo.id as number,
    path: photo.path as string,
    isPublic: photo.is_public as boolean,
    position: photo.position as number,
    url: `/api/profile-photos/${photo.id}`,
  }));
  const gallerySlots = Array.from({ length: 6 }, (_, index) => photos[index] ?? null);

  return (
    <ProfileChangesProvider profileData={profileData} visibility={visibility} isDiscoverable={profile.is_discoverable === true} photoSettings={photos.map((photo) => ({ id: photo.id, isPublic: photo.isPublic, position: photo.position }))}>
    <main className="auth-page profile-page">
      <section className="auth-card auth-card-wide profile-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Back to Discover" title="Back to Discover"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">YOUR SPACE, YOUR CHOICES</span>
        <h1>My Profile {profile.is_verified === true && <span className="profile-verified-badge" title="Email verified">✓ Verified</span>}</h1>
        <div className="profile-preview-actions"><Link className="profile-preview-link" href="/perfil/visualizar">View my profile ↗</Link></div>
        <p className="auth-description">
          Organize your information by category and choose what can be shared with others. Everything starts private.
        </p>
        <ProfileChangesPanel />
        {params.location_error === "save" && <p className="auth-error" role="alert">Your profile was created, but the location could not be saved. Please set it up again below.</p>}
        {params.saved === "1" && <p className="profile-success" role="status">Changes saved.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">The value entered is not valid for this field.</p>}
        {params.error === "save" && <p className="auth-error" role="alert">Could not save. No changes were confirmed.</p>}
        {params.photo_error === "visibility" && <p className="auth-error" role="alert">Could not change photo privacy. Make sure photo consent is active.</p>}
        {params.photo_error === "delete" && <p className="auth-error" role="alert">Could not delete the photo. Please try again.</p>}
        {params.photo_error === "consent" && <p className="auth-error" role="alert">Could not update consent. No changes were confirmed.</p>}
        {params.photo_consent === "active" && <p className="profile-success" role="status">Consent recorded. Your photos will remain private until you make each one public.</p>}
        {params.photo_consent === "revoked" && photoConsentActive !== true && <p className="profile-success" role="status">Consent revoked. All your photos have been made private.</p>}
        {params.photo_deleted === "1" && <p className="profile-success" role="status">Photo deleted.</p>}
        {params.photo_primary === "1" && <p className="profile-success" role="status">Main photo updated.</p>}
        {params.photo_error === "primary" && <p className="auth-error" role="alert">Could not set this photo as the main photo. Refresh the page and try again.</p>}

        <section className="profile-photos-section" aria-labelledby="profile-photos-title">
          <div className="profile-section-heading">
            <div>
              <span className="eyebrow">YOUR GALLERY</span>
              <h2 id="profile-photos-title">Profile photos</h2>
            </div>
            <span className="profile-section-count">{photos.length} / 6</span>
          </div>
          <ProfilePhotoGallery photos={photos} consentActive={photoConsentActive === true} />
          <p className="profile-photo-note">
            Images are converted to JPEG, resized, and stripped of metadata before upload. The six-photo limit and consent requirement are also enforced by the backend. Photo viewing checks your session and permissions on every request, without generating shareable URLs.
          </p>
          {photoConsentActive === true && (
            <div className="profile-photo-consent-footer">
              <p>Consent active · your photos remain private until you make them public.</p>
              <form action={setPhotoConsent}>
                <input type="hidden" name="granted" value="false" />
                <button type="submit" className="profile-photo-consent-revoke">Revoke consent</button>
              </form>
            </div>
          )}
        </section>

        <section className="profile-bio-section" aria-labelledby="profile-bio-title">
          <span className="eyebrow">ABOUT YOU</span>
          <h2 id="profile-bio-title">Bio</h2>
          <p>Introduce yourself in your own words. You can use up to 500 characters and choose whether it appears on your public profile.</p>
          {params.bio_error === "validation" && <p className="auth-error" role="alert">Your bio must be 500 characters or fewer and cannot contain control characters.</p>}
          {params.bio_error === "save" && <p className="auth-error" role="alert">Could not save your bio. Please try again.</p>}
          {params.bio_saved === "1" && <p className="profile-success" role="status">Bio saved.</p>}
        {params.sexuality_error === "consent" && <p className="auth-error" role="alert">Choose an option and explicitly confirm consent before saving.</p>}
        {params.sexuality_error === "save" && <p className="auth-error" role="alert">Could not save the sexuality field or its consent record.</p>}
        {params.sexuality_saved === "1" && <p className="profile-success" role="status">Sexuality saved. It remains private until you choose Public.</p>}
        {params.sexuality_revoked === "1" && <p className="profile-success" role="status">Consent revoked and sexuality removed from your profile.</p>}
          <form action={updateProfileBio} className="profile-bio-form">
            <textarea name="bio" defaultValue={typeof profileData.Bio === "string" ? profileData.Bio : ""} maxLength={500} rows={5} placeholder="Tell people a little about yourself..." aria-label="Profile bio" />
            <label className="profile-bio-visibility">
              <input type="checkbox" name="bio_public" defaultChecked={visibility["profile.bio"] === "public"} />
              <span>Show my bio on my public profile</span>
            </label>
            <button type="submit">Save bio</button>
          </form>
        </section>

        <ProfileLocationPicker mode="profile" initialCity={savedLocation?.city ?? ""} initialState={savedLocation?.state ?? ""} initialCountryCode={savedLocation?.country_code ?? "BR"} initialCountryName={savedCountryName} initialSource={savedLocation?.source ?? null} />

        <div className="profile-groups">
          {PROFILE_GROUPS.map((group) => (
            <details className="profile-group" key={group.title}>
              <summary className="profile-group-heading">
                <span><span className="eyebrow">CATEGORY</span><strong>{group.title}</strong></span>
                <span className="profile-chevron" aria-hidden="true">⌄</span>
              </summary>
              {"subgroups" in group ? (
                <div className="profile-subgroups">
                  {group.subgroups.map((subgroup) => (
                    <details className="profile-subgroup" key={subgroup.title}>
                      <summary><span>{subgroup.title}</span><span className="profile-chevron" aria-hidden="true">⌄</span></summary>
                      <div className="profile-fields">
                        {subgroup.fields.map((field) => (
                          <ProfileFieldEditor key={field.id} field={field} />
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="profile-fields">
                  {group.fields.map((field) => (
                    <ProfileFieldEditor key={field.id} field={field} />
                  ))}
                </div>
              )}
            </details>
          ))}
        </div>

        <p className="profile-privacy-note">
          Some sensitive profile fields require explicit authorization before they can be stored or displayed. Making a field public does not guarantee it will appear in Discover: the backend must also authorize it.
        </p>
        <div className="profile-account-actions">
          <form action={signOut} className="onboarding-signout">
            <button type="submit">Sign out</button>
          </form>
          <Link href="/configuracoes" className="profile-settings-link" aria-label="Open settings" title="Settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.527-.94 3.31.842 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.527-.842 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.527.94-3.31-.842-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.527.842-3.31 2.37-2.37.996.613 2.296.07 2.572-1.065z" />
              <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
          </Link>
        </div>
      </section>
    </main>
    </ProfileChangesProvider>
  );
}
