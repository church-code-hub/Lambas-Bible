const TEST_ANALYTICS_MAX_RANGE_DAYS_ = 366;
const TEST_ANALYTICS_MAX_PAGE_ = 100000;
const TEST_ANALYTICS_MAX_PAGE_SIZE_ = 100;
const TEST_ANALYTICS_MAX_SOURCE_ROWS_ = 50000;
const TEST_ANALYTICS_MAX_SOURCE_COLUMNS_ = 1000;
const TEST_ANALYTICS_MAX_SOURCE_CELLS_ = 250000;
const TEST_ANALYTICS_DRILLDOWN_KINDS_ = [
  "attendance",
  "checkins",
  "delays",
  "emergencyCheckouts",
  "attendanceAudit",
  "rosterAudit",
  "newRegistrations",
];
const TEST_ANALYTICS_OWNER_KINDS_ = [
  "checkins",
  "delays",
  "emergencyCheckouts",
  "attendanceAudit",
  "rosterAudit",
  "newRegistrations",
];

function testAnalyticsText_(value, maxLength) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength || 240);
}

function testAnalyticsAdminName_(value) {
  const text = testAnalyticsText_(value, 120);
  return /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text) ? "" : text;
}

function testAnalyticsDateKey_(value, timeZone) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return Utilities.formatDate(value, timeZone, "yyyy-MM-dd");
  }
  const text = testAnalyticsText_(value, 32);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const check = new Date(Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  ));
  return check.getUTCFullYear() === Number(match[1]) &&
      check.getUTCMonth() + 1 === Number(match[2]) &&
      check.getUTCDate() === Number(match[3])
    ? text
    : "";
}

function validateTestAnalyticsDateRange_(fromDateValue, toDateValue, timeZone) {
  const fromDate = testAnalyticsDateKey_(fromDateValue, "UTC");
  const toDate = testAnalyticsDateKey_(toDateValue, "UTC");
  const today = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  if (!fromDate || !toDate || fromDate > toDate || toDate > today) {
    return null;
  }
  const fromMs = Date.parse(fromDate + "T00:00:00Z");
  const toMs = Date.parse(toDate + "T00:00:00Z");
  const days = Math.floor((toMs - fromMs) / 86400000) + 1;
  if (days > TEST_ANALYTICS_MAX_RANGE_DAYS_) return null;
  return { fromDate: fromDate, toDate: toDate, today: today };
}

function testAnalyticsDateInRange_(dateKey, range) {
  return Boolean(dateKey && dateKey >= range.fromDate &&
    dateKey <= range.toDate && dateKey <= range.today);
}

function testAnalyticsReadSheet_(sheet, sheetName) {
  if (!sheet) return { available: false, values: [] };
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow > TEST_ANALYTICS_MAX_SOURCE_ROWS_ ||
      lastColumn > TEST_ANALYTICS_MAX_SOURCE_COLUMNS_ ||
      lastRow * lastColumn > TEST_ANALYTICS_MAX_SOURCE_CELLS_) {
    throw new Error(
      "Test Mode analytics source exceeds the configured read limit: " +
      sheetName,
    );
  }
  return {
    available: true,
    values: lastRow && lastColumn
      ? sheet.getRange(1, 1, lastRow, lastColumn).getValues()
      : [],
  };
}

function testAnalyticsSheetValues_(spreadsheet, sheetName) {
  return testAnalyticsReadSheet_(
    spreadsheet.getSheetByName(sheetName),
    sheetName,
  );
}

function testAnalyticsRosterNames_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName("Roster");
  if (!sheet) return { available: false, names: new Map() };
  const lastRow = sheet.getLastRow();
  if (lastRow > TEST_ANALYTICS_MAX_SOURCE_ROWS_) {
    throw new Error("Test Mode analytics roster exceeds the configured read limit.");
  }
  const rows = lastRow > 0
    ? sheet.getRange(1, 1, lastRow, 4).getValues()
    : [];
  const names = new Map();
  // The supported Test Mode roster is A-D only. Read it without migration or
  // any schema-changing helper; optional columns are deliberately ignored.
  rows.slice(1).forEach((row) => {
    const id = testAnalyticsText_(row[0], 120);
    const name = testAnalyticsText_(row[1], 160);
    if (id && name) names.set(id, name);
  });
  return { available: true, names: names };
}

function testAnalyticsMarkState_(mark) {
  const normalized = testAnalyticsText_(mark, 40);
  if (normalized === "++") return "onTime";
  if (normalized === "-") return "absent";
  if (/^\+/.test(normalized)) return "late";
  return "unknown";
}

function testAnalyticsRate_(numerator, denominator) {
  return denominator
    ? Math.round((numerator * 1000) / denominator) / 10
    : null;
}

function testAnalyticsHeaderIndex_(headers, name) {
  const target = String(name).trim().toLowerCase();
  return headers.findIndex((header) =>
    testAnalyticsText_(header, 100).toLowerCase() === target
  );
}

function testAnalyticsHeaderMap_(headers, requiredNames) {
  const indexes = {};
  requiredNames.forEach((name) => {
    indexes[name] = testAnalyticsHeaderIndex_(headers, name);
  });
  return Object.keys(indexes).every((name) => indexes[name] >= 0)
    ? indexes
    : null;
}

function testAnalyticsIncrement_(map, key, amount) {
  map.set(key, (map.get(key) || 0) + (amount || 1));
}

