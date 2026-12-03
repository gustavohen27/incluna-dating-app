import Link from "next/link";
import { PROFILE_GROUPS, type ProfileFieldDefinition } from "@/lib/profile-fields";

type ProfilePhoto = { src: string; label: string };
type ProfileViewerProps = {
  name: string;
  age?: string | number | null;
  city?: string | null;
  fields: Array<{ field: ProfileFieldDefinition; value: string | number; visibility?: "public" | "private" }>;
  photos: ProfilePhoto[];
  ownProfile: boolean;
};

export function ProfileViewer({ name, age, city, fields, photos, ownProfile }: ProfileViewerProps) {
  const grouped = PROFILE_GROUPS.map((group) => {
    const all = "subgroups" in group ? group.subgroups.flatMap((item) => item.fields) : group.fields;
    return { title: group.title, fields: all.flatMap((field) => {
      const found = fields.find((entry) => entry.field.id === field.id);
      return found ? [found] : [];
    }) };
  }).filter((group) => group.fields.length > 0);

  return (
    <main className="profile-view-page">
      <header className="profile-view-top">
        <Link className="auth-brand" href="/">incluna</Link>
        <div className="profile-view-top-actions">
          {ownProfile && <Link className="profile-preview-link" href="/perfil">Editar perfil</Link>}
          <Link className="profile-back" href={ownProfile ? "/perfil" : "/"} aria-label="Voltar">←</Link>
        </div>
      </header>
      <section className="profile-view-card">
        <div className="profile-view-heading">
          <span className="eyebrow">{ownProfile ? "VISUALIZAÇÃO DO SEU PERFIL" : "PERFIL"}</span>
          <h1>{name}{age !== null && age !== undefined && age !== "" ? ", " + age : ""}</h1>
          {city && <p>{city}</p>}
          {ownProfile && <p className="profile-view-note">Esta visualização inclui também informações privadas, identificadas individualmente.</p>}
        </div>
        {photos.length > 0 ? (
          <div className="profile-view-photos">
            {photos.map((photo, index) => <figure key={photo.src}><img src={photo.src} alt={photo.label} /><figcaption>Foto {index + 1}</figcaption></figure>)}
          </div>
        ) : <p className="profile-view-empty">Nenhuma foto disponível para visualização.</p>}
        <div className="profile-view-groups">
          {grouped.map((group) => <section className="profile-view-group" key={group.title}>
            <h2>{group.title}</h2>
            <div className="profile-view-fields">
              {group.fields.map(({ field, value, visibility }) => <article className="profile-view-field" key={field.id}>
                <div><span>{field.label}</span><strong>{String(value)}</strong></div>
                {ownProfile && <small className={visibility === "public" ? "is-public" : "is-private"}>{visibility === "public" ? "Público" : "Privado"}</small>}
              </article>)}
            </div>
          </section>)}
        </div>
      </section>
    </main>
  );
}
