# Account recovery and email change

## Implemented in the Next.js transition frontend

- Password recovery request uses Supabase Auth `resetPasswordForEmail` and returns the same user-facing response for known and unknown addresses.
- Recovery links return through the existing PKCE callback at `/auth/callback?next=/redefinir-senha`.
- The reset page and server action require a verified JWT whose `amr` claim contains `method=recovery`; an ordinary signed-in session cannot use this endpoint to bypass current-password reauthentication.
- New passwords retain the 12-character minimum. After a successful reset, the application requests global sign-out so other sessions are revoked.
- Email change requires the current password to be re-entered and verified with password sign-in before calling `updateUser({ email })`.
- Supabase secure email change should remain enabled. Its default flow confirms the old and new addresses. Do not disable it to simplify the UI.
- Signup confirmation page supports a resend request. The response does not disclose whether an address is registered or confirmed.
- The stable Auth user ID remains the account identifier; email remains the login identifier; no username is required.
- Local development uses `http://localhost:3000` when `NEXT_PUBLIC_SITE_URL` is absent. Outside development, the app fails closed unless `NEXT_PUBLIC_SITE_URL` is configured with the canonical HTTPS origin; it will not send production email links back to localhost.

## Before live end-to-end testing

1. In Supabase Auth URL Configuration, add the exact deployed and local callback URLs to the redirect allowlist, including `/auth/callback`.
2. Verify the project Site URL and `NEXT_PUBLIC_SITE_URL` match the intended environment. Set `NEXT_PUBLIC_SITE_URL` to the canonical HTTPS site origin in production.
3. Verify email confirmation and secure email change are enabled.
4. Verify SMTP/email delivery and templates for confirmation, recovery, email change, and password-change notification. The default hosted mail service may have sending restrictions; do not assume production delivery until tested.
5. Test recovery with a disposable account: unknown email response, known email delivery, expired/used link rejection, successful password update, and revocation of other sessions.
6. Test email change with a disposable account: wrong password rejection, same-email rejection, confirmation to both old and new addresses, pending state after only one confirmation, and final Auth email update after all required confirmations.
7. Test signup confirmation resend and confirm rate limiting / generic responses.

## Important limitations

- No database migration is required for these flows; Supabase Auth owns email and password credentials.
- The application does not implement a manual bypass for users who have lost access to their old email address. That case requires a separately designed support/identity-verification process.
- These flows have been committed to the working Git branch but must not be considered production-verified until local lint/build and live email-based tests pass.
