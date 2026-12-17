const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { readViewSource } = require("./helpers/test-mode-frontend-sources");
const { readTestModeBackendSource } = require("./helpers/test-mode-backend-source");

const backendSource = readTestModeBackendSource();
const frontendPath = path.join(__dirname, "..", "TestMode", "Frontend");
const MESSAGE_HEADERS = [
  "Received At", "Phone", "Direction", "Message Type", "Message",
  "WhatsApp Message ID", "Status", "Contact ID", "Conversation ID",
  "Media Reference", "Delivery Failure", "Read State", "Latest Inbound At",
  "Context Message ID", "Provider Timestamp", "Status Timestamp",
];
const OLD_MESSAGE_HEADERS = MESSAGE_HEADERS.slice(0, 7);
const APPROVED_TEMPLATES = JSON.stringify({
  qr_unsent: "qr_test",
  checkout_all: "checkout_test",
  birthday: "birthday_test",
});

function createSheet(rows = []) {
  const data = rows.map((row) => row.slice());
  function getRange(row, column, numRows = 1, numColumns = 1) {
    return {
      getValues() {
        return Array.from({ length: numRows }, (_, rowOffset) =>
          Array.from({ length: numColumns }, (_, columnOffset) => {
            const value = data[row + rowOffset - 1] &&
              data[row + rowOffset - 1][column + columnOffset - 1];
            return value === undefined ? "" : value;
          })
        );
      },
      setValues(values) {
        values.forEach((valuesRow, rowOffset) => {
          const targetRow = row + rowOffset - 1;
          while (data.length <= targetRow) data.push([]);
          valuesRow.forEach((value, columnOffset) => {
            data[targetRow][column + columnOffset - 1] = value;
          });
        });
        return this;
      },
      setValue(value) {
        while (data.length < row) data.push([]);
        while (data[row - 1].length < column) data[row - 1].push("");
        data[row - 1][column - 1] = value;
        return this;
      },
    };
  }
  return {
    data,
    appendRow(row) {
      data.push(row.slice());
      return this;
    },
    getRange,
    getDataRange() {
      return getRange(1, 1, data.length, this.getLastColumn());
    },
    getLastRow() {
      return data.length;
    },
    getLastColumn() {
      return data.reduce((max, row) => Math.max(max, row.length), 0);
    },
    setFrozenRows() {},
  };
}

function createWhatsAppContext(overrides = {}) {
  const properties = {
    TEST_MODE_ENABLED: "true",
    TEST_SPREADSHEET_ID: "test-sheet",
    PRODUCTION_SPREADSHEET_ID: "production-sheet",
    TEST_WHATSAPP_ACCESS_TOKEN: "test-access-token",
    TEST_WHATSAPP_PHONE_NUMBER_ID: "123456789",
    TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN: "legacy-verification-secret",
    TEST_WHATSAPP_GATEWAY_TOKEN: "test-gateway-secret",
    TEST_WHATSAPP_BIRTHDAY_TEMPLATE_NAME: "birthday_test",
    TEST_WHATSAPP_BIRTHDAY_IMAGE_ID: "cake-image",
    TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES: APPROVED_TEMPLATES,
    TEST_WHATSAPP_AUTOMATION_ENABLED: "false",
    TEST_WHATSAPP_SCHEDULING_ENABLED: "false",
    ...overrides.properties,
  };
  const calls = [];
  const sheets = new Map();
  const spreadsheet = {
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet: (name) => {
      const sheet = createSheet();
      sheets.set(name, sheet);
      return sheet;
    },
  };
  if (overrides.sheets) {
    Object.entries(overrides.sheets).forEach(([name, sheet]) => sheets.set(name, sheet));
  }
  const context = {
    console,
    Date,
    Set,
    Map,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => properties[key] || null,
        setProperty: (key, value) => {
          properties[key] = String(value);
        },
        deleteProperty: (key) => {
          delete properties[key];
        },
        getProperties: () => ({ ...properties }),
      }),
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        calls.push({ url, options });
        if (typeof overrides.fetch === "function")
          return overrides.fetch(url, options, calls);
        const body = url.endsWith("/media")
          ? { id: "media-image-id" }
          : { messages: [{ id: `wamid.test-${calls.length}` }] };
        return httpResponse(200, body);
      },
    },
    DriveApp: {
      getFileById: (id) => ({
        getBlob: () => ({
          id,
          setName(name) {
            this.name = name;
            return this;
          },
        }),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {},
        releaseLock() {},
      }),
    },
    SpreadsheetApp: { openById: () => spreadsheet },
    ContentService: {
      createTextOutput: (text) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
      MimeType: { JSON: "application/json" },
    },
    Utilities: {
      formatDate: (_date, _timezone, format) =>
        format === "yyyy-MM-dd" ? "2026-03-15" : "03-15",
      base64Decode: (value) => Array.from(Buffer.from(String(value), "base64")),
      base64Encode: (value) =>
        Buffer.from(Array.from(value, (byte) => byte & 255)).toString("base64"),
      newBlob: (value, type, name) => ({
        bytes: Array.from(value),
        type,
        name,
        setName(nextName) {
          this.name = nextName;
          return this;
        },
        getBytes() {
          return this.bytes;
        },
      }),
    },
    Session: { getScriptTimeZone: () => "Africa/Cairo" },
    ...overrides.globals,
  };
  vm.createContext(context);
  vm.runInContext(backendSource, context);
  context.testModeConfigurationError_ = () => null;
  return { context, calls, properties, sheets, spreadsheet };
}

function configureStudentAddContext(context, spreadsheet, rosterSheet) {
  context.getTestSpreadsheet_ = () => spreadsheet;
  context.ensureRosterSchema_ = () => {};
  context.getAdminNameByEmail = () => "Test Admin";
  context.getSettings = () => ({});
  context.isAttendanceTimeAllowedAt_ = () => false;
  context.generateAllCardsFromRoster = (id) => ({
    cards: [{
      id: String(id),
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });
  context.getRosterManagement_ = () => {
    const row = rosterSheet.data[1];
    return {
      success: true,
      people: [{
        id: String(row[0]),
        name: String(row[1]),
        phone: String(row[3]),
        driveUrl: "https://drive.google.com/file/d/test-card-file/view",
        active: true,
      }],
    };
  };
}

function makeWebhookEvent(envelope, queryParameters = {}) {
  return {
    parameter: queryParameters,
    postData: { contents: JSON.stringify(envelope) },
  };
}

function makeWebhookEnvelope(payload, token = "test-gateway-secret") {
  return { gateway_token: token, payload };
}

function inboundPayload(message, phoneNumberId = "123456789") {
  return {
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        value: {
          metadata: { phone_number_id: phoneNumberId },
          messages: [message],
        },
      }],
    }],
  };
}

