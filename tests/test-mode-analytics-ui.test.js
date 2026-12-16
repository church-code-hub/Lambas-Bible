const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { readI18nSource } = require("./helpers/test-mode-frontend-sources");

const testModeRoot = path.join(__dirname, "..", "TestMode");
const frontendRoot = path.join(testModeRoot, "Frontend");

function readFrontend(relativePath) {
  return fs.readFileSync(path.join(frontendRoot, relativePath), "utf8");
}

test("analytics report is linked into the Test Mode shell without response caching", () => {
  const html = readFrontend("index.html");
  const serviceWorker = readFrontend("sw.js");
  const styles = readFrontend("css/styles.css");
  const core = readFrontend("js/app-core.js");
  const reports = readFrontend("js/app-reports.js");

  assert.match(html, /id="analyticsDashboardView"/);
  assert.match(html, /id="analyticsDashboardAction"/);
  assert.ok(html.indexOf('src="./js/app-reports.js?v=1"') >
    html.indexOf('src="./js/app-view-settings.js?v=1"'));
  assert.match(styles, /11-reports\.css/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v31/);
  assert.ok(serviceWorker.includes('"./css/11-reports.css"'));
  assert.ok(serviceWorker.includes('"./js/app-reports.js?v=1"'));
  assert.match(core, /action\.startsWith\("get_test_analytics_"\)\) return false/);
  assert.match(reports, /apiCall\("get_test_analytics_summary"/);
  assert.match(reports, /apiCall\("get_test_analytics_drilldown"/);
});

test("analytics range validation rejects invalid, future, and oversized ranges", () => {
  const context = vm.createContext({ Date, Intl, Number, Math });
  vm.runInContext(
    `${readFrontend("js/app-reports.js")}\n` +
      "globalThis.analyticsTest = { analyticsDateRangeIsValid, analyticsPreviousRange };",
    context,
  );
  const today = vm.runInContext("analyticsLocalDate(new Date())", context);
  const previous = vm.runInContext(
    `analyticsPreviousRange("${today}", "${today}")`,
    context,
  );
  assert.equal(context.analyticsTest.analyticsDateRangeIsValid(today, today), true);
  assert.equal(context.analyticsTest.analyticsDateRangeIsValid("2026-02-30", today), false);
  assert.equal(context.analyticsTest.analyticsDateRangeIsValid(today, "2999-01-01"), false);
  assert.equal(context.analyticsTest.analyticsDateRangeIsValid("2024-01-01", today), false);
  assert.equal(previous.toDate < today, true);
});

test("analytics UI and HTML strings have Arabic and English translations", () => {
  const html = readFrontend("index.html");
  const reports = readFrontend("js/app-reports.js");
  const context = vm.createContext({});
  vm.runInContext(
    `${readI18nSource()}\nglobalThis.analyticsTranslations = translations;`,
    context,
  );
  const keys = new Set([
    ...Array.from(reports.matchAll(/analyticsText\("([^"]+)"\)/g), (match) => match[1]),
    ...Array.from(
      reports.matchAll(/\["(?:date|id|name|mark|state|delayMinutes|recordedBy|checkInAt|checkedInBy|checkOutAt|checkedOutBy|delay|status|timestamp|reason|actionBy|action|details|previousName|newName|attendanceRate|eligibleCount|present|absent|onTime|late|lateRate|checkinCount|checkoutCount|totalDelayMinutes|registrationCount|emergencyCheckoutCount|adminActivityCount)", "(analytics[A-Za-z0-9]+)"\]/g),
      (match) => match[1],
    ),
    ...Array.from(
      html.matchAll(/data-i18n(?:-[a-z-]+)?="(analytics[A-Za-z0-9]+)"/g),
      (match) => match[1],
    ),
  ]);
  for (const key of keys) {
    assert.ok(context.analyticsTranslations.ar[key], `Arabic translation is missing ${key}`);
    assert.ok(context.analyticsTranslations.en[key], `English translation is missing ${key}`);
  }
});
