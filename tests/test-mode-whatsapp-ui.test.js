const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const {
  readI18nSource,
  readViewSource,
} = require("./helpers/test-mode-frontend-sources");

const frontendRoot = path.join(__dirname, "..", "TestMode", "Frontend");

test("private WhatsApp reads bypass the IndexedDB API response cache", () => {
  const core = fs.readFileSync(
    path.join(frontendRoot, "js", "app-core.js"),
    "utf8",
  );
  const helper =
    core.match(/function isReadApiAction\(action\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.ok(helper, "read-cache decision helper should exist");
  const context = vm.createContext({});
  vm.runInContext(helper, context);

  assert.equal(vm.runInContext('isReadApiAction("get_roster")', context), true);
  assert.equal(
    vm.runInContext('isReadApiAction("get_whatsapp_messages")', context),
    false,
  );
  assert.equal(
    vm.runInContext('isReadApiAction("get_whatsapp_automation_status")', context),
    false,
  );
});

test("WhatsApp inbox assets are in the Test Mode offline shell", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const serviceWorker = fs.readFileSync(
    path.join(frontendRoot, "sw.js"),
    "utf8",
  );
  const styles = fs.readFileSync(
    path.join(frontendRoot, "css", "styles.css"),
    "utf8",
  );

  assert.match(index, /app-whatsapp\.js\?v=9/);
  assert.match(index, /app-core\.js\?v=84/);
  assert.match(index, /app-cards-admin\.js\?v=79/);
  assert.match(index, /app-i18n-ar\.js\?v=7/);
  assert.match(index, /app-i18n-en\.js\?v=7/);
  assert.match(index, /styles\.css\?v=106/);
  assert.match(serviceWorker, /app-whatsapp\.js\?v=9/);
  assert.match(serviceWorker, /app-core\.js\?v=84/);
  assert.match(serviceWorker, /app-cards-admin\.js\?v=79/);
  assert.match(serviceWorker, /app-i18n-ar\.js\?v=7/);
  assert.match(serviceWorker, /app-i18n-en\.js\?v=7/);
  assert.match(serviceWorker, /styles\.css\?v=106/);
  assert.match(styles, /10-whatsapp\.css\?v=4/);
  assert.match(serviceWorker, /css\/10-whatsapp\.css\?v=4/);
  assert.match(styles, /10-whatsapp\.css/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v37/);
  assert.match(serviceWorker, /14-whatsapp-workspace\.css\?v=4/);
  assert.match(serviceWorker, /app-whatsapp\.js\?v=9/);
});

test("WhatsApp inbox strings exist in both Test Mode languages", () => {
  const moduleSource = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const context = vm.createContext({});
  vm.runInContext(
    `${readI18nSource()}\nglobalThis.__translations = translations;`,
    context,
  );
  const translations = context.__translations;
  const keys = new Set([
    ...Array.from(moduleSource.matchAll(/whatsAppText\("([^"]+)"/g), (match) =>
      match[1],
    ),
    ...Array.from(
      index.matchAll(/data-i18n(?:-[a-z-]+)?="(whatsApp[A-Za-z0-9]+)"/g),
      (match) => match[1],
    ),
  ]);
  for (const key of keys) {
    assert.ok(translations.ar[key], `Arabic translation is missing ${key}`);
    assert.ok(translations.en[key], `English translation is missing ${key}`);
  }
});

test("Add Servant records an explicit opt-in choice and propagates it through sync", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const adminScript = fs.readFileSync(
    path.join(frontendRoot, "js", "app-cards-admin.js"),
    "utf8",
  );
  const syncScript = fs.readFileSync(
    path.join(frontendRoot, "..", "Backend", "PushNotificationsAndSync.gs"),
    "utf8",
  );
  const backendScript = fs.readFileSync(
    path.join(frontendRoot, "..", "Backend", "Code.js"),
    "utf8",
  );
  const checkbox = index.match(
    /<input(?=[^>]*id="newStudentWhatsAppOptIn")[^>]*>/,
  )?.[0];
  assert.ok(checkbox, "Add Servant should include a WhatsApp opt-in checkbox");
  assert.doesNotMatch(checkbox, /\bchecked\b/);
  assert.match(index, /aria-describedby="newStudentWhatsAppOptInHelp"/);
  assert.equal((adminScript.match(/whatsappOptIn,/g) || []).length, 2);
  assert.match(syncScript, /whatsappOptIn:\s*event\.whatsappOptIn === true/);
  assert.match(backendScript, /whatsappOptIn:\s*data\.whatsappOptIn === true/);

  const context = vm.createContext({});
  vm.runInContext(
    `${readI18nSource()}\nglobalThis.__translations = translations;`,
    context,
  );
  for (const language of ["en", "ar"]) {
    for (const key of [
      "whatsAppAddOptIn",
      "whatsAppAddOptInHelp",
      "whatsAppOptInPhoneRequired",
      "whatsAppQrConsentRequired",
    ]) {
      assert.ok(context.__translations[language][key], `${language} is missing ${key}`);
    }
  }
});

