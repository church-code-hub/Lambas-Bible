# Isolated Test Mode

`TestMode/` is a source clone for experiments. The Pages workflow stages its
frontend at the same-origin `/test-mode/` path, but it does not deploy the GAS
backend. The root production app remains the default. Do not copy this backend
into `Backend/Code.js`, use the production GAS project, or deploy from this
checkout without a separately approved release.

The Test Mode frontend keeps its classic scripts ordered in `Frontend/index.html`.
Arabic and English translations live in separate scripts, and view code is split
by responsibility across `app-views.js`, the WhatsApp inbox, notifications,
dashboard, roster, current-attendance, attendance-report, and view-settings
scripts. Keep that order in the service-worker shell as well; the production
frontend and its Apps Script deployment source are unchanged.

The three Test Mode visual assets are isolated in `Frontend/Assets/images/` and
`Frontend/css/12-visual-assets.css`. To promote them later, copy those files to
the matching production paths, add the stylesheet import to the production CSS
entry point, precache the stylesheet and images, and bump the production
service-worker cache version. The selectors use the existing login and
dashboard markup, so no page-structure changes are needed.

The Test Mode dashboard overview reads its monthly activity and attendance
trend from the existing `get_test_analytics_summary` action. Its people count
uses only the count and sync timestamp from the local Test Mode roster metadata;
study totals and topic breakdowns remain unavailable until a supported source
exists. No sample metrics are substituted. The requested Bible Reader is not
included in this scope.

The WhatsApp view uses a full-height workspace with the conversation list and
thread in the main area and a setup/campaign context panel alongside them on
wide screens. Narrow layouts place that panel below the inbox, and mobile keeps
its conversation-list/thread switch. This is a layout-only change:
Test Mode authorization, recipient-consent checks, approved-template rules,
customer-service-window checks, and server-side campaign limits are unchanged.

## Required isolation before provisioning

Create a dedicated Google account or execution identity and a separate GAS
project whose account has **no access to production spreadsheets, Drive,
Slides, Firebase, or other production resources**. Create a test-only
spreadsheet, Drive folders, Slides templates, OAuth client, and (if needed)
Firebase project. Grant the test GAS project access only to those test
resources. The `PRODUCTION_SPREADSHEET_ID` property below is only a comparison
value: test code must never open it.

## Backend setup

1. Copy `Backend/Code.js` into the test project's `Code.gs`, copy
   `Backend/appsscript.json`, and create a server-side `.gs` file for each
   companion `.gs` module in `Backend/`. Keep all modules in the same dedicated
   test GAS project; Apps Script shares their top-level functions.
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

### Backend source modules

The Test Mode backend is divided by responsibility:

- `Code.js` contains API entry points, Test Mode isolation checks, and the
  existing QR encryption/decryption and card-generation routines.
- `TestAnalytics.gs` contains analytics summaries and drilldowns.
- `TestModeSessions.gs` contains Test Mode session and password handling.
- `WhatsApp.gs` contains WhatsApp campaigns, messages, media, and webhook code.
- `PushNotificationsAndSync.gs` contains push registration, notifications, and
  offline event synchronization.
- `AdminSettings.gs` contains administrator, settings, and card-sharing actions.
- `AttendanceAndReports.gs` contains attendance rules, audits, reports, and
  exports.
- `RosterManagement.gs` contains roster schema, lookup, and management logic.

Keep the companion files alongside `Code.gs` in the Test Mode GAS project.
Deploy the complete project, not `Code.gs` by itself. QR algorithms and
card-generation routines remain in the core file unchanged.

## WhatsApp Test Integration

The Test Mode inbox supports inbound webhook messages, delivery-status updates,
text replies during WhatsApp's 24-hour customer-service window, and approved
template replies outside that window. It also shows connection readiness and
supports the existing test-only QR and birthday actions. QR sends use generated
images from the Test Mode Drive folder. The bulk checkout control remains
disabled until a server-side eligibility workflow is implemented. Inbox
messages stay in memory only: they are excluded from the IndexedDB API cache
and cleared from the page when the user signs out.

### Test Mode Apps Script properties

Set these properties only in the **separate Test Mode Apps Script project**.
Never put credentials in `Frontend/js/config.js`, GitHub Pages variables, or
any browser-delivered file.