function httpResponse(status, body, bytes = []) {
  return {
    getResponseCode: () => status,
    getContentText: () => JSON.stringify(body || {}),
    getBlob: () => ({
      getBytes: () => bytes.slice(),
    }),
  };
}

test("phone normalization accepts international and configured Egyptian local numbers", () => {
  const { context } = createWhatsAppContext();
  assert.equal(context.normalizeWhatsAppPhone_("+20 (10) 1234-5678", "20"), "201012345678");
  assert.equal(context.normalizeWhatsAppPhone_("01012345678", "20"), "201012345678");
  assert.equal(context.normalizeWhatsAppPhone_("not-a-number", "20"), "");
});

test("status exposes actual readiness and missing property names, never credential values", () => {
  const incomplete = createWhatsAppContext({
    properties: {
      TEST_WHATSAPP_ACCESS_TOKEN: "",
      TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES: "",
    },
  });
  const status = incomplete.context.getWhatsAppAutomationStatus_();
  assert.equal(status.success, true);
  assert.equal(status.providerImplemented, false);
  assert.equal(status.features.textMessaging, false);
  assert.ok(status.missingProperties.includes("TEST_WHATSAPP_ACCESS_TOKEN"));
  assert.ok(status.missingProperties.includes("TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES"));
  assert.doesNotMatch(JSON.stringify(status), /test-access-token|test-gateway-secret|legacy-verification-secret/);

  const ready = createWhatsAppContext().context.getWhatsAppAutomationStatus_();
  assert.equal(ready.providerImplemented, true);
  assert.equal(ready.configured, true);
  assert.equal(ready.features.inboundWebhook, true);
  assert.ok(!ready.missingProperties.includes("TEST_WHATSAPP_ALLOWED_RECIPIENTS"));
  assert.equal(ready.sendingEnabled, false);
  assert.equal(ready.schedulingEnabled, false);
  assert.equal(ready.features.birthdayCampaign, false);
  assert.deepEqual({ ...ready.approvedTemplates }, {
    birthday: "birthday_test",
    checkout_all: "checkout_test",
    qr_unsent: "qr_test",
  });
  assert.doesNotMatch(JSON.stringify(ready), /test-access-token|test-gateway-secret/);
});

test("WhatsApp diagnostics verify Meta access without sending a message or exposing credentials", () => {
  const { context, calls } = createWhatsAppContext({
    fetch: (url, options) => {
      assert.match(url, /\/123456789\?fields=id,display_phone_number,verified_name$/);
      assert.equal(options.method, "get");
      assert.equal(options.headers.Authorization, "Bearer test-access-token");
      assert.equal("payload" in options, false);
      return httpResponse(200, {
        id: "123456789",
        display_phone_number: "+15555550123",
        verified_name: "Test number",
      });
    },
  });
  const result = context.diagnoseWhatsAppDelivery_();
  const checks = Object.fromEntries(result.checks.map((check) => [check.id, check]));

  assert.equal(result.success, true);
  assert.equal(checks.configuration.status, "ready");
  assert.equal(checks.templates.status, "configured");
  assert.equal(checks.metaConnection.status, "ready");
  assert.equal(checks.recentDelivery.status, "not_run");
  assert.equal(calls.length, 1);
  assert.match(backendSource, /action === "diagnose_whatsapp_delivery"[\s\S]*diagnoseWhatsAppDelivery_\(\)/);
  assert.doesNotMatch(JSON.stringify(result), /test-access-token|test-gateway-secret|15555550123/);
});

test("WhatsApp diagnostics show Meta errors and skip the provider when settings are missing", () => {
  const rejected = createWhatsAppContext({
    fetch: () => httpResponse(401, {
      error: {
        message: "Invalid OAuth token; access_token=hidden-token",
        code: 190,
        error_subcode: 463,
      },
    }),
  });
  const failed = rejected.context.diagnoseWhatsAppDelivery_();
  const metaFailure = failed.checks.find((check) => check.id === "metaConnection");
  assert.equal(metaFailure.status, "failed");
  assert.equal(metaFailure.httpStatus, 401);
  assert.equal(metaFailure.providerCode, 190);
  assert.match(metaFailure.detail, /access_token=\[redacted\]/);
  assert.doesNotMatch(JSON.stringify(failed), /test-access-token|test-gateway-secret|hidden-token/);
  assert.equal(rejected.calls.length, 1);

  const missing = createWhatsAppContext({
    properties: {
      TEST_WHATSAPP_ACCESS_TOKEN: " ",
      TEST_WHATSAPP_PHONE_NUMBER_ID: "",
    },
  });
  const skipped = missing.context.diagnoseWhatsAppDelivery_();
  const metaSkipped = skipped.checks.find((check) => check.id === "metaConnection");
  assert.equal(metaSkipped.status, "not_run");
  assert.ok(metaSkipped.missingProperties.includes("TEST_WHATSAPP_ACCESS_TOKEN"));
  assert.equal(missing.calls.length, 0);
});

test("WhatsApp diagnostics treat whitespace-only gateway secrets as missing", () => {
  const { context, calls } = createWhatsAppContext({
    properties: {
      TEST_WHATSAPP_ACCESS_TOKEN: " ",
      TEST_WHATSAPP_GATEWAY_TOKEN: "   ",
    },
  });
  const result = context.diagnoseWhatsAppDelivery_();
  const checks = Object.fromEntries(result.checks.map((check) => [check.id, check]));

  assert.equal(checks.deliveryWebhook.status, "blocked");
  assert.equal(checks.metaConnection.status, "not_run");
  assert.equal(calls.length, 0);
});

test("WhatsApp diagnostics flag accepted sends without later webhook status", () => {
  const sheet = createSheet([
    MESSAGE_HEADERS,
    [
      new Date(Date.now() - 15 * 60 * 1000), "201012345678", "outbound",
      "template", "Template: birthday_test\nVariables: Test\nImage attached",
      "wamid.accepted", "accepted", "201012345678", "201012345678",
      "media-image-id", "", false, "", "", "", "",
    ],
  ]);
  const { context } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
  });
  const result = context.diagnoseWhatsAppDelivery_();
  const delivery = result.checks.find((check) => check.id === "recentDelivery");
  assert.equal(delivery.status, "warning");
  assert.equal(delivery.counts.accepted, 1);
  assert.equal(delivery.staleAcceptedCount, 1);
  assert.equal(delivery.latestOutbound.messageIdPresent, true);
  assert.doesNotMatch(JSON.stringify(delivery), /201012345678|media-image-id/);
});

