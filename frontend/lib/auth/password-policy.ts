import { MIN_PASSWORD_LENGTH } from "./constants.ts";

// Keep this set aligned with Supabase Auth's documented allowed password symbols.
const SUPABASE_ALLOWED_SYMBOLS = "!@#$%^&*()_+-=[]{};':\"\\|<>?,./`~";

export const PASSWORD_REQUIREMENTS = [
  `At least ${MIN_PASSWORD_LENGTH} characters`,
  "one lowercase letter",
  "one uppercase letter",
  "one digit",
  "one symbol allowed by Supabase",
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
  "Use at least 12 characters, including one lowercase letter, one uppercase letter, one digit, and one symbol (such as !, @, #, or ?).";
