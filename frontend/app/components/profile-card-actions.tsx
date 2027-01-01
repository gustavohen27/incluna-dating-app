"use client";

type ProfileCardActionsProps = {
  onPass: () => void;
  onSuperLike: () => void;
  onLike: () => void;
  onMessage: () => void;
  disabled?: boolean;
  passDisabled?: boolean;
  superLikeDisabled?: boolean;
  likeDisabled?: boolean;
  messageDisabled?: boolean;
  compact?: boolean;
};

function ActionIcon({ kind }: { kind: "pass" | "super" | "like" | "message" }) {
  if (kind === "pass") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>;
  if (kind === "super") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" /></svg>;
  if (kind === "like") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.8c0 5-8.8 11-8.8 11s-8.8-6-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 18-8-7 18-3.5-7.5L3 11Z" /><path d="m10.5 13.5 4-4" /></svg>;
}

export function ProfileCardActions({ onPass, onSuperLike, onLike, onMessage, disabled = false, passDisabled = false, superLikeDisabled = false, likeDisabled = false, messageDisabled = false, compact = false }: ProfileCardActionsProps) {
  const actions = [
    { kind: "pass" as const, label: "Pass", callback: onPass, actionDisabled: passDisabled },
    { kind: "super" as const, label: "Super Like", callback: onSuperLike, actionDisabled: superLikeDisabled },
    { kind: "like" as const, label: "Like", callback: onLike, actionDisabled: likeDisabled },
    { kind: "message" as const, label: "Message", callback: onMessage, actionDisabled: messageDisabled },
  ];
  return (
    <div className={"profile-card-actions profile-card-actions-standard" + (compact ? " is-compact" : "")} aria-label="Profile actions">
      {actions.map(({ kind, label, callback, actionDisabled }) => (
        <button key={kind} className={"profile-action-circle profile-action-" + (kind === "super" ? "super-like" : kind)} type="button"
          onClick={callback} disabled={disabled || actionDisabled} aria-label={label} title={label}>
          <ActionIcon kind={kind} />
        </button>
      ))}
    </div>
  );
}
