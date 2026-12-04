# Google and Microsoft signup

Mohasib uses Supabase Auth OAuth (PKCE) for both signup and login. Microsoft
includes Outlook.com, Hotmail and Microsoft 365 accounts, depending on the
account types enabled in the Microsoft app registration. These providers do
not require SMS delivery.

## Deployment

Apply `supabase/migrations/130_social_signup_profile.sql` before enabling the
buttons in production. It allows new Google/Azure users through the existing
phone-required trigger and adds a server-only, transactional profile completion
function. Password, invitation and admin signups still require a phone number.
The migration does not enable either provider or change approval settings.

### Google

1. Create a Web application OAuth client in Google Cloud. Configure its consent
   screen for the intended audience and publish it when ready for public use
   (testing mode restricts who can sign in).
2. Register the callback URL shown by Supabase, normally
   `https://<project-ref>.supabase.co/auth/v1/callback`, as the authorized redirect
   URI in Google.
3. In Supabase Authentication → Sign In / Providers → Google, enable Google and
   enter the client ID and client secret. Keep secrets in Supabase, not in public
   Next.js environment variables.

Reference: https://supabase.com/docs/guides/auth/social-sign-in/auth-google

### Microsoft / Outlook

1. Register an application in Microsoft Entra ID. Choose accounts in any
   organizational directory **and personal Microsoft accounts** if you want both
   Microsoft 365 and Outlook.com/Hotmail users.
2. Add a Web redirect URI using the same Supabase callback URL above.
3. Create a client secret. Enable Azure (Microsoft) in Supabase and enter the
   application/client ID and secret **value**. Use the common tenant for this
   audience (`https://login.microsoftonline.com/common`). Track secret expiry.
4. Add the optional `email` and `xms_edov` claims as described in Supabase's guide.
   The app requests the `email` scope; it does not request mailbox access.

Reference: https://supabase.com/docs/guides/auth/social-sign-in/auth-azure

### Supabase redirect allowlist

Add the app's callback URLs under Authentication → URL Configuration. OAuth
starts and finishes on the same origin so the PKCE verifier cookie is available.
Include callback query parameters in the allowlist pattern, for example:

- `https://app.mohasibai.com/auth/callback**`
- `https://facturation.mohasibai.com/auth/callback**` (if signup is offered here)
- `http://localhost:3000/auth/callback**` (local development only)

Use the actual configured domains and local port. Google/Microsoft receive the
**Supabase** callback URL; the Supabase allowlist receives the **Mohasib** URL.

## Behavior and launch checks

- Login and public signup offer Google and Microsoft. Invitation signup retains
  its existing password flow.
- New social users complete the existing activity/contact form without choosing
  a password. Their provider-confirmed email is read-only. Phone is collected as
  contact information, not verified by SMS.
- Signup account type and free invoicing mode survive the OAuth round trip.
  Profile completion updates the default company, owner membership and cabinet,
  or leaves company creation to the existing manual approval workflow.
- Pending/rejected accounts are signed out after completion; existing approval
  and paid subscription states are preserved.
- Existing accounts with a complete profile skip onboarding. Supabase handles
  identity linking; test an existing verified email with both providers and
  confirm it retains the same user ID and workspace.

Before launch, test new Google and Microsoft accounts, a returning account,
cabinet signup, free invoicing signup, cancelled consent and pending/rejected
approval. Test the actual production origins, not just localhost. Real provider
redirects require configured credentials and cannot be covered by mocked tests.