test("WhatsApp diagnostics scan past inbound history for the latest 50 outbound sends", () => {
  const phone = "201012345678";
  const oldTimestamp = new Date(Date.now() - 15 * 60 * 1000);
  const outboundRows = Array.from({ length: 55 }, (_, index) => {
    const failed = index === 54;
    return [
      oldTimestamp, phone, "outbound", "text", "Test message",
      `wamid.test-${index}`, failed ? "failed" : "accepted", phone, phone,
      "", failed ? "Provider rejected message" : "", false, "", "", "", "",
    ];
  });
  const inboundRows = Array.from({ length: 1100 }, (_, index) => [
    new Date(), phone, "inbound", "text", `Reply ${index}`,
    `wamid.inbound-${index}`, "", phone, phone, "", "", false, "", "", "", "",
  ]);
  const sheet = createSheet([
    MESSAGE_HEADERS,
    ...outboundRows,
    ...inboundRows,
  ]);
  const { context } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
  });

  const result = context.diagnoseWhatsAppDelivery_();
  const delivery = result.checks.find((check) => check.id === "recentDelivery");

  assert.equal(delivery.outboundCount, 50);
  assert.equal(delivery.counts.accepted, 49);
  assert.equal(delivery.counts.failed, 1);
  assert.equal(delivery.staleAcceptedCount, 49);
  assert.equal(delivery.latestOutbound.status, "failed");
  assert.equal(delivery.latestFailure, "Provider rejected message");
});

test("outbound template records retain submitted values and image-header media", () => {
  const { context } = createWhatsAppContext();
  const templateMessage = {
    type: "template",
    template: {
      name: "birthday_test",
      components: [
        {
          type: "header",
          parameters: [{ type: "image", image: { id: "media-image-id" } }],
        },
        {
          type: "body",
          parameters: [{ type: "text", text: "Test" }],
        },
      ],
    },
  };
  const sheet = context.getWhatsAppMessagesSheet_();
  context.recordWhatsAppOutboundMessage_(
    "+14155550100",
    templateMessage,
    "wamid.template",
    "accepted",
    "",
  );
  assert.match(sheet.data[1][4], /Template: birthday_test/);
  assert.match(sheet.data[1][4], /Variables: Test/);
  assert.match(sheet.data[1][4], /Image attached/);
  assert.equal(sheet.data[1][9], "media-image-id");

  context.recordWhatsAppOutboundMessage_(
    "+14155550100",
    templateMessage,
    "",
    "failed",
    "Meta rejected the send.",
  );
  assert.doesNotMatch(sheet.data[2][4], /Image attached/);
  assert.equal(sheet.data[2][9], "");
});

test("QR sending uploads the PNG as WhatsApp media and sends its media ID, not a link", () => {
  const { context, calls } = createWhatsAppContext();
  context.isWhatsAppConsentGranted_ = () => true;
  context.getWhatsAppMessagesSheet_().appendRow([
    new Date(),
    "201012345678",
    "inbound",
    "text",
    "Please send my card.",
    "wamid.request",
    "received",
    "201012345678",
    "201012345678",
    "",
    "",
    false,
    new Date(),
    "",
    "",
    "",
  ]);
  const result = context.sendWhatsAppQrForPerson_(
    { id: "12", name: "Test Servant", fileId: "test-card-file" },
    "+201012345678",
  );
  assert.equal(result.success, true);
  assert.equal(result.status, "accepted");
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/123456789\/media$/);
  assert.equal(calls[0].options.payload.file.id, "test-card-file");
  assert.match(calls[1].url, /\/123456789\/messages$/);
  const message = JSON.parse(calls[1].options.payload);
  assert.equal(message.type, "image");
  assert.equal(message.image.id, "media-image-id");
  assert.equal("link" in message.image, false);
});

test("QR template sends the uploaded media ID in the image header and the name in the body", () => {
  const { context, calls } = createWhatsAppContext();
  context.isWhatsAppConsentGranted_ = () => true;
  const result = context.sendWhatsAppQrTemplateForPerson_({
    id: "12",
    active: true,
    name: "Test Servant",
    phone: "+201012345678",
    driveUrl: "https://drive.google.com/file/d/test-card-file/view",
  }, "+201012345678");

  assert.equal(result.success, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/123456789\/media$/);
  assert.match(calls[1].url, /\/123456789\/messages$/);
  const message = JSON.parse(calls[1].options.payload);
  assert.equal(message.type, "template");
  assert.equal(message.template.name, "qr_test");
  assert.deepEqual(
    JSON.parse(JSON.stringify(message.template.components)),
    [
      {
        type: "header",
        parameters: [{ type: "image", image: { id: "media-image-id" } }],
      },
      {
        type: "body",
        parameters: [{ type: "text", text: "Test" }],
      },
    ],
  );
  const outboundMessages = context.getWhatsAppMessages_().messages;
  assert.equal(outboundMessages[0].status, "accepted");
});

test("individual QR sends require recorded consent and an open 24-hour window", () => {
  const { context, calls } = createWhatsAppContext();
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      active: true,
      name: "Test Servant",
      phone: "+201012345678",
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });
  context.isWhatsAppConsentGranted_ = () => false;
  let phoneUpdated = false;
  context.updateRosterPerson_ = () => {
    phoneUpdated = true;
    return { success: true };
  };

  const noConsent = context.sendWhatsAppQrToServant_("12", "+14155550123");
  assert.equal(noConsent.success, false);
  assert.equal(noConsent.code, "WHATSAPP_OPT_IN_REQUIRED");
  assert.equal(phoneUpdated, false);
  assert.equal(calls.length, 0);

  context.isWhatsAppConsentGranted_ = () => true;
  const noWindow = context.sendWhatsAppQrToServant_("12", "+14155550123");
  assert.equal(noWindow.success, false);
  assert.equal(noWindow.code, "WHATSAPP_TEMPLATE_REQUIRED");
  assert.equal(phoneUpdated, false);
  assert.equal(calls.length, 0);

  context.getWhatsAppMessagesSheet_().appendRow([
    new Date(),
    "14155550123",
    "inbound",
    "text",
    "Please send my card.",
    "wamid.request",
    "received",
    "201012345678",
    "201012345678",
    "",
    "",
    false,
    new Date(),
    "",
    "",
    "",
  ]);
  const sent = context.sendWhatsAppQrToServant_("12", "+14155550123");
  assert.equal(sent.success, true);
  assert.equal(phoneUpdated, true);
  assert.equal(calls.length, 2);
});

