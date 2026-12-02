import { MIN_PASSWORD_LENGTH } from "./constants.ts";

// Keep this set aligned with Supabase Auth's documented allowed password symbols.
const SUPABASE_ALLOWED_SYMBOLS = "!@#$%^&*()_+-=[]{};':\"\\|<>?,./`~";

export const PASSWORD_REQUIREMENTS = [
  `Pelo menos ${MIN_PASSWORD_LENGTH} caracteres`,
  "uma letra minúscula",
  "uma letra maiúscula",
  "um número",
  "um símbolo permitido pelo Supabase",
] as const;

export function isPasswordValid(password: string): boolean {
  return (
    password.length >= MIN_PASSWORD_LENGTH &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    Array.from(SUPABASE_ALLOWED_SYMBOLS).some((symbol) => password.includes(symbol))
  );
}

export const PASSWORD_HELP_TEXT =
  "Use pelo menos 12 caracteres, incluindo uma letra minúscula, uma maiúscula, um número e um símbolo (como !, @, # ou ?).";
