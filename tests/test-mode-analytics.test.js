const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { readTestModeBackendSource } = require("./helpers/test-mode-backend-source");

const backendSource = readTestModeBackendSource();

function createSheet(rows = [], calls = {}) {
  const data = rows.map((row) => row.slice());
  function getRange(row, column, numRows = 1, numColumns = 1) {
    calls.range = (calls.range || 0) + 1;
    calls.numColumns = numColumns;
    assert.equal(column, 1);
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
    };
  }
  return {
    data,
    calls,
    getRange,
    getDataRange() {
      calls.dataRange = (calls.dataRange || 0) + 1;
      const width = data.reduce((max, row) => Math.max(max, row.length), 0);
      return {
        getValues() {
          return data.map((row) =>
            Array.from({ length: width }, (_, index) =>
              row[index] === undefined ? "" : row[index]
            )
          );
        },
      };
    },
    getLastRow() {
      return data.length;
    },
    getLastColumn() {
      return data.reduce((max, row) => Math.max(max, row.length), 0);
    },
  };
}

function dateKeyDaysAgo(days) {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function dateAtUtcNoon(dateKey) {
  return new Date(dateKey + "T12:00:00.000Z");
}

function createAnalyticsContext(options = {}) {
  const sheets = new Map();
  const sheetReads = {};
  Object.entries(options.sheets || {}).forEach(([name, rows]) => {
    const calls = {};
    sheets.set(name, createSheet(rows, calls));
    sheetReads[name] = calls;
  });
  const ownerEmail = options.ownerEmail || "owner@example.invalid";
  const timeZone = options.timeZone || "UTC";
  const spreadsheet = {
    getSheetByName(name) {
      sheetReads[name] = sheetReads[name] || {};
      sheetReads[name].lookup = (sheetReads[name].lookup || 0) + 1;
      return sheets.get(name) || null;
    },
    getSpreadsheetTimeZone: () => timeZone,
    getOwner: () => ({ getEmail: () => ownerEmail }),
  };
  const context = {
    console,
    Date,
    Map,
    Set,
    Number,
    Math,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => ({
          TEST_MODE_ENABLED: "true",
          TEST_SPREADSHEET_ID: "analytics-test",
          PRODUCTION_SPREADSHEET_ID: "production",
        }[key] || null),
        getProperties: () => ({}),
      }),
    },
    SpreadsheetApp: { openById: () => spreadsheet },
    Utilities: {
      formatDate(date, zone, pattern) {
        const parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).formatToParts(date);
        const values = {};
        parts.forEach((part) => { values[part.type] = part.value; });
        if (pattern === "yyyy-MM-dd") {
          return `${values.year}-${values.month}-${values.day}`;
        }
        return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}`;
      },
    },
    ContentService: {
      createTextOutput: (text) => ({
        text,
        setMimeType() { return this; },
      }),
      MimeType: { JSON: "application/json" },
    },
    CacheService: {
      getScriptCache: () => ({
        get: () => "APP|owner@example.invalid",
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(backendSource, context);
  context.testModeConfigurationError_ = () => null;
  context.verifyGoogleIdToken_ = () => ({
    success: true,
    email: options.requestEmail || ownerEmail,
  });
  context.isEmailAllowed = () => true;
  context.requireTestModeSession_ = () => null;
  return { context, sheets, sheetReads, spreadsheet };
}

function summarySheets() {
  const first = dateKeyDaysAgo(3);
  const second = dateKeyDaysAgo(2);
  const future = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return {
    first,
    second,
    future,
    sheets: {
      Attendance: [
        ["ID", "Name", first, second, future],
        ["1", "On time", "++", "", "++"],
        ["2", "Late mark", "+12", "", ""],
        ["3", "Explicit absent", "-", "", ""],
        ["4", "Check-in late", "", "", ""],
        ["5", "Unknown", "", "", ""],
        ["6", "Second-day absent", "", "-", ""],
      ],
      Roster: [
        ["ID", "Name", "Birthdate", "Phone", "untrusted optional", "Inactive"],
        ["1", "On time", "01/02", "555-0101", "must ignore", "Inactive"],
        ["2", "Late mark", "02/03", "555-0102", "must ignore", "Inactive"],
        ["3", "Explicit absent", "03/04", "555-0103", "must ignore", "Inactive"],
        ["4", "Check-in late", "04/05", "555-0104", "must ignore", "Inactive"],
      ],
      "Check-in & Check-out": [
        ["ID", "Name", "Check-in Date", "Check-in Admin", "Checkout Date", "Checkout Admin", "Delay", "Status"],
        ["1", "On time", dateAtUtcNoon(first), "Coordinator", dateAtUtcNoon(second), "Checkout Admin", 0, "Present"],
        ["4", "Check-in late", dateAtUtcNoon(first), "Coordinator", "", "", 5, "Present"],
        ["3", "Explicit absent", dateAtUtcNoon(first), "Coordinator", "", "", 0, "Cancelled"],
        ["6", "Second-day absent", new Date(future + "T12:00:00.000Z"), "Coordinator", "", "", 0, "Present"],
      ],
      "Delay Details": [
        ["ID", "Name", "Attendance Date", "Check-in Time", "Delay Minutes", "Recorded By"],
        ["2", "Late mark", dateAtUtcNoon(first), dateAtUtcNoon(first), 12, "Coordinator"],
        ["4", "Check-in late", dateAtUtcNoon(first), dateAtUtcNoon(first), 5, "Coordinator"],
      ],
      New: [
        [dateAtUtcNoon(first), "New first", "private@example.invalid", "Registrar"],
        [dateAtUtcNoon(second), "New second", "private@example.invalid", "Registrar"],
      ],
      "Emergency Check-out": [
        ["ID", "Name", "Check-in Time", "Check-out Time", "Reason", "Recorded By"],
        ["4", "Check-in late", dateAtUtcNoon(first), dateAtUtcNoon(second), "Emergency", "Owner"],
      ],
      "Attendance Audit": [
        ["ID", "Name", "Check-in Time", "Action At", "Action By", "Action", "Details"],
        ["1", "On time", dateAtUtcNoon(first), dateAtUtcNoon(first), "Coordinator", "check-in", ""],
      ],
      "Roster Audit": [
        ["ID", "Previous Name", "New Name", "Previous Status", "New Status", "Updated At", "Updated By"],
        ["4", "Old Name", "Check-in late", "Active", "Active", dateAtUtcNoon(second), "Registrar"],
      ],
      Delays: [
        ["ID", "Name", "Total Delay (Minutes)", "Times Late", "Total Delay (Formatted)"],
        ["1", "Aggregate-only", 999, 1, "999"],
      ],
      Settings: [
        ["Key", "Value"],
        ["StartTime", "10:00"],
        ["AcceptedDelay", 15],
        ["Password", "DO_NOT_RETURN_THIS_PASSWORD"],
      ],
    },
  };
}

test("mark semantics preserve blank unknown and only explicit marks are eligible", () => {
  const { context } = createAnalyticsContext();
  assert.equal(context.testAnalyticsMarkState_("++"), "onTime");
  assert.equal(context.testAnalyticsMarkState_("+7"), "late");
  assert.equal(context.testAnalyticsMarkState_("-"), "absent");
  assert.equal(context.testAnalyticsMarkState_(""), "unknown");
  assert.equal(context.testAnalyticsMarkState_("?"), "unknown");
});

test("summary denominator includes explicit marks/check-ins, excludes blanks and cancellations", () => {
  const fixture = summarySheets();
  const { context, sheetReads } = createAnalyticsContext({ sheets: fixture.sheets });
  context.ensureRosterSchema_ = () => {
    throw new Error("analytics must not migrate the roster");
  };
  const result = context.getTestAnalyticsSummary_(
    fixture.first,
    fixture.second,
    "owner@example.invalid",
  );
  assert.equal(result.success, true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.summary)), {
    sessionCount: 2,
    eligibleObservations: 5,
    present: 3,
    absent: 2,
    onTime: 1,
    late: 2,
    attendanceRate: 60,
    lateRate: 66.7,
    checkinCount: 2,
    checkoutCount: 1,
    registrationCount: 2,
    emergencyCheckoutCount: 1,
    totalDelayMinutes: 17,
    delayRecordCount: 2,
    adminActivityCount: 8,
    adminActivity: {
      complete: true,
      totals: {
        registrations: 2,
        checkins: 2,
        checkouts: 1,
        emergencyCheckouts: 1,
        attendanceAuditActions: 1,
        rosterChanges: 1,
        total: 8,
      },
      byDisplayName: [
        {
          displayName: "Checkout Admin",
          registrations: 0,
          checkins: 0,
          checkouts: 1,
          emergencyCheckouts: 0,
          attendanceAuditActions: 0,
          rosterChanges: 0,
          total: 1,
        },
        {
          displayName: "Coordinator",
          registrations: 0,
          checkins: 2,
          checkouts: 0,
          emergencyCheckouts: 0,
          attendanceAuditActions: 1,
          rosterChanges: 0,
          total: 3,
        },
        {
          displayName: "Owner",
          registrations: 0,
          checkins: 0,
          checkouts: 0,
          emergencyCheckouts: 1,
          attendanceAuditActions: 0,
          rosterChanges: 0,
          total: 1,
        },
        {
          displayName: "Registrar",
          registrations: 2,
          checkins: 0,
          checkouts: 0,
          emergencyCheckouts: 0,
          attendanceAuditActions: 0,
          rosterChanges: 1,
          total: 3,
        },
      ],
      unattributed: {
        registrations: 0,
        checkins: 0,
        checkouts: 0,
        emergencyCheckouts: 0,
        attendanceAuditActions: 0,
        rosterChanges: 0,
        total: 0,
      },
    },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.series[0])), {
    date: fixture.first,
    eligibleCount: 4,
    present: 3,
    absent: 1,
    onTime: 1,
    late: 2,
    attendanceRate: 75,
    lateRate: 66.7,
    attendanceSession: true,
    checkinCount: 2,
    checkoutCount: 0,
    registrationCount: 1,
    emergencyCheckoutCount: 0,
    totalDelayMinutes: 17,
    delayRecordCount: 2,
    adminActivityCount: 4,
    adminActivity: {
      complete: true,
      byDisplayName: [
        {
          displayName: "Coordinator",
          registrations: 0,
          checkins: 2,
          checkouts: 0,
          emergencyCheckouts: 0,
          attendanceAuditActions: 1,
          rosterChanges: 0,
          total: 3,
        },
        {
          displayName: "Registrar",
          registrations: 1,
          checkins: 0,
          checkouts: 0,
          emergencyCheckouts: 0,
          attendanceAuditActions: 0,
          rosterChanges: 0,
          total: 1,
        },
      ],
      unattributed: {
        registrations: 0,
        checkins: 0,
        checkouts: 0,
        emergencyCheckouts: 0,
        attendanceAuditActions: 0,
        rosterChanges: 0,
        total: 0,
      },
    },
  });
  assert.equal(result.series.some((item) => item.date === fixture.future), false);
  assert.equal(result.availability.registrations, true);
  assert.equal(result.availability.emergencyCheckouts, true);
  assert.equal(result.availability.adminActivity, true);
  assert.equal(result.series[1].attendanceRate, 0);
  assert.equal(result.series[1].eligibleCount, 1);
  assert.equal(sheetReads.Attendance.range, 1);
  assert.equal(sheetReads["Check-in & Check-out"].range, 1);
  assert.equal(sheetReads["Delay Details"].range, 1);
  assert.equal(sheetReads.New.range, 1);
  assert.equal(sheetReads["Emergency Check-out"].range, 1);
  assert.equal(sheetReads["Attendance Audit"].range, 1);
  assert.equal(sheetReads["Roster Audit"].range, 1);
  assert.equal(sheetReads.Roster.range, 1);
  assert.equal(sheetReads.Roster.numColumns, 4);
  assert.deepEqual(
    fixture.sheets.Roster[0].slice(4),
    ["untrusted optional", "Inactive"],
    "the A-D analytics adapter does not mutate or rely on optional columns",
  );
  assert.equal(JSON.stringify(result).includes("DO_NOT_RETURN_THIS_PASSWORD"), false);
  assert.equal(JSON.stringify(result).includes("Aggregate-only"), false);
  assert.equal(JSON.stringify(result).includes("private@example.invalid"), false);
});

test("non-owner summaries omit administrator activity names and counts", () => {
  const fixture = summarySheets();
  const { context } = createAnalyticsContext({ sheets: fixture.sheets });
  const result = context.getTestAnalyticsSummary_(
    fixture.first,
    fixture.second,
    "staff@example.invalid",
  );
  assert.equal(result.availability.adminActivity, false);
  assert.equal(result.summary.adminActivityCount, null);
  assert.equal(
    Object.prototype.hasOwnProperty.call(result.summary, "adminActivity"),
    false,
  );
  assert.equal(JSON.stringify(result).includes("Coordinator"), false);
  assert.equal(JSON.stringify(result).includes("Registrar"), false);
  assert.equal(result.series.every((item) =>
    item.adminActivityCount === null &&
    !Object.prototype.hasOwnProperty.call(item, "adminActivity")
  ), true);
});

test("analytics source reads fail before loading oversized sheets", () => {
  const { context } = createAnalyticsContext();
  let readAttempted = false;
  const oversizedSheet = {
    getLastRow: () => 500,
    getLastColumn: () => 501,
    getRange() {
      readAttempted = true;
      throw new Error("Oversized source should not be read");
    },
  };
  assert.throws(
    () => context.testAnalyticsSheetValues_({
      getSheetByName: () => oversizedSheet,
    }, "Oversized"),
    /configured read limit/,
  );
  assert.equal(readAttempted, false);
});

test("spreadsheet timezone is used to derive date keys and future sessions are excluded", () => {
  const { context } = createAnalyticsContext({ timeZone: "America/Los_Angeles" });
  assert.equal(
    context.testAnalyticsDateKey_(new Date("2026-05-04T01:00:00.000Z"), "America/Los_Angeles"),
    "2026-05-03",
  );
  assert.equal(
    context.testAnalyticsDateKey_("2026-02-30", "UTC"),
    "",
  );
});

test("invalid or oversized summary ranges fail explicitly", () => {
  const fixture = summarySheets();
  const { context } = createAnalyticsContext({ sheets: fixture.sheets });
  assert.equal(context.getTestAnalyticsSummary_("2026-02-30", fixture.second, "owner@example.invalid").code, "INVALID_DATE_RANGE");
  assert.equal(context.getTestAnalyticsSummary_(fixture.second, fixture.first, "owner@example.invalid").code, "INVALID_DATE_RANGE");
  assert.equal(context.getTestAnalyticsSummary_(dateKeyDaysAgo(400), fixture.first, "owner@example.invalid").code, "INVALID_DATE_RANGE");
  assert.equal(context.getTestAnalyticsSummary_(fixture.first, fixture.future, "owner@example.invalid").code, "INVALID_DATE_RANGE");
});

test("missing sheets return explicit availability and unknown metrics as null", () => {
  const { context } = createAnalyticsContext();
  const date = dateKeyDaysAgo(1);
  const summary = context.getTestAnalyticsSummary_(date, date, "owner@example.invalid");
  assert.equal(summary.success, true);
  assert.equal(summary.availability.attendance, false);
  assert.equal(summary.availability.checkins, false);
  assert.equal(summary.availability.delayDetails, false);
  assert.equal(summary.availability.registrations, false);
  assert.equal(summary.availability.emergencyCheckouts, false);
  assert.equal(summary.availability.adminActivity, false);
  assert.equal(summary.summary.attendanceRate, null);
  assert.equal(summary.summary.totalDelayMinutes, null);
  assert.equal(summary.summary.registrationCount, null);
  assert.equal(summary.summary.emergencyCheckoutCount, null);
  assert.equal(summary.summary.adminActivityCount, null);
  const drilldown = context.getTestAnalyticsDrilldown_({
    kind: "delays",
    date,
  }, "owner@example.invalid");
  assert.equal(drilldown.success, true);
  assert.equal(drilldown.available, false);
  assert.deepEqual([...drilldown.rows], []);
});

test("drilldown uses a strict allowlist, validates filters, and caps page size", () => {
  const date = dateKeyDaysAgo(1);
  const rows = [["ID", "Name", "Attendance Date", "Check-in Time", "Delay Minutes", "Recorded By"]];
  for (let index = 0; index < 105; index++) {
    rows.push([String(index), "Person " + index, date, dateAtUtcNoon(date), index, "Staff"]);
  }
  const { context } = createAnalyticsContext({
    sheets: { "Delay Details": rows },
  });
  context.isSpreadsheetOwner_ = () => true;
  assert.equal(context.getTestAnalyticsDrilldown_({ kind: "unknown", date }, "owner").code, "INVALID_DRILLDOWN_KIND");
  assert.equal(context.getTestAnalyticsDrilldown_({ kind: "delays", date: "bad" }, "owner").code, "INVALID_FILTER");
  assert.equal(context.getTestAnalyticsDrilldown_({
    kind: "delays",
    date,
    page: 0,
  }, "owner").code, "INVALID_PAGINATION");

  const result = context.getTestAnalyticsDrilldown_({
    kind: "delays",
    date,
    page: 2,
    pageSize: 10000,
  }, "owner");
  assert.equal(result.success, true);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 100);
  assert.equal(result.total, 105);
  assert.equal(result.totalPages, 2);
  assert.equal(result.rows.length, 5);
  assert.deepEqual(Object.keys(result.rows[0]).sort(), [
    "checkInAt", "date", "delayMinutes", "id", "name", "recordedBy",
  ]);
});

test("individual administrator activity drilldowns require Test Mode owner", () => {
  const date = dateKeyDaysAgo(1);
  const { context } = createAnalyticsContext({
    sheets: {
      "Check-in & Check-out": [
        ["ID", "Name", "Check-in Date", "Check-in Admin", "Checkout Date", "Checkout Admin", "Delay", "Status"],
        ["1", "Person", dateAtUtcNoon(date), "staff@example.invalid", "", "", 0, "Present"],
      ],
      Attendance: [["ID", "Name", date], ["1", "Person", "++"]],
    },
  });
  context.isSpreadsheetOwner_ = () => false;
  assert.equal(context.getTestAnalyticsDrilldown_({
    kind: "checkins",
    date,
  }, "admin@example.invalid").code, "OWNER_REQUIRED");
  const attendance = context.getTestAnalyticsDrilldown_({
    kind: "attendance",
    date,
  }, "admin@example.invalid");
  assert.equal(attendance.success, true);
  assert.equal(attendance.rows.length, 1);
  context.isSpreadsheetOwner_ = () => true;
  const checkins = context.getTestAnalyticsDrilldown_({
    kind: "checkins",
    date,
  }, "owner@example.invalid");
  assert.equal(checkins.rows[0].checkedInBy, "");
  assert.equal(JSON.stringify(checkins).includes("staff@example.invalid"), false);
});

test("attendance drilldown merges explicit marks with check-ins without admin details", () => {
  const date = dateKeyDaysAgo(1);
  const { context } = createAnalyticsContext({
    sheets: {
      Attendance: [
        ["ID", "Name", date],
        ["1", "Blank with check-in", ""],
        ["2", "Cancelled only", ""],
        ["3", "Absent mark with check-in", "-"],
        ["4", "Late mark", "+7"],
        ["5", "Explicit absent", "-"],
      ],
      "Check-in & Check-out": [
        ["ID", "Name", "Check-in Date", "Check-in Admin", "Checkout Date", "Checkout Admin", "Delay", "Status"],
        ["1", "Blank with check-in", dateAtUtcNoon(date), "private-checkin@example.invalid", "", "", 0, "Active"],
        ["2", "Cancelled only", dateAtUtcNoon(date), "private-cancel@example.invalid", "", "", 15, "Cancelled"],
        ["3", "Absent mark with check-in", dateAtUtcNoon(date), "Another Admin", "", "", 0, "Active"],
      ],
    },
  });
  const result = context.getTestAnalyticsDrilldown_({
    kind: "attendance",
    date,
  }, "regular-admin@example.invalid");
  assert.equal(result.success, true);
  const actualRows = JSON.parse(JSON.stringify(result.rows.map((row) => ({
    id: row.id,
    mark: row.mark,
    state: row.state,
    checkIn: row.checkIn,
    delayMinutes: row.delayMinutes,
  })))).sort((left, right) => left.id.localeCompare(right.id));
  assert.deepEqual(
    actualRows,
    [
      { id: "1", mark: "", state: "onTime", checkIn: true, delayMinutes: 0 },
      { id: "3", mark: "-", state: "onTime", checkIn: true, delayMinutes: 0 },
      { id: "4", mark: "+7", state: "late", checkIn: false, delayMinutes: 7 },
      { id: "5", mark: "-", state: "absent", checkIn: false, delayMinutes: 0 },
    ],
  );
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("private-checkin@example.invalid"), false);
  assert.equal(serialized.includes("private-cancel@example.invalid"), false);
  assert.equal(serialized.includes("Another Admin"), false);
});

test("registration drilldown excludes administrator email and credentials", () => {
  const date = dateKeyDaysAgo(1);
  const { context } = createAnalyticsContext({
    sheets: {
      New: [
        [dateAtUtcNoon(date), "New Person", "private-admin@example.invalid", "Coordinator"],
      ],
      Settings: [
        ["Key", "Value"],
        ["Password", "NEVER-RETURN-CREDENTIAL"],
      ],
    },
  });
  context.isSpreadsheetOwner_ = () => true;
  const result = context.getTestAnalyticsDrilldown_({
    kind: "newRegistrations",
    date,
  }, "owner@example.invalid");
  assert.equal(result.success, true);
  assert.equal(result.rows[0].recordedBy, "Coordinator");
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("private-admin@example.invalid"), false);
  assert.equal(serialized.includes("NEVER-RETURN-CREDENTIAL"), false);
});

test("emergency checkout summary and drilldown use the actual checkout timestamp", () => {
  const checkinDate = dateKeyDaysAgo(2);
  const checkoutDate = dateKeyDaysAgo(1);
  const { context, sheetReads } = createAnalyticsContext({
    sheets: {
      Attendance: [
        ["ID", "Name", checkinDate],
        ["1", "Person", "++"],
      ],
      "Check-in & Check-out": [
        ["ID", "Name", "Check-in Date", "Check-in Admin", "Checkout Date", "Checkout Admin", "Delay", "Status"],
      ],
      "Emergency Check-out": [
        ["ID", "Name", "Check-in Time", "Check-out Time", "Reason", "Recorded By"],
        ["1", "Person", dateAtUtcNoon(checkinDate), dateAtUtcNoon(checkoutDate), "Emergency reason", "Owner"],
      ],
      New: [],
      "Attendance Audit": [
        ["ID", "Name", "Check-in Time", "Action At", "Action By", "Action", "Details"],
      ],
      "Roster Audit": [
        ["ID", "Previous Name", "New Name", "Previous Status", "New Status", "Updated At", "Updated By"],
      ],
      "Delay Details": [
        ["ID", "Name", "Attendance Date", "Check-in Time", "Delay Minutes", "Recorded By"],
      ],
    },
  });
  const summary = context.getTestAnalyticsSummary_(
    checkinDate,
    checkoutDate,
    "owner@example.invalid",
  );
  assert.equal(summary.success, true);
  assert.equal(summary.summary.emergencyCheckoutCount, 1);
  assert.equal(summary.series.find((item) => item.date === checkinDate).emergencyCheckoutCount, 0);
  assert.equal(summary.series.find((item) => item.date === checkoutDate).emergencyCheckoutCount, 1);
  assert.equal(sheetReads["Emergency Check-out"].range, 1);

  context.isSpreadsheetOwner_ = () => false;
  assert.equal(context.getTestAnalyticsDrilldown_({
    kind: "emergencyCheckouts",
    date: checkoutDate,
  }, "admin@example.invalid").code, "OWNER_REQUIRED");
  context.isSpreadsheetOwner_ = () => true;
  const event = context.getTestAnalyticsDrilldown_({
    kind: "emergencyCheckouts",
    date: checkoutDate,
  }, "owner@example.invalid");
  assert.equal(event.total, 1);
  assert.equal(event.rows[0].date, checkoutDate);
  assert.equal(event.rows[0].checkInAt, checkinDate);
  assert.equal(event.rows[0].checkOutAt, checkoutDate);
  assert.equal(context.getTestAnalyticsDrilldown_({
    kind: "emergencyCheckouts",
    date: checkinDate,
  }, "owner@example.invalid").total, 0);
});

test("POST router exposes the summary under the existing authenticated Test Mode gate", () => {
  const fixture = summarySheets();
  const { context } = createAnalyticsContext({ sheets: fixture.sheets });
  const output = context.doPost({
    postData: {
      contents: JSON.stringify({
        action: "get_test_analytics_summary",
        idToken: "mock-token",
        testModeSessionToken: "mock-session",
        fromDate: fixture.first,
        toDate: fixture.second,
      }),
    },
  });
  const result = JSON.parse(output.text);
  assert.equal(result.success, true);
  assert.equal(result.fromDate, fixture.first);
  assert.equal(result.summary.attendanceRate, 60);
});
