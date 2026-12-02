import test from "node:test";
import assert from "node:assert/strict";
import { isPasswordValid } from "./password-policy.ts";

test("accepts a password meeting all configured Supabase requirements", () => {
  assert.equal(isPasswordValid("Incluna!2026abc"), true);
});

test("rejects passwords that are too short", () => {
  assert.equal(isPasswordValid("In!2abc"), false);
});

test("rejects a password without lowercase letters", () => {
  assert.equal(isPasswordValid("INCLUNA!2026"), false);
});

test("rejects a password without uppercase letters", () => {
  assert.equal(isPasswordValid("incluna!2026"), false);
});

test("rejects a password without digits", () => {
  assert.equal(isPasswordValid("Incluna!senhaabc"), false);
});

test("rejects a password without symbols", () => {
  assert.equal(isPasswordValid("InclunaSenha2026"), false);
});
