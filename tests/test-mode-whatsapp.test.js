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

function createWhatsAppContext(overrides = {}) {
  const properties = {
    TEST_MODE_ENABLED: "true",
    TEST_SPREADSHEET_ID: "test-sheet",
    PRODUCTION_SPREADSHEET_ID: "production-sheet",
    TEST_WHATSAPP_ACCESS_TOKEN: "test-access-token",
    TEST_WHATSAPP_PHONE_NUMBER_ID: "test-phone-id",
    TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN: "webhook-secret",
    TEST_WHATSAPP_ALLOWED_RECIPIENTS: "+201012345678",
    TEST_WHATSAPP_BIRTHDAY_TEMPLATE_NAME: "birthday_test",
    TEST_WHATSAPP_BIRTHDAY_IMAGE_ID: "cake-image",
    ...overrides.properties,
  };
  const calls = [];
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
          : { messages: [{ id: "wamid.test-message" }] };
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
    ...overrides.globals,
  };
  vm.createContext(context);
  vm.runInContext(backendSource, context);
  return { context, calls, properties };
}

test("WhatsApp phone normalization accepts international and configured Egyptian local numbers", () => {
  const { context } = createWhatsAppContext();
  assert.equal(
    context.normalizeWhatsAppPhone_("+20 (10) 1234-5678", "20"),
    "201012345678",
  );
  assert.equal(context.normalizeWhatsAppPhone_("01012345678", "20"), "201012345678");
  assert.equal(context.normalizeWhatsAppPhone_("not-a-number", "20"), "");
});

test("QR sending uploads the PNG as WhatsApp media and sends its media ID, not a link", () => {
  const { context, calls } = createWhatsAppContext();
  const result = context.sendWhatsAppQrForPerson_(
    {
      id: "12",
      name: "Test Servant",
      fileId: "test-card-file",
    },
    "+201012345678",
  );

  assert.equal(result.success, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/test-phone-id\/media$/);
  assert.equal(calls[0].options.payload.file.id, "test-card-file");
  assert.match(calls[1].url, /\/test-phone-id\/messages$/);
  const message = JSON.parse(calls[1].options.payload);
  assert.equal(message.type, "image");
  assert.equal(message.image.id, "media-image-id");
  assert.equal("link" in message.image, false);
});

test("WhatsApp sends are restricted to configured test recipients", () => {
  const { context, calls } = createWhatsAppContext();
  assert.throws(
    () =>
      context.sendWhatsAppApiMessage_("+14155550123", {
        type: "text",
        text: { body: "test" },
      }),
    /not in TEST_WHATSAPP_ALLOWED_RECIPIENTS/,
  );
  assert.equal(calls.length, 0);
});

test("birthday sends use the configured image template and do not resend a completed recipient", () => {
  const { context, calls, properties } = createWhatsAppContext();
  context.Utilities = { formatDate: () => "2026-03-15" };
  context.Session = { getScriptTimeZone: () => "Africa/Cairo" };
  context.getRosterSnapshot_ = () => [
    {
      id: "12",
      name: "Test Servant",
      phone: "+201012345678",
      birthdate: "03-15",
    },
    {
      id: "13",
      name: "Not Allowed",
      phone: "+14155550123",
      birthdate: "03-15",
    },
  ];

  const firstRun = context.sendWhatsAppBirthdayMessages_();
  assert.equal(firstRun.sent, 1);
  assert.equal(firstRun.skipped, 1);
  const templateMessage = JSON.parse(calls[1].options.payload);
  assert.equal(templateMessage.type, "template");
  assert.equal(templateMessage.template.name, "birthday_test");
  assert.equal(
    templateMessage.template.components[0].parameters[0].image.id,
    "media-image-id",
  );
  assert.equal(
    templateMessage.template.components[1].parameters[0].text,
    "Test Servant",
  );
  assert.equal(
    properties["TEST_WHATSAPP_BIRTHDAY_SENT_2026-03-15_12"],
    "SENT",
  );

  const secondRun = context.sendWhatsAppBirthdayMessages_();
  assert.equal(secondRun.sent, 0);
  assert.equal(secondRun.skipped, 2);
  assert.equal(calls.length, 2);
});

test("birthday trigger installs once for the 9 AM Test Mode schedule", () => {
  const triggers = [];
  const context = createWhatsAppContext({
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
  }).context;
  context.getTestSpreadsheet_ = () => ({});

  assert.equal(context.installWhatsAppBirthdayTrigger().installed, true);
  assert.equal(context.installWhatsAppBirthdayTrigger().installed, false);
  assert.equal(triggers.length, 1);
});

test("webhook persists only allowlisted test senders and deduplicates Meta retries", () => {
  const sheetRows = [];
  const messagesSheet = {
    getRange: () => ({
      setValues: (rows) => sheetRows.push(...rows),
    }),
    appendRow: (row) => sheetRows.push(row),
  };
  const contentService = {
    createTextOutput: (text) => ({
      text,
      setMimeType() {
        return this;
      },
    }),
    MimeType: { JSON: "application/json" },
  };
  const { context } = createWhatsAppContext({
    globals: {
      ContentService: contentService,
      LockService: {
        getScriptLock: () => ({
          waitLock() {},
          releaseLock() {},
        }),
      },
    },
  });
  context.testModeConfigurationError_ = () => null;
  context.getTestSpreadsheet_ = () => ({
    getSheetByName: () => null,
    insertSheet: () => messagesSheet,
  });
  context.withScriptLock_ = (callback) => callback();
  const event = { parameter: { whatsapp_token: "webhook-secret" } };
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "test-phone-id" },
              messages: [
                {
                  id: "wamid.allowed",
                  from: "201012345678",
                  type: "text",
                  text: { body: "Hello" },
                },
                {
                  id: "wamid.not-allowed",
                  from: "14155550123",
                  type: "text",
                  text: { body: "Ignore" },
                },
              ],
            },
          },
        ],
      },
    ],
  };

  assert.deepEqual(
    JSON.parse(context.processWhatsAppWebhook_(event, payload).text),
    { success: true, saved: 1 },
  );
  assert.deepEqual(
    JSON.parse(context.processWhatsAppWebhook_(event, payload).text),
    { success: true, saved: 0 },
  );
  assert.equal(sheetRows.length, 2);
  assert.equal(sheetRows[1][4], "Hello");
});

test("saved Settings password is not overwritten by later settings rows", () => {
  const { context } = createWhatsAppContext();
  context.getSettingsSheet_ = () => ({
    getDataRange: () => ({
      getValues: () => [
        ["Key", "Value"],
        ["StartTime", "10:00"],
        ["Password", "changed-password"],
        ["AllowedDays", "0,1,2"],
      ],
    }),
  });

  assert.equal(context.getSettings().password, "changed-password");
});

test("Test Mode UI includes servant phone/birthday and image-send/reply actions", () => {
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
  assert.match(html, /<input(?=[^>]*id="newStudentBirthdate")(?=[^>]*type="date")[^>]*>/);
  assert.match(cards, /apiCall\("send_whatsapp_qr"/);
  assert.match(cards, /apiCall\("send_whatsapp_qr_all"/);
  assert.match(views, /apiCall\("send_whatsapp_text"/);
});