test("bulk QR sends still skip contacts without recorded consent", () => {
  const { context, calls } = createWhatsAppContext();
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      active: true,
      name: "Test Servant",
      phone: "+201012345678",
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });
  context.isWhatsAppConsentGranted_ = () => false;

  const result = context.sendWhatsAppQrToAll_(0, "qr-no-consent-test");

  assert.equal(result.success, true);
  assert.equal(result.skipped, 1);
  assert.equal(result.sent, 0);
  assert.equal(calls.length, 0);
});

test("bulk QR sends use the approved image template without a 24-hour window", () => {
  const { context, calls, properties } = createWhatsAppContext();
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      active: true,
      name: "Test Servant",
      phone: "+201012345678",
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });
  context.isWhatsAppConsentGranted_ = () => true;

  const result = context.sendWhatsAppQrToAll_(0, "qr-window-test");
  assert.equal(result.success, true);
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.skipped, 0);
  assert.equal(calls.length, 2);
  const message = JSON.parse(calls[1].options.payload);
  assert.equal(message.type, "template");
  assert.equal(message.template.name, "qr_test");
  assert.equal(message.template.components[0].type, "header");
  assert.equal(
    properties["TEST_WHATSAPP_QR_CAMPAIGN_qr-window-test_12"],
    "SENT",
  );
});

test("bulk QR sends normalize phone numbers and release failed idempotency reservations", () => {
  const person = {
    id: "12",
    active: true,
    name: "Test Servant",
    phone: "+201012345678",
    driveUrl: "https://drive.google.com/file/d/test-card-file/view",
  };
  const openWindow = createWhatsAppContext();
  openWindow.context.getRosterManagement_ = () => ({
    success: true,
    people: [person],
  });
  openWindow.context.isWhatsAppConsentGranted_ = () => true;
  const sent = openWindow.context.sendWhatsAppQrToAll_(0, "qr-normalized-test");
  assert.equal(sent.sent, 1);
  assert.equal(sent.failed, 0);
  assert.equal(openWindow.calls.length, 2);
  assert.equal(
    JSON.parse(openWindow.calls[1].options.payload).type,
    "template",
  );
  assert.equal(
    openWindow.properties["TEST_WHATSAPP_QR_CAMPAIGN_qr-normalized-test_12"],
    "SENT",
  );

  const failedUpload = createWhatsAppContext();
  failedUpload.context.getRosterManagement_ = () => ({
    success: true,
    people: [person],
  });
  failedUpload.context.isWhatsAppConsentGranted_ = () => true;
  failedUpload.context.getWhatsAppMessagesSheet_().appendRow([
    new Date(),
    "201012345678",
    "inbound",
    "text",
    "Please send my card.",
    "wamid.request",
    "received",
    "201012345678",
    "201012345678",
    "",
    "",
    false,
    new Date(),
    "",
    "",
    "",
  ]);
  failedUpload.context.UrlFetchApp.fetch = () => {
    throw new Error("Mock media upload failure");
  };
  const failed = failedUpload.context.sendWhatsAppQrToAll_(0, "qr-retry-test");
  assert.equal(failed.sent, 0);
  assert.equal(failed.failed, 1);
  assert.equal(
    failedUpload.properties["TEST_WHATSAPP_QR_CAMPAIGN_qr-retry-test_12"],
    undefined,
  );
});

test("WhatsApp recipient validation accepts any valid number without an allowlist", () => {
  const { context, calls } = createWhatsAppContext();
  const result = context.sendWhatsAppApiMessage_("+14155550123", {
    type: "template",
    template: { name: "birthday_test", language: { code: "en" } },
  });
  assert.equal(result.success, true);
  assert.equal(
    JSON.parse(calls[0].options.payload).to,
    "14155550123",
  );
  assert.throws(
    () => context.sendWhatsAppApiMessage_("not-a-phone", {
      type: "template",
      template: { name: "birthday_test", language: { code: "en" } },
    }),
    /valid phone number/,
  );
  assert.equal(calls.length, 1);
});

test("template replies require consent and accept valid numbers without an allowlist", () => {
  const rosterSheet = createSheet([
    ["ID", "Phone", "Status"],
    ["12", "14155550100", "active"],
  ]);
  const consentSheet = createSheet([
    ["Person ID", "Opted In"],
    ["12", false],
  ]);
  const { context, calls } = createWhatsAppContext({
    sheets: { Roster: rosterSheet, "WhatsApp Consent": consentSheet },
  });
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "Test Servant",
    phone: "+14155550100",
    status: "active",
  }];
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      name: "Test Servant",
      phone: "+14155550100",
      active: true,
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });

  const denied = context.sendWhatsAppTemplate_(
    "+14155550100",
    "birthday_test",
    "en",
    [],
  );
  assert.equal(denied.code, "WHATSAPP_OPT_IN_REQUIRED");
  assert.equal(calls.length, 0);

  consentSheet.data[1][1] = true;
  const sent = context.sendWhatsAppTemplate_(
    "+14155550100",
    "birthday_test",
    "en",
  );
  assert.equal(sent.success, true);
  assert.equal(calls.length, 2);
  const birthdayPayload = JSON.parse(calls[1].options.payload);
  assert.equal(birthdayPayload.template.components[0].type, "header");
  assert.equal(
    birthdayPayload.template.components[0].parameters[0].image.id,
    "media-image-id",
  );
  assert.equal(
    birthdayPayload.template.components[1].parameters[0].text,
    "Test",
  );
});

test("inbox QR template uses the contact name and generated card image automatically", () => {
  const rosterSheet = createSheet([
    ["ID", "Phone", "Status"],
    ["12", "+14155550100", "active"],
  ]);
  const consentSheet = createSheet([
    ["Person ID", "Opted In"],
    ["12", true],
  ]);
  const { context, calls } = createWhatsAppContext({
    sheets: { Roster: rosterSheet, "WhatsApp Consent": consentSheet },
  });
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "Test Servant",
    phone: "+14155550100",
    status: "active",
  }];
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      name: "Test Servant",
      phone: "+14155550100",
      active: true,
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });

  const sent = context.sendWhatsAppTemplate_(
    "+14155550100",
    "qr_test",
    "en",
    ["Ignored manual value"],
  );

  assert.equal(sent.success, true, JSON.stringify(sent));
  assert.equal(calls.length, 2);
  const qrPayload = JSON.parse(calls[1].options.payload);
  assert.equal(qrPayload.template.components[0].type, "header");
  assert.equal(
    qrPayload.template.components[0].parameters[0].image.id,
    "media-image-id",
  );
  assert.equal(
    qrPayload.template.components[1].parameters[0].text,
    "Test",
  );
});

