# Isolated Test Mode

`TestMode/` is a source clone for experiments. The Pages workflow stages its
frontend at the same-origin `/test-mode/` path, but it does not deploy the GAS
backend. The root production app remains the default. Do not copy this backend
into `Backend/Code.js`, use the production GAS project, or deploy from this
checkout without a separately approved release.

## Required isolation before provisioning

Create a dedicated Google account or execution identity and a separate GAS
project whose account has **no access to production spreadsheets, Drive,
Slides, Firebase, or other production resources**. Create a test-only
spreadsheet, Drive folders, Slides templates, OAuth client, and (if needed)
Firebase project. Grant the test GAS project access only to those test
resources. The `PRODUCTION_SPREADSHEET_ID` property below is only a comparison
value: test code must never open it.

## Backend setup

1. Copy `Backend/Code.js` and `Backend/appsscript.json` into the dedicated
   test GAS project.
2. Create a new test spreadsheet with an `Admins` sheet. Put `Email` and
   `Name` in the first row and add each authorized Test Mode user's email and
   display name in the rows below. Email matching trims whitespace and ignores
   case. Do not rely on an email list in Script Properties or a configuration
   script; the `Admins` sheet is the authorization source, as in production.
3. Configure the following Script Properties in the test project:
   - `TEST_MODE_ENABLED` = `true`
   - `TEST_SPREADSHEET_ID` = the test spreadsheet ID
   - `PRODUCTION_SPREADSHEET_ID` = the production spreadsheet ID solely for
     same-ID rejection; never grant this test identity access to it
   - `TEST_GOOGLE_CLIENT_ID` = the separate test OAuth client ID
   - `TEST_MODE_PASSWORD` (a unique random password of at least 12
     characters; the client never receives it), `TEST_QR_SECRET_KEY`,
     `TEST_INITIAL_SETTINGS_PASSWORD`,
     `TEST_NEW_CARDS_FOLDER_ID`, and `TEST_ACTIVE_CARDS_FOLDER_ID`
   - `TEST_CARD_TEMPLATE_IMAGE_ID` and `TEST_CARD_SLIDES_TEMPLATE_ID`, using
     test-only Drive/Slides resources
   - `TEST_EXPORT_FOLDER_ID` = a test-only Drive folder whose description is
     exactly `LAMBAS_TEST_ONLY`
   - If push is used, configure Firebase only against the separate test
     project and use `TEST_FCM_SERVICE_ACCOUNT_JSON`, never a production
     property name.

   Internal Script Property state is also automatically namespaced with
   `TEST_`. The backend fails closed if Test Mode is not explicitly enabled,
   either spreadsheet ID is missing, or the IDs match. All APIs, including
   `check_auth`, validate the Google ID token and authorize the email against
   the test spreadsheet's `Admins` sheet. Spreadsheet access uses
   `getTestSpreadsheet_()`; temporary report exports are moved into the
   marked test export folder and trashed after use. Export responses fail
   explicitly if that cleanup fails and include the temporary resource ID.
   Stale cleanup is available only as a manual operation: from the dedicated
   Test Mode GAS project, select and run `reconcileStaleTestExports` in the
   editor after setup. It requires the existing `TEST_EXPORT_FOLDER_ID` and
   `TEST_MODE_ENABLED=true`, and only trashes Google Sheets files directly in
   that marked folder whose names exactly match generated `TEST_TMP_EXPORT_`
   daily/individual patterns, contain valid date(s), and are at least 24 hours
   old by Drive creation time, with the filename timestamp within five minutes
   of that creation time. No trigger is installed; files that do not match
   every constraint are left untouched.
4. Deploy the GAS project separately as a web app. Use its test OAuth client
   and confirm the deployment executes as the dedicated test identity.

## WhatsApp Test Integration

The Test Mode clone can send QR-card PNGs, send WhatsApp Cloud API template
messages with a cake image for birthdays, receive text/webhook messages into a
test-only `WhatsApp Messages` sheet, and send text replies from its WhatsApp
Messages dashboard tile. QR-card image uploads use the generated PNG in the
test Drive folder; messages do not contain a card link. Adding a servant with a
phone number attempts the QR image send after the card is generated. A manual
send from Find QR saves a newly entered number to that servant's roster row.
The bulk action sends to active roster entries with both a phone number and a
generated card, subject to the test recipient allowlist.

Set these **Script Properties in the separate Test Mode Apps Script project**.
Never put these values in `Frontend/js/config.js`, GitHub Pages variables, or
any browser-delivered file:

| Script Property | Value |
| --- | --- |
| `TEST_WHATSAPP_ACCESS_TOKEN` | Meta WhatsApp Cloud API access token for the test app/phone number |
| `TEST_WHATSAPP_PHONE_NUMBER_ID` | Meta test phone-number ID |
| `TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN` | A new, long random string used to verify the Meta webhook |
| `TEST_WHATSAPP_ALLOWED_RECIPIENTS` | Comma-separated, opted-in Meta test recipient phone numbers; use international format such as `+201012345678` |
| `TEST_WHATSAPP_BIRTHDAY_TEMPLATE_NAME` | Exact approved WhatsApp template name |
| `TEST_WHATSAPP_BIRTHDAY_IMAGE_ID` | ID of the cake PNG in the test-only Drive account |
| `TEST_WHATSAPP_BIRTHDAY_LANGUAGE` | Optional template language code; defaults to `en` |
| `TEST_WHATSAPP_GRAPH_API_VERSION` | Optional Graph API version; defaults to `v23.0` |
| `TEST_WHATSAPP_DEFAULT_COUNTRY_CODE` | Optional country code for locally entered numbers; defaults to `20` (Egypt) |

Create and get approval for a WhatsApp message template with an **IMAGE
header** and one body text variable (the servant's name). The automatic
birthday send uploads the configured cake PNG and fills those two template
parts. The Apps Script project's time zone is `Africa/Cairo`; after the
properties and template are ready, select `installWhatsAppBirthdayTrigger` in
the test GAS editor and run it once. It installs one daily trigger for the
around 9:00 AM local time (Apps Script's time triggers may vary by about
15 minutes). Birthday sends are recorded per servant and date to
avoid duplicates on normal retries. WhatsApp requires recipient opt-in and may
reject an unapproved template, missing permissions, invalid media, or a number
not enabled as a Meta test recipient.

Configure the Meta callback URL as the deployed **test** GAS `/exec` URL with
`?whatsapp_token=` followed by the same webhook verify token, subscribe to
`messages`, and use the exact token as Meta's Verify Token. Incoming senders
are accepted only when they match the configured test recipient allowlist and
the webhook's phone-number ID matches this test deployment. The inbox displays
text and records non-text messages as their type; replies sent from the app are
text messages.
Free-form replies follow WhatsApp's customer-service window rules; after that
window closes, the provider requires an approved template instead.

**Webhook limitation:** Google Apps Script's web-app event object does not
expose request headers, so this test webhook cannot validate Meta's
`X-Hub-Signature-256` HMAC. The private callback token, test phone-number ID,
isolated test spreadsheet, and recipient allowlist reduce exposure but are not
a production-grade signature check. Do not connect this webhook or these
credentials to a production WhatsApp business account.

If settings-password checks fail after changing the password, the saved
`Password` row in the test `Settings` sheet is authoritative; the initial
`TEST_INITIAL_SETTINGS_PASSWORD` Script Property is only used when creating
that sheet. Deploy the current `TestMode/Backend/Code.js` to the separate test
GAS project after updating it. API actions require the test user's email to be present in the test
spreadsheet's `Admins` sheet. No `_TEST_MODE` marker sheet or
`TestModeConfig.gs` email list is required. The test export folder still needs
its `LAMBAS_TEST_ONLY` description as a separate cleanup safety check.

## Pages configuration

The Pages workflow always stages the production `Frontend/` at `/`. It stages
this clone at `/test-mode/`, but only sets production-side entry availability
when all three separate test variables are present:

- `LAMBAS_TEST_API_URL`
- `LAMBAS_TEST_GOOGLE_CLIENT_ID`
- `LAMBAS_TEST_GOOGLE_SHEET_URL`

These are independent of `LAMBAS_API_URL`, `LAMBAS_GOOGLE_CLIENT_ID`, and
`LAMBAS_GOOGLE_SHEET_URL`. The test API URL must be the test GAS `/exec` URL.
Optional push settings use the distinct `LAMBAS_TEST_FIREBASE_*` variables or
secrets. If the required test variables are absent, no entry is available and
the generated test frontend has an empty API configuration. Never populate
test variables with production endpoints or IDs.

## Browser and authorization behavior

The test frontend uses a separate service-worker cache, a distinct IndexedDB
name, and a `lambas_test_mode_` prefix for all local/session storage keys.
Direct navigation does not call application APIs until the test backend has
verified the signed-in ID token and authorized its email against the test
spreadsheet's `Admins` sheet. Every subsequent
server action remains independently authorized server-side. Offline startup
does not treat a cached profile or data as authorized and clears the test
offline database before showing the sign-in screen. API calls remain
online-only until a fresh server verification succeeds.

The page displays a visible `TEST MODE` badge and a same-origin return link.
The top-bar icon is branding only, not a Test Mode entry control. No auth
tokens are included in navigation URLs or shared with the production app.

This is a code-only scaffold. No Pages or GAS deployment is performed by these
instructions or by the source tests.

## Test Mode password gate

After Google sign-in and the server-side `Admins` sheet check, each fresh
app entry asks for the password stored only in the separate GAS project's
`TEST_MODE_PASSWORD` Script Property. Set a unique random value of at least
12 characters through the Apps Script project settings; never put it in
`config.js`, HTML, source control, URL parameters, or a frontend variable.
The backend validates the password and issues separate identity-bound,
six-hour cache tokens: one for app actions and one restricted to
`sync_offline_events`. The app token stays in page memory; only the sync-only
token is stored with queued Test Mode sync credentials in the isolated
Test Mode IndexedDB. Normal online logout revokes the app token; the distinct
sync-only token is retained for pending background queue work and expires
within six hours. Manual logout stays active until online revocation succeeds;
automatic access-denial cleanup still clears local credentials. Password
attempts are limited to eight failures per tester within a rolling 15-minute
window. Every application API action, including
`check_auth` and GET requests, requires a valid server token as well as a
verified Google ID token and an authorized email in the test spreadsheet's
`Admins` sheet. Cache eviction can
expire a token early, requiring the tester to sign in and unlock again. The
password itself is never returned to the client or stored in browser storage.

The attendee profile in Test Mode also shows an attendance percentage chart
with folded detailed records. Its exports use the existing server-side XLSX
report path and a local PNG chart export. Attendance Trends summarizes the
selected meetings with an overall attendance rate, the change from the first
to the latest meeting, and total late check-ins; each meeting also has an
accessible visual rate indicator. These figures use the existing Test Mode
attendance-trends API and current roster denominator, and do not represent a
unique-person count across meetings.

## Branding and dashboard customization

The current app icon is referenced from `Frontend/Assets/icons/icon-192.png`,
`icon-512.png`, and `icon-maskable-512.png`; the startup mark, top bar,
notification UI, and PWA manifest use those existing files. Replace the
provided files only after the owner supplies approved replacement artwork,
preserving the current filenames and dimensions where possible.

The supplied Test Mode video is `Frontend/Assets/video.mp4` and plays muted,
inline, and on loop behind the sign-in view. A tinted overlay blends it with
the current design, and the full-screen login surface blocks interaction with
app controls beneath it. The video is not precached by the service worker, so
playback requires a network connection; it is hidden when reduced motion is
preferred.

The dashboard keeps the existing one-, two-, and three-column layouts and
provides a **Customize Dashboard** editor. A signed-in Test Mode account can
reorder its existing action shortcuts using pointer dragging or the move
buttons, show or hide shortcuts, choose compact, standard, or wide tiles, and
toggle visible labels. Saving stores preferences in Test Mode's namespaced
browser storage under the account email; the previous shared layout setting is
migrated when an account has no saved dashboard preferences. Cancel discards
the current edit session, and reset requires confirmation.

## Laptop attendance scanner

Laptop Scan Mode upgrades the existing QR scanner rather than adding a second
scanner. It provides fullscreen controls, camera selection, sound settings,
and resolution preferences (1920×1080 ideal, with 1280×720 and 640×480
fallback options). The scanner processes the full camera frame in Laptop Mode;
Regular Scan Mode retains its smaller QR region. Focus and zoom controls are
shown only when the active camera reports the corresponding capability.

Camera resolution, focus, zoom, and practical QR scanning distance depend on
the connected camera, QR print quality, lighting, and browser support. Zoom is
only applied when the camera exposes a zoom capability; the app does not
promise optical zoom. The scanner suppresses repeat decodes of the same QR
while it remains detectable and rearms after 1.5 seconds without a successful
decode. That absence interval is a heuristic, not proof that the card has
physically left the camera frame; a visible but temporarily unreadable QR may
be accepted again. No physical camera or QR-distance testing has been
performed. Test Mode's service-worker shell includes the bundled QR scanner
library for offline startup.

These are Test Mode frontend experiments only. No production frontend,
backend, or data is used by these controls, and this documentation does not
deploy or publish either application.