function testAnalyticsRowsWithoutOptionalHeader_(values, firstHeaderName) {
  if (!values.length) return [];
  return testAnalyticsText_(values[0][0], 80).toLowerCase() ===
      String(firstHeaderName).toLowerCase()
    ? values.slice(1)
    : values;
}

const TEST_ANALYTICS_ADMIN_CATEGORIES_ = [
  "registrations",
  "checkins",
  "checkouts",
  "emergencyCheckouts",
  "attendanceAuditActions",
  "rosterChanges",
];

function testAnalyticsEmptyActivityCounts_() {
  const counts = {};
  TEST_ANALYTICS_ADMIN_CATEGORIES_.forEach((category) => {
    counts[category] = 0;
  });
  return counts;
}

function testAnalyticsAddAdminActivity_(
  dateKey,
  adminName,
  category,
  activityByDate,
  unattributedByDate,
) {
  const safeName = testAnalyticsAdminName_(adminName);
  const dateActivities = activityByDate.get(dateKey) || new Map();
  const target = safeName
    ? (dateActivities.get(safeName) || testAnalyticsEmptyActivityCounts_())
    : (unattributedByDate.get(dateKey) || testAnalyticsEmptyActivityCounts_());
  target[category]++;
  if (safeName) dateActivities.set(safeName, target);
  else unattributedByDate.set(dateKey, target);
  activityByDate.set(dateKey, dateActivities);
}

function testAnalyticsActivityRows_(
  activityByDate,
  unattributedByDate,
  categoriesAvailable,
  dateKey,
) {
  const complete = Object.keys(categoriesAvailable)
    .every((category) => categoriesAvailable[category]);
  const byName = activityByDate.get(dateKey) || new Map();
  const rows = Array.from(byName.keys()).sort().map((displayName) => {
    const counts = byName.get(displayName);
    const row = { displayName: displayName };
    let total = 0;
    TEST_ANALYTICS_ADMIN_CATEGORIES_.forEach((category) => {
      const source = category === "registrations" ? "newRegistrations"
        : category === "checkins" || category === "checkouts" ? "checkins"
        : category === "emergencyCheckouts" ? "emergencyCheckouts"
        : category === "attendanceAuditActions" ? "attendanceAudit"
        : "rosterAudit";
      row[category] = categoriesAvailable[source] ? counts[category] : null;
      if (categoriesAvailable[source]) total += counts[category];
    });
    row.total = complete ? total : null;
    return row;
  });
  const unattributed = unattributedByDate.get(dateKey) ||
    testAnalyticsEmptyActivityCounts_();
  const unattributedRow = {};
  let unattributedTotal = 0;
  TEST_ANALYTICS_ADMIN_CATEGORIES_.forEach((category) => {
    const source = category === "registrations" ? "newRegistrations"
      : category === "checkins" || category === "checkouts" ? "checkins"
      : category === "emergencyCheckouts" ? "emergencyCheckouts"
      : category === "attendanceAuditActions" ? "attendanceAudit"
      : "rosterAudit";
    unattributedRow[category] = categoriesAvailable[source]
      ? unattributed[category]
      : null;
    if (categoriesAvailable[source]) unattributedTotal += unattributed[category];
  });
  unattributedRow.total = complete ? unattributedTotal : null;
  return {
    complete: complete,
    byDisplayName: rows,
    unattributed: unattributedRow,
  };
}