test("free-form sends allow the window strictly before 24 hours and reject at the boundary", () => {
  const { context, calls, sheets } = createWhatsAppContext();
  const sheet = context.getWhatsAppMessagesSheet_();
  const now = Date.now();
  sheet.appendRow([
    new Date(now - 24 * 60 * 60 * 1000 + 60 * 1000), "201012345678", "inbound",
    "text", "Hello", "wamid.in-window", "received", "201012345678",
    "201012345678", "", "", false,
    new Date(now - 24 * 60 * 60 * 1000 + 60 * 1000),
    "", "", "",
  ]);
  const inside = context.sendWhatsAppText_("+201012345678", "Reply");
  assert.equal(inside.success, true);
  assert.equal(calls.length, 1);
  assert.equal(sheets.get("WhatsApp Messages").data.length, 3);

  const boundarySheet = context.getWhatsAppMessagesSheet_();
  boundarySheet.data[1][0] = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const boundaryCallCount = calls.length;
  const atBoundary = context.sendWhatsAppText_("+201012345678", "Too late");
  assert.equal(atBoundary.success, false);
  assert.equal(atBoundary.code, "WHATSAPP_TEMPLATE_REQUIRED");
  assert.equal(calls.length, boundaryCallCount);
});

test("old seven-column message sheet migrates repeatably without losing message rows", () => {
  const oldSheet = createSheet([
    OLD_MESSAGE_HEADERS,
    [new Date("2026-01-02T03:04:05.000Z"), "201012345678", "inbound", "text", "Old row", "wamid.old", "received"],
  ]);
  const { context } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": oldSheet },
  });
  const first = context.getWhatsAppMessages_();
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0].message, "Old row");
  assert.equal(oldSheet.data[1][5], "wamid.old");
  assert.deepEqual(oldSheet.data[0].slice(0, 7), OLD_MESSAGE_HEADERS);
  assert.ok(MESSAGE_HEADERS.every((header) => oldSheet.data[0].includes(header)));
  const columnsAfterFirstMigration = oldSheet.getLastColumn();
  context.getWhatsAppMessages_();
  assert.equal(oldSheet.getLastColumn(), columnsAfterFirstMigration);
  assert.equal(oldSheet.data.length, 2);
});

test("gateway webhook rejects direct/query-token posts and accepts only the body envelope", () => {
  const { context, sheets } = createWhatsAppContext();
  const payload = inboundPayload({
    id: "wamid.gateway",
    from: "14155550123",
    type: "text",
    timestamp: String(Math.floor(Date.now() / 1000)),
    text: { body: "Gateway accepted" },
  });
  const direct = context.processWhatsAppWebhook_(
    makeWebhookEvent(payload, { gateway_token: "test-gateway-secret" }),
    payload,
  );
  assert.equal(JSON.parse(direct.text).code, "WEBHOOK_UNAUTHORIZED");
  assert.equal(sheets.has("WhatsApp Messages"), false);

  const accepted = context.processWhatsAppWebhook_(
    makeWebhookEvent(makeWebhookEnvelope(payload)),
    makeWebhookEnvelope(payload),
  );
  assert.deepEqual(JSON.parse(accepted.text), { success: true, saved: 1, updated: 0 });
  assert.equal(sheets.get("WhatsApp Messages").data.length, 2);
  assert.equal(sheets.get("WhatsApp Messages").data[1][1], "14155550123");

  const wrongToken = makeWebhookEnvelope(payload, "wrong");
  const rejected = context.processWhatsAppWebhook_(
    makeWebhookEvent(wrongToken),
    wrongToken,
  );
  assert.equal(JSON.parse(rejected.text).code, "WEBHOOK_UNAUTHORIZED");
});

test("inbound messages deduplicate and preserve non-text media references and latest inbound time", () => {
  const { context, sheets } = createWhatsAppContext();
  const imageMessage = {
    id: "wamid.image",
    from: "201012345678",
    type: "image",
    timestamp: String(Math.floor(Date.now() / 1000)),
    image: { id: "meta-media-1", caption: "Photo" },
  };
  const envelope = makeWebhookEnvelope(inboundPayload(imageMessage));
  const event = makeWebhookEvent(envelope);
  assert.equal(JSON.parse(context.processWhatsAppWebhook_(event, envelope).text).saved, 1);
  assert.equal(JSON.parse(context.processWhatsAppWebhook_(event, envelope).text).saved, 0);
  const row = sheets.get("WhatsApp Messages").data[1];
  assert.equal(row[2], "inbound");
  assert.equal(row[3], "image");
  assert.equal(row[4], "Photo");
  assert.equal(row[9], "meta-media-1");
  assert.ok(row[12] instanceof Date);

  const audioEnvelope = makeWebhookEnvelope(inboundPayload({
    id: "wamid.audio",
    from: "201012345678",
    type: "audio",
    timestamp: String(Math.floor(Date.now() / 1000) + 1),
    audio: { id: "meta-audio-1", mime_type: "audio/ogg; codecs=opus", voice: true },
  }));
  assert.equal(
    JSON.parse(
      context.processWhatsAppWebhook_(
        makeWebhookEvent(audioEnvelope),
        audioEnvelope,
      ).text,
    ).saved,
    1,
  );
  const audioRow = sheets.get("WhatsApp Messages").data[2];
  assert.equal(audioRow[3], "audio");
  assert.equal(audioRow[9], "meta-audio-1");
});

test("WhatsApp media fetch previews recorded images, audio, and template image headers", () => {
  const sheet = createSheet([
    MESSAGE_HEADERS,
    [
      new Date(), "201012345678", "inbound", "image", "Birthday photo",
      "wamid.image", "received", "12", "201012345678", "meta-image-id",
      "", false, new Date(), "", "", "",
    ],
    [
      new Date(), "201012345678", "inbound", "audio", "[audio message]",
      "wamid.audio", "received", "12", "201012345678", "meta-audio-id",
      "", false, new Date(), "", "", "",
    ],
    [
      new Date(), "201012345678", "outbound", "template",
      "Template: qr_test\nVariables: Test\nImage attached",
      "wamid.template", "accepted", "12", "201012345678", "meta-template-image",
      "", false, new Date(), "", "", "",
    ],
  ]);
  const { context, calls } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
    fetch: (url, options) => {
      if (url.endsWith("/meta-image-id")) {
        assert.equal(options.headers.Authorization, "Bearer test-access-token");
        return httpResponse(200, {
          url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/image",
          mime_type: "image/jpeg",
          file_size: 3,
        });
      }
      if (url.endsWith("/meta-audio-id")) {
        return httpResponse(200, {
          url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/audio",
          mime_type: "audio/ogg; codecs=opus",
          file_size: 4,
        });
      }
      if (url.endsWith("/meta-template-image")) {
        return httpResponse(200, {
          url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/template-image",
          mime_type: "image/png",
          file_size: 8,
        });
      }
      if (url.includes("lookaside.fbsbx.com/whatsapp_business/attachments/image"))
        return httpResponse(200, {}, [255, 216, 255]);
      if (url.includes("lookaside.fbsbx.com/whatsapp_business/attachments/template-image"))
        return httpResponse(200, {}, [137, 80, 78, 71, 13, 10, 26, 10]);
      if (url.includes("lookaside.fbsbx.com/whatsapp_business/attachments/audio"))
        return httpResponse(200, {}, [79, 103, 103, 83]);
      throw new Error("Unexpected media URL.");
    },
  });

  const image = context.getWhatsAppMedia_("wamid.image");
  assert.equal(image.success, true);
  assert.equal(image.mimeType, "image/jpeg");
  assert.deepEqual(Array.from(Buffer.from(image.base64, "base64")), [255, 216, 255]);

  const audio = context.getWhatsAppMedia_("wamid.audio");
  assert.equal(audio.success, true);
  assert.equal(audio.mimeType, "audio/ogg");
  assert.deepEqual(Array.from(Buffer.from(audio.base64, "base64")), [79, 103, 103, 83]);
  const templateImage = context.getWhatsAppMedia_("wamid.template");
  assert.equal(templateImage.success, true);
  assert.equal(templateImage.mimeType, "image/png");
  assert.deepEqual(
    Array.from(Buffer.from(templateImage.base64, "base64")),
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  assert.equal(calls.length, 6);
  assert.doesNotMatch(JSON.stringify(image), /test-access-token/);
});

