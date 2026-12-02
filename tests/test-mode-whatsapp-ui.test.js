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

  assert.match(index, /app-whatsapp\.js\?v=1/);
  assert.match(serviceWorker, /app-whatsapp\.js\?v=1/);
  assert.match(serviceWorker, /css\/10-whatsapp\.css/);
  assert.match(styles, /10-whatsapp\.css/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v18/);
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
    index.indexOf('src="./js/app-whatsapp.js?v=1"') >
      index.indexOf('src="./js/app-views.js?v=94"'),
    "WhatsApp overrides should load after the existing view functions",
  );
});
