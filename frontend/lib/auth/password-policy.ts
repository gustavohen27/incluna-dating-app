import { MIN_PASSWORD_LENGTH } from "@/lib/auth/constants";

export const PASSWORD_REQUIREMENTS = [
  `Pelo menos ${MIN_PASSWORD_LENGTH} caracteres`,
  "uma letra minúscula",
  "uma letra maiúscula",
  "um número",
  "um símbolo (por exemplo: !, @, # ou ?)",
] as const;

export function isPasswordValid(password: string): boolean {
  return (
    password.length >= MIN_PASSWORD_LENGTH &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

export const PASSWORD_HELP_TEXT =
  "Use pelo menos 12 caracteres, incluindo uma letra minúscula, uma maiúscula, um número e um símbolo.";