function getTestAnalyticsSummary_(fromDateValue, toDateValue, identityEmail) {
  const spreadsheet = getTestSpreadsheet_();
  const isOwner = isSpreadsheetOwner_(identityEmail);
  let timeZone = "UTC";
  try {
    timeZone = spreadsheet.getSpreadsheetTimeZone() || "UTC";
  } catch (error) {
    // Test spreadsheet timezone can be unavailable in limited test doubles.
  }
  const range = validateTestAnalyticsDateRange_(
    fromDateValue,
    toDateValue,
    timeZone,
  );
  if (!range) {
    return {
      success: false,
      code: "INVALID_DATE_RANGE",
      message: "Use valid YYYY-MM-DD dates, up to 366 days, ending no later than today.",
    };
  }

  // Each source sheet is fetched once for this request. Delay Details is the
  // sole source for delay totals; the aggregate Delays sheet is not added in.
  const attendance = testAnalyticsSheetValues_(spreadsheet, "Attendance");
  const checkins = testAnalyticsSheetValues_(spreadsheet, "Check-in & Check-out");
  const delayDetails = testAnalyticsSheetValues_(spreadsheet, DELAY_DETAILS_SHEET_NAME);
  const registrations = testAnalyticsSheetValues_(spreadsheet, "New");
  const emergencyCheckouts = testAnalyticsSheetValues_(spreadsheet, "Emergency Check-out");
  const attendanceAudit = testAnalyticsSheetValues_(spreadsheet, "Attendance Audit");
  const rosterAudit = testAnalyticsSheetValues_(spreadsheet, "Roster Audit");
  const roster = testAnalyticsRosterNames_(spreadsheet);
  const emergencyIndexes = emergencyCheckouts.values.length
    ? testAnalyticsHeaderMap_(emergencyCheckouts.values[0], [
        "ID", "Name", "Check-in Time", "Check-out Time", "Reason", "Recorded By",
      ])
    : null;
  const attendanceAuditIndexes = attendanceAudit.values.length
    ? testAnalyticsHeaderMap_(attendanceAudit.values[0], [
        "ID", "Name", "Check-in Time", "Action At", "Action By", "Action", "Details",
      ])
    : null;
  const rosterAuditIndexes = rosterAudit.values.length
    ? testAnalyticsHeaderMap_(rosterAudit.values[0], [
        "ID", "Previous Name", "New Name", "Previous Status", "New Status",
        "Updated At", "Updated By",
      ])
    : null;
  const checkinsSchemaAvailable = checkins.available &&
    (!checkins.values.length || checkins.values[0].length >= 8);
  const sourceAvailability = {
    attendance: attendance.available,
    checkins: checkinsSchemaAvailable,
    delayDetails: delayDetails.available,
    newRegistrations: registrations.available,
    emergencyCheckouts: emergencyCheckouts.available && Boolean(emergencyIndexes),
    attendanceAudit: attendanceAudit.available && Boolean(attendanceAuditIndexes),
    rosterAudit: rosterAudit.available && Boolean(rosterAuditIndexes),
    roster: roster.available,
  };
  const adminActivityAvailability = {
    newRegistrations: sourceAvailability.newRegistrations,
    checkins: sourceAvailability.checkins,
    emergencyCheckouts: sourceAvailability.emergencyCheckouts,
    attendanceAudit: sourceAvailability.attendanceAudit,
    rosterAudit: sourceAvailability.rosterAudit,
  };
  const availability = {
    attendance: attendance.available,
    checkins: sourceAvailability.checkins,
    delayDetails: delayDetails.available,
    registrations: sourceAvailability.newRegistrations,
    emergencyCheckouts: sourceAvailability.emergencyCheckouts,
    attendanceAudit: sourceAvailability.attendanceAudit,
    rosterAudit: sourceAvailability.rosterAudit,
    adminActivity: isOwner && Object.keys(adminActivityAvailability)
      .every((source) => adminActivityAvailability[source]),
    roster: roster.available,
  };
  const attendanceDates = [];
  const attendanceHeaders = attendance.values.length ? attendance.values[0] : [];
  for (let column = 2; column < attendanceHeaders.length; column++) {
    const dateKey = testAnalyticsDateKey_(attendanceHeaders[column], timeZone);
    if (testAnalyticsDateInRange_(dateKey, range) &&
        attendanceDates.indexOf(dateKey) === -1) {
      attendanceDates.push(dateKey);
    }
  }
  attendanceDates.sort();
  const dates = new Set(attendanceDates);
  const eventCounts = {
    newRegistrations: new Map(),
    checkins: new Map(),
    checkouts: new Map(),
    emergencyCheckouts: new Map(),
    attendanceAuditActions: new Map(),
    rosterChanges: new Map(),
  };
  const adminActivityByDate = new Map();
  const unattributedActivityByDate = new Map();
  const addEvent = (category, dateKey, adminName) => {
    if (!testAnalyticsDateInRange_(dateKey, range)) return;
    dates.add(dateKey);
    testAnalyticsIncrement_(eventCounts[category], dateKey, 1);
    testAnalyticsAddAdminActivity_(
      dateKey,
      adminName,
      category === "newRegistrations" ? "registrations" : category,
      adminActivityByDate,
      unattributedActivityByDate,
    );
  };

  const checkinsByDateAndId = new Map();
  const checkinRows = checkins.values.slice(1);
  if (sourceAvailability.checkins) {
    checkinRows.forEach((row) => {
      const id = testAnalyticsText_(row[0], 120);
      const status = testAnalyticsText_(row[7], 40).toLowerCase();
      const timestamp = row[2];
      if (!id || status === "cancelled" ||
          !(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) return;
      const dateKey = testAnalyticsDateKey_(timestamp, timeZone);
      if (!testAnalyticsDateInRange_(dateKey, range)) return;
      addEvent("checkins", dateKey, row[3]);
      if (row[4] instanceof Date && Number.isFinite(row[4].getTime())) {
        const checkoutDateKey = testAnalyticsDateKey_(row[4], timeZone);
        addEvent("checkouts", checkoutDateKey, row[5]);
      }
      const key = dateKey + "|" + id;
      const delay = parseDelayMinutes_(row[6]);
      const prior = checkinsByDateAndId.get(key);
      const checkin = {
        id: id,
        name: testAnalyticsText_(row[1], 160) || roster.names.get(id) || "",
        delayMinutes: Number.isFinite(delay) && delay > 0 ? delay : 0,
      };
      if (!prior || checkin.delayMinutes > prior.delayMinutes) {
        checkinsByDateAndId.set(key, checkin);
      }
    });
  }

  if (sourceAvailability.newRegistrations) {
    testAnalyticsRowsWithoutOptionalHeader_(registrations.values, "Timestamp")
      .forEach((row) => {
        const dateKey = testAnalyticsDateKey_(row[0], timeZone);
        if (row.length < 4 || !testAnalyticsDateInRange_(dateKey, range)) return;
        addEvent("newRegistrations", dateKey, row[3]);
      });
  }

  if (sourceAvailability.emergencyCheckouts) {
    emergencyCheckouts.values.slice(1).forEach((row) => {
      const id = testAnalyticsText_(row[emergencyIndexes.ID], 120);
      const eventTime = row[emergencyIndexes["Check-out Time"]];
      const dateKey = testAnalyticsDateKey_(eventTime, timeZone);
      if (!id || !(eventTime instanceof Date) ||
          !Number.isFinite(eventTime.getTime()) ||
          !testAnalyticsDateInRange_(dateKey, range)) return;
      addEvent(
        "emergencyCheckouts",
        dateKey,
        row[emergencyIndexes["Recorded By"]],
      );
    });
  }

  if (sourceAvailability.attendanceAudit) {
    attendanceAudit.values.slice(1).forEach((row) => {
      const eventTime = row[attendanceAuditIndexes["Action At"]];
      const dateKey = testAnalyticsDateKey_(eventTime, timeZone);
      if (eventTime instanceof Date && Number.isFinite(eventTime.getTime())) {
        addEvent(
          "attendanceAuditActions",
          dateKey,
          row[attendanceAuditIndexes["Action By"]],
        );
      }
    });
  }

  if (sourceAvailability.rosterAudit) {
    rosterAudit.values.slice(1).forEach((row) => {
      const eventTime = row[rosterAuditIndexes["Updated At"]];
      const dateKey = testAnalyticsDateKey_(eventTime, timeZone);
      if (eventTime instanceof Date && Number.isFinite(eventTime.getTime())) {
        addEvent(
          "rosterChanges",
          dateKey,
          row[rosterAuditIndexes["Updated By"]],
        );
      }
    });
  }

  const attendanceRowsById = new Map();
  attendance.values.slice(1).forEach((row) => {
    const id = testAnalyticsText_(row[0], 120);
    if (id) attendanceRowsById.set(id, row);
  });

  const delayHeaders = delayDetails.values.length ? delayDetails.values[0] : [];
  const delayIndexes = {
    date: testAnalyticsHeaderIndex_(delayHeaders, "Attendance Date"),
    minutes: testAnalyticsHeaderIndex_(delayHeaders, "Delay Minutes"),
  };
  const hasDelaySchema = delayDetails.available &&
    delayIndexes.date >= 0 && delayIndexes.minutes >= 0;
  const delayByDate = new Map();
  if (hasDelaySchema) {
    delayDetails.values.slice(1).forEach((row) => {
      const dateKey = testAnalyticsDateKey_(row[delayIndexes.date], timeZone);
      const minutes = Number(row[delayIndexes.minutes]);
      if (!testAnalyticsDateInRange_(dateKey, range) ||
          !Number.isFinite(minutes) || minutes < 0) return;
      dates.add(dateKey);
      const total = delayByDate.get(dateKey) || { minutes: 0, records: 0 };
      total.minutes += minutes;
      total.records++;
      delayByDate.set(dateKey, total);
    });
  }
  availability.delayDetails = Boolean(hasDelaySchema);
  const sortedDates = Array.from(dates).sort();

  let summaryEligible = 0;
  let summaryPresent = 0;
  let summaryAbsent = 0;
  let summaryOnTime = 0;
  let summaryLate = 0;
  let summaryDelay = 0;
  let summaryDelayRecords = 0;
  let allSessionsHaveAttendanceSources =
    attendance.available && sourceAvailability.checkins;
  const series = sortedDates.map((dateKey) => {
    const attendanceSession = attendanceDates.indexOf(dateKey) !== -1;
    const observations = new Map();
    if (attendance.available && attendanceSession) {
      const column = attendanceHeaders.findIndex((header, index) =>
        index >= 2 && testAnalyticsDateKey_(header, timeZone) === dateKey
      );
      attendanceRowsById.forEach((row, id) => {
        const state = testAnalyticsMarkState_(row[column]);
        if (state !== "unknown") {
          observations.set(id, {
            state: state,
            name: testAnalyticsText_(row[1], 160) || roster.names.get(id) || "",
          });
        }
      });
    }
    checkinsByDateAndId.forEach((checkin, key) => {
      if (key.indexOf(dateKey + "|") !== 0) return;
      const id = key.slice(dateKey.length + 1);
      const markObservation = observations.get(id);
      const markState = markObservation ? markObservation.state : "unknown";
      // A valid non-cancelled check-in is explicit presence. Its recorded
      // delay or an explicit late mark determines late/on-time classification.
      const state = checkin.delayMinutes > 0 || markState === "late"
        ? "late"
        : "onTime";
      observations.set(id, {
        state: state,
        name: checkin.name || (markObservation && markObservation.name) ||
          roster.names.get(id) || "",
      });
    });
    let eligible = 0;
    let present = 0;
    let absent = 0;
    let onTime = 0;
    let late = 0;
    observations.forEach((observation) => {
      eligible++;
      if (observation.state === "absent") absent++;
      else if (observation.state === "late") {
        present++;
        late++;
      } else {
        present++;
        onTime++;
      }
    });
    const delay = delayByDate.get(dateKey);
    const complete = attendance.available && sourceAvailability.checkins &&
      attendanceSession;
    if (complete) {
      summaryEligible += eligible;
      summaryPresent += present;
      summaryAbsent += absent;
      summaryOnTime += onTime;
      summaryLate += late;
    } else if (attendanceSession) {
      allSessionsHaveAttendanceSources = false;
    }
    if (hasDelaySchema) {
      summaryDelay += delay ? delay.minutes : 0;
      summaryDelayRecords += delay ? delay.records : 0;
    }
    const dateActivity = testAnalyticsActivityRows_(
      adminActivityByDate,
      unattributedActivityByDate,
      adminActivityAvailability,
      dateKey,
    );
    const activityCount = isOwner && dateActivity.complete
      ? dateActivity.byDisplayName.reduce((sum, item) => sum + item.total, 0) +
        dateActivity.unattributed.total
      : null;
    return {
      date: dateKey,
      attendanceSession: attendanceSession,
      eligibleCount: complete ? eligible : null,
      present: complete ? present : null,
      absent: complete ? absent : null,
      onTime: complete ? onTime : null,
      late: complete ? late : null,
      attendanceRate: complete ? testAnalyticsRate_(present, eligible) : null,
      lateRate: complete ? testAnalyticsRate_(late, present) : null,
      checkinCount: sourceAvailability.checkins
        ? (eventCounts.checkins.get(dateKey) || 0)
        : null,
      checkoutCount: sourceAvailability.checkins
        ? (eventCounts.checkouts.get(dateKey) || 0)
        : null,
      registrationCount: sourceAvailability.newRegistrations
        ? (eventCounts.newRegistrations.get(dateKey) || 0)
        : null,
      emergencyCheckoutCount: sourceAvailability.emergencyCheckouts
        ? (eventCounts.emergencyCheckouts.get(dateKey) || 0)
        : null,
      totalDelayMinutes: hasDelaySchema ? (delay ? delay.minutes : 0) : null,
      delayRecordCount: hasDelaySchema ? (delay ? delay.records : 0) : null,
      adminActivityCount: activityCount,
      ...(isOwner ? { adminActivity: dateActivity } : {}),
    };
  });

  const sumMap = (map, available) => available
    ? Array.from(map.values()).reduce((sum, value) => sum + value, 0)
    : null;
  const activityTotals = {
    registrations: sumMap(eventCounts.newRegistrations, sourceAvailability.newRegistrations),
    checkins: sumMap(eventCounts.checkins, sourceAvailability.checkins),
    checkouts: sumMap(eventCounts.checkouts, sourceAvailability.checkins),
    emergencyCheckouts: sumMap(
      eventCounts.emergencyCheckouts,
      sourceAvailability.emergencyCheckouts,
    ),
    attendanceAuditActions: sumMap(
      eventCounts.attendanceAuditActions || new Map(),
      sourceAvailability.attendanceAudit,
    ),
    rosterChanges: sumMap(
      eventCounts.rosterChanges || new Map(),
      sourceAvailability.rosterAudit,
    ),
  };
  const overallAdminActivityByName = new Map();
  const overallUnattributed = testAnalyticsEmptyActivityCounts_();
  adminActivityByDate.forEach((byName) => {
    byName.forEach((counts, displayName) => {
      const aggregate = overallAdminActivityByName.get(displayName) ||
        testAnalyticsEmptyActivityCounts_();
      TEST_ANALYTICS_ADMIN_CATEGORIES_.forEach((category) => {
        aggregate[category] += counts[category];
      });
      overallAdminActivityByName.set(displayName, aggregate);
    });
  });
  unattributedActivityByDate.forEach((counts) => {
    TEST_ANALYTICS_ADMIN_CATEGORIES_.forEach((category) => {
      overallUnattributed[category] += counts[category];
    });
  });
  const overallActivityMap = new Map([["", overallAdminActivityByName]]);
  const overallUnattributedMap = new Map([["", overallUnattributed]]);
  const overallActivityRows = testAnalyticsActivityRows_(
    overallActivityMap,
    overallUnattributedMap,
    adminActivityAvailability,
    "",
  );
  const allActivitySourcesAvailable = Object.keys(adminActivityAvailability)
    .every((source) => adminActivityAvailability[source]);

  return {
    success: true,
    fromDate: range.fromDate,
    toDate: range.toDate,
    timeZone: timeZone,
    availability: availability,
    summary: {
      sessionCount: attendanceDates.length,
      eligibleObservations: allSessionsHaveAttendanceSources ? summaryEligible : null,
      present: allSessionsHaveAttendanceSources ? summaryPresent : null,
      absent: allSessionsHaveAttendanceSources ? summaryAbsent : null,
      onTime: allSessionsHaveAttendanceSources ? summaryOnTime : null,
      late: allSessionsHaveAttendanceSources ? summaryLate : null,
      attendanceRate: allSessionsHaveAttendanceSources
        ? testAnalyticsRate_(summaryPresent, summaryEligible)
        : null,
      lateRate: allSessionsHaveAttendanceSources
        ? testAnalyticsRate_(summaryLate, summaryPresent)
        : null,
      checkinCount: sourceAvailability.checkins
        ? sumMap(eventCounts.checkins, true)
        : null,
      checkoutCount: sourceAvailability.checkins
        ? sumMap(eventCounts.checkouts, true)
        : null,
      registrationCount: sourceAvailability.newRegistrations
        ? sumMap(eventCounts.newRegistrations, true)
        : null,
      emergencyCheckoutCount: sourceAvailability.emergencyCheckouts
        ? sumMap(eventCounts.emergencyCheckouts, true)
        : null,
      totalDelayMinutes: hasDelaySchema ? summaryDelay : null,
      delayRecordCount: hasDelaySchema ? summaryDelayRecords : null,
      adminActivityCount: isOwner && allActivitySourcesAvailable
        ? Object.keys(activityTotals).reduce((sum, key) =>
            sum === null ? null : sum + (activityTotals[key] || 0), 0)
        : null,
      ...(isOwner ? { adminActivity: {
        complete: allActivitySourcesAvailable,
        totals: {
          registrations: activityTotals.registrations,
          checkins: activityTotals.checkins,
          checkouts: activityTotals.checkouts,
          emergencyCheckouts: activityTotals.emergencyCheckouts,
          attendanceAuditActions: activityTotals.attendanceAuditActions,
          rosterChanges: activityTotals.rosterChanges,
          total: allActivitySourcesAvailable
            ? Object.keys(activityTotals).reduce((sum, key) =>
                key === "total" ? sum : sum + (activityTotals[key] || 0), 0)
            : null,
        },
        byDisplayName: overallActivityRows.byDisplayName,
        unattributed: overallActivityRows.unattributed,
      } } : {}),
    },
    series: series,
  };
}

function testAnalyticsDateFilter_(date, timeZone, today) {
  if (date === undefined || date === null || date === "") return "";
  const key = testAnalyticsDateKey_(date, "UTC");
  return key && key <= today ? key : null;
}

function testAnalyticsColumnValue_(row, headers, headerName, fallbackIndex) {
  const index = testAnalyticsHeaderIndex_(headers, headerName);
  const value = index >= 0 ? row[index] : row[fallbackIndex];
  return value;
}

function testAnalyticsDisplayDate_(value, timeZone) {
  const key = testAnalyticsDateKey_(value, timeZone);
  if (key) return key;
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return Utilities.formatDate(value, timeZone, "yyyy-MM-dd HH:mm");
  }
  return testAnalyticsText_(value, 40);
}

