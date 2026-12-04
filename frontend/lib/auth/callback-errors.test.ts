import test from "node:test";
import assert from "node:assert/strict";
import { classifyAuthCallbackError } from "./callback-errors.ts";

test("identifies expired recovery links from Supabase error codes", () => {
  assert.equal(classifyAuthCallbackError(["otp_expired"]), "expired");
  assert.equal(classifyAuthCallbackError(["The token has expired"]), "expired");
});

test("identifies invalid or already-used callback tokens", () => {
  assert.equal(classifyAuthCallbackError(["otp_already_used"]), "invalid");
  assert.equal(classifyAuthCallbackError(["access_denied"]), "invalid");
});

test("does not mislabel unknown callback failures as expired", () => {
  assert.equal(classifyAuthCallbackError(["server_error"]), "generic");
  assert.equal(classifyAuthCallbackError([]), "generic");
});
