# "Continue with Google" via Supabase Auth (D7)

**Sources**
- Login with Google (Supabase): https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- signInWithOAuth (supabase-js reference): https://supabase.com/docs/reference/javascript/auth-signinwithoauth
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Sign in with Google Branding Guidelines: https://developers.google.com/identity/branding-guidelines
- Using OAuth 2.0 for Web Server Applications (redirect URI rules, client secret): https://developers.google.com/identity/protocols/oauth2/web-server

Read 2026-12-10. *Italics* = verbatim; the rest is paraphrase or a **FoodAI rule**. ⚠️ = not verified.

## How the redirect chain works
1. Browser: `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: 'https://<prod-site>/auth/callback' } })`. *"In the browser, `signInWithOAuth` automatically redirects to the OAuth provider's authentication endpoint, which then redirects to your endpoint."* (Google guide)
2. supabase-js sends the browser to `https://<project-ref>.supabase.co/auth/v1/authorize?provider=google&redirect_to=…&code_challenge=…&code_challenge_method=s256` (observed in `examples/03`).
3. Supabase sends the user to Google; Google returns to the **Supabase** callback `https://<project-ref>.supabase.co/auth/v1/callback` (that is the Authorized redirect URI registered at Google).
4. Supabase redirects to our `redirectTo` with `?code=…`; supabase-js (`detectSessionInUrl`) exchanges the code + local verifier for a session (PKCE).
- *"For a PKCE flow, for example in Server-Side Auth, you need an extra step to handle the code exchange. When calling `signInWithOAuth`, provide a `redirectTo` URL which points to a callback route. This redirect URL should be added to your [redirect allow list]."*
- Google sign-in creates an `auth.users` row like email sign-up, so the same trigger gives it a `profiles` row with role `user` (D8). Google identity never implies a role.

## Google Cloud set-up (lead does this; Iris writes the checklist)
From the Supabase Google guide, "Project setup → Web":
1. *"Create a new OAuth client ID and choose **Web application** for the application type."*
2. *"Under **Authorized JavaScript origins** add your application's URL."* → `https://<prod-site>`. The guide says to add `http://localhost:<port>` while developing and *"Remember to remove this when your application goes into production."* ⚠️ For pure redirect sign-in (no Google-rendered button) origins may not be needed; harmless to set.
3. *"Under **Authorized redirect URIs** add your Supabase project's callback URL."* → `https://<project-ref>.supabase.co/auth/v1/callback` (shown on the Dashboard Google provider page). Local Supabase CLI only: `http://127.0.0.1:54321/auth/v1/callback`.
4. *"Click `Create` and make sure you save the Client ID and Client Secret."* → *"Add these values to the Google provider page on the Dashboard."*
- Scopes (Data Access): *"`openid` (add manually)"*, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. *"If you add more scopes, especially those on the sensitive or restricted list your application might be subject to verification which may take a long time."* FoodAI asks for nothing more.
- Consent-screen branding: *"If you don't set this up, users will see `<project-id>.supabase.co` which does not inspire trust and can make your application more susceptible to successful phishing attempts."* ⚠️ A Supabase custom domain is a paid add-on (not checked); open item for the lead.
- Google's redirect URI rules (web-server guide): the request's `redirect_uri` *"must exactly match one of the authorized redirect URIs for the OAuth 2.0 client"*; redirect URIs *"must use the HTTPS scheme, not plain HTTP. Localhost URIs (including localhost IP address URIs) are exempt from this rule."* and cannot contain *"Wildcard characters ('*')"*. So the Google side is one exact URI: the Supabase callback.

## Where the Google client secret lives (FoodAI rule)
- **Only** in the Supabase Dashboard → Authentication → Providers → Google. Never in Netlify env vars, the repo, `public/`, chat, tickets or tests. FoodAI code never needs it: Supabase's Auth server does the code exchange with Google.
- Google: *"Your application's client secret will only be shown after you create the client. You won't be able to view or download the client secret again."* → the lead pastes it straight from the Google console into the Supabase Dashboard; if lost, create a new secret in Google and replace it.
- The Client ID is not secret, but it also only needs to be in the Dashboard.
- (Local Supabase CLI keeps it in `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET` per the guide; FoodAI does not run a local Supabase stack, so this var never exists in our repo.)

## Button (Google branding guidelines)
- Text, verbatim: *"To encourage users to click the button, we recommend the call-to-action text "Sign in with Google", "Sign up with Google", or "Continue with Google". Localization of this text to match the language of your app or website is permitted and encouraged"*. FoodAI uses **"Continue with Google"** on both sign-in and sign-up screens.
- *"It should be clear to the user that they are signing into your app or signing up for your app with their Google credentials, not signing up or registering for a Google Account on your app."*
- Logo: *"Regardless of the text, you can't change the size or color of the Google "G" logo. It must be the standard color version (the standard color gradient super G logo) and appear on a white background."* Don't *"Use monochrome versions of the Google "G" for the button."* Don't *"Create your own icon for the button or use an outdated Google "G""*. Use the official asset from the download bundle (vendored, not hot-linked).
- Don't *"Use the term "Google" by itself in the button to represent the action of Sign in with Google."*
- Themes for a custom button (verbatim values): Light *"Fill: #FFFFFF"*, *"Stroke: #747775 | 1px | inside"*, *"Font: #1F1F1F | Google Sans Medium | 14/20"*; Dark *"Fill: #131314"*, *"Stroke: #8E918F | 1px | inside"*, *"Font: #E3E3E3 | Google Sans Medium | 14/20"*; Neutral *"Fill: #F2F2F2"*, *"Stroke: No stroke"*.
- *"The Sign in with Google button should be displayed at least as prominently as other third party sign-in options."* (We have no other third-party option; it sits next to the email form.)
- Liquid Glass: the Google button keeps Google's own fill (no translucent glass behind the "G"); Sable/Wren style the surrounding card only. ⚠️ Google Sans licensing for our own CSS not checked; the SVG asset from Google embeds the look, and a system font fallback is acceptable to Google only ⚠️ unverified.
- Following the guidelines *"is required for app verification"* (page summary).

## Supabase Redirect URLs allow list (FoodAI settings)
- Redirect-URLs guide: *"The URL in `redirectTo` should match the Redirect URLs list configuration."* The Site URL is *"the default redirect URL when no `redirectTo` is specified"*; *"Change this from `http://localhost:3000` to your production URL"*.
- Wildcards: `*` stops at the separators `.` and `/`; `**` *"matches any sequence of characters"*. *"While the "globstar" (`**`) is useful for local development and preview URLs, we recommend setting the exact redirect URL path for your site URL in production."*
- FoodAI values (lead sets them in Dashboard → Authentication → URL Configuration):
  - Site URL: `https://<prod-site>`
  - Redirect URLs: `https://<prod-site>/auth/callback`, `https://<prod-site>/auth/reset`, `http://localhost:8888/**` (netlify dev).
- **No preview wildcard.** The guide suggests `https://**--my_org.netlify.app/**` for Netlify previews. FoodAI does not add it, because:
  - any Deploy Preview (built from any branch or PR, including agent-written `src/` code, see the open build-secrets item) would become a place Supabase may send a sign-in code to, and code running there can read the session it creates;
  - `**` also matches far more than our own previews ⚠️ (whether another Netlify site name can match `**--<name>` was not checked);
  - D9 already says console functions return 404 outside production, so previews don't need sign-in.
- Consequence: sign-in doesn't work on Deploy Previews. Test auth locally with `netlify dev` or in production.
