const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { readI18nSource } = require("./helpers/test-mode-frontend-sources");

const frontendRoot = path.join(__dirname, "..", "TestMode", "Frontend");
const readFrontend = (relativePath) =>
  fs.readFileSync(path.join(frontendRoot, relativePath), "utf8");

test("dashboard overview uses only available Test Mode roster and analytics data", () => {
  const context = vm.createContext({ Date, Intl, Number, Math });
  vm.runInContext(
    `${readFrontend("js/app-dashboard-overview.js")}\n` +
      "globalThis.__overviewTest = { buildDashboardOverviewModel };",
    context,
  );

  const model = context.__overviewTest.buildDashboardOverviewModel(
    { count: 8, syncedAt: "2026-12-15T10:00:00.000Z" },
    {
      success: true,
      availability: {
        registrations: true,
        checkins: true,
        emergencyCheckouts: false,
      },
      summary: { sessionCount: 2, attendanceRate: 75 },
      series: [
        {
          date: "2026-12-15",
          attendanceSession: true,
          present: 6,
          attendanceRate: 80,
          registrationCount: 1,
          checkinCount: 4,
          checkoutCount: 2,
          emergencyCheckoutCount: 3,
        },
        {
          date: "2026-12-16",
          attendanceSession: true,
          present: 0,
          attendanceRate: 0,
          registrationCount: 0,
          checkinCount: 0,
          checkoutCount: 0,
          emergencyCheckoutCount: 0,
        },
      ],
    },
    "2026-12-16",
  );

  assert.equal(model.members, 8);
  assert.equal(model.presentToday, 0);
  assert.equal(model.sessions, 2);
  assert.equal(model.attendanceRate, 75);
  assert.deepEqual(
    Array.from(model.trend, (entry) => [entry.date, entry.rate]),
    [
      ["2026-12-15", 80],
      ["2026-12-16", 0],
    ],
  );
  assert.deepEqual(
    Array.from(model.activity, (entry) => [entry.labelKey, entry.count]),
    [
      ["dashboardActivityRegistrations", 1],
      ["dashboardActivityCheckins", 4],
      ["dashboardActivityCheckouts", 2],
    ],
  );
  assert.equal(model.studies, null);
});

test("dashboard overview leaves unsupported or malformed metrics unavailable", () => {
  const context = vm.createContext({ Date, Intl, Number, Math });
  vm.runInContext(
    `${readFrontend("js/app-dashboard-overview.js")}\n` +
      "globalThis.__overviewTest = { buildDashboardOverviewModel };",
    context,
  );
  const model = context.__overviewTest.buildDashboardOverviewModel(
    { count: -2, syncedAt: "not-a-date" },
    {
      success: true,
      availability: { registrations: false, checkins: false },
      summary: { sessionCount: -1, attendanceRate: 101 },
      series: [{
        date: "2026-12-16",
        attendanceSession: false,
        present: 12,
        attendanceRate: 120,
        registrationCount: 12,
        checkinCount: 20,
      }],
    },
    "2026-12-16",
  );

  assert.equal(model.members, null);
  assert.equal(model.presentToday, null);
  assert.equal(model.sessions, null);
  assert.equal(model.attendanceRate, null);
  assert.deepEqual(Array.from(model.trend), []);
  assert.deepEqual(Array.from(model.activity), []);
});

test("dashboard overview markup, script order, translations, and offline shell stay aligned", () => {
  const html = readFrontend("index.html");
  const styles = readFrontend("css/styles.css");
  const serviceWorker = readFrontend("sw.js");
  const overviewSource = readFrontend("js/app-dashboard-overview.js");
  const context = vm.createContext({});
  vm.runInContext(
    `${readI18nSource()}\nglobalThis.__translations = translations;`,
    context,
  );

  const translationKeys = [
    "dashboardOverviewTitle",
    "dashboardOverviewLoading",
    "dashboardOverviewUpdated",
    "dashboardOverviewPartialError",
    "dashboardOverviewLoadError",
    "dashboardMetricStudies",
    "dashboardMetricMembers",
    "dashboardMetricPresent",
    "dashboardMetricSessions",
    "dashboardMetricRate",
    "dashboardTrendTitle",
    "dashboardTrendEmpty",
    "dashboardTrendRate",
    "dashboardActivityTitle",
    "dashboardActivityEmpty",
    "dashboardActivityRegistrations",
    "dashboardActivityCheckins",
    "dashboardActivityCheckouts",
    "dashboardActivityEmergencyCheckouts",
    "dashboardTopicsTitle",
    "dashboardTopicsEmpty",
  ];

  for (const id of [
    "dashboardMetricStudies",
    "dashboardMetricMembers",
    "dashboardMetricPresent",
    "dashboardMetricSessions",
    "dashboardMetricRate",
  ]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*data-i18n="analyticsUnavailable"`));
  }
  for (const key of translationKeys) {
    assert.ok(context.__translations.ar[key], `Arabic translation is missing ${key}`);
    assert.ok(context.__translations.en[key], `English translation is missing ${key}`);
  }

  assert.match(overviewSource, /apiCall\("get_test_analytics_summary"/);
  assert.match(overviewSource, /getCachedRosterMetadata\(\)/);
  assert.match(html, /id="dashboardActivityList"/);
  assert.match(html, /id="dashboardTrendList"/);
  assert.doesNotMatch(html, /bibleReaderView|bibleReaderTitle/);
  assert.ok(html.indexOf('src="./js/app-dashboard-overview.js?v=1"') >
    html.indexOf('src="./js/app-dashboard.js?v=3"'));
  assert.match(styles, /13-dashboard-overview\.css/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v36/);
  assert.ok(serviceWorker.includes('"./js/app-dashboard-overview.js?v=1"'));
  assert.ok(serviceWorker.includes('"./css/13-dashboard-overview.css"'));
});
