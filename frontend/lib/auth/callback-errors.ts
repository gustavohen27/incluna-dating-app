export type AuthCallbackErrorReason = "expired" | "invalid" | "generic";

export function classifyAuthCallbackError(values: Array<string | null | undefined>): AuthCallbackErrorReason {
  const normalized = values
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();

  if (/otp_expired|token_expired|expired_token|link_expired|has expired|expired/.test(normalized)) {
    return "expired";
  }

  if (/otp_already_used|already_used|invalid_token|invalid_grant|bad_code_verifier|flow_state_not_found|access_denied|invalid_request/.test(normalized)) {
    return "invalid";
  }

  return "generic";
}

export function getAuthFlowId(value: string | null): string | undefined {
  const flowId = value?.trim();
  return flowId ? flowId : undefined;
}
