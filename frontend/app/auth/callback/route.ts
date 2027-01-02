import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { classifyAuthCallbackError, getAuthFlowId } from "@/lib/auth/callback-errors";

function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}

function errorDestination(origin: string, reason: string, isRecovery: boolean) {
  const destination = new URL("/auth/erro", origin);
  destination.searchParams.set("reason", reason);
  if (isRecovery) destination.searchParams.set("flow", "recovery");
  return NextResponse.redirect(destination);
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const otpType = requestUrl.searchParams.get("type");
  const flowId = getAuthFlowId(requestUrl.searchParams.get("sb_flow_id"));
  const message = requestUrl.searchParams.get("message") ?? "";
  const next = safeNextPath(requestUrl.searchParams.get("next"));
  const isRecovery = next === "/redefinir-senha";
  const callbackErrors = [
    requestUrl.searchParams.get("error"),
    requestUrl.searchParams.get("error_code"),
    requestUrl.searchParams.get("error_description"),
    requestUrl.searchParams.get("error_message"),
  ];

  // Secure Email Change may confirm the first address without returning an auth code.
  if (!code && message.toLowerCase().includes("confirmation link accepted")) {
    const destination = new URL(next, requestUrl.origin);
    destination.searchParams.set("email_step", "1");
    return NextResponse.redirect(destination);
  }

  // Supabase can return an error directly in the callback query string.
  if (callbackErrors.some(Boolean)) {
    return errorDestination(
      requestUrl.origin,
      classifyAuthCallbackError(callbackErrors),
      isRecovery,
    );
  }

  if (!code && !(tokenHash && otpType)) {
    return errorDestination(requestUrl.origin, "generic", isRecovery);
  }

  try {
    const supabase = await createClient();
    const result = code
      ? await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
      : await supabase.auth.verifyOtp({
          token_hash: tokenHash as string,
          type: otpType as "signup" | "email" | "email_change" | "recovery",
        });

    if (result.error) {
      return errorDestination(
        requestUrl.origin,
        classifyAuthCallbackError([result.error.code, result.error.message]),
        isRecovery,
      );
    }

    // The RPC derives verification exclusively from Supabase Auth.
    // It is safe before profile creation; onboarding synchronizes it again.
    const { error: verificationError } = await supabase.rpc("sync_my_profile_email_verification");
    if (verificationError) {
      return errorDestination(requestUrl.origin, "generic", isRecovery);
    }

    const response = NextResponse.redirect(new URL(next, requestUrl.origin));
    response.cookies.delete("incluna_signup_email");
    return response;
  } catch {
    return errorDestination(requestUrl.origin, "generic", isRecovery);
  }
}