| Property | Purpose |
| --- | --- |
| `TEST_WHATSAPP_ACCESS_TOKEN` | Meta Cloud API token for the test app |
| `TEST_WHATSAPP_PHONE_NUMBER_ID` | Test sender phone-number ID |
| `TEST_WHATSAPP_GATEWAY_TOKEN` | Random shared secret matching the Worker's `TEST_WHATSAPP_GAS_FORWARD_TOKEN` |
| `TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES` | JSON map of allowed types to approved template names, e.g. `{"birthday":"birthday_test","qr_unsent":"qr_test"}` |
| `TEST_WHATSAPP_TEMPLATE_LANGUAGE` | Optional default approved-template language code; defaults to `en` (e.g. `en_US` or `ar`) |
| `TEST_WHATSAPP_GRAPH_API_VERSION` | Optional; defaults to `v23.0` |
| `TEST_WHATSAPP_DEFAULT_COUNTRY_CODE` | Optional; defaults to `20` (Egypt) |
| `TEST_WHATSAPP_AUTOMATION_ENABLED` | Optional; defaults to `false`; explicitly enable campaign sends |
| `TEST_WHATSAPP_SCHEDULING_ENABLED` | Optional; defaults to `false`; explicitly enable scheduled sends |

Birthday campaigns additionally need `TEST_WHATSAPP_BIRTHDAY_TEMPLATE_NAME`,
`TEST_WHATSAPP_BIRTHDAY_IMAGE_ID`, and optionally
`TEST_WHATSAPP_BIRTHDAY_LANGUAGE` (defaults to `en`). The birthday template
must be approved and match the `birthday` entry in the template map. The
scheduled trigger is not installed automatically; review the Test Mode
configuration before running `installWhatsAppBirthdayTrigger`.
Both the `birthday` and `qr_unsent` template bodies use one positional
placeholder, `{{1}}`, which the sender fills with the contact's first name.
The birthday template also needs an image header. The media uploaded while
creating the Meta template is a review example; the birthday sender still
uploads the image identified by `TEST_WHATSAPP_BIRTHDAY_IMAGE_ID` when it sends.
The `qr_unsent` template must be an approved image-header template with a body
placeholder for the contact's first name. QR images are uploaded from the
Test Mode Drive folder for each template send and passed to Meta as media IDs.

No recipient-number allowlist is used: any valid phone number can be addressed
through the existing send actions. Template, campaign, scheduled birthday, and
bulk QR sends still require an active Test Mode contact and recorded opt-in in
the test-only `WhatsApp Consent` sheet. The Add Servant form records opt-in
only when its unchecked-by-default checkbox is selected; if consent cannot be
saved, automatic delivery is skipped while the servant remains saved. The
generated QR card is sent using the approved image-header template, which does
not require an open 24-hour window. Manual one-off QR image sends also require
recorded opt-in and an open 24-hour customer-service window. Bulk QR templates
skip contacts without recorded opt-in and process up to 25
contacts per request; the batch can be continued from the inbox. Free-form
replies are rejected after the 24-hour window; choose an approved template and
enter any required template variables one per line. The bulk QR and birthday
controls require the Test Mode spreadsheet owner.

### Inbox images and audio

Servants' inbound JPEG/PNG images and supported audio messages (AAC, AMR, MP4,
MPEG, and OGG) can be previewed from the conversation. Media is fetched from
Meta only after an administrator selects the preview control; the access token
stays server-side, and the media bytes are held in page memory only. Preview
limits are 5 MiB for images and 16 MiB for audio.

During an open 24-hour reply window, the inbox can send a PNG or JPEG image up
to 5 MiB to a selected recipient with a valid phone number. The image button sends
the selected image without a caption. Sending an image outside the reply window
is blocked; use an approved template instead. This feature adds no Script
Properties and does not change production WhatsApp behavior.

### Signed webhook gateway

Apps Script does not expose request headers to `doPost`, so Meta's
`X-Hub-Signature-256` must be checked before forwarding. The Worker in
[`whatsapp-gateway/worker.mjs`](./whatsapp-gateway/worker.mjs) performs that
signature check and forwards only to a Test Mode Apps Script `/exec` endpoint.
Deploy it as a separate test Worker, then configure these Worker secrets:

| Worker secret | Value |
| --- | --- |
| `TEST_WHATSAPP_META_APP_SECRET` | Meta app secret for the test app |
| `TEST_WHATSAPP_VERIFY_TOKEN` | Random token entered as Meta's webhook Verify Token |
| `TEST_WHATSAPP_GAS_FORWARD_TOKEN` | Same random value as `TEST_WHATSAPP_GATEWAY_TOKEN` in Test Mode Apps Script |
| `TEST_WHATSAPP_GAS_WEBHOOK_URL` | Deployed Test Mode GAS URL, `https://script.google.com/macros/s/<test-deployment-id>/exec` |

Use the deployed **Worker URL** as Meta's callback URL and subscribe it to
`messages`. Do not add a secret to the callback URL. The Worker accepts only
the configured `script.google.com/macros/s/.../exec` destination, validates
the Meta signature, and sends the shared forwarding token in the request body.
If Apps Script redirects its response, the Worker follows only the HTTPS
Google Content Service URL (`script.googleusercontent.com/macros/echo`) and
never forwards the secret envelope to that response URL or any other origin.
The Test Mode backend then checks that token and the phone-number ID before
storing messages in the Test Mode spreadsheet.

This cannot be reduced to only a Meta access token: inbound webhooks also
require Meta app setup, a deployed gateway, a Test Mode GAS deployment, a
forwarding secret, and Meta's webhook subscription. Approved templates,
recorded recipient consent, and the 24-hour service window are also enforced
for applicable outbound messages. Do not connect production credentials, data,
or deployments to this integration. No gateway or Apps Script deployment is
performed by this repository change.

Focused local checks:
`node --test tests/test-mode-whatsapp.test.js tests/test-mode-whatsapp-gateway.test.js tests/test-mode-whatsapp-ui.test.js`.

If settings-password checks fail after changing the password, the saved
`Password` row in the test `Settings` sheet is authoritative; the initial
`TEST_INITIAL_SETTINGS_PASSWORD` Script Property is only used when creating
that sheet. Deploy `TestMode/Backend/Code.js` together with all companion `.gs`
modules to the separate Test Mode GAS project after updating any backend file.
API actions require the test user's email to be present in the test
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

The sign-in view uses a lightweight, theme-aware CSS backdrop and a contained
login panel. The full-screen sign-in surface keeps the underlying app
inaccessible until sign-in; the background does not autoplay media.
`Frontend/Assets/video.mp4` remains in the repository but is not requested by
the Test Mode page or precached by its service worker.

The shared Test Mode interface uses consistent surfaces, control sizes, focus
states, and spacing across its header, dashboard, and forms. The dashboard
keeps the existing one-, two-, and three-column layouts and provides a
**Customize Dashboard** editor. A signed-in Test Mode account can
reorder its action shortcuts using pointer dragging or the move buttons, show or
hide shortcuts, and resize tiles. On touch screens, press and hold an enabled
shortcut to open the editor. Dashboard area filters organize shortcuts by
attendance, people, reports, communication, and administration. Saving stores
preferences in Test Mode's namespaced browser storage under the account email;
the previous shared layout setting is migrated when an account has no saved
dashboard preferences. Cancel discards the current edit session, and reset
requires confirmation.

After authorization, primary navigation uses a responsive sidebar that becomes
a five-destination bottom dock on narrow screens. The sign-in view uses the
desktop or mobile Test Mode background image at the matching viewport size.

The Appearance settings include system/light/dark modes, five palettes, three
visual styles, compact/comfortable density, and rounded/soft/square corners.
Theme changes preview live; Apply saves the preview, Cancel restores the saved
appearance, and Reset restores the default appearance.

The **Analytics Center** is an online-only, read-only Test Mode report. It
provides a validated date range (maximum 366 days), optional previous-period
comparison, attendance and delay trends, supported registration/check-in/
checkout counts, paginated detail views, and filtered CSV exports. Metrics are
shown as unavailable when their source sheet or expected schema is missing.
Attendance uses explicit marks or valid non-cancelled check-ins; blank marks are
unknown and are not treated as absences. Delay minutes come from `Delay
Details`, not the aggregate `Delays` tab. Administrator-activity summaries and
detail views require Test Mode spreadsheet-owner access. Analytics source reads
have a fixed size limit; oversized source sheets fail explicitly instead of
being loaded without bounds. Analytics responses are not stored in the offline
API-response cache; this report cannot be used offline.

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