test("WhatsApp inbox selectors and script order match the Test Mode page", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const moduleSource = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const ids = new Set(
    Array.from(index.matchAll(/\bid="([^"]+)"/g), (match) => match[1]),
  );
  const referencedIds = new Set(
    Array.from(
      moduleSource.matchAll(/whatsAppElement\("([^"]+)"\)/g),
      (match) => match[1],
    ),
  );
  for (const id of referencedIds)
    assert.ok(ids.has(id), `WhatsApp UI references missing element ${id}`);
  assert.ok(
    index.indexOf('src="./js/app-whatsapp.js?v=9"') >
      index.indexOf('src="./js/app-view-settings.js?v=1"'),
    "WhatsApp overrides should load after the existing view functions",
  );
});

test("WhatsApp setup controls live in App Settings and the inbox keeps its mobile layout", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const settingsStart = index.indexOf('id="appSettingsView"');
  const inboxStart = index.indexOf('id="whatsAppView"');
  const styles = fs.readFileSync(
    path.join(frontendRoot, "css", "10-whatsapp.css"),
    "utf8",
  );
  const inboxPosition = index.indexOf('id="whatsAppInboxLayout"');
  const setupPosition = index.indexOf('class="whatsapp-connection-details"');
  const campaignPosition = index.indexOf('id="whatsAppCampaigns"');

  assert.ok(settingsStart >= 0 && inboxStart > settingsStart);
  assert.ok(setupPosition > settingsStart && setupPosition < inboxStart);
  assert.ok(campaignPosition > settingsStart && campaignPosition < inboxStart);
  assert.ok(inboxPosition > inboxStart);
  assert.doesNotMatch(index.slice(inboxStart), /whatsAppConnectionStatus|whatsAppCampaigns/);
  assert.match(index, /id="whatsAppActiveAvatar"/);
  assert.match(index, /class="whatsapp-search-field"/);
  assert.match(styles, /\.whatsapp-inbox\.has-active-conversation \.whatsapp-thread-panel/);
  assert.match(styles, /grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(styles, /\.whatsapp-conversation-filters \.btn \{\s*width: auto;\s*flex: 0 0 auto;/);
  assert.match(styles, /\.whatsapp-message-media img/);
  assert.match(styles, /\.whatsapp-attach-image-button/);
});

test("WhatsApp workspace fills the available desktop and mobile viewport", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const styles = fs.readFileSync(
    path.join(frontendRoot, "css", "14-whatsapp-workspace.css"),
    "utf8",
  );
  const serviceWorker = fs.readFileSync(
    path.join(frontendRoot, "sw.js"),
    "utf8",
  );

  assert.match(styles, /#mainContainer\.is-whatsapp-view\s*\{[^}]*overflow:\s*hidden/);
  assert.match(styles, /#mainContainer\.is-whatsapp-view > #whatsAppView:not\(#dashboardView\):not\(#loginView\)\s*\{[^}]*width:\s*100%[^}]*height:\s*100%/);
  assert.match(styles, /#whatsAppInboxLayout\.whatsapp-inbox\s*\{[^}]*flex:\s*1 1 0/);
  assert.match(styles, /@media \(max-width: 760px\)[\s\S]*inset-block-end:\s*calc\(68px/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(index, /class="whatsapp-settings-panel"[\s\S]*class="whatsapp-connection-details" open[\s\S]*id="whatsAppCampaigns"/);
  assert.match(index, /id="whatsAppRunDiagnosticsButton"/);
  assert.match(index, /id="whatsAppDiagnostics"[^>]+role="status"[^>]+aria-live="polite"/);
  assert.match(styles, /@media \(min-width: 1180px\)[\s\S]*grid-template-columns:\s*minmax\(270px,\s*31%\)\s*minmax\(0,\s*1fr\)/);
  assert.match(styles, /#whatsAppView \.whatsapp-reply-composer textarea/);
  assert.match(styles, /#whatsAppView \.whatsapp-reply-composer select:disabled/);
  assert.match(styles, /#whatsAppView \.whatsapp-composer-actions \.btn:focus-visible/);
  assert.match(styles, /#whatsAppView \.whatsapp-send-button:not\(:disabled\):hover/);
  assert.match(index, /id="whatsAppSendButton"[\s\S]*class="whatsapp-send-label" data-i18n="whatsAppReply"/);
  assert.match(styles, /#appSettingsView \.whatsapp-status-grid dt/);
  assert.match(styles, /#appSettingsView \.whatsapp-settings-panel/);
  assert.match(styles, /grid-template-rows:\s*auto auto minmax\(0,\s*1fr\)/);
  assert.match(styles, /#whatsAppInboxLayout\.whatsapp-inbox\s*\{[^}]*height:\s*100%[^}]*min-height:\s*0/);
  assert.match(serviceWorker, /css\/14-whatsapp-workspace\.css/);
  const views = fs.readFileSync(
    path.join(frontendRoot, "js", "app-views.js"),
    "utf8",
  );
  assert.match(index, /app-views\.js\?v=101/);
  assert.match(serviceWorker, /app-views\.js\?v=101/);
  const displaySelection =
    views.match(/const activeViewDisplay =([\s\S]*?);[\s\S]*?el\.style\.display/)?.[1] ||
    "";
  assert.match(displaySelection, /id === "whatsAppView"/);
  assert.match(displaySelection, /\? "grid"/);
});

test("WhatsApp inbox exposes the image-send and media-preview actions", () => {
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  assert.match(
    index,
    /id="whatsAppImageInput"[^>]+accept="image\/png,image\/jpeg"/,
  );
  assert.match(
    index,
    /id="whatsAppImageButton"[^>]+data-i18n-aria-label="whatsAppAttachImage"/,
  );
  assert.match(source, /apiCall\("send_whatsapp_image"/);
  assert.match(source, /apiCall\("get_whatsapp_media"/);
  assert.match(source, /createElement\("audio"\)/);
  assert.match(source, /createElement\("img"\)/);
});

test("WhatsApp image and audio previews load on demand and remain in memory", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const cacheFunction =
    source.match(/function whatsAppCacheMedia\(messageId, media\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const renderFunction =
    source.match(/function whatsAppRenderMediaMessage\(message, bubble\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const mediaTypeFunction =
    source.match(/function whatsAppGetMediaType\(message\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const loadFunction =
    source.match(/async function whatsAppLoadMedia\(messageId\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(cacheFunction && renderFunction && mediaTypeFunction && loadFunction);

  for (const [type, mimeType, base64, elementType] of [
    ["image", "image/png", "iVBORw==", "img"],
    ["audio", "audio/ogg", "T2dnUw==", "audio"],
  ]) {
    const message = {
      id: `wamid.${type}`,
      phone: "+201012345678",
      type,
      mediaReference: `media-${type}`,
      message: `[${type} message]`,
    };
    const apiCalls = [];
    const elements = [];
    const createElement = (tagName) => {
      const element = {
        tagName,
        children: [],
        attributes: {},
        appendChild(child) {
          this.children.push(child);
        },
        addEventListener(name, callback) {
          this[`on${name}`] = callback;
        },
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
      };
      elements.push(element);
      return element;
    };
    const context = vm.createContext({
      whatsAppUiState: {
        mediaCache: new Map(),
        mediaCacheBytes: 0,
        mediaCacheGeneration: 0,
        mediaLoading: new Set(),
        messages: [message],
        activePhone: message.phone,
        generation: 1,
      },
      document: { createElement },
      whatsAppText: (key) => key,
      whatsAppRenderMessages() {},
      whatsAppSetLiveStatus() {},
      whatsAppSetConversationError() {},
      apiCall: async (action, payload) => {
        apiCalls.push({ action, payload });
        return { success: true, mimeType, base64 };
      },
    });
    vm.runInContext(
      `${cacheFunction}\n${mediaTypeFunction}\n${renderFunction}\n${loadFunction}\nglobalThis.renderMedia = whatsAppRenderMediaMessage;`,
      context,
    );

    const bubble = createElement("article");
    context.renderMedia(message, bubble);
    const loadButton = bubble.children[0].children[0];
    assert.equal(loadButton.textContent, type === "image" ? "whatsAppLoadImage" : "whatsAppLoadAudio");
    await loadButton.onclick();
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].action, "get_whatsapp_media");
    assert.equal(apiCalls[0].payload.messageId, message.id);

    const rendered = createElement("article");
    context.renderMedia(message, rendered);
    const preview = rendered.children[0].children[0];
    assert.equal(preview.tagName, elementType);
    assert.match(preview.src, new RegExp(`^data:${mimeType};base64,`));
    if (type === "audio") assert.equal(preview.controls, true);
    assert.equal(context.whatsAppUiState.mediaLoading.size, 0);
    assert.equal(context.whatsAppUiState.mediaCacheBytes, base64.length);
  }
});

test("WhatsApp media cache is cleared when leaving the inbox", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const viewSource = readViewSource();
  const clearFunction =
    source.match(/function whatsAppClearMediaState\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const resetFunction =
    viewSource.match(/function resetView\(viewId\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(clearFunction && resetFunction);
  assert.match(resetFunction, /whatsAppClearMediaState\(\)/);

  const context = vm.createContext({
    whatsAppUiState: {
      mediaCache: new Map([["wamid.image", { base64: "aGVsbG8=" }]]),
      mediaCacheBytes: 8,
      mediaCacheGeneration: 2,
      mediaLoading: new Set(["wamid.image"]),
    },
  });
  vm.runInContext(
    `${clearFunction}\nglobalThis.clearMedia = whatsAppClearMediaState;`,
    context,
  );
  context.clearMedia();
  assert.equal(context.whatsAppUiState.mediaCache.size, 0);
  assert.equal(context.whatsAppUiState.mediaCacheBytes, 0);
  assert.equal(context.whatsAppUiState.mediaCacheGeneration, 3);
  assert.equal(context.whatsAppUiState.mediaLoading.size, 0);
});

test("WhatsApp inbox refresh failures do not replace a successful send result", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const refreshFunction =
    source.match(/async function whatsAppRefreshAfterSend\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(refreshFunction);
  const errors = [];
  const context = vm.createContext({
    loadWhatsAppMessages: async () => {
      throw new Error("Inbox refresh failed");
    },
    whatsAppSetConversationError: (message) => errors.push(message),
    whatsAppText: (key) => key,
  });
  vm.runInContext(
    `${refreshFunction}\nglobalThis.refreshAfterSend = whatsAppRefreshAfterSend;`,
    context,
  );

  await context.refreshAfterSend();
  assert.deepEqual(errors, ["Inbox refresh failed"]);
});

test("WhatsApp chat list formats today's time and conversation initials", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const timeFunction =
    source.match(/function whatsAppFormatConversationTime\(value\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const initialsFunction =
    source.match(/function whatsAppContactInitials\(name, phone = ""\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(timeFunction);
  assert.ok(initialsFunction);

  const context = vm.createContext({ currentLang: "en" });
  vm.runInContext(
    `${timeFunction}\n${initialsFunction}\nglobalThis.formatTime = whatsAppFormatConversationTime; globalThis.initials = whatsAppContactInitials;`,
    context,
  );
  const now = new Date();
  now.setHours(10, 5, 0, 0);
  assert.equal(
    context.formatTime(now.toISOString()),
    now.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" }),
  );
  assert.equal(context.initials("  Mary Jane  ", "+20123456789"), "MJ");
  assert.equal(context.initials("", "+20123456789"), "89");
});

test("WhatsApp thread switches to the approved-template composer after the reply window", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const selectedTypeFunction =
    source.match(/function whatsAppSelectedTemplateType\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const automaticDataFunction =
    source.match(/function whatsAppTemplateUsesAutomaticData\(type\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const renderFunction =
    source.match(/function whatsAppRenderMessages\(\) \{[\s\S]*?\n\}/)?.[0] ||
    "";
  assert.ok(selectedTypeFunction && automaticDataFunction && renderFunction);
  const classState = {};
  const elements = {
    whatsAppInboxLayout: {
      classList: {
        toggle(name, active) {
          classState[name] = active;
        },
      },
    },
    whatsAppMessages: {
      dataset: { phone: "" },
      scrollHeight: 0,
      scrollTop: 0,
      clientHeight: 0,
      childElementCount: 0,
      setAttribute() {},
      replaceChildren() {
        this.childElementCount = 0;
      },
      appendChild() {
        this.childElementCount++;
      },
    },
    whatsAppActiveContact: {},
    whatsAppActivePhone: {},
    whatsAppActiveAvatar: {},
    whatsAppActiveWindow: {},
    whatsAppReplyForm: { classList: { toggle: (name, value) => classState[name] = value } },
    whatsAppReplyInput: {},
    whatsAppSendButton: {},
    whatsAppImageButton: {},
    whatsAppTemplateSelect: { value: "qr_ready_test" },
    whatsAppSendTemplateButton: {},
    whatsAppTemplateParameters: {},
    whatsAppTemplateParametersLabel: {},
    whatsAppTemplateHelp: {},
  };
  const conversation = {
    phone: "+20123456789",
    name: "Mary Jane",
    windowOpen: false,
  };
  const context = vm.createContext({
    whatsAppUiState: {
      conversations: [conversation],
      messages: [],
      templates: {
        qr_unsent: "qr_ready_test",
        birthday: "birthday_ready_test",
        checkout_all: "checkout_ready_test",
      },
      activePhone: conversation.phone,
      isLoading: false,
      sending: false,
    },
    whatsAppElement: (id) => elements[id],
    whatsAppGetActiveConversation: () => conversation,
    whatsAppWindowIsOpen: (activeConversation) => activeConversation.windowOpen,
    whatsAppContactInitials: () => "MJ",
    whatsAppText: (key) => key,
    whatsAppFormatDate: () => "",
    currentLang: "en",
    document: {
      createElement: () => ({
        appendChild() {},
        append() {},
      }),
    },
  });
  vm.runInContext(
    `${selectedTypeFunction}\n${automaticDataFunction}\n${renderFunction}\nwhatsAppRenderMessages();`,
    context,
  );

  assert.equal(classState["is-template-mode"], true);
  assert.equal(elements.whatsAppReplyInput.hidden, true);
  assert.equal(elements.whatsAppSendButton.hidden, true);
  assert.equal(elements.whatsAppTemplateSelect.hidden, false);
  assert.equal(elements.whatsAppTemplateParameters.hidden, true);
  assert.equal(elements.whatsAppTemplateParametersLabel.hidden, true);
  assert.equal(elements.whatsAppTemplateHelp.hidden, false);
  assert.equal(elements.whatsAppTemplateHelp.textContent, "whatsAppTemplateHelp");
  assert.equal(elements.whatsAppSendTemplateButton.disabled, false);
  assert.equal(elements.whatsAppActiveAvatar.textContent, "MJ");

  elements.whatsAppTemplateSelect.value = "birthday_ready_test";
  vm.runInContext("whatsAppRenderMessages();", context);
  assert.equal(elements.whatsAppTemplateParameters.hidden, true);

  elements.whatsAppTemplateSelect.value = "checkout_ready_test";
  vm.runInContext("whatsAppRenderMessages();", context);
  assert.equal(elements.whatsAppTemplateParameters.hidden, false);

  conversation.windowOpen = true;
  elements.whatsAppTemplateSelect.value = "qr_ready_test";
  vm.runInContext("whatsAppRenderMessages();", context);
  assert.equal(classState["is-template-mode"], false);
  assert.equal(elements.whatsAppReplyInput.hidden, false);
  assert.equal(elements.whatsAppSendButton.hidden, false);
  assert.equal(elements.whatsAppImageButton.hidden, false);
  assert.equal(elements.whatsAppTemplateSelect.hidden, false);
  assert.equal(elements.whatsAppSendTemplateButton.hidden, false);
  assert.equal(elements.whatsAppTemplateParameters.hidden, true);

  context.whatsAppUiState.templates = {};
  conversation.windowOpen = false;
  elements.whatsAppTemplateSelect.value = "";
  vm.runInContext("whatsAppRenderMessages();", context);
  assert.equal(classState["is-template-mode"], true);
  assert.equal(elements.whatsAppReplyInput.hidden, true);
  assert.equal(elements.whatsAppSendButton.hidden, true);
  assert.equal(elements.whatsAppTemplateSelect.hidden, true);
  assert.equal(elements.whatsAppTemplateHelp.hidden, false);
  assert.equal(elements.whatsAppTemplateHelp.textContent, "whatsAppNoApprovedTemplatesHelp");
});

test("accepted WhatsApp messages become unconfirmed if no delivery update arrives", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const statusFunction =
    source.match(/function whatsAppGetDisplayStatus\(message\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(statusFunction);
  const context = vm.createContext({});
  vm.runInContext(
    `${statusFunction}\nglobalThis.getDisplayStatus = whatsAppGetDisplayStatus;`,
    context,
  );

  assert.equal(
    context.getDisplayStatus({
      status: "accepted",
      timestamp: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    }),
    "unconfirmed",
  );
  assert.equal(
    context.getDisplayStatus({
      status: "accepted",
      timestamp: new Date().toISOString(),
    }),
    "accepted",
  );
  assert.equal(
    context.getDisplayStatus({ status: "delivered", timestamp: "" }),
    "delivered",
  );
});

test("WhatsApp template bubbles display submitted values and image-header previews", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const parseFunction =
    source.match(/function whatsAppParseTemplatePreview\(value\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const mediaTypeFunction =
    source.match(/function whatsAppGetMediaType\(message\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(parseFunction && mediaTypeFunction);
  const context = vm.createContext({});
  vm.runInContext(
    `${parseFunction}\n${mediaTypeFunction}\nglobalThis.parsePreview = whatsAppParseTemplatePreview;\nglobalThis.getMediaType = whatsAppGetMediaType;`,
    context,
  );

  assert.deepEqual(
    { ...context.parsePreview("Template: birthday_test") },
    { name: "birthday_test", variables: "", hasImage: false },
  );
  assert.deepEqual(
    { ...context.parsePreview("Template: qr_test\nVariables: Sam\nImage attached") },
    { name: "qr_test", variables: "Sam", hasImage: true },
  );
  assert.equal(
    context.getMediaType({
      type: "template",
      mediaReference: "media-image-id",
    }),
    "image",
  );
});

test("WhatsApp diagnostics button runs one read-only backend check at a time", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const runFunction =
    source.match(/async function whatsAppRunDiagnostics\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(runFunction);
  let resolveApiCall;
  let apiCalls = 0;
  const statusUpdates = [];
  const button = {
    disabled: false,
    setAttribute() {},
    removeAttribute() {},
  };
  const context = vm.createContext({
    whatsAppUiState: { diagnosticsRunning: false },
    whatsAppElement: (id) => id === "whatsAppRunDiagnosticsButton" ? button : null,
    apiCall(action) {
      apiCalls++;
      assert.equal(action, "diagnose_whatsapp_delivery");
      return new Promise((resolve) => {
        resolveApiCall = resolve;
      });
    },
    whatsAppSetLiveStatus(key) {
      statusUpdates.push(key);
    },
    whatsAppRenderDiagnostics() {},
    whatsAppText: (key) => key,
  });
  vm.runInContext(runFunction, context);

  const firstRun = context.whatsAppRunDiagnostics();
  const duplicateRun = context.whatsAppRunDiagnostics();
  assert.equal(apiCalls, 1);
  assert.equal(button.disabled, true);
  resolveApiCall({
    success: true,
    checks: [{ id: "configuration", status: "ready" }],
  });
  await Promise.all([firstRun, duplicateRun]);
  assert.equal(button.disabled, false);
  assert.deepEqual(statusUpdates, [
    "whatsAppDiagnosticsRunning",
    "whatsAppDiagnosticsComplete",
  ]);
});

test("WhatsApp connection status loads from App Settings", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const views = fs.readFileSync(
    path.join(frontendRoot, "js", "app-views.js"),
    "utf8",
  );
  const loadFunction =
    source.match(/async function loadWhatsAppAutomationStatus\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const openSettingsFunction =
    views.match(/function openAppSettings\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.ok(loadFunction && openSettingsFunction);
  assert.match(openSettingsFunction, /whatsAppBindUi\(\);[\s\S]*loadWhatsAppAutomationStatus\(\);/);

  let rerendered = false;
  const context = vm.createContext({
    currentActiveViewId: "appSettingsView",
    whatsAppUiState: { generation: 1, connectionStatus: null, templates: {} },
    apiCall: async (action) => {
      assert.equal(action, "get_whatsapp_automation_status");
      return {
        success: true,
        approvedTemplates: { qr_unsent: "qr_ready_test" },
      };
    },
    whatsAppText: (key) => key,
    rerenderWhatsAppView() {
      rerendered = true;
    },
  });
  vm.runInContext(loadFunction, context);
  await context.loadWhatsAppAutomationStatus();
  assert.equal(rerendered, true);
  assert.equal(context.whatsAppUiState.templates.qr_unsent, "qr_ready_test");
});

test("WhatsApp inbox sends automatic QR templates without user-entered parameters", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const sendFunction =
    source.match(/async function whatsAppSendTemplate\(\) \{[\s\S]*?\n\}/)?.[0] ||
    "";
  const selectedTypeFunction =
    source.match(/function whatsAppSelectedTemplateType\(\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  const automaticDataFunction =
    source.match(/function whatsAppTemplateUsesAutomaticData\(type\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(sendFunction && selectedTypeFunction && automaticDataFunction);

  const elements = {
    whatsAppTemplateSelect: { value: "qr_ready_test" },
    whatsAppTemplateParameters: { value: "A stale manual value" },
  };
  let request;
  const context = vm.createContext({
    whatsAppUiState: {
      activePhone: "+20123456789",
      templates: { qr_unsent: "qr_ready_test" },
      sending: false,
      generation: 1,
      connectionStatus: { templateLanguage: "en" },
    },
    whatsAppElement: (id) => elements[id],
    whatsAppRenderMessages() {},
    whatsAppSetLiveStatus() {},
    whatsAppText: (key) => key,
    apiCall: async (action, data) => {
      assert.equal(action, "send_whatsapp_template");
      request = data;
      return { success: true };
    },
    whatsAppRefreshAfterSend: async () => {},
  });
  vm.runInContext(
    `${selectedTypeFunction}\n${automaticDataFunction}\n${sendFunction}`,
    context,
  );
  await context.whatsAppSendTemplate();

  const payload = JSON.parse(JSON.stringify(request));
  assert.deepEqual(payload, {
    phone: "+20123456789",
    templateName: "qr_ready_test",
    language: "en",
  });
});

test("WhatsApp inbox remains list-first on mobile but auto-selects on desktop", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const loadFunction =
    source.match(/async function loadWhatsAppMessages\(\) \{[\s\S]*?\n\}/)?.[0] ||
    "";
  assert.ok(loadFunction, "WhatsApp inbox loader should exist");

  for (const [isMobile, expectedPhone] of [
    [true, ""],
    [false, "+201234567890"],
  ]) {
    const context = vm.createContext({
      whatsAppUiState: {
        conversations: [],
        messages: [],
        activePhone: "",
        loading: null,
        isLoading: false,
        generation: 0,
      },
      whatsAppSetConversationError() {},
      whatsAppRenderConversations() {},
      whatsAppRenderMessages() {},
      rerenderWhatsAppView() {},
      whatsAppIsMobileLayout: () => isMobile,
      currentActiveViewId: "whatsAppView",
      whatsAppText: (key) => key,
      apiCall: async () => ({
        success: true,
        messages: [],
        conversations: [{ phone: "+201234567890" }],
      }),
    });
    const loading = vm.runInContext(
      `${loadFunction}\nloadWhatsAppMessages();`,
      context,
    );
    await loading;
    assert.equal(context.whatsAppUiState.activePhone, expectedPhone);
    assert.equal(context.whatsAppUiState.isLoading, false);
  }
});

test("WhatsApp mobile back clears the thread and restores list focus", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const backFunction =
    source.match(/function whatsAppBackToConversationList\(\) \{[\s\S]*?\n\}/)?.[0] ||
    "";
  assert.ok(backFunction, "WhatsApp mobile back handler should exist");
  const focused = [];
  const context = vm.createContext({
    whatsAppUiState: { activePhone: "+201234567890" },
    whatsAppClearMediaState() {},
    whatsAppRenderConversations() {},
    whatsAppRenderMessages() {},
    whatsAppElement(id) {
      if (id === "whatsAppConversations") {
        return {
          querySelectorAll: () => [
            {
              dataset: { phone: "+201234567890" },
              focus: () => focused.push("conversation"),
            },
          ],
        };
      }
      if (id === "whatsAppSearch")
        return { focus: () => focused.push("search") };
      return null;
    },
  });
  vm.runInContext(`${backFunction}\nwhatsAppBackToConversationList();`, context);
  assert.equal(context.whatsAppUiState.activePhone, "");
  assert.deepEqual(focused, ["conversation"]);
});

test("WhatsApp inbox refreshes in the background without a spinning refresh button", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  assert.doesNotMatch(index, /refreshWhatsAppMessagesButton/);
  assert.doesNotMatch(source, /refreshWhatsAppMessagesButton|whatsAppSetRefreshing/);
  assert.match(
    source,
    /whatsAppUiState\.pollTimer = window\.setInterval\([\s\S]*?\}, 30000\);/,
  );
  assert.match(source, /document\.addEventListener\("visibilitychange"/);
  assert.match(source, /window\.addEventListener\("online"/);
});

test("removing the selected mobile conversation returns focus to search", async () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const loadFunction =
    source.match(/async function loadWhatsAppMessages\(\) \{[\s\S]*?\n\}/)?.[0] ||
    "";
  assert.ok(loadFunction, "WhatsApp inbox loader should exist");
  const focused = [];
  const context = vm.createContext({
    whatsAppUiState: {
      conversations: [{ phone: "+201111111111" }],
      messages: [],
      activePhone: "+201111111111",
      loading: null,
      isLoading: false,
      generation: 0,
    },
    whatsAppSetConversationError() {},
    whatsAppRenderConversations() {},
    whatsAppRenderMessages() {},
    rerenderWhatsAppView() {},
    whatsAppIsMobileLayout: () => true,
    currentActiveViewId: "whatsAppView",
    whatsAppText: (key) => key,
    whatsAppElement(id) {
      return id === "whatsAppSearch"
        ? { focus: () => focused.push("search") }
        : null;
    },
    apiCall: async () => ({
      success: true,
      messages: [],
      conversations: [{ phone: "+202222222222" }],
    }),
  });
  await vm.runInContext(`${loadFunction}\nloadWhatsAppMessages();`, context);
  assert.equal(context.whatsAppUiState.activePhone, "");
  assert.deepEqual(focused, ["search"]);
});
