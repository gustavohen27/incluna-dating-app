import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const message = requestUrl.searchParams.get("message") ?? "";
  const next = safeNextPath(requestUrl.searchParams.get("next"));

  // With Secure Email Change, Supabase may redirect after the first
  // confirmation with a message but without an auth code. This is an
  // intermediate success, not a failed callback. The second confirmation
  // completes the flow and returns the code handled below.
  if (!code && message.toLowerCase().includes("confirmation link accepted")) {
    const destination = new URL(next, requestUrl.origin);
    destination.searchParams.set("email_step", "1");
    return NextResponse.redirect(destination);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      return NextResponse.redirect(new URL(next, requestUrl.origin));
    }
  }

  return NextResponse.redirect(new URL("/auth/erro", requestUrl.origin));
}
