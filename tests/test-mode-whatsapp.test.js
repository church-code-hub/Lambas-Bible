const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const backendSource = fs.readFileSync(
  path.join(__dirname, "..", "TestMode", "Backend", "Code.js"),
  "utf8",
);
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
    TEST_WHATSAPP_ALLOWED_RECIPIENTS: "+201012345678",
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
        const body = url.endsWith("/media")
          ? { id: "media-image-id" }
          : { messages: [{ id: `wamid.test-${calls.length}` }] };
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify(body),
        };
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
    },
    Session: { getScriptTimeZone: () => "Africa/Cairo" },
    ...overrides.globals,
  };
  vm.createContext(context);
  vm.runInContext(backendSource, context);
  context.testModeConfigurationError_ = () => null;
  return { context, calls, properties, sheets, spreadsheet };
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

test("QR sending uploads the PNG as WhatsApp media and sends its media ID, not a link", () => {
  const { context, calls } = createWhatsAppContext();
  const result = context.sendWhatsAppQrForPerson_(
    { id: "12", name: "Test Servant", fileId: "test-card-file" },
    "+201012345678",
  );
  assert.equal(result.success, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/123456789\/media$/);
  assert.equal(calls[0].options.payload.file.id, "test-card-file");
  assert.match(calls[1].url, /\/123456789\/messages$/);
  const message = JSON.parse(calls[1].options.payload);
  assert.equal(message.type, "image");
  assert.equal(message.image.id, "media-image-id");
  assert.equal("link" in message.image, false);
});

test("WhatsApp sends are restricted to configured test recipients", () => {
  const { context, calls } = createWhatsAppContext();
  assert.throws(
    () => context.sendWhatsAppApiMessage_("+14155550123", {
      type: "template",
      template: { name: "birthday_test", language: { code: "en" } },
    }),
    /not in TEST_WHATSAPP_ALLOWED_RECIPIENTS/,
  );
  assert.equal(calls.length, 0);
});

test("template replies require recorded consent for an active Test Mode contact", () => {
  const rosterSheet = createSheet([
    ["ID", "Phone", "Status"],
    ["12", "201012345678", "active"],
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
    phone: "+201012345678",
    status: "active",
  }];

  const denied = context.sendWhatsAppTemplate_(
    "+201012345678",
    "birthday_test",
    "en",
    [],
  );
  assert.equal(denied.code, "WHATSAPP_OPT_IN_REQUIRED");
  assert.equal(calls.length, 0);

  consentSheet.data[1][1] = true;
  const sent = context.sendWhatsAppTemplate_(
    "+201012345678",
    "birthday_test",
    "en",
    [],
  );
  assert.equal(sent.success, true);
  assert.equal(calls.length, 1);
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
    from: "201012345678",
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
});

test("outbound delivery status is phone-bound, monotonic, and idempotent on duplicates", () => {
  const sheet = createSheet([MESSAGE_HEADERS]);
  sheet.appendRow([
    new Date(), "201012345678", "outbound", "text", "Sent", "wamid.outbound",
    "sent", "201012345678", "201012345678", "", "", false, "", "", "", "",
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

test("inbox retains messages and adds conversation summaries and phone read action", () => {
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
    ["phone", "name", "lastMessage", "lastMessageAt", "unreadCount", "lastInboundAt", "windowOpen"].sort(),
  );
  assert.equal(inbox.conversations[0].unreadCount, 1);
  assert.equal(inbox.conversations[0].windowOpen, true);
  const marked = context.markWhatsAppRead_("+201012345678");
  assert.equal(marked.success, true);
  assert.equal(marked.phone, "201012345678");
  assert.equal(marked.updated, 1);
  assert.equal(sheets.get("WhatsApp Messages").data[1][11], true);
});

test("campaigns require recorded consent, approved templates, allowlist, automation, and idempotency", () => {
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

  const schedule = context.installWhatsAppBirthdayTrigger();
  assert.equal(schedule.code, "WHATSAPP_SCHEDULING_DISABLED");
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
  const views = fs.readFileSync(
    path.join(frontendPath, "js", "app-views.js"),
    "utf8",
  );
  assert.match(html, /<input(?=[^>]*id="newStudentPhone")(?=[^>]*type="tel")[^>]*>/);
  assert.match(cards, /apiCall\("send_whatsapp_qr"/);
  assert.match(cards, /apiCall\("send_whatsapp_qr_all"/);
  assert.match(views, /apiCall\("get_whatsapp_messages"/);
  assert.match(views, /apiCall\("send_whatsapp_text"/);
});
