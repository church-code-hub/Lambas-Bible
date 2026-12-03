const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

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

  assert.match(index, /app-whatsapp\.js\?v=2/);
  assert.match(serviceWorker, /app-whatsapp\.js\?v=2/);
  assert.match(serviceWorker, /css\/10-whatsapp\.css/);
  assert.match(styles, /10-whatsapp\.css/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v20/);
});

test("WhatsApp inbox strings exist in both Test Mode languages", () => {
  const i18n = fs.readFileSync(
    path.join(frontendRoot, "js", "app-i18n.js"),
    "utf8",
  );
  const moduleSource = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const index = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const context = vm.createContext({});
  vm.runInContext(`${i18n}\nglobalThis.__translations = translations;`, context);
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
    index.indexOf('src="./js/app-whatsapp.js?v=2"') >
      index.indexOf('src="./js/app-views.js?v=95"'),
    "WhatsApp overrides should load after the existing view functions",
  );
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
      whatsAppSetRefreshing() {},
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

test("WhatsApp refresh marks visible progress and restores its label", () => {
  const source = fs.readFileSync(
    path.join(frontendRoot, "js", "app-whatsapp.js"),
    "utf8",
  );
  const refreshFunction =
    source.match(/function whatsAppSetRefreshing\(isRefreshing\) \{[\s\S]*?\n\}/)
      ?.[0] || "";
  assert.ok(refreshFunction, "WhatsApp refresh state helper should exist");

  const classes = new Set();
  const attributes = {};
  const label = { textContent: "" };
  const button = {
    classList: {
      toggle(name, active) {
        if (active) classes.add(name);
        else classes.delete(name);
      },
    },
    setAttribute(name, value) {
      attributes[name] = value;
    },
    querySelector: () => label,
  };
  const context = vm.createContext({
    whatsAppElement: () => button,
    whatsAppText: (key) => key,
  });
  vm.runInContext(
    `${refreshFunction}\nwhatsAppSetRefreshing(true);`,
    context,
  );
  assert.ok(classes.has("is-refreshing"));
  assert.equal(attributes["aria-busy"], "true");
  assert.equal(label.textContent, "whatsAppRefreshingMessages");
  vm.runInContext("whatsAppSetRefreshing(false);", context);
  assert.equal(classes.has("is-refreshing"), false);
  assert.equal(attributes["aria-busy"], "false");
  assert.equal(label.textContent, "refreshWhatsAppMessages");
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
    whatsAppSetRefreshing() {},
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