test("WhatsApp media fetch rejects unknown messages, unsupported MIME types, large files, and external hosts", () => {
  const row = [
    new Date(), "201012345678", "inbound", "audio", "[audio message]",
    "wamid.audio", "received", "12", "201012345678", "meta-audio-id",
    "", false, new Date(), "", "", "",
  ];
  const sheet = createSheet([MESSAGE_HEADERS, row]);
  const { context, calls } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
    fetch: () => httpResponse(200, {
      url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/audio",
      mime_type: "audio/ogg",
      file_size: 16 * 1024 * 1024 + 1,
    }),
  });
  assert.equal(
    context.getWhatsAppMedia_("wamid.missing").code,
    "WHATSAPP_MEDIA_NOT_FOUND",
  );
  assert.equal(context.getWhatsAppMedia_("wamid.audio").code, "WHATSAPP_MEDIA_TOO_LARGE");
  assert.equal(calls.length, 1);

  const external = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
    fetch: () => httpResponse(200, {
      url: "https://attacker.example/file",
      mime_type: "audio/ogg",
      file_size: 4,
    }),
  });
  assert.throws(
    () => external.context.getWhatsAppMedia_("wamid.audio"),
    /invalid media URL/,
  );
  assert.equal(external.calls.length, 1);

  const imageSheet = createSheet([
    MESSAGE_HEADERS,
    [
      new Date(), "201012345678", "inbound", "image", "[image message]",
      "wamid.bad-image", "received", "12", "201012345678", "meta-bad-image",
      "", false, new Date(), "", "", "",
    ],
  ]);
  const mismatched = createWhatsAppContext({
    sheets: { "WhatsApp Messages": imageSheet },
    fetch: (url) => url.endsWith("/meta-bad-image")
      ? httpResponse(200, {
        url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/image",
        mime_type: "image/jpeg",
        file_size: 3,
      })
      : httpResponse(200, {}, [0, 1, 2]),
  });
  assert.equal(
    mismatched.context.getWhatsAppMedia_("wamid.bad-image").code,
    "WHATSAPP_MEDIA_UNSUPPORTED",
  );
});

test("manual WhatsApp image sending validates the file, recipient, reply window, and uploads media", () => {
  const { context, calls } = createWhatsAppContext();
  context.recordWhatsAppInboundMessage_({
    id: "wamid.inbound",
    from: "201012345678",
    type: "text",
    timestamp: String(Math.floor(Date.now() / 1000)),
    text: { body: "Hello" },
  }, "201012345678");
  const jpeg = Buffer.from([255, 216, 255, 1]).toString("base64");
  const result = context.sendWhatsAppImage_(
    "+201012345678",
    "image/jpeg",
    jpeg,
  );
  assert.equal(result.success, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/123456789\/media$/);
  assert.equal(calls[0].options.payload.type, "image/jpeg");
  assert.equal(calls[0].options.payload.file.type, "image/jpeg");
  assert.match(calls[1].url, /\/123456789\/messages$/);
  const sentMessage = JSON.parse(calls[1].options.payload);
  assert.equal(sentMessage.type, "image");
  assert.equal(sentMessage.image.id, "media-image-id");
  assert.equal("link" in sentMessage.image, false);

  context.recordWhatsAppInboundMessage_({
    id: "wamid.outside-former-list",
    from: "14155550123",
    type: "text",
    timestamp: String(Math.floor(Date.now() / 1000)),
    text: { body: "Hello" },
  }, "14155550123");
  const outsideFormerList = context.sendWhatsAppImage_(
    "+14155550123",
    "image/jpeg",
    jpeg,
  );
  assert.equal(outsideFormerList.success, true);
  assert.throws(
    () => context.sendWhatsAppImage_("not-a-phone", "image/jpeg", jpeg),
    /valid phone number/,
  );
  assert.throws(
    () => context.sendWhatsAppImage_("+201012345678", "image/svg+xml", jpeg),
    /PNG or JPEG/,
  );
  assert.equal(calls.length, 4);
});

test("outbound delivery status is phone-bound, monotonic, and idempotent on duplicates", () => {
  const sheet = createSheet([MESSAGE_HEADERS]);
  sheet.appendRow([
    new Date(), "201012345678", "outbound", "text", "Sent", "wamid.outbound",
    "accepted", "201012345678", "201012345678", "", "", false, "", "", "", "",
  ]);
  const { context, sheets } = createWhatsAppContext({
    sheets: { "WhatsApp Messages": sheet },
  });
  const status = {
    id: "wamid.outbound",
    status: "delivered",
    timestamp: String(Math.floor(Date.now() / 1000)),
    recipient_id: "201012345678",
  };
  const payload = {
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        value: {
          metadata: { phone_number_id: "123456789" },
          statuses: [status],
        },
      }],
    }],
  };
  const envelope = makeWebhookEnvelope(payload);
  const event = makeWebhookEvent(envelope);
  assert.equal(JSON.parse(context.processWhatsAppWebhook_(event, envelope).text).updated, 1);
  assert.equal(JSON.parse(context.processWhatsAppWebhook_(event, envelope).text).updated, 0);
  assert.equal(sheets.get("WhatsApp Messages").data[1][6], "delivered");

  const mismatchPayload = JSON.parse(JSON.stringify(payload));
  mismatchPayload.entry[0].changes[0].value.metadata.phone_number_id = "999999999";
  const mismatch = makeWebhookEnvelope(mismatchPayload);
  assert.equal(JSON.parse(context.processWhatsAppWebhook_(makeWebhookEvent(mismatch), mismatch).text).updated, 0);
  assert.equal(sheets.get("WhatsApp Messages").data[1][6], "delivered");
});