function getTestAnalyticsDrilldown_(request, identityEmail) {
  const data = request || {};
  const kind = testAnalyticsText_(data.kind, 40);
  if (TEST_ANALYTICS_DRILLDOWN_KINDS_.indexOf(kind) === -1) {
    return {
      success: false,
      code: "INVALID_DRILLDOWN_KIND",
      message: "Unsupported analytics drilldown kind.",
    };
  }
  if (TEST_ANALYTICS_OWNER_KINDS_.indexOf(kind) !== -1 &&
      !isSpreadsheetOwner_(identityEmail)) {
    return {
      success: false,
      code: "OWNER_REQUIRED",
      message: "Only the Test Mode spreadsheet owner can view administrator activity details.",
    };
  }
  const page = data.page === undefined ? 1 : Number(data.page);
  const requestedPageSize = data.pageSize === undefined ? 25 : Number(data.pageSize);
  if (!Number.isInteger(page) || page < 1 || page > TEST_ANALYTICS_MAX_PAGE_ ||
      !Number.isInteger(requestedPageSize) || requestedPageSize < 1) {
    return {
      success: false,
      code: "INVALID_PAGINATION",
      message: "Page must be positive and pageSize must be a positive integer.",
    };
  }
  const pageSize = Math.min(requestedPageSize, TEST_ANALYTICS_MAX_PAGE_SIZE_);
  const key = testAnalyticsText_(data.key, 120);
  if (data.key !== undefined && String(data.key).length > 120) {
    return {
      success: false,
      code: "INVALID_FILTER",
      message: "The key filter is too long.",
    };
  }
  let spreadsheet;
  let timeZone = "UTC";
  try {
    spreadsheet = getTestSpreadsheet_();
    timeZone = spreadsheet.getSpreadsheetTimeZone() || "UTC";
  } catch (error) {
    return {
      success: false,
      code: "ANALYTICS_UNAVAILABLE",
      message: "Test Mode analytics are unavailable.",
    };
  }
  const today = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
  const date = testAnalyticsDateFilter_(data.date, timeZone, today);
  if (date === null || (!date && !key)) {
    return {
      success: false,
      code: "INVALID_FILTER",
      message: "Provide a valid date no later than today or a non-empty key.",
    };
  }

  const sheetNames = {
    attendance: "Attendance",
    checkins: "Check-in & Check-out",
    delays: DELAY_DETAILS_SHEET_NAME,
    emergencyCheckouts: "Emergency Check-out",
    attendanceAudit: "Attendance Audit",
    rosterAudit: "Roster Audit",
    newRegistrations: "New",
  };
  const sheet = spreadsheet.getSheetByName(sheetNames[kind]);
  if (!sheet) {
    return {
      success: true,
      kind: kind,
      available: false,
      page: page,
      pageSize: pageSize,
      total: 0,
      totalPages: 0,
      rows: [],
    };
  }
  const values = testAnalyticsReadSheet_(sheet, sheetNames[kind]).values;
  const headers = values.length ? values[0] : [];
  const sourceRows = kind === "newRegistrations"
    ? testAnalyticsRowsWithoutOptionalHeader_(values, "Timestamp")
    : values.slice(1);
  const rows = [];
  const pushIfMatched = (row, rowDate, rowKey, projected) => {
    const rowDateKey = rowDate || "";
    if (date && rowDateKey !== date) return;
    if (key && String(rowKey || "") !== key) return;
    rows.push(projected);
  };

  if (kind === "attendance") {
    const checkinSheet = spreadsheet.getSheetByName("Check-in & Check-out");
    const checkinValues = testAnalyticsReadSheet_(
      checkinSheet,
      "Check-in & Check-out",
    ).values;
    const checkinsByDateAndId = new Map();
    checkinValues.slice(1).forEach((row) => {
      const id = testAnalyticsText_(row[0], 120);
      const status = testAnalyticsText_(row[7], 40).toLowerCase();
      const timestamp = row[2];
      if (!id || status === "cancelled" ||
          !(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) return;
      const rowDate = testAnalyticsDateKey_(timestamp, timeZone);
      if (rowDate > today) return;
      const key = rowDate + "|" + id;
      const delay = parseDelayMinutes_(row[6]);
      const prior = checkinsByDateAndId.get(key);
      const checkin = {
        id: id,
        name: testAnalyticsText_(row[1], 160),
        delayMinutes: Number.isFinite(delay) && delay > 0 ? delay : 0,
      };
      if (!prior || checkin.delayMinutes > prior.delayMinutes) {
        checkinsByDateAndId.set(key, checkin);
      }
    });
    for (let column = 2; column < headers.length; column++) {
      const dateKey = testAnalyticsDateKey_(headers[column], timeZone);
      if (!dateKey || dateKey > today || (date && dateKey !== date)) continue;
      const attendanceById = new Map();
      sourceRows.forEach((row) => {
        const id = testAnalyticsText_(row[0], 120);
        const mark = testAnalyticsText_(row[column], 40);
        const state = testAnalyticsMarkState_(mark);
        if (!id || state === "unknown") return;
        attendanceById.set(id, {
          id: id,
          name: testAnalyticsText_(row[1], 160),
          mark: mark,
          state: state,
          checkIn: false,
          delayMinutes: state === "late"
            ? parseDelayMinutes_(mark.replace(/^\+\s*/, ""))
            : 0,
        });
      });
      checkinsByDateAndId.forEach((checkin, checkinKey) => {
        if (checkinKey.indexOf(dateKey + "|") !== 0) return;
        const id = checkinKey.slice(dateKey.length + 1);
        const observation = attendanceById.get(id);
        const markState = observation ? observation.state : "unknown";
        const state = checkin.delayMinutes > 0 || markState === "late"
          ? "late"
          : "onTime";
        attendanceById.set(id, {
          id: id,
          name: (observation && observation.name) || checkin.name,
          mark: observation ? observation.mark : "",
          state: state,
          checkIn: true,
          delayMinutes: checkin.delayMinutes > 0
            ? checkin.delayMinutes
            : state === "late" && observation
              ? observation.delayMinutes
              : 0,
        });
      });
      attendanceById.forEach((observation, id) => {
        if (key && id !== key) return;
        pushIfMatched(
          observation,
          dateKey,
          id,
          {
            date: dateKey,
            id: id,
            name: observation.name,
            mark: observation.mark,
            state: observation.state,
            checkIn: observation.checkIn,
            delayMinutes: observation.delayMinutes,
          },
        );
      });
    }
  } else if (kind === "checkins") {
    sourceRows.forEach((row) => {
      const id = testAnalyticsText_(row[0], 120);
      const status = testAnalyticsText_(row[7], 40).toLowerCase();
      const stamp = row[2];
      if (!id || status === "cancelled" ||
          !(stamp instanceof Date) || !Number.isFinite(stamp.getTime())) return;
      const rowDate = testAnalyticsDateKey_(stamp, timeZone);
      if (rowDate > today) return;
      pushIfMatched(row, rowDate, id, {
        date: rowDate,
        id: id,
        name: testAnalyticsText_(row[1], 160),
        checkInAt: testAnalyticsDisplayDate_(stamp, timeZone),
        checkedInBy: testAnalyticsAdminName_(row[3]),
        checkOutAt: testAnalyticsDisplayDate_(row[4], timeZone),
        checkedOutBy: testAnalyticsAdminName_(row[5]),
        delay: testAnalyticsText_(row[6], 80),
        status: testAnalyticsText_(row[7], 40),
      });
    });
  } else if (kind === "delays") {
    const idIndex = testAnalyticsHeaderIndex_(headers, "ID");
    const nameIndex = testAnalyticsHeaderIndex_(headers, "Name");
    const dateIndex = testAnalyticsHeaderIndex_(headers, "Attendance Date");
    const timeIndex = testAnalyticsHeaderIndex_(headers, "Check-in Time");
    const minutesIndex = testAnalyticsHeaderIndex_(headers, "Delay Minutes");
    const recordedIndex = testAnalyticsHeaderIndex_(headers, "Recorded By");
    if ([idIndex, nameIndex, dateIndex, timeIndex, minutesIndex, recordedIndex]
        .some((index) => index < 0)) {
      return {
        success: true, kind: kind, available: false, page: page,
        pageSize: pageSize, total: 0, totalPages: 0, rows: [],
      };
    }
    sourceRows.forEach((row) => {
      const id = testAnalyticsText_(row[idIndex], 120);
      const rowDate = testAnalyticsDateKey_(row[dateIndex], timeZone);
      if (!id || rowDate > today) return;
      pushIfMatched(row, rowDate, id, {
        date: rowDate,
        id: id,
        name: testAnalyticsText_(row[nameIndex], 160),
        checkInAt: testAnalyticsDisplayDate_(row[timeIndex], timeZone),
        delayMinutes: Number(row[minutesIndex]) || 0,
        recordedBy: testAnalyticsAdminName_(row[recordedIndex]),
      });
    });
  } else if (kind === "emergencyCheckouts") {
    const index = {};
    ["ID", "Name", "Check-in Time", "Check-out Time", "Reason", "Recorded By"]
      .forEach((header) => { index[header] = testAnalyticsHeaderIndex_(headers, header); });
    if (Object.keys(index).some((header) => index[header] < 0)) {
      return {
        success: true, kind: kind, available: false, page: page,
        pageSize: pageSize, total: 0, totalPages: 0, rows: [],
      };
    }
    sourceRows.forEach((row) => {
      const id = testAnalyticsText_(row[index.ID], 120);
      const checkInTime = row[index["Check-in Time"]];
      const eventTime = row[index["Check-out Time"]];
      const rowDate = testAnalyticsDateKey_(eventTime, timeZone);
      if (!id || !(eventTime instanceof Date) ||
          !Number.isFinite(eventTime.getTime()) || rowDate > today) return;
      pushIfMatched(row, rowDate, id, {
        date: rowDate,
        id: id,
        name: testAnalyticsText_(row[index.Name], 160),
        checkInAt: testAnalyticsDisplayDate_(checkInTime, timeZone),
        checkOutAt: testAnalyticsDisplayDate_(eventTime, timeZone),
        reason: testAnalyticsText_(row[index.Reason], 500),
        recordedBy: testAnalyticsAdminName_(row[index["Recorded By"]]),
      });
    });
  } else if (kind === "attendanceAudit") {
    const idIndex = testAnalyticsHeaderIndex_(headers, "ID");
    const dateIndex = testAnalyticsHeaderIndex_(headers, "Action At");
    const nameIndex = testAnalyticsHeaderIndex_(headers, "Name");
    const timeIndex = testAnalyticsHeaderIndex_(headers, "Check-in Time");
    const byIndex = testAnalyticsHeaderIndex_(headers, "Action By");
    const actionIndex = testAnalyticsHeaderIndex_(headers, "Action");
    const detailsIndex = testAnalyticsHeaderIndex_(headers, "Details");
    if ([idIndex, dateIndex, nameIndex, timeIndex, byIndex, actionIndex, detailsIndex]
        .some((index) => index < 0)) {
      return {
        success: true, kind: kind, available: false, page: page,
        pageSize: pageSize, total: 0, totalPages: 0, rows: [],
      };
    }
    sourceRows.forEach((row) => {
      const id = testAnalyticsText_(row[idIndex], 120);
      const rowDate = testAnalyticsDateKey_(row[dateIndex], timeZone);
      if (!id || rowDate > today) return;
      pushIfMatched(row, rowDate, id, {
        date: rowDate,
        id: id,
        name: testAnalyticsText_(row[nameIndex], 160),
        checkInAt: testAnalyticsDisplayDate_(row[timeIndex], timeZone),
        actionBy: testAnalyticsAdminName_(row[byIndex]),
        action: testAnalyticsText_(row[actionIndex], 80),
        details: testAnalyticsText_(row[detailsIndex], 300),
      });
    });
  } else if (kind === "rosterAudit") {
    const idIndex = testAnalyticsHeaderIndex_(headers, "ID");
    const dateIndex = testAnalyticsHeaderIndex_(headers, "Updated At");
    const fields = ["Previous Name", "New Name", "Previous Status", "New Status", "Updated By"];
    const indexes = fields.map((header) => testAnalyticsHeaderIndex_(headers, header));
    if (idIndex < 0 || dateIndex < 0 || indexes.some((index) => index < 0)) {
      return {
        success: true, kind: kind, available: false, page: page,
        pageSize: pageSize, total: 0, totalPages: 0, rows: [],
      };
    }
    sourceRows.forEach((row) => {
      const id = testAnalyticsText_(row[idIndex], 120);
      const rowDate = testAnalyticsDateKey_(row[dateIndex], timeZone);
      if (!id || rowDate > today) return;
      const projected = { date: rowDate, id: id };
      fields.forEach((field, index) => {
        projected[field === "Updated By" ? "updatedBy" :
          field.replace(/\s+([a-z])/g, (match, letter) => letter.toUpperCase())
            .replace(/^./, (letter) => letter.toLowerCase())] =
          field === "Updated By"
            ? testAnalyticsAdminName_(row[indexes[index]])
            : testAnalyticsText_(row[indexes[index]], 160);
      });
      pushIfMatched(row, rowDate, id, projected);
    });
  } else if (kind === "newRegistrations") {
    sourceRows.forEach((row) => {
      const stamp = row[0];
      const rowDate = testAnalyticsDateKey_(stamp, timeZone);
      const name = testAnalyticsText_(row[1], 160);
      if (!name || rowDate > today) return;
      const adminName = testAnalyticsAdminName_(row[3]);
      pushIfMatched(row, rowDate, name, {
        date: rowDate,
        name: name,
        recordedBy: adminName,
        timestamp: testAnalyticsDisplayDate_(stamp, timeZone),
      });
    });
  }

  const total = rows.length;
  const start = (page - 1) * pageSize;
  return {
    success: true,
    kind: kind,
    available: true,
    page: page,
    pageSize: pageSize,
    total: total,
    totalPages: total ? Math.ceil(total / pageSize) : 0,
    rows: rows.slice(start, start + pageSize),
  };
}

