# Direct Microsoft 365 sign-in

Staff sign in to the Compass Web app directly with Microsoft Entra ID. The
server exchanges the code with Microsoft and verifies the signature, issuer,
tenant, audience, nonce and lifetime of the ID token. An encrypted HTTP-only
cookie carries the Compass session. The browser never receives a Microsoft
token or a service key. The staff login path does not use Supabase OAuth.

The Supabase database still enforces row-level security with each existing
user UUID. In production Compass signs a database token for the authenticated role that
lasts at most five minutes. The separate emergency password flow uses
Supabase Email for exactly one existing user in enforcement mode.

## 1. Configure the existing Compass registration

Open [Entra](https://entra.microsoft.com/) → App registrations → Compass.
Confirm the single-tenant registration and add these **Web** redirect URIs
under Authentication. Register both for local and live access.

```text
http://localhost:3000/auth/callback
https://compass.fixingit.tech/auth/callback
```

Use localhost consistently in development. The app uses the authorization
code flow with PKCE and requests only openid, profile and email. Do not enable
implicit grants. The app shares its registration with mail delivery. Protect
the existing mail credential and permissions. A new sign-in secret can be
rotated independently but has the same application's permissions.

If Microsoft shows [AADSTS50011](https://learn.microsoft.com/en-us/troubleshoot/entra/entra-id/app-integration/error-code-aadsts50011-redirect-uri-mismatch),
match the application ID on the error page to the registration's Application
(client) ID. Go to **Authentication → Web → Add URI**. If Web is missing,
use **Add a platform → Web**. Add the exact callback for the environment
being tested, keep existing URIs and save. The Supabase redirect allowlist
does not configure this registration. Wait three to five minutes, then start
a new check from Compass. Never share a sign-in URL returned by Microsoft.

## 2. Security groups

| Entra security group | Server variable | Permission |
| --- | --- | --- |
| Compass-Users | ENTRA_GROUP_USERS | Workspace and standard quotes. No access to the internal price list. |
| Compass-Administrators | ENTRA_GROUP_ADMINISTRATORS | Workspace, quotes, supplier comparisons and full price-list access, including viewing, editing and checking prices. |

Assign each staff member to Compass-Users or Compass-Administrators.
Administrators automatically have both pricing permissions, even when
they belong to both groups. Each group needs a distinct Object ID.
The price allowlist applies only to password accounts, including the
emergency account if explicitly listed.

Create security groups in Entra or use [the group setup script](../scripts/new-compass-groups.ps1)
with Microsoft.Graph.Authentication in PowerShell. It uses a temporary
delegated Graph session and requires Group.ReadWrite.All. Without `-Create`
it prints the plan. With `-Create` it creates only missing groups with no
members, records the returned Object IDs in `.env.development.local`, then
disconnects. It stops on unverified name collisions. Assign members separately.

```powershell
./scripts/new-compass-groups.ps1 -TenantId <directory-guid> -Create
```

In Enterprise applications → Compass → Users and groups, assign the groups
and add approved staff as direct members. Check licensing for group assignment.
In App registrations → Compass → Token configuration → Add groups claim,
select **Groups assigned to the application** with **Group ID** on ID
tokens. If group assignment is unavailable, assign individual users and
configure Security groups with Group IDs. Missing or overflow group claims
deny access. See [Microsoft group claim setup](https://learn.microsoft.com/en-us/entra/identity/hybrid/connect/how-to-connect-fed-group-claims).
Set Assignment required to Yes for the staff application after testing.
Changes to the shared registration must account for the mail workload too.

### Test the two groups locally

In development preview, open [Compass on localhost](http://localhost:3000/login)
and select **Check Microsoft 365 access**. Choose the intended staff account.
Compass verifies the Microsoft token and checks the groups before displaying
the effective pricing permission and your Entra user Object ID. If neither
group is present, check the ID token configuration and direct membership.

This check works before staff accounts, the emergency UUID or the database
signing key are ready. It requires both group IDs, the tenant, the application
credential and the session encryption secret. It grants no access to Compass,
creates no account link and makes no database queries. An encrypted cookie
limited to the login page holds the result for up to two minutes. Use the
verified Object ID to prepare the account link in the next step.

### Connect one existing account for local SSO

This optional development flow needs no directory lookup, global signing
key change or manual copying of a staff Object ID. Use the existing tenant,
app, session secret and both groups. In `.env.development.local` set
`AUTH_MODE=m365-preview`, `AUTH_APP_URL=http://localhost:3000`,
`COMPASS_PREVIEW_USER_ID` to the approved existing Compass user UUID and
`COMPASS_PREVIEW_LOGIN` to that account’s confirmed email. Leave
`ENTRA_ACCOUNT_MAP` unset. Exclude the emergency account. Restart the
existing Docker container.

1. Choose **Sign in with Microsoft 365** at [Compass](http://localhost:3000/login).
   Use the matching work account, then confirm its existing Compass password
   once on localhost. Compass checks the signed Microsoft identity and group,
   requires a matching login name for enrolment and verifies the password
   against the approved database user UUID. It saves no password.
2. The encrypted connection in `private/entra-preview/connection.jwe` binds
   that Entra Object ID to the user's database session for up to 30 days.
   Protect this file and the server secret. Do not copy either to Git, a
   container image or another server. Local data requests go through Compass
   with the user's database permissions. Both database tokens stay server-side.
   Compass verifies the saved session with Supabase Auth and checks that the
   user ID and confirmed email still match the configured account. Local SSO
   does not need a Supabase admin key. Production account lookups and
   separate administrative features still use the server's admin client.
3. Log out and sign in with Microsoft again. Group membership is checked on
   every Microsoft sign-in. A different Object ID cannot take over the link.
   Confirm **Microsoft 365 on this computer** appears in Settings and the
   price list is available only with the administrator group. If Compass
   reports a different connected account, choose the original Microsoft
   identity. Disconnect from Settings before changing that connection.
4. **Settings → Disconnect local SSO and sign out** removes the connection
   and attempts to revoke just its database session. Ordinary logout keeps
   the connection. Revocation or expiry can require password confirmation
   again. Only confirmed accounts without a second Supabase authentication
   factor can use this local setup. Microsoft MFA is handled by Entra.

Password sign-in remains available for development. Production ignores the
local configuration and requires the account map, emergency user and
database signing key described below.

## 3. Server-only configuration

Use the private `.env.development.local` for local testing and the hosting
provider's protected environment settings for deployment. Keep user mappings,
application credentials and private keys off Git and out of client bundles.

```dotenv
AUTH_MODE=m365-preview
AUTH_APP_URL=http://localhost:3000
M365_SSO_TENANT_ID=<directory-uuid>
M365_SSO_CLIENT_ID=<application-uuid>
M365_SSO_CLIENT_SECRET=<secret-value>
COMPASS_SESSION_SECRET=<independent-strong-random-secret-at-least-32-characters>
COMPASS_DATABASE_SIGNING_JWK='<private-ES256-JWK-as-one-JSON-object>'
AUTH_MASTER_USER_ID=<tested-emergency-Supabase-uuid>
ENTRA_GROUP_USERS=<object-id>
ENTRA_GROUP_ADMINISTRATORS=<object-id>
ENTRA_ACCOUNT_MAP='{"<staff-entra-object-id>":"<existing-compass-user-uuid>"}'
```

When reusing the existing server-side Microsoft credential has been approved,
set `M365_SSO_USE_SHARED_CREDENTIAL=true` in place of `M365_SSO_CLIENT_SECRET`.
Compass then requires both the mail tenant and application IDs to match.
The credential stays on the server and is sent only to Microsoft.

Each entry in ENTRA_ACCOUNT_MAP binds one immutable Entra user Object ID
to the matching Supabase Authentication → Users UUID. Add entries for all
approved staff. For new staff, provision a corresponding identity record
without sending an invitation or enabling public signup. Existing quote
ownership, settings and audit rows rely on those UUIDs. The server checks
the mapped record remains active. A mapping alone grants no access. Email
addresses, profile metadata and group display names never establish a link.
The emergency UUID must not appear in the map.

Keep the existing Supabase URL, anon or publishable key and server-only
service key configured. The server uses its admin client for a single
mapped account lookup and for existing administrative operations. All
ordinary staff queries carry the mapped user's authenticated role.

## 4. Establish database trust

Generate an ES256 signing key using Supabase CLI's `gen signing-key` command
and keep the private JSON object in a secrets manager. Use the same key
and kid in COMPASS_DATABASE_SIGNING_JWK and the Supabase
[JWT signing key import](https://supabase.com/docs/guides/auth/signing-keys).
This is a highly privileged key. Never share it in chat, commit it, expose
it as NEXT_PUBLIC or paste it into the Azure provider settings.

Coordinate any import and rotation with other applications using this
project. Test on an isolated project first. Check the public key matches
and that existing application credentials remain valid before rotating or
revoking any previous key. Do not revoke a key during initial setup.

## 5. Offer Microsoft 365 alongside passwords

For the staged production rollout, set the exact live HTTPS origin in
`AUTH_APP_URL`, configure both groups and provide at least one verified
mapping in `ENTRA_ACCOUNT_MAP`. Keep all credentials, mappings and the
private signing JWK in the host's Production secrets. Supply JSON as a
single object without enclosing shell quotes. Use a fresh session secret
and signing key for production. Never upload the Docker connection file.

Import the signing key as a standby key in the intended Supabase project.
Keep the current signing key in use and preserve every existing key.
If a standby key already occupies that slot or a migration is required,
review the project's key history before making changes. The application's
signed user token must pass a Data API check before login completes.

Set `AUTH_MODE=m365-optional` last and redeploy. Once configured, Compass
shows Microsoft 365 first. Starting sign-in checks the configured host and
the published database key. If Microsoft is unavailable or Compass cannot
complete the connection, the returned login page offers **Use Compass
password**. A cancellation, an invalid sign-in state or an access denial
does not offer this option.

Compass checks an encrypted, five-minute cookie before offering the fallback
and before accepting a password. The login URL alone cannot enable it.
Starting again, signing in or signing out clears the cookie. It grants no
account access. In optional mode, existing password accounts remain eligible.
In enforced mode, only the emergency account is eligible. Keep the emergency
UUID out of the staff map. Password-only installations and installations
without a usable session key retain their existing password access.

The fallback check applies to Compass. Optional mode leaves the underlying
Supabase password provider and token hook unchanged. Follow section 6 for
enforcement at the database provider.

Test both login methods in separate browsers, including account settings,
group-based pricing, private drafts and logout. Use `AUTH_MODE=password`
and redeploy to roll back to password-only access.

## 6. Test and cut over

1. Use preview only in development. It retains existing password access.
   Restart the existing container after changing its server settings. Avoid
   recreating a container without a complete environment file.
2. Run `docker exec leads-docker-app-1 node scripts/check-m365.mjs`.
   The check verifies configuration, database key publication and the
   Microsoft redirect without logging secrets. Run `npm run test:auth` too.
3. In separate browser sessions, verify that an administrator can view and
   edit the price list, that an ordinary user cannot open it and that users
   outside both groups cannot enter Compass. Verify a user cannot
   open someone else's drafts, then test logout and the emergency password
   using a simulated Microsoft service failure in an isolated test environment.
4. For live use set AUTH_APP_URL to https://compass.fixingit.tech and
   AUTH_MODE to m365. Deploy all instances together. Keep an authenticated
   Supabase administrator available to roll back the change.
5. Protect the Data API from independent Supabase logins. Review the
   [emergency-only token hook](compass-emergency.sql), substitute the same
   tested emergency UUID, and install it in Supabase Authentication → Hooks
   → Custom Access Token. Merge with any existing hook. This affects every
   deployment sharing the project. Disable the old Azure provider and other
   sign-in methods except Email. Keep signups and manual linking closed.
   Revoke old staff sessions at cutover and allow outstanding tokens to expire.
6. Confirm ordinary passwords are rejected by both Compass and Supabase.
   Check that the emergency account works with Microsoft unavailable. It
   relies on Supabase Email and is excluded from Entra sign-in.

Microsoft group membership is checked on each login. Sessions expire at
the earlier of one hour or Microsoft token expiry. Remove the staff link
from all server deployments for urgent revocation. Previously issued
database tokens may still work for up to five minutes. Group configuration
and mapping changes require deployment or server reload.

For rollback, restore the previous app deployment, environment and token
hook together. Keep the emergency account available. Retire old redirect
addresses and keys only once verification is complete.