test("inbox retains every stored recipient and adds conversation summaries and phone read action", () => {
  const { context, sheets } = createWhatsAppContext();
  const envelope = makeWebhookEnvelope(inboundPayload({
    id: "wamid.unread",
    from: "201012345678",
    type: "text",
    timestamp: String(Math.floor(Date.now() / 1000)),
    text: { body: "Unread hello" },
  }));
  context.processWhatsAppWebhook_(makeWebhookEvent(envelope), envelope);
  context.getRosterSnapshot_ = () => [{ phone: "+201012345678", name: "Test Contact" }];
  const inbox = context.getWhatsAppMessages_();
  assert.equal(inbox.success, true);
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].message, "Unread hello");
  assert.equal(inbox.conversations.length, 1);
  assert.deepEqual(
    Object.keys(inbox.conversations[0]).sort(),
    ["phone", "name", "lastMessage", "lastMessageType", "lastMessageAt", "unreadCount", "lastInboundAt", "windowOpen"].sort(),
  );
  assert.equal(inbox.conversations[0].unreadCount, 1);
  assert.equal(inbox.conversations[0].windowOpen, true);

  const unlistedRow = new Array(MESSAGE_HEADERS.length).fill("");
  unlistedRow[0] = new Date();
  unlistedRow[1] = "14155550123";
  unlistedRow[2] = "inbound";
  unlistedRow[3] = "text";
  unlistedRow[4] = "Outside former recipient list";
  unlistedRow[5] = "wamid.outside-former-list";
  sheets.get("WhatsApp Messages").appendRow(unlistedRow);
  const completeInbox = context.getWhatsAppMessages_();
  assert.equal(completeInbox.messages.length, 2);
  assert.equal(completeInbox.messages[0].phone, "14155550123");

  const marked = context.markWhatsAppRead_("+14155550123");
  assert.equal(marked.success, true);
  assert.equal(marked.phone, "14155550123");
  assert.equal(marked.updated, 1);
  assert.equal(sheets.get("WhatsApp Messages").data[2][11], true);
});

test("campaigns require recorded consent, approved templates, automation, and idempotency", () => {
  const roster = createSheet([
    ["ID", "Phone", "Status"],
    ["12", "201012345678", "active"],
  ]);
  const consent = createSheet([
    ["Person ID", "Opted In"],
    ["12", true],
  ]);
  const { context, properties, calls, sheets } = createWhatsAppContext({
    sheets: { Roster: roster, "WhatsApp Consent": consent },
  });

  test("bulk WhatsApp campaigns are restricted to the Test Mode spreadsheet owner", () => {
    const { context } = createWhatsAppContext();
    context.isSpreadsheetOwner_ = () => false;
    assert.equal(
      context.requireWhatsAppCampaignOwner_("test-user@example.invalid").code,
      "OWNER_REQUIRED",
    );
    context.isSpreadsheetOwner_ = () => true;
    assert.equal(
      context.requireWhatsAppCampaignOwner_("owner@example.invalid"),
      null,
    );
  });
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "Test Servant",
    phone: "+201012345678",
    status: "active",
  }];
  const base = {
    type: "birthday",
    personId: "12",
    templateName: "birthday_test",
    idempotencyKey: "campaign-1",
    optedIn: true,
  };
  assert.equal(context.runWhatsAppCampaign_(base).code, "WHATSAPP_AUTOMATION_DISABLED");
  assert.equal(calls.length, 0);

  properties.TEST_WHATSAPP_AUTOMATION_ENABLED = "true";
  const noConsent = context.runWhatsAppCampaign_({ ...base, optedIn: false });
  assert.equal(noConsent.code, "WHATSAPP_OPT_IN_REQUIRED");
  const unapproved = context.runWhatsAppCampaign_({ ...base, templateName: "not_approved" });
  assert.equal(unapproved.code, "WHATSAPP_TEMPLATE_NOT_APPROVED");
  const sent = context.runWhatsAppCampaign_(base);
  assert.equal(sent.success, true);
  assert.equal(sent.sent, 1);
  assert.equal(sent.failures.length, 0);
  const duplicate = context.runWhatsAppCampaign_(base);
  assert.equal(duplicate.skipped, 1);
  assert.equal(calls.length, 1);
  assert.equal(sheets.get("WhatsApp Messages").data[1][3], "template");

  const qrBase = {
    ...base,
    type: "qr_unsent",
    templateName: "qr_test",
    idempotencyKey: "qr-campaign-1",
    language: "ar",
  };
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "   ",
    phone: "+201012345678",
    status: "active",
  }];
  assert.equal(
    context.validateWhatsAppAutomationIntent_(qrBase).code,
    "WHATSAPP_NAME_REQUIRED",
  );
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "Test Servant",
    phone: "+201012345678",
    status: "active",
  }];
  context.getRosterManagement_ = () => ({
    success: true,
    people: [{
      id: "12",
      active: true,
      name: "Test Servant",
      phone: "+201012345678",
      driveUrl: "https://drive.google.com/file/d/test-card-file/view",
    }],
  });
  const qrSent = context.runWhatsAppCampaign_(qrBase);
  assert.equal(qrSent.success, true);
  assert.equal(qrSent.sent, 1);
  const qrPayload = JSON.parse(calls[2].options.payload);
  assert.equal(qrPayload.template.name, "qr_test");
  assert.equal(qrPayload.template.language.code, "ar");
  assert.deepEqual(
    JSON.parse(JSON.stringify(qrPayload.template.components)),
    [
      {
        type: "header",
        parameters: [{ type: "image", image: { id: "media-image-id" } }],
      },
      {
        type: "body",
        parameters: [{ type: "text", text: "Test" }],
      },
    ],
  );

  const schedule = context.installWhatsAppBirthdayTrigger();
  assert.equal(schedule.code, "WHATSAPP_SCHEDULING_DISABLED");
});

