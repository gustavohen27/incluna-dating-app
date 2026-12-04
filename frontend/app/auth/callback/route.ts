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

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
      if (!error) {
        const response = NextResponse.redirect(new URL(next, requestUrl.origin));
        response.cookies.delete("incluna_signup_email");
        return response;
      }

      return errorDestination(
        requestUrl.origin,
        classifyAuthCallbackError([error.code, error.message]),
        isRecovery,
      );
    } catch {
      return errorDestination(requestUrl.origin, "generic", isRecovery);
    }
  }

  return errorDestination(requestUrl.origin, "generic", isRecovery);
}