test("adding a servant records explicit opt-in and sends the generated QR by template", () => {
  const roster = createSheet([
    ["ID", "Name", "Birthday", "Phone", "Card Link", "Status"],
  ]);
  const { context, calls, sheets, spreadsheet } = createWhatsAppContext({
    sheets: { Roster: roster },
  });
  configureStudentAddContext(context, spreadsheet, roster);

  const result = context.saveStudentAndGenerateCard_(
    "Test Servant",
    "owner@example.invalid",
    {
      phone: "+201012345678",
      attendIfOpen: false,
      whatsappOptIn: true,
    },
  );

  assert.equal(result.success, true);
  assert.equal(result.whatsapp.success, true);
  assert.deepEqual(
    JSON.parse(JSON.stringify(sheets.get("WhatsApp Consent").data)),
    [
      ["Person ID", "Opted In"],
      ["1", true],
    ],
  );
  assert.equal(calls.length, 2);
  const sent = JSON.parse(calls[1].options.payload);
  assert.equal(sent.type, "template");
  assert.equal(sent.template.components[0].type, "header");
});

test("adding without opt-in saves the servant but skips WhatsApp; opt-in requires a phone", () => {
  const roster = createSheet([
    ["ID", "Name", "Birthday", "Phone", "Card Link", "Status"],
  ]);
  const { context, calls, sheets, spreadsheet } = createWhatsAppContext({
    sheets: { Roster: roster },
  });
  configureStudentAddContext(context, spreadsheet, roster);

  const added = context.saveStudentAndGenerateCard_(
    "Test Servant",
    "owner@example.invalid",
    {
      phone: "+201012345678",
      attendIfOpen: false,
      whatsappOptIn: false,
    },
  );
  assert.equal(added.success, true);
  assert.equal(added.whatsapp.skipped, true);
  assert.equal(added.whatsapp.code, "WHATSAPP_OPT_IN_REQUIRED");
  assert.equal(calls.length, 0);
  assert.equal(sheets.has("WhatsApp Consent"), false);

  const missingPhone = context.saveStudentAndGenerateCard_(
    "Second Servant",
    "owner@example.invalid",
    {
      attendIfOpen: false,
      whatsappOptIn: true,
    },
  );
  assert.equal(missingPhone.success, false);
  assert.equal(missingPhone.code, "WHATSAPP_PHONE_REQUIRED");
  assert.equal(roster.data.length, 2);
});

test("recording opt-in updates an existing Test Mode consent row", () => {
  const consent = createSheet([
    ["Person ID", "Opted In"],
    ["12", false],
  ]);
  const { context, spreadsheet } = createWhatsAppContext({
    sheets: { "WhatsApp Consent": consent },
  });
  context.getTestSpreadsheet_ = () => spreadsheet;

  const result = context.recordWhatsAppConsent_("12", true);

  assert.equal(result.success, true);
  assert.deepEqual(consent.data, [
    ["Person ID", "Opted In"],
    ["12", true],
  ]);
});

test("failed consent persistence prevents the automatic QR template send", () => {
  const roster = createSheet([
    ["ID", "Name", "Birthday", "Phone", "Card Link", "Status"],
  ]);
  const { context, calls, spreadsheet } = createWhatsAppContext({
    sheets: { Roster: roster },
  });
  configureStudentAddContext(context, spreadsheet, roster);
  context.recordWhatsAppConsent_ = () => ({
    success: false,
    code: "SERVER_BUSY",
  });

  const result = context.saveStudentAndGenerateCard_(
    "Test Servant",
    "owner@example.invalid",
    {
      phone: "+201012345678",
      attendIfOpen: false,
      whatsappOptIn: true,
    },
  );

  assert.equal(result.success, true);
  assert.equal(result.whatsapp.success, false);
  assert.equal(result.whatsapp.code, "SERVER_BUSY");
  assert.equal(calls.length, 0);
  assert.equal(roster.data.length, 2);
});

test("birthday automation requires explicit schedule enablement and sends once per opted-in recipient", () => {
  const triggers = [];
  const { context, calls, properties } = createWhatsAppContext({
    globals: {
      ScriptApp: {
        getProjectTriggers: () => triggers,
        newTrigger: (handler) => {
          const builder = {
            timeBased: () => builder,
            everyDays: () => builder,
            atHour: (hour) => {
              assert.equal(hour, 9);
              return builder;
            },
            nearMinute: (minute) => {
              assert.equal(minute, 0);
              return builder;
            },
            create: () => {
              triggers.push({ getHandlerFunction: () => handler });
            },
          };
          return builder;
        },
      },
    },
  });
  context.getTestSpreadsheet_ = () => context.SpreadsheetApp.openById("test-sheet");
  assert.equal(context.installWhatsAppBirthdayTrigger().code, "WHATSAPP_SCHEDULING_DISABLED");

  properties.TEST_WHATSAPP_AUTOMATION_ENABLED = "true";
  properties.TEST_WHATSAPP_SCHEDULING_ENABLED = "true";
  assert.equal(context.installWhatsAppBirthdayTrigger().installed, true);
  assert.equal(context.installWhatsAppBirthdayTrigger().installed, false);
  assert.equal(triggers.length, 1);

  context.Utilities.formatDate = () => "2026-03-15";
  context.Session = { getScriptTimeZone: () => "Africa/Cairo" };
  context.getRosterSnapshot_ = () => [{
    id: "12",
    name: "Test Servant",
    phone: "+201012345678",
    birthdate: "03-15",
  }];
  context.isWhatsAppConsentGranted_ = () => true;
  const firstRun = context.sendWhatsAppBirthdayMessages_();
  assert.equal(firstRun.sent, 1);
  assert.equal(firstRun.skipped, 0);
  const templateMessage = JSON.parse(calls[1].options.payload);
  assert.equal(templateMessage.type, "template");
  assert.equal(templateMessage.template.name, "birthday_test");
  assert.equal(
    templateMessage.template.components[0].parameters[0].image.id,
    "media-image-id",
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(templateMessage.template.components[1].parameters)),
    [{ type: "text", text: "Test" }],
  );
  const secondRun = context.sendWhatsAppBirthdayMessages_();
  assert.equal(secondRun.sent, 0);
  assert.equal(secondRun.skipped, 1);
  assert.equal(calls.length, 2);
});

test("Test Mode UI continues using the existing inbox and text-reply request shapes", () => {
  const html = fs.readFileSync(path.join(frontendPath, "index.html"), "utf8");
  const cards = fs.readFileSync(
    path.join(frontendPath, "js", "app-cards-admin.js"),
    "utf8",
  );
  const views = readViewSource();
  assert.match(html, /<input(?=[^>]*id="newStudentPhone")(?=[^>]*type="tel")[^>]*>/);
  assert.match(cards, /apiCall\("send_whatsapp_qr"/);
  assert.match(cards, /apiCall\("send_whatsapp_qr_all"/);
  assert.match(views, /apiCall\("get_whatsapp_messages"/);
  assert.match(views, /apiCall\("send_whatsapp_text"/);
});
