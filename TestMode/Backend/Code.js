// =========================================================================
// ⚙️ System Settings & Sheet Names
// =========================================================================
const SETTINGS_SHEET_NAME = "Settings";
const DELAYS_SHEET_NAME = "Delays";
const DELAY_DETAILS_SHEET_NAME = "Delay Details";
const INITIAL_SETTINGS_PASSWORD_PROPERTY = "INITIAL_SETTINGS_PASSWORD";

const DEFAULT_SETTINGS = {
  startTime: "10:00",
  endTime: "12:00",
  acceptedDelay: 15,
  allowedDays: [0, 1, 2, 3, 4, 5, 6],
};

let cachedSettings_ = null;
let cachedAdminsMap_ = null;
let cachedScriptProperties_ = null;
let cachedTestSpreadsheet_ = null;

function getTestScriptProperties_() {
  const properties = PropertiesService.getScriptProperties();
  return {
    getProperty: (key) => properties.getProperty("TEST_" + key),
    setProperty: (key, value) =>
      properties.setProperty("TEST_" + key, value),
    deleteProperty: (key) => properties.deleteProperty("TEST_" + key),
    getProperties: () => {
      const allProperties = properties.getProperties();
      const testProperties = {};
      Object.keys(allProperties).forEach((key) => {
        if (key.startsWith("TEST_")) {
          testProperties[key.slice("TEST_".length)] = allProperties[key];
        }
      });
      return testProperties;
    },
  };
}

function getRequiredScriptProperty_(propertyKey) {
  if (cachedScriptProperties_ === null) {
    cachedScriptProperties_ =
      PropertiesService.getScriptProperties().getProperties();
  }
  const testPropertyKey = "TEST_" + propertyKey;
  const value = cachedScriptProperties_[testPropertyKey];
  if (!value || !String(value).trim()) {
    throw new Error("Missing required Script Property: " + testPropertyKey);
  }
  return String(value).trim();
}

function getTestSpreadsheet_() {
  if (cachedTestSpreadsheet_) return cachedTestSpreadsheet_;
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty("TEST_MODE_ENABLED") !== "true") {
    throw new Error("Test Mode is not enabled for this deployment.");
  }
  const spreadsheetId = String(
    properties.getProperty("TEST_SPREADSHEET_ID") || "",
  ).trim();
  const productionSpreadsheetId = String(
    properties.getProperty("PRODUCTION_SPREADSHEET_ID") || "",
  ).trim();
  if (
    !spreadsheetId ||
    !productionSpreadsheetId ||
    spreadsheetId === productionSpreadsheetId
  ) {
    throw new Error(
      "Test and production spreadsheet IDs must be separately configured.",
    );
  }
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  cachedTestSpreadsheet_ = spreadsheet;
  return spreadsheet;
}

function testModeConfigurationError_() {
  try {
    getTestSpreadsheet_();
    return null;
  } catch (error) {
    console.error("Test Mode deployment is not safely configured.", error);
    return {
      success: false,
      code: "TEST_MODE_NOT_CONFIGURED",
      message:
        "Test Mode is unavailable until a separate, test-only backend and spreadsheet are configured.",
    };
  }
}

function testModeAccessDenied_() {
  return {
    success: false,
    authorized: false,
    code: "TEST_MODE_ACCESS_DENIED",
    message:
      "Access denied. Add your email address to the test spreadsheet's Admins sheet.",
  };
}

// =========================================================================
// 🔐 Encryption Module (100 Characters)
// =========================================================================
function encryptId(id) {
  if (id === null || id === undefined || id === "") return "";
  const secretKey = getRequiredScriptProperty_("QR_SECRET_KEY");
  let str = String(id).trim();
  let scrambled = "";
  for (let i = 0; i < str.length; i++) {
    let charCode =
      str.charCodeAt(i) ^ secretKey.charCodeAt(i % secretKey.length);
    scrambled += String.fromCharCode(charCode);
  }
  let base64 = Utilities.base64Encode(scrambled);
  let cleanToken = base64
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
  let hash = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    str + secretKey,
  );
  let hashHex = hash
    .map((b) => (b < 0 ? b + 256 : b).toString(16).padStart(2, "0"))
    .join("");
  let combined = cleanToken + "-" + hashHex;
  while (combined.length < 100) {
    combined += hashHex;
  }
  return combined.substring(0, 100);
}

function decryptId(token) {
  if (token === null || token === undefined) return "";
  const secretKey = getRequiredScriptProperty_("QR_SECRET_KEY");
  let cleanToken = String(token).trim();
  if (cleanToken.includes("id=")) {
    let match = cleanToken.match(/id=([^&#]+)/);
    if (match && match[1]) cleanToken = decodeURIComponent(match[1]).trim();
  }
  if (/^\d+$/.test(cleanToken)) return cleanToken;
  if (cleanToken.includes("-")) cleanToken = cleanToken.split("-")[0];
  let base64 = cleanToken.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  try {
    let decodedBytes = Utilities.base64Decode(base64);
    let scrambled = "";
    for (let i = 0; i < decodedBytes.length; i++) {
      let byteVal = decodedBytes[i];
      if (byteVal < 0) byteVal += 256;
      scrambled += String.fromCharCode(byteVal);
    }
    let originalId = "";
    for (let i = 0; i < scrambled.length; i++) {
      let charCode =
        scrambled.charCodeAt(i) ^ secretKey.charCodeAt(i % secretKey.length);
      originalId += String.fromCharCode(charCode);
    }
    if (/^[0-9A-Za-z_-]+$/.test(originalId) && originalId.length > 0)
      return originalId;
    return cleanToken;
  } catch (e) {
    return cleanToken;
  }
}

// =========================================================================
// 🌐 API Router
// =========================================================================
function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  if (params["hub.mode"] || params["hub.challenge"]) {
    // Meta verification belongs at the external gateway. Apps Script does not
    // receive request headers, so it cannot perform Meta's webhook signature
    // check and must not act as the public verification endpoint.
    return ContentService.createTextOutput("Forbidden");
  }
  const action = params.action;
  const identity = verifyGoogleIdToken_(params.idToken);
  if (!identity.success) return responseJSON_(identity);
  const configurationError = testModeConfigurationError_();
  if (configurationError) return responseJSON_(configurationError);
  if (!isEmailAllowed(identity.email))
    return responseJSON_(testModeAccessDenied_());
  const sessionError = requireTestModeSession_(
    params.testModeSessionToken,
    identity.email,
    action,
  );
  if (sessionError) return responseJSON_(sessionError);

  let result = {
    success: false,
    code: "UNKNOWN_ACTION",
    message: "إجراء غير معروف",
  };
  try {
    if (action === "get_settings")
      result = { success: true, settings: getPublicSettings_() };
    else if (action === "get_roster") {
      const roster = getRosterSnapshot_();
      result = roster
        ? { success: true, roster: roster.map((person) => ({
            ...person,
            qrId: encryptId(person.id),
          })) }
        : {
            success: false,
            code: "ROSTER_MISSING",
            message: "شيت Roster غير موجود.",
          };
    }
    else if (action === "search")
      result = verifyOrSuggestName(params.name || "");
    else if (action === "get_admins")
      result = { success: true, admins: getAdminsData() };
  } catch (err) {
    console.error("GET API action failed: " + String(action || "unknown"), err);
    result = {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر إتمام الطلب. حاول مرة أخرى.",
    };
  }
  return responseJSON_(result);
}

function doPost(e) {
  let action = "unknown";
  let result = {
    success: false,
    code: "INVALID_REQUEST",
    message: "طلب غير صالح",
  };
  try {
    let data = {};
    if (e && e.postData && e.postData.contents)
      data = JSON.parse(e.postData.contents);
    else if (e && e.parameter) data = e.parameter;

    if (
      data.object === "whatsapp_business_account" ||
      data.payload && data.payload.object === "whatsapp_business_account"
    ) {
      return processWhatsAppWebhook_(e, data);
    }

    const identity = verifyGoogleIdToken_(data.idToken);
    if (!identity.success) return responseJSON_(identity);

    action = data.action;
    const configurationError = testModeConfigurationError_();
    if (configurationError) return responseJSON_(configurationError);
    if (!isEmailAllowed(identity.email))
      return responseJSON_(testModeAccessDenied_());
    if (!["check_test_access", "verify_test_mode_password"].includes(action)) {
      const sessionError = requireTestModeSession_(
        data.testModeSessionToken,
        identity.email,
        action,
      );
      if (sessionError) return responseJSON_(sessionError);
    }

    if (action === "check_test_access") {
      result = {
        success: true,
        authorized: true,
        email: identity.email,
      };
    } else if (action === "logout_test_mode") {
      result = revokeTestModeSession_(
        data.testModeSessionToken,
        identity.email,
      );
    } else if (action === "check_auth") {
      const authorized = isEmailAllowed(identity.email);
      result = {
        success: true,
        authorized: authorized,
        email: identity.email,
        adminName: authorized ? getAdminNameByEmail(identity.email) : "",
        isOwner: authorized && isSpreadsheetOwner_(identity.email),
      };
    } else if (action === "verify_test_mode_password") {
      result = withScriptLock_(() =>
        verifyTestModePassword_(data.password, identity.email),
      );
    } else if (action === "get_whatsapp_automation_status") {
      result = getWhatsAppAutomationStatus_();
    } else if (action === "send_whatsapp_birthday_campaign") {
      result = requireWhatsAppCampaignOwner_(identity.email) ||
        sendWhatsAppBirthdayMessages_();
    } else if (action === "validate_whatsapp_automation_intent") {
      result = validateWhatsAppAutomationIntent_(data);
    } else if (action === "run_whatsapp_campaign") {
      result = runWhatsAppCampaign_(data);
    } else if (action === "sync_offline_events") {
      result = syncOfflineEvents_(data.events, identity.email);
    } else if (action === "register_push_token") {
      result = withScriptLock_(() =>
        registerPushToken_(data.token, identity.email),
      );
    } else if (action === "send_global_notification") {
      result = isSpreadsheetOwner_(identity.email)
        ? sendGlobalNotification_(data.message, identity.email)
        : {
            success: false,
            code: "OWNER_REQUIRED",
            message: "إرسال الرسائل العامة متاح لمالك التطبيق فقط.",
          };
    } else if (action === "get_attendance_day") {
      result = getAttendanceDayReport_(data.date, data.name || "");
    } else if (action === "get_attendance_dates") {
      result = getAttendanceDates_();
    } else if (action === "get_individual_attendance") {
      result = getIndividualAttendance_(
        data.id,
        data.fromDate,
        data.toDate,
      );
    } else if (action === "export_individual_attendance_report") {
      result = exportIndividualAttendanceReportFile_(
        data.id,
        data.fromDate,
        data.toDate,
        data.format,
      );
    } else if (action === "get_attendance_trends") {
      result = getAttendanceTrends_(data.meetings);
    } else if (action === "get_test_analytics_summary") {
      result = getTestAnalyticsSummary_(
        data.fromDate,
        data.toDate,
        identity.email,
      );
    } else if (action === "get_test_analytics_drilldown") {
      result = getTestAnalyticsDrilldown_(data, identity.email);
    } else if (action === "get_attendance_window") {
      result = getAttendanceWindow_();
    } else if (action === "get_attendance_context") {
      result = getAttendanceContext_();
    } else if (action === "get_current_attendees") {
      result = getCurrentAttendees_();
    } else if (action === "checkout_attendance") {
      result = withScriptLock_(() =>
        checkoutAttendance_(data.id, identity.email),
      );
    } else if (action === "emergency_checkout_attendance") {
      result = withScriptLock_(() =>
        checkoutAttendance_(data.id, identity.email, data.reason, true),
      );
    } else if (action === "create_daily_attendance_report") {
      result = getAttendanceDayReport_(data.date, "", true, data.type || "both");
    } else if (action === "export_daily_attendance_report") {
      result = exportDailyAttendanceReportFile_(
        data.date,
        data.type || "both",
        data.format,
      );
    } else if (action === "get_followups") {
      result = getFollowupCandidates_();
    } else if (action === "complete_followup") {
      result = withScriptLock_(() =>
        completeFollowup_(data.id),
      );
    } else if (action === "cancel_checkin") {
      result = withScriptLock_(() => cancelCheckin_(data.id, identity.email));
    } else if (action === "scan") {
      result = withScriptLock_(() => processScan(data.id, identity.email));
    } else if (action === "get_roster") {
      const roster = getRosterSnapshot_();
      result = roster
        ? { success: true, roster: roster.map((person) => ({
            ...person,
            qrId: encryptId(person.id),
          })) }
        : {
            success: false,
            code: "ROSTER_MISSING",
            message: "شيت Roster غير موجود.",
          };
    } else if (action === "get_roster_management") {
      result = getRosterManagement_();
    } else if (action === "get_whatsapp_messages") {
      result = getWhatsAppMessages_();
    } else if (action === "get_whatsapp_media") {
      result = getWhatsAppMedia_(data.messageId);
    } else if (action === "mark_whatsapp_read") {
      result = markWhatsAppRead_(data.phone);
    } else if (action === "mark_whatsapp_messages_read") {
      result = markWhatsAppMessagesRead_(data.messageIds);
    } else if (action === "send_whatsapp_text") {
      result = sendWhatsAppText_(data.phone, data.message);
    } else if (action === "send_whatsapp_image") {
      result = sendWhatsAppImage_(data.phone, data.mimeType, data.base64);
    } else if (action === "send_whatsapp_template") {
      result = sendWhatsAppTemplate_(
        data.phone,
        data.templateName,
        data.language,
        data.parameters,
      );
    } else if (action === "send_whatsapp_qr") {
      result = sendWhatsAppQrToServant_(data.id, data.phone, identity.email);
    } else if (action === "send_whatsapp_qr_all") {
      result = requireWhatsAppCampaignOwner_(identity.email) ||
        sendWhatsAppQrToAll_(data.offset, data.idempotencyKey);
    } else if (action === "update_roster_person") {
      result = updateRosterPerson_(data.id, data.name, data.active, identity.email, {
        birthdate: data.birthdate,
        phone: data.phone,
      });
    } else if (action === "search")
      result = verifyOrSuggestName(data.name || "");
    else if (action === "get_settings")
      result = { success: true, settings: getPublicSettings_() };
    else if (action === "verify_settings_password") {
      const isValid = verifySettingsPassword(data.password);
      result = { success: true, valid: isValid };
    } else if (action === "save_settings")
      result = withScriptLock_(() =>
        saveSettings(
          data.password,
          data.startTime,
          data.endTime,
          data.acceptedDelay,
          data.newPassword,
          data.allowedDays,
        ),
      );
    else if (action === "add_student")
      result = saveStudentAndGenerateCard_(data.name, identity.email, {
        attendIfOpen: data.attendIfOpen !== false,
        birthdate: data.birthdate,
        phone: data.phone,
      });
    else if (action === "generate_student_card")
      result = generateStudentCard_(data.id);
    else if (action === "get_admins")
      result = { success: true, admins: getAdminsData() };
    else if (action === "add_admin")
      result = withScriptLock_(() =>
        addAdmin(data.email, data.name, data.password),
      );
    else if (action === "delete_admin")
      result = withScriptLock_(() => deleteAdmin(data.email, data.password));
    else if (action === "update_admin_profile")
      result = withScriptLock_(() =>
        updateAdminProfile(identity.email, data.name, data.password),
      );
    else if (action === "search_card_share")
      result = searchCardForShare(data.name);
    else if (action === "share_move_card")
      result = withScriptLock_(() => shareAndMoveCard(data.fileId));
  } catch (err) {
    console.error("POST API action failed: " + String(action || "unknown"), err);
    result = {
      success: false,
      code: action === "send_global_notification"
        ? "PUSH_SEND_FAILED"
        : "SERVER_ERROR",
      message: safeBackendErrorMessage_(err, action),
    };
  }

  return responseJSON_(result);
}

// =========================================================================
// Read-only bounded Test Mode analytics
// =========================================================================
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

function requireTestModeSession_(sessionToken, email, action) {
  const token = typeof sessionToken === "string" ? sessionToken.trim() : "";
  if (
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)
  ) {
    return testModeSessionRequired_();
  }
  const sessionRecord = CacheService.getScriptCache().get(
    "TEST_MODE_SESSION_" + token.toLowerCase(),
  );
  const [scope, sessionEmail] = String(sessionRecord || "").split("|");
  if (
    !sessionEmail ||
    (scope !== "APP" && scope !== "SYNC") ||
    (scope === "SYNC" && action !== "sync_offline_events") ||
    String(sessionEmail).toLowerCase().trim() !==
      String(email || "").toLowerCase().trim()
  ) {
    return testModeSessionRequired_();
  }
  return null;
}

function createTestModeSession_(email, scope) {
  const sessionToken = Utilities.getUuid().toLowerCase();
  CacheService.getScriptCache().put(
    "TEST_MODE_SESSION_" + sessionToken,
    scope + "|" + String(email || "").toLowerCase().trim(),
    21600,
  );
  return sessionToken;
}

function testModePasswordAttemptKey_(email) {
  const normalizedEmail = String(email || "").toLowerCase().trim();
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    normalizedEmail,
  );
  return "TEST_MODE_PASSWORD_ATTEMPTS_" +
    Utilities.base64EncodeWebSafe(digest);
}

function revokeTestModeSession_(sessionToken, email) {
  const token = typeof sessionToken === "string" ? sessionToken.trim() : "";
  const cache = CacheService.getScriptCache();
  const key = "TEST_MODE_SESSION_" + token.toLowerCase();
  const sessionRecord = String(cache.get(key) || "");
  const [scope, sessionEmail] = sessionRecord.split("|");
  if (
    scope !== "APP" ||
    !sessionEmail ||
    String(sessionEmail).toLowerCase().trim() !==
      String(email || "").toLowerCase().trim()
  ) {
    return testModeSessionRequired_();
  }
  cache.remove(key);
  return { success: true };
}

function testModeSessionRequired_() {
  return {
    success: false,
    code: "TEST_MODE_SESSION_REQUIRED",
    message: "Test Mode unlock is required or has expired.",
  };
}

function verifyTestModePassword_(password, email) {
  const configuredPassword = String(
    PropertiesService.getScriptProperties().getProperty(
      "TEST_MODE_PASSWORD",
    ) || "",
  );
  const suppliedPassword = typeof password === "string" ? password : "";
  if (
    !configuredPassword ||
    configuredPassword.length < 12 ||
    suppliedPassword.length < 1 ||
    suppliedPassword.length > 256
  ) {
    return {
      success: false,
      valid: false,
      code: "TEST_MODE_PASSWORD_NOT_CONFIGURED",
      message: "Test Mode access password is not configured.",
    };
  }
  const cache = CacheService.getScriptCache();
  const attemptKey = testModePasswordAttemptKey_(email);
  const cachedAttempts = Number(cache.get(attemptKey) || 0);
  const attempts = Number.isFinite(cachedAttempts) && cachedAttempts > 0
    ? cachedAttempts
    : 0;
  if (attempts >= 8) {
    return {
      success: false,
      valid: false,
      code: "TEST_MODE_PASSWORD_RATE_LIMITED",
      message: "Too many password attempts. Try again later.",
    };
  }
  let difference = configuredPassword.length ^ suppliedPassword.length;
  const length = Math.max(configuredPassword.length, suppliedPassword.length);
  for (let index = 0; index < length; index++) {
    difference |=
      (configuredPassword.charCodeAt(index) || 0) ^
      (suppliedPassword.charCodeAt(index) || 0);
  }
  if (difference !== 0) {
    cache.put(attemptKey, String(attempts + 1), 900);
    return { success: true, valid: false };
  }
  cache.remove(attemptKey);
  return {
    success: true,
    valid: true,
    sessionToken: createTestModeSession_(email, "APP"),
    syncSessionToken: createTestModeSession_(email, "SYNC"),
  };
}

function getWhatsAppAutomationStatus_() {
  const config = getWhatsAppConfig_();
  const missingProperties = [];
  const validProperties = (keys) => {
    const missing = keys.filter((key) => !String(config[key] || "").trim());
    missing.forEach((key) => missingProperties.push(whatsAppPropertyName_(key)));
    return missing.length === 0;
  };
  const apiPropertiesPresent = validProperties([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
  ]);
  if (config.phoneNumberId && !/^[0-9]{5,32}$/.test(config.phoneNumberId))
    missingProperties.push("TEST_WHATSAPP_PHONE_NUMBER_ID (invalid)");
  const apiVersionValid = /^v\d+\.\d+$/.test(config.graphVersion);
  if (!apiVersionValid)
    missingProperties.push("TEST_WHATSAPP_GRAPH_API_VERSION (invalid)");
  const gatewayReady = validProperties(["gatewayToken"]);
  const templatesResult = getApprovedWhatsAppTemplates_();
  if (!config.approvedTemplateNames)
    missingProperties.push("TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES");
  else if (!templatesResult.valid)
    missingProperties.push("TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES (invalid)");
  const allowedRecipients = getWhatsAppAllowedRecipients_(config);
  if (config.allowedRecipients && !allowedRecipients.size)
    missingProperties.push("TEST_WHATSAPP_ALLOWED_RECIPIENTS (no valid recipients)");
  const apiReady = apiPropertiesPresent && apiVersionValid &&
    /^[0-9]{5,32}$/.test(config.phoneNumberId || "") &&
    allowedRecipients.size > 0;
  const configured = apiReady && templatesResult.valid;
  const schedulingEnabled = configured &&
    config.automationEnabled === "true" &&
    config.schedulingEnabled === "true";
  const birthdayCampaignReady = Boolean(
    schedulingEnabled &&
    config.birthdayTemplate &&
    config.birthdayImageId &&
    templatesResult.templates.birthday === config.birthdayTemplate,
  );
  return {
    success: true,
    configured,
    enabled: config.automationEnabled === "true",
    sendingEnabled: configured && config.automationEnabled === "true",
    schedulingEnabled,
    providerImplemented: apiReady,
    missingProperties: Array.from(new Set(missingProperties)).sort(),
    features: {
      textMessaging: apiReady,
      templates: apiReady && templatesResult.valid,
      inbox: Boolean(config.phoneNumberId && config.allowedRecipients),
      inboundWebhook: Boolean(
        config.phoneNumberId && config.allowedRecipients && gatewayReady,
      ),
      deliveryStatus: Boolean(
        config.phoneNumberId && config.allowedRecipients && gatewayReady,
      ),
      qrMedia: apiReady,
      campaigns: configured && config.automationEnabled === "true",
      scheduling: schedulingEnabled,
      birthdayCampaign: birthdayCampaignReady,
    },
    approvedTemplates: templatesResult.valid ? templatesResult.templates : {},
    templateLanguage: validWhatsAppLanguage_(config.templateLanguage) || "en",
    approvedCampaignTypes: templatesResult.valid
      ? Object.keys(templatesResult.templates).sort()
      : [],
  };
}

function validateWhatsAppAutomationIntent_(data) {
  const payload = data || {};
  const campaignTypes = ["qr_unsent", "checkout_all", "birthday"];
  const validation = validateWhatsAppCampaignRequest_(payload, campaignTypes);
  if (!validation.success) return validation;
  if (
    validation.type === "qr_unsent" &&
    !getWhatsAppCampaignFirstName_(validation.personId)
  ) {
    return {
      success: false,
      code: "WHATSAPP_NAME_REQUIRED",
      message: "The Test Mode contact needs a first name for this template.",
    };
  }
  if (payload.optedIn !== true || !isWhatsAppConsentGranted_(validation.personId)) {
    return {
      success: false,
      code: "WHATSAPP_OPT_IN_REQUIRED",
      message: "Recipient consent is not recorded for this test contact.",
    };
  }
  const config = getWhatsAppConfig_();
  if (!getWhatsAppAllowedRecipients_(config).has(validation.recipient)) {
    return {
      success: false,
      code: "WHATSAPP_RECIPIENT_NOT_ALLOWED",
      message: "The recipient is not in TEST_WHATSAPP_ALLOWED_RECIPIENTS.",
    };
  }
  if (!isWhatsAppAutomationConfigured_(config)) {
    return {
      success: false,
      code: "WHATSAPP_NOT_CONFIGURED",
      message: "WhatsApp campaign sending is not configured in Test Mode.",
    };
  }
  return {
    success: true,
    valid: true,
    type: validation.type,
    personId: validation.personId,
    recipient: validation.recipient,
    templateName: validation.templateName,
    idempotencyKey: validation.idempotencyKey,
  };
}

function requireWhatsAppCampaignOwner_(email) {
  return isSpreadsheetOwner_(email)
    ? null
    : {
        success: false,
        code: "OWNER_REQUIRED",
        message: "Only the Test Mode spreadsheet owner may run bulk WhatsApp campaigns.",
      };
}

function validateWhatsAppCampaignRequest_(payload, campaignTypes) {
  const type = typeof payload.type === "string" ? payload.type.trim() : "";
  const templateName = typeof payload.templateName === "string"
    ? payload.templateName.trim()
    : "";
  const idempotencyKey = typeof payload.idempotencyKey === "string"
    ? payload.idempotencyKey.trim()
    : "";
  const personId = typeof payload.personId === "string"
    ? payload.personId.trim()
    : "";
  if (!campaignTypes.includes(type)) {
    return { success: false, code: "WHATSAPP_INVALID_CAMPAIGN", message: "Unsupported WhatsApp campaign." };
  }
  if (!/^[0-9A-Za-z_-]{1,128}$/.test(personId)) {
    return { success: false, code: "WHATSAPP_INVALID_PERSON", message: "A valid Test Mode contact is required." };
  }
  if (!/^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(idempotencyKey)) {
    return { success: false, code: "WHATSAPP_INVALID_IDEMPOTENCY_KEY", message: "A valid idempotency key is required." };
  }
  const approved = getApprovedWhatsAppTemplates_();
  if (!approved.valid || approved.templates[type] !== templateName) {
    return { success: false, code: "WHATSAPP_TEMPLATE_NOT_APPROVED", message: "Only an approved WhatsApp template may be selected." };
  }
  const recipient = getWhatsAppCampaignRecipient_(personId);
  if (!recipient) {
    return { success: false, code: "WHATSAPP_RECIPIENT_NOT_FOUND", message: "The active Test Mode contact has no valid phone number." };
  }
  return { success: true, type, templateName, idempotencyKey, personId, recipient };
}

function runWhatsAppCampaign_(payload) {
  const intent = validateWhatsAppAutomationIntent_(payload);
  if (!intent.success) return intent;
  const template = {
    name: intent.templateName,
    language: { code: validWhatsAppLanguage_(payload.language) || "en" },
  };
  if (intent.type === "qr_unsent") {
    const firstName = getWhatsAppCampaignFirstName_(intent.personId);
    if (!firstName) {
      return {
        success: false,
        code: "WHATSAPP_NAME_REQUIRED",
        message: "The Test Mode contact needs a first name for this template.",
      };
    }
    template.components = [{
      type: "body",
      parameters: [{ type: "text", text: firstName }],
    }];
  }
  const config = getWhatsAppConfig_();
  if (config.automationEnabled !== "true") {
    return {
      success: false,
      code: "WHATSAPP_AUTOMATION_DISABLED",
      message: "WhatsApp campaign sending is disabled in Test Mode.",
    };
  }
  const reservation = reserveWhatsAppIdempotency_(
    "WHATSAPP_CAMPAIGN_" + intent.idempotencyKey + "_" + intent.personId,
  );
  if (!reservation.reserved) {
    return {
      success: true,
      sent: 0,
      skipped: 1,
      failures: [],
      message: "This recipient was already processed for that campaign key.",
    };
  }
  try {
    const result = sendWhatsAppApiMessage_(intent.recipient, {
      type: "template",
      template,
    });
    markWhatsAppIdempotencySent_(reservation.key);
    return { success: true, sent: 1, skipped: 0, failures: [], messageId: result.messageId };
  } catch (error) {
    releaseWhatsAppIdempotency_(reservation.key);
    return {
      success: true,
      sent: 0,
      skipped: 0,
      failures: [{
        personId: intent.personId,
        phone: intent.recipient,
        code: "WHATSAPP_SEND_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp campaign"),
      }],
    };
  }
}

function getWhatsAppCampaignRecipient_(personId) {
  const roster = getRosterSnapshot_() || [];
  const person = roster.find((entry) => String(entry.id || "").trim() === personId);
  if (!person || String(person.status || "").toLowerCase() === "inactive") return "";
  const config = getWhatsAppConfig_();
  return normalizeWhatsAppPhone_(person.phone, config.defaultCountryCode);
}

function getWhatsAppCampaignFirstName_(personId) {
  const roster = getRosterSnapshot_() || [];
  const person = roster.find((entry) =>
    String(entry.id || "").trim() === personId &&
    String(entry.status || "").toLowerCase() !== "inactive"
  );
  return person ? getWhatsAppFirstName_(person.name) : "";
}

function getWhatsAppFirstName_(name) {
  const trimmedName = String(name || "").trim();
  return trimmedName ? trimmedName.split(/\s+/)[0] : "";
}

function isWhatsAppAutomationConfigured_(config) {
  const templates = getApprovedWhatsAppTemplates_();
  return Boolean(
    config.accessToken &&
    config.phoneNumberId &&
    config.allowedRecipients &&
    /^v\d+\.\d+$/.test(config.graphVersion) &&
    getWhatsAppAllowedRecipients_(config).size &&
    templates.valid,
  );
}

function getApprovedWhatsAppTemplates_() {
  const raw = getWhatsAppConfig_().approvedTemplateNames;
  if (!raw) return { valid: false, templates: {} };
  try {
    const templates = JSON.parse(raw);
    if (
      !templates ||
      typeof templates !== "object" ||
      Array.isArray(templates) ||
      !Object.keys(templates).length ||
      Object.keys(templates).some((type) =>
        !["qr_unsent", "checkout_all", "birthday"].includes(type) ||
        typeof templates[type] !== "string" ||
        !/^[a-z0-9_]{1,128}$/i.test(templates[type])
      )
    ) return { valid: false, templates: {} };
    return { valid: true, templates };
  } catch (error) {
    return { valid: false, templates: {} };
  }
}

function validWhatsAppLanguage_(language) {
  return typeof language === "string" &&
      /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)
    ? language
    : "";
}

function whatsAppPropertyName_(key) {
  return "TEST_WHATSAPP_" + key
    .replace(/[A-Z]/g, (character) => "_" + character)
    .toUpperCase();
}

function reserveWhatsAppIdempotency_(key) {
  return withScriptLock_(() => {
    const properties = getTestScriptProperties_();
    const current = String(properties.getProperty(key) || "");
    if (current === "SENT") return { reserved: false, key };
    if (current.startsWith("SENDING:")) {
      const reservedAt = Date.parse(current.slice("SENDING:".length));
      if (Number.isFinite(reservedAt) && Date.now() - reservedAt < 15 * 60 * 1000)
        return { reserved: false, key };
    }
    properties.setProperty(key, "SENDING:" + new Date().toISOString());
    return { reserved: true, key };
  });
}

function markWhatsAppIdempotencySent_(key) {
  getTestScriptProperties_().setProperty(key, "SENT");
}

function releaseWhatsAppIdempotency_(key) {
  const properties = getTestScriptProperties_();
  if (String(properties.getProperty(key) || "").startsWith("SENDING:"))
    properties.deleteProperty(key);
}

function isWhatsAppConsentGranted_(personId) {
  if (!isActiveWhatsAppRecipient_(personId)) return false;
  const sheet = getTestSpreadsheet_().getSheetByName("WhatsApp Consent");
  if (!sheet || sheet.getLastRow() < 2) return false;
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((value) => String(value || "").trim());
  const idColumn = headers.indexOf("Person ID");
  const consentColumn = headers.indexOf("Opted In");
  if (idColumn < 0 || consentColumn < 0) return false;
  return values.slice(1).some((row) =>
    String(row[idColumn] || "").trim() === personId &&
    (row[consentColumn] === true ||
      String(row[consentColumn] || "").trim().toLowerCase() === "true")
  );
}

function isActiveWhatsAppRecipient_(personId) {
  const sheet = getTestSpreadsheet_().getSheetByName("Roster");
  if (!sheet || sheet.getLastRow() < 2) return false;
  const lastColumn = sheet.getLastColumn();
  if (!lastColumn) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(
    (value) => String(value || "").trim().toLowerCase(),
  );
  const idColumn = headers.indexOf("id");
  const phoneColumn = headers.indexOf("phone");
  const statusColumn = headers.indexOf("status");
  if (idColumn < 0 || phoneColumn < 0 || statusColumn < 0) return false;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastColumn)
    .getValues();
  return rows.some((row) => {
    const phone = String(row[phoneColumn] || "").trim();
    const digitCount = phone.replace(/\D/g, "").length;
    return String(row[idColumn] || "").trim() === personId &&
      String(row[statusColumn] || "").trim().toLowerCase() !== "inactive" &&
      /^\+?[0-9][0-9\s().-]{5,31}$/.test(phone) &&
      digitCount >= 7;
  });
}

function responseJSON_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function safeBackendErrorMessage_(error, action) {
  const detail = String(error && error.message ? error.message : error || "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/access_token[=:]\s*[^&\s]+/gi, "access_token=[redacted]")
    .slice(0, 240);
  return detail
    ? `تعذر تنفيذ ${String(action || "الطلب")}: ${detail}`
    : "تعذر إتمام الطلب. راجع سجل التنفيذ في Apps Script.";
}

const WHATSAPP_BATCH_SIZE_ = 25;
const WHATSAPP_MAX_IMAGE_BYTES_ = 5 * 1024 * 1024;
const WHATSAPP_MAX_AUDIO_BYTES_ = 16 * 1024 * 1024;
const WHATSAPP_AUDIO_MIME_TYPES_ = [
  "audio/aac",
  "audio/amr",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
];

function getWhatsAppConfig_() {
  const properties = getTestScriptProperties_();
  const values = {
    accessToken: properties.getProperty("WHATSAPP_ACCESS_TOKEN"),
    phoneNumberId: properties.getProperty("WHATSAPP_PHONE_NUMBER_ID"),
    gatewayToken: properties.getProperty("WHATSAPP_GATEWAY_TOKEN"),
    allowedRecipients: properties.getProperty("WHATSAPP_ALLOWED_RECIPIENTS"),
    birthdayTemplate: properties.getProperty("WHATSAPP_BIRTHDAY_TEMPLATE_NAME"),
    approvedTemplateNames: properties.getProperty("WHATSAPP_APPROVED_TEMPLATE_NAMES"),
    templateLanguage: properties.getProperty("WHATSAPP_TEMPLATE_LANGUAGE") || "en",
    birthdayLanguage: properties.getProperty("WHATSAPP_BIRTHDAY_LANGUAGE") || "en",
    birthdayImageId: properties.getProperty("WHATSAPP_BIRTHDAY_IMAGE_ID"),
    graphVersion: properties.getProperty("WHATSAPP_GRAPH_API_VERSION") || "v23.0",
    defaultCountryCode: properties.getProperty("WHATSAPP_DEFAULT_COUNTRY_CODE") || "20",
    automationEnabled: properties.getProperty("WHATSAPP_AUTOMATION_ENABLED") || "false",
    schedulingEnabled: properties.getProperty("WHATSAPP_SCHEDULING_ENABLED") || "false",
  };
  return values;
}

function requireWhatsAppConfig_(requiredKeys) {
  const config = getWhatsAppConfig_();
  const missing = requiredKeys.filter((key) => !String(config[key] || "").trim());
  if (missing.length) {
    throw new Error(
      "Missing Test Mode WhatsApp Script Properties: " +
        missing.map(whatsAppPropertyName_).join(", "),
    );
  }
  if (!/^v\d+\.\d+$/.test(config.graphVersion)) {
    throw new Error("TEST_WHATSAPP_GRAPH_API_VERSION must look like v23.0.");
  }
  return config;
}

function normalizeWhatsAppPhone_(value, defaultCountryCode) {
  let phone = String(value || "").normalize("NFKC").trim();
  if (!phone || phone.length > 32 || !/^[+0-9().\-\s]+$/.test(phone)) return "";
  const hasPlus = phone.startsWith("+");
  let digits = phone.replace(/\D/g, "");
  const countryCode = String(defaultCountryCode || "20").replace(/\D/g, "");
  if (!hasPlus && countryCode === "20" && /^01\d{9}$/.test(digits)) {
    digits = "20" + digits.slice(1);
  } else if (!hasPlus && countryCode === "20" && /^1\d{9}$/.test(digits)) {
    digits = "20" + digits;
  } else if (!hasPlus && countryCode && digits.startsWith("0")) {
    digits = countryCode + digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 15) return "";
  return digits;
}

function getWhatsAppAllowedRecipients_(config) {
  return new Set(
    String(config.allowedRecipients || "")
      .split(",")
      .map((phone) => normalizeWhatsAppPhone_(phone, config.defaultCountryCode))
      .filter(Boolean),
  );
}

function assertWhatsAppRecipientAllowed_(phone, config) {
  const normalized = normalizeWhatsAppPhone_(phone, config.defaultCountryCode);
  if (!normalized) {
    throw new Error("Enter a valid phone number with country code.");
  }
  if (!getWhatsAppAllowedRecipients_(config).has(normalized)) {
    throw new Error("The recipient is not in TEST_WHATSAPP_ALLOWED_RECIPIENTS.");
  }
  return normalized;
}

function whatsappGraphUrl_(config, endpoint) {
  return `https://graph.facebook.com/${config.graphVersion}/${endpoint}`;
}

function parseWhatsAppApiResponse_(response, operation) {
  const status = response.getResponseCode();
  let body = {};
  try {
    body = JSON.parse(response.getContentText() || "{}");
  } catch (error) {
    throw new Error(`WhatsApp ${operation} returned invalid JSON (HTTP ${status}).`);
  }
  if (status < 200 || status >= 300 || body.error) {
    const providerMessage = String(body.error?.message || "")
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
      .slice(0, 180);
    throw new Error(
      `WhatsApp ${operation} failed (HTTP ${status})${providerMessage ? ": " + providerMessage : "."}`,
    );
  }
  return body;
}

function uploadWhatsAppImage_(blob, name, mimeTypeValue) {
  const mimeType = String(mimeTypeValue || "image/png").toLowerCase();
  if (!["image/png", "image/jpeg"].includes(mimeType)) {
    throw new Error("Only PNG and JPEG images can be uploaded.");
  }
  const config = requireWhatsAppConfig_(["accessToken", "phoneNumberId"]);
  const response = UrlFetchApp.fetch(
    whatsappGraphUrl_(config, config.phoneNumberId + "/media"),
    {
      method: "post",
      headers: { Authorization: "Bearer " + config.accessToken },
      payload: {
        messaging_product: "whatsapp",
        type: mimeType,
        file: blob.setName(name || "image.png"),
      },
      muteHttpExceptions: true,
    },
  );
  const result = parseWhatsAppApiResponse_(response, "image upload");
  if (!result.id) throw new Error("WhatsApp image upload did not return a media ID.");
  return result.id;
}

function sendWhatsAppImage_(phone, mimeTypeValue, base64Value) {
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
  ]);
  const recipient = assertWhatsAppRecipientAllowed_(phone, config);
  const mimeType = String(mimeTypeValue || "").toLowerCase();
  if (!["image/png", "image/jpeg"].includes(mimeType)) {
    throw new Error("Choose a PNG or JPEG image.");
  }
  const base64 = String(base64Value || "");
  const maxBytes = WHATSAPP_MAX_IMAGE_BYTES_;
  const maxBase64Length = Math.ceil(maxBytes / 3) * 4;
  if (
    !base64 ||
    base64.length > maxBase64Length ||
    base64.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw new Error("The selected image is invalid or exceeds 5 MB.");
  }
  let bytes;
  try {
    bytes = Utilities.base64Decode(base64);
  } catch (error) {
    throw new Error("The selected image could not be decoded.");
  }
  if (!bytes.length || bytes.length > maxBytes) {
    throw new Error("The selected image is empty or exceeds 5 MB.");
  }
  const startsWith = (signature) =>
    signature.every((value, index) => (bytes[index] & 255) === value);
  const signatureMatches = mimeType === "image/png"
    ? startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : startsWith([0xff, 0xd8, 0xff]);
  if (!signatureMatches) {
    throw new Error("The image content does not match its file type.");
  }
  assertWhatsAppFreeFormWindow_(recipient);
  const filename = mimeType === "image/png"
    ? "whatsapp-image.png"
    : "whatsapp-image.jpg";
  const mediaId = uploadWhatsAppImage_(
    Utilities.newBlob(bytes, mimeType, filename),
    filename,
    mimeType,
  );
  return sendWhatsAppApiMessage_(recipient, {
    type: "image",
    image: { id: mediaId },
  });
}

function sendWhatsAppApiMessage_(recipient, message) {
  const config = requireWhatsAppConfig_(["accessToken", "phoneNumberId", "allowedRecipients"]);
  const normalizedRecipient = assertWhatsAppRecipientAllowed_(recipient, config);
  if (message && ["text", "image"].includes(message.type))
    assertWhatsAppFreeFormWindow_(normalizedRecipient);
  try {
    const response = UrlFetchApp.fetch(
      whatsappGraphUrl_(config, config.phoneNumberId + "/messages"),
      {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + config.accessToken },
        payload: JSON.stringify({
          messaging_product: "whatsapp",
          to: normalizedRecipient,
          ...message,
        }),
        muteHttpExceptions: true,
      },
    );
    const result = parseWhatsAppApiResponse_(response, "message send");
    const messageId = result.messages?.[0]?.id || "";
    try {
      recordWhatsAppOutboundMessage_(
        normalizedRecipient,
        message,
        messageId,
        "sent",
        "",
      );
    } catch (error) {
      console.error("WhatsApp send succeeded but its inbox record failed.", error);
    }
    return { success: true, recipient: normalizedRecipient, messageId };
  } catch (error) {
    try {
      recordWhatsAppOutboundMessage_(
        normalizedRecipient,
        message,
        "",
        "failed",
        safeBackendErrorMessage_(error, "WhatsApp"),
      );
    } catch (recordError) {
      console.error("Could not persist failed WhatsApp send.", recordError);
    }
    throw error;
  }
}

function isWhatsAppConfiguredForQr_() {
  const config = getWhatsAppConfig_();
  return ["accessToken", "phoneNumberId", "allowedRecipients"].every(
    (key) => String(config[key] || "").trim(),
  );
}

function sendWhatsAppQrForPerson_(person, phone) {
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
  ]);
  const recipient = assertWhatsAppRecipientAllowed_(phone, config);
  if (!isWhatsAppConsentGranted_(String(person.id || ""))) {
    const error = new Error(
      "Recipient consent is not recorded for this test contact.",
    );
    error.code = "WHATSAPP_OPT_IN_REQUIRED";
    throw error;
  }
  assertWhatsAppFreeFormWindow_(recipient);
  const fileId = String(person.fileId || "").trim();
  if (!fileId) throw new Error("This servant does not have a generated QR card yet.");
  const file = DriveApp.getFileById(fileId);
  const mediaId = uploadWhatsAppImage_(file.getBlob(), "servant-qr.png");
  return sendWhatsAppApiMessage_(recipient, {
    type: "image",
    image: {
      id: mediaId,
      caption: "QR attendance card: " + String(person.name || ""),
    },
  });
}

function sendWhatsAppQrToServant_(id, phone, adminEmail) {
  const people = getRosterManagement_();
  if (!people.success) return people;
  const person = people.people.find((entry) => String(entry.id) === String(id));
  if (!person || !person.active) {
    return { success: false, code: "PERSON_NOT_FOUND", message: "الشخص غير موجود أو غير نشط." };
  }
  const targetPhone = String(phone || person.phone || "").trim();
  if (!targetPhone) {
    return { success: false, code: "PHONE_REQUIRED", message: "أدخل رقم هاتف الشخص." };
  }
  let recipient;
  try {
    const config = requireWhatsAppConfig_([
      "accessToken",
      "phoneNumberId",
      "allowedRecipients",
    ]);
    recipient = assertWhatsAppRecipientAllowed_(targetPhone, config);
  } catch (error) {
    return {
      success: false,
      code: "WHATSAPP_SEND_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp QR"),
    };
  }
  if (phone && String(phone).trim() !== String(person.phone || "").trim()) {
    const saved = updateRosterPerson_(person.id, person.name, true, adminEmail, {
      phone: targetPhone,
    });
    if (!saved.success) return saved;
    person.phone = targetPhone;
  }
  try {
    const fileMatch = String(person.driveUrl || "").match(/\/d\/([A-Za-z0-9_-]+)/) ||
      String(person.driveUrl || "").match(/[?&]id=([A-Za-z0-9_-]+)/);
    if (!fileMatch) {
      throw new Error("This servant does not have a generated QR card yet.");
    }
    return sendWhatsAppQrForPerson_(
      { ...person, fileId: fileMatch[1] },
      recipient,
    );
  } catch (error) {
    console.error("Could not send servant QR through WhatsApp.", error);
    return {
      success: false,
      code: ["WHATSAPP_OPT_IN_REQUIRED", "WHATSAPP_TEMPLATE_REQUIRED"].includes(
        error && error.code,
      )
        ? error.code
        : "WHATSAPP_SEND_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp QR"),
    };
  }
}

function sendWhatsAppQrToAll_(offsetValue, idempotencyKeyValue) {
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
  ]);
  const roster = getRosterManagement_();
  if (!roster.success) return roster;
  const offset = Math.max(0, Math.floor(Number(offsetValue) || 0));
  const people = roster.people.filter((person) => person.active);
  const batch = people.slice(offset, offset + WHATSAPP_BATCH_SIZE_);
  const summary = { sent: 0, failed: 0, skipped: 0, failures: [] };
  const defaultKey = "qr-all-" +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd") +
    "-offset-" + offset;
  const batchKey = typeof idempotencyKeyValue === "string" &&
      /^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(idempotencyKeyValue)
    ? idempotencyKeyValue
    : defaultKey;
  batch.forEach((person) => {
    if (!person.phone || !person.driveUrl) {
      summary.skipped++;
      return;
    }
    if (!isWhatsAppConsentGranted_(String(person.id))) {
      summary.skipped++;
      return;
    }
    if (!getWhatsAppFreeFormWindowStart_(person.phone)) {
      summary.skipped++;
      return;
    }
    let reservationKey = "";
    try {
      const state = reserveWhatsAppIdempotency_(
        "WHATSAPP_QR_CAMPAIGN_" + batchKey + "_" + String(person.id),
      );
      if (!state.reserved) {
        summary.skipped++;
        return;
      }
      reservationKey = state.key;
      const fileMatch = person.driveUrl.match(/\/d\/([A-Za-z0-9_-]+)/) ||
        person.driveUrl.match(/[?&]id=([A-Za-z0-9_-]+)/);
      if (!fileMatch) throw new Error("QR card file is missing.");
      sendWhatsAppQrForPerson_(
        { ...person, fileId: fileMatch[1] },
        person.phone,
      );
      markWhatsAppIdempotencySent_(state.key);
      summary.sent++;
    } catch (error) {
      if (reservationKey) releaseWhatsAppIdempotency_(reservationKey);
      summary.failed++;
      if (summary.failures.length < 5) {
        summary.failures.push({
          name: person.name,
          message: safeBackendErrorMessage_(error, "WhatsApp QR"),
        });
      }
    }
  });
  const nextOffset = offset + batch.length;
  return {
    success: true,
    ...summary,
    nextOffset,
    complete: nextOffset >= people.length,
    total: people.length,
  };
}

function sendWhatsAppText_(phone, message) {
  const text = String(message || "").trim();
  if (!text || text.length > 4096) {
    return {
      success: false,
      code: "INVALID_MESSAGE",
      message: "Enter a message of 1–4096 characters.",
    };
  }
  try {
    return sendWhatsAppApiMessage_(phone, {
      type: "text",
      text: { body: text, preview_url: false },
    });
  } catch (error) {
    console.error("Could not send WhatsApp reply.", error);
    return {
      success: false,
      code: error && error.code || "WHATSAPP_SEND_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp"),
    };
  }
}

function sendWhatsAppTemplate_(phone, templateName, language, parameters) {
  const name = typeof templateName === "string" ? templateName.trim() : "";
  const templates = getApprovedWhatsAppTemplates_();
  if (!templates.valid || !Object.keys(templates.templates).some((type) =>
    templates.templates[type] === name
  )) {
    return {
      success: false,
      code: "WHATSAPP_TEMPLATE_NOT_APPROVED",
      message: "Only an approved WhatsApp template may be selected.",
    };
  }
  if (!isWhatsAppConsentGrantedForPhone_(phone)) {
    return {
      success: false,
      code: "WHATSAPP_OPT_IN_REQUIRED",
      message: "Recipient consent is not recorded for this test contact.",
    };
  }
  const languageCode =
    validWhatsAppLanguage_(language) ||
    validWhatsAppLanguage_(getWhatsAppConfig_().templateLanguage) ||
    "en";
  let components = [];
  if (parameters !== undefined) {
    if (!Array.isArray(parameters) || parameters.length > 10 ||
        parameters.some((value) => typeof value !== "string" || value.length > 1024)) {
      return {
        success: false,
        code: "INVALID_TEMPLATE_PARAMETERS",
        message: "Template parameters must be up to 10 text values of 1,024 characters or less.",
      };
    }
    if (parameters.length) {
      components = [{
        type: "body",
        parameters: parameters.map((text) => ({ type: "text", text })),
      }];
    }
  }
  try {
    return sendWhatsAppApiMessage_(phone, {
      type: "template",
      template: { name, language: { code: languageCode }, components },
    });
  } catch (error) {
    return {
      success: false,
      code: error && error.code || "WHATSAPP_SEND_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp template"),
    };
  }
}

function isWhatsAppConsentGrantedForPhone_(phone) {
  const config = getWhatsAppConfig_();
  const recipient = normalizeWhatsAppPhone_(phone, config.defaultCountryCode);
  if (!recipient) return false;
  const person = (getRosterSnapshot_() || []).find((entry) =>
    String(entry.status || "").toLowerCase() !== "inactive" &&
    normalizeWhatsAppPhone_(entry.phone, config.defaultCountryCode) === recipient
  );
  return Boolean(person && isWhatsAppConsentGranted_(String(person.id)));
}

function processWhatsAppWebhook_(event, payload) {
  try {
    if (testModeConfigurationError_()) {
      return responseJSON_({ success: false, code: "TEST_MODE_NOT_CONFIGURED" });
    }
    const config = requireWhatsAppConfig_([
      "gatewayToken",
      "phoneNumberId",
      "allowedRecipients",
    ]);
    if (!event || !event.postData || typeof event.postData.contents !== "string") {
      return responseJSON_({ success: false, code: "WEBHOOK_POST_REQUIRED" });
    }
    if (event.postData.contents.length > 1024 * 1024)
      return responseJSON_({ success: false, code: "WEBHOOK_PAYLOAD_TOO_LARGE" });
    if (!payload || typeof payload !== "object" ||
        !constantTimeStringEqual_(String(payload.gateway_token || ""), config.gatewayToken)) {
      return responseJSON_({ success: false, code: "WEBHOOK_UNAUTHORIZED" });
    }
    const metaPayload = payload.payload;
    const normalized = validateWhatsAppWebhookPayload_(metaPayload);
    if (!normalized.success)
      return responseJSON_({ success: false, code: "WEBHOOK_INVALID_PAYLOAD" });
    let saved = 0;
    let updated = 0;
    const allowed = getWhatsAppAllowedRecipients_(config);
    normalized.changes.forEach((value) => {
      if (value.phoneNumberId !== String(config.phoneNumberId)) return;
      value.messages.forEach((message) => {
        const sender = normalizeWhatsAppPhone_(message.from, config.defaultCountryCode);
        if (!sender || !allowed.has(sender)) return;
        if (recordWhatsAppInboundMessage_(message, sender)) saved++;
      });
      value.statuses.forEach((status) => {
        const recipient = normalizeWhatsAppPhone_(status.recipient_id, config.defaultCountryCode);
        if (!recipient || !allowed.has(recipient)) return;
        if (applyWhatsAppDeliveryStatus_(status, recipient)) updated++;
      });
    });
    return responseJSON_({ success: true, saved, updated });
  } catch (error) {
    console.error("WhatsApp webhook processing failed.", error);
    return responseJSON_({
      success: false,
      code: "WEBHOOK_PROCESSING_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp webhook"),
    });
  }
}

function validateWhatsAppWebhookPayload_(payload) {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload.object !== "whatsapp_business_account" ||
    !Array.isArray(payload.entry) ||
    payload.entry.length > 100
  ) return { success: false };
  const changes = [];
  for (const entry of payload.entry) {
    if (!entry || !Array.isArray(entry.changes) || entry.changes.length > 100)
      return { success: false };
    for (const change of entry.changes) {
      const value = change && change.value;
      const phoneNumberId = value && value.metadata &&
        value.metadata.phone_number_id;
      if (!value || typeof phoneNumberId !== "string" ||
          !/^[0-9]{5,32}$/.test(phoneNumberId) ||
          (value.messages !== undefined && !Array.isArray(value.messages)) ||
          (value.statuses !== undefined && !Array.isArray(value.statuses)) ||
          (value.messages || []).length + (value.statuses || []).length > 100)
        return { success: false };
      const messages = value.messages || [];
      const statuses = value.statuses || [];
      if (messages.some((message) => !isValidWhatsAppInbound_(message)) ||
          statuses.some((status) => !isValidWhatsAppStatus_(status)))
        return { success: false };
      changes.push({ phoneNumberId, messages, statuses });
    }
  }
  return { success: true, changes };
}

function isValidWhatsAppInbound_(message) {
  if (!message || typeof message !== "object" || Array.isArray(message))
    return false;
  return typeof message.id === "string" &&
    /^[A-Za-z0-9._:-]{1,256}$/.test(message.id) &&
    typeof message.from === "string" &&
    /^[0-9]{7,15}$/.test(message.from) &&
    typeof message.type === "string" &&
    /^[a-z_]{1,32}$/.test(message.type) &&
    isValidProviderTimestamp_(message.timestamp) &&
    message[message.type] !== undefined;
}

function isValidWhatsAppStatus_(status) {
  return Boolean(
    status &&
    typeof status === "object" &&
    !Array.isArray(status) &&
    typeof status.id === "string" &&
    /^[A-Za-z0-9._:-]{1,256}$/.test(status.id) &&
    typeof status.status === "string" &&
    ["sent", "delivered", "read", "failed"].includes(status.status) &&
    typeof status.recipient_id === "string" &&
    /^[0-9]{7,15}$/.test(status.recipient_id) &&
    isValidProviderTimestamp_(status.timestamp) &&
    (status.errors === undefined || Array.isArray(status.errors))
  );
}

function isValidProviderTimestamp_(value) {
  return (typeof value === "string" || typeof value === "number") &&
    /^\d{1,13}$/.test(String(value)) &&
    Number(value) > 0 &&
    Number(value) <= Math.floor(Date.now() / 1000) + 300;
}

function constantTimeStringEqual_(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++)
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return diff === 0;
}

function whatsappMessageContent_(message) {
  const type = String(message.type || "unknown");
  let content = "";
  let mediaReference = "";
  const typed = message[type];
  if (type === "text") {
    content = typed && typeof typed.body === "string" ? typed.body : "";
  } else {
    if (typed && typeof typed === "object") {
      mediaReference = typeof typed.id === "string" ? typed.id.slice(0, 256) : "";
      const label = typed.caption || typed.title || typed.body || typed.name || "";
      content = typeof label === "string" ? label : "";
      if (!content && !mediaReference) content = JSON.stringify(typed);
    } else if (typed !== undefined) {
      content = String(typed);
    }
  }
  return {
    content: String(content || `[${type} message]`).slice(0, 4096),
    mediaReference,
  };
}

function providerTimestampDate_(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date();
}

function recordWhatsAppInboundMessage_(message, sender) {
  const messageId = String(message.id || "").trim();
  if (!messageId || !sender) return false;
  return withScriptLock_(() => {
    const sheet = ensureWhatsAppMessagesSchema_();
    const rows = getWhatsAppMessageRows_(sheet);
    if (rows.some((row) => String(row[5] || "") === messageId)) return false;
    const type = String(message.type || "unknown");
    const extracted = whatsappMessageContent_(message);
    const timestamp = providerTimestampDate_(message.timestamp);
    const latestInbound = getLatestInboundDateFromRows_(rows, sender);
    const incomingLatest = !latestInbound || timestamp > latestInbound
      ? timestamp
      : latestInbound;
    sheet.appendRow([
      timestamp, sender, "inbound", type,
      safeWhatsAppCell_(extracted.content), messageId, "received",
      sender, sender, extracted.mediaReference, "", false, incomingLatest,
      String(message.context && message.context.id || ""), String(message.timestamp),
      "",
    ]);
    return true;
  });
}

function getWhatsAppMessagesSheet_() {
  return withScriptLock_(() => ensureWhatsAppMessagesSchema_());
}

const WHATSAPP_MESSAGE_HEADERS_ = [
  "Received At", "Phone", "Direction", "Message Type", "Message",
  "WhatsApp Message ID", "Status", "Contact ID", "Conversation ID",
  "Media Reference", "Delivery Failure", "Read State", "Latest Inbound At",
  "Context Message ID", "Provider Timestamp", "Status Timestamp",
];

function ensureWhatsAppMessagesSchema_() {
  const spreadsheet = getTestSpreadsheet_();
  let sheet = spreadsheet.getSheetByName("WhatsApp Messages");
  if (!sheet) sheet = spreadsheet.insertSheet("WhatsApp Messages");
  const lastColumn = Math.max(1, sheet.getLastColumn() || 0);
  const header = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map((cell) => String(cell || "").trim());
  if (!header.some(Boolean)) {
    sheet.getRange(1, 1, 1, WHATSAPP_MESSAGE_HEADERS_.length)
      .setValues([WHATSAPP_MESSAGE_HEADERS_.slice()]);
    return sheet;
  }
  const existing = new Set(header.filter(Boolean));
  const missing = WHATSAPP_MESSAGE_HEADERS_.filter((name) => !existing.has(name));
  if (missing.length) {
    const startColumn = lastColumn + 1;
    sheet.getRange(1, startColumn, 1, missing.length).setValues([missing]);
    // Keep legacy columns in place; missing fields are appended, not reordered.
    const migratedHeader = header.concat(missing);
    if (migratedHeader.length >= WHATSAPP_MESSAGE_HEADERS_.length &&
        WHATSAPP_MESSAGE_HEADERS_.every((name) => migratedHeader.includes(name))) {
      return sheet;
    }
  }
  return sheet;
}

function getWhatsAppMessageRows_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const lastColumn = Math.max(sheet.getLastColumn(), WHATSAPP_MESSAGE_HEADERS_.length);
  return sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues();
}

function whatsappHeaderColumnMap_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map((cell) => String(cell || "").trim());
  const map = {};
  headers.forEach((header, index) => { if (header) map[header] = index; });
  return map;
}

function safeWhatsAppCell_(value) {
  const text = String(value === null || value === undefined ? "" : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function getLatestInboundDateFromRows_(rows, phone) {
  const defaultCountryCode = getWhatsAppConfig_().defaultCountryCode;
  const normalizedPhone = normalizeWhatsAppPhone_(phone, defaultCountryCode);
  if (!normalizedPhone) return null;
  let latest = null;
  rows.forEach((row) => {
    if (String(row[2] || "") !== "inbound" ||
        normalizeWhatsAppPhone_(row[1], defaultCountryCode) !== normalizedPhone)
      return;
    const value = row[0] instanceof Date ? row[0] : new Date(row[0]);
    if (!Number.isNaN(value.getTime()) && (!latest || value > latest)) latest = value;
  });
  return latest;
}

function getLatestInboundAt_(phone) {
  const sheet = getWhatsAppMessagesSheet_();
  const rows = getWhatsAppMessageRows_(sheet);
  return getLatestInboundDateFromRows_(rows, phone);
}

function getWhatsAppFreeFormWindowStart_(phone) {
  const latest = getLatestInboundAt_(phone);
  const age = latest ? Date.now() - latest.getTime() : Number.POSITIVE_INFINITY;
  return latest && age >= 0 && age < 24 * 60 * 60 * 1000
    ? latest
    : null;
}

function assertWhatsAppFreeFormWindow_(phone) {
  const latest = getWhatsAppFreeFormWindowStart_(phone);
  if (!latest) {
    const error = new Error(
      "The 24-hour customer-service window has expired; send an approved template instead.",
    );
    error.code = "WHATSAPP_TEMPLATE_REQUIRED";
    throw error;
  }
  return latest;
}

function recordWhatsAppOutboundMessage_(recipient, message, messageId, status, failure) {
  return withScriptLock_(() => {
    const sheet = ensureWhatsAppMessagesSchema_();
    const rows = getWhatsAppMessageRows_(sheet);
    const latestInbound = getLatestInboundDateFromRows_(rows, recipient);
    const type = String(message && message.type || "unknown");
    const extracted = whatsappMessageContent_(message || {});
    if (type === "template")
      extracted.content = `Template: ${String(message.template && message.template.name || "")}`;
    sheet.appendRow([
      new Date(), recipient, "outbound", type,
      safeWhatsAppCell_(extracted.content), messageId || "", status || "sent",
      recipient, recipient, extracted.mediaReference,
      safeWhatsAppCell_(failure || ""), false, latestInbound || "",
      "", "", status === "failed" ? new Date() : "",
    ]);
  });
}

function applyWhatsAppDeliveryStatus_(status, recipient) {
  return withScriptLock_(() => {
    const sheet = ensureWhatsAppMessagesSchema_();
    const headers = whatsappHeaderColumnMap_(sheet);
    const rows = getWhatsAppMessageRows_(sheet);
    const messageIdColumn = headers["WhatsApp Message ID"];
    const statusColumn = headers.Status;
    const timestampColumn = headers["Status Timestamp"];
    const failureColumn = headers["Delivery Failure"];
    const readColumn = headers["Read State"];
    const phoneColumn = headers.Phone;
    const directionColumn = headers.Direction;
    const rowIndex = rows.findIndex((row) =>
      String(row[messageIdColumn] || "") === status.id &&
      String(row[directionColumn] || "") === "outbound" &&
      normalizeWhatsAppPhone_(row[phoneColumn], getWhatsAppConfig_().defaultCountryCode) === recipient
    );
    if (rowIndex < 0) return false;
    const targetRow = rowIndex + 2;
    const incomingTime = providerTimestampDate_(status.timestamp);
    const oldTimeValue = rows[rowIndex][timestampColumn];
    const oldTime = oldTimeValue instanceof Date ? oldTimeValue : new Date(oldTimeValue);
    if (!Number.isNaN(oldTime.getTime()) && incomingTime <= oldTime) return false;
    const currentStatus = String(rows[rowIndex][statusColumn] || "");
    const order = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
    const nextStatus = status.status;
    // A failure is terminal; a delayed sent/delivered notification cannot
    // overwrite a later delivered/read state or a terminal failure.
    if (currentStatus === "failed" && nextStatus !== "failed") return false;
    if (currentStatus === "read" && nextStatus !== "failed") return false;
    if (order[nextStatus] < (order[currentStatus] || 0)) return false;
    sheet.getRange(targetRow, statusColumn + 1).setValue(nextStatus);
    sheet.getRange(targetRow, timestampColumn + 1).setValue(incomingTime);
    if (nextStatus === "read" && readColumn !== undefined)
      sheet.getRange(targetRow, readColumn + 1).setValue(true);
    if (nextStatus === "failed" && failureColumn !== undefined) {
      const error = Array.isArray(status.errors) && status.errors.length
        ? String(status.errors[0].title || status.errors[0].message || status.errors[0].code || "Delivery failed")
        : "Delivery failed";
      sheet.getRange(targetRow, failureColumn + 1).setValue(safeWhatsAppCell_(error).slice(0, 500));
    }
    return true;
  });
}

function markWhatsAppMessagesRead_(messageIds) {
  if (!Array.isArray(messageIds) || !messageIds.length || messageIds.length > 100 ||
      messageIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(id))) {
    return { success: false, code: "INVALID_MESSAGE_IDS", message: "Provide up to 100 valid message IDs." };
  }
  const ids = new Set(messageIds);
  const updated = withScriptLock_(() => {
    const sheet = ensureWhatsAppMessagesSchema_();
    const headers = whatsappHeaderColumnMap_(sheet);
    const rows = getWhatsAppMessageRows_(sheet);
    let count = 0;
    rows.forEach((row, index) => {
      if (ids.has(String(row[headers["WhatsApp Message ID"]] || "")) &&
          row[headers["Read State"]] !== true) {
        sheet.getRange(index + 2, headers["Read State"] + 1).setValue(true);
        count++;
      }
    });
    return count;
  });
  return { success: true, updated };
}

function markWhatsAppRead_(phone) {
  const config = getWhatsAppConfig_();
  let recipient;
  try {
    recipient = assertWhatsAppRecipientAllowed_(phone, config);
  } catch (error) {
    return { success: false, code: "WHATSAPP_RECIPIENT_NOT_ALLOWED", message: safeBackendErrorMessage_(error, "WhatsApp inbox") };
  }
  const updated = withScriptLock_(() => {
    const sheet = ensureWhatsAppMessagesSchema_();
    const headers = whatsappHeaderColumnMap_(sheet);
    const rows = getWhatsAppMessageRows_(sheet);
    let count = 0;
    rows.forEach((row, index) => {
      if (String(row[headers.Direction] || "") === "inbound" &&
          normalizeWhatsAppPhone_(row[headers.Phone], config.defaultCountryCode) === recipient &&
          row[headers["Read State"]] !== true &&
          String(row[headers["Read State"]] || "").toLowerCase() !== "true") {
        sheet.getRange(index + 2, headers["Read State"] + 1).setValue(true);
        count++;
      }
    });
    return count;
  });
  return { success: true, phone: recipient, updated };
}

function getWhatsAppMessages_() {
  const spreadsheet = getTestSpreadsheet_();
  let sheet = spreadsheet.getSheetByName("WhatsApp Messages");
  if (!sheet || sheet.getLastRow() < 2)
    return { success: true, messages: [], conversations: [] };
  sheet = getWhatsAppMessagesSheet_();
  const config = getWhatsAppConfig_();
  const allowedRecipients = getWhatsAppAllowedRecipients_(config);
  const headers = whatsappHeaderColumnMap_(sheet);
  const lastRow = sheet.getLastRow();
  const rows = sheet
    .getRange(2, 1, lastRow - 1, sheet.getLastColumn())
    .getValues()
    .filter((row) =>
      allowedRecipients.has(
        normalizeWhatsAppPhone_(row[headers.Phone], config.defaultCountryCode),
      )
    );
  const namesByPhone = new Map(
    (getRosterSnapshot_() || []).map((person) => [
      normalizeWhatsAppPhone_(person.phone, config.defaultCountryCode),
      person.name,
    ]),
  );
  const allMessages = rows.reverse().map((row, index) => ({
      id: String(row[headers["WhatsApp Message ID"]] || `row-${index}`),
      timestamp: row[headers["Received At"]] instanceof Date
        ? row[headers["Received At"]].toISOString()
        : String(row[headers["Received At"]] || ""),
      phone: String(row[headers.Phone] || ""),
      name: namesByPhone.get(
        normalizeWhatsAppPhone_(row[headers.Phone], config.defaultCountryCode),
      ) || "",
      direction: String(row[headers.Direction] || ""),
      type: String(row[headers["Message Type"]] || ""),
      message: String(row[headers.Message] || ""),
      status: String(row[headers.Status] || ""),
      contactId: String(row[headers["Contact ID"]] || row[headers.Phone] || ""),
      conversationId: String(row[headers["Conversation ID"]] || row[headers.Phone] || ""),
      mediaReference: String(row[headers["Media Reference"]] || ""),
      deliveryFailure: String(row[headers["Delivery Failure"]] || ""),
      read: row[headers["Read State"]] === true ||
        String(row[headers["Read State"]] || "").toLowerCase() === "true",
      latestInboundAt: row[headers["Latest Inbound At"]] instanceof Date
        ? row[headers["Latest Inbound At"]].toISOString()
        : String(row[headers["Latest Inbound At"]] || ""),
      contextMessageId: String(row[headers["Context Message ID"]] || ""),
      providerTimestamp: String(row[headers["Provider Timestamp"]] || ""),
      statusTimestamp: row[headers["Status Timestamp"]] instanceof Date
        ? row[headers["Status Timestamp"]].toISOString()
        : String(row[headers["Status Timestamp"]] || ""),
    }));
  const messages = allMessages.slice(0, 200);
  const conversationsByPhone = new Map();
  const now = Date.now();
  allMessages.forEach((message) => {
    const phone = message.phone;
    if (!phone) return;
    let conversation = conversationsByPhone.get(phone);
    if (!conversation) {
      conversation = {
        phone,
        name: message.name,
        lastMessage: message.message,
        lastMessageType: message.type,
        lastMessageAt: message.timestamp,
        unreadCount: 0,
        lastInboundAt: "",
        windowOpen: false,
        lastActivityMs: Date.parse(message.timestamp) || 0,
      };
      conversationsByPhone.set(phone, conversation);
    }
    if (message.direction === "inbound" && !message.read)
      conversation.unreadCount++;
    if (message.direction === "inbound") {
      const inboundMs = Date.parse(message.timestamp) || 0;
      const currentMs = Date.parse(conversation.lastInboundAt) || 0;
      if (inboundMs >= currentMs) conversation.lastInboundAt = message.timestamp;
    }
  });
  const conversations = Array.from(conversationsByPhone.values())
    .map((conversation) => ({
      phone: conversation.phone,
      name: conversation.name,
      lastMessage: conversation.lastMessage,
      lastMessageType: conversation.lastMessageType,
      lastMessageAt: conversation.lastMessageAt,
      unreadCount: conversation.unreadCount,
      lastInboundAt: conversation.lastInboundAt,
      windowOpen: Boolean(
        conversation.lastInboundAt &&
        now - Date.parse(conversation.lastInboundAt) >= 0 &&
        now - Date.parse(conversation.lastInboundAt) < 24 * 60 * 60 * 1000
      ),
      _sort: conversation.lastActivityMs,
    }))
    .sort((a, b) => b._sort - a._sort)
    .map(({ _sort, ...conversation }) => conversation);
  return { success: true, messages, conversations };
}

function whatsappMediaBytesMatchMime_(mimeType, bytes) {
  const byte = (index) => (bytes[index] || 0) & 255;
  const startsWith = (signature) =>
    signature.every((value, index) => byte(index) === value);
  const startsWithAscii = (value) =>
    startsWith(Array.from(value, (character) => character.charCodeAt(0)));

  if (mimeType === "image/png")
    return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mimeType === "image/jpeg")
    return startsWith([0xff, 0xd8, 0xff]);
  if (mimeType === "audio/ogg")
    return startsWithAscii("OggS");
  if (mimeType === "audio/mp4")
    return bytes.length >= 8 &&
      [0x66, 0x74, 0x79, 0x70].every((value, index) => byte(index + 4) === value);
  if (mimeType === "audio/mpeg")
    return startsWithAscii("ID3") ||
      (byte(0) === 0xff && (byte(1) & 0xe0) === 0xe0);
  if (mimeType === "audio/aac")
    return byte(0) === 0xff && (byte(1) & 0xf6) === 0xf0;
  if (mimeType === "audio/amr")
    return startsWithAscii("#!AMR");
  return false;
}

function getWhatsAppMedia_(messageIdValue) {
  const messageId = String(messageIdValue || "").trim();
  if (!/^[A-Za-z0-9._:-]{1,256}$/.test(messageId)) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_NOT_FOUND",
      message: "Media message not found.",
    };
  }
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
  ]);
  const existingSheet = getTestSpreadsheet_().getSheetByName("WhatsApp Messages");
  if (!existingSheet || existingSheet.getLastRow() < 2) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_NOT_FOUND",
      message: "Media message not found.",
    };
  }
  const sheet = getWhatsAppMessagesSheet_();
  const headers = whatsappHeaderColumnMap_(sheet);
  const rows = getWhatsAppMessageRows_(sheet);
  const messageIdColumn = headers["WhatsApp Message ID"];
  const row = rows.find((item) => String(item[messageIdColumn] || "") === messageId);
  if (!row) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_NOT_FOUND",
      message: "Media message not found.",
    };
  }
  const type = String(row[headers["Message Type"]] || "").toLowerCase();
  const mediaId = String(row[headers["Media Reference"]] || "").trim();
  if (
    !["image", "audio"].includes(type) ||
    !/^[A-Za-z0-9._:-]{1,256}$/.test(mediaId)
  ) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_UNSUPPORTED",
      message: "This media type cannot be previewed.",
    };
  }
  assertWhatsAppRecipientAllowed_(row[headers.Phone], config);

  const metadataResponse = UrlFetchApp.fetch(
    whatsappGraphUrl_(config, encodeURIComponent(mediaId)),
    {
      method: "get",
      headers: { Authorization: "Bearer " + config.accessToken },
      muteHttpExceptions: true,
    },
  );
  const metadata = parseWhatsAppApiResponse_(metadataResponse, "media metadata");
  const mimeType = String(metadata.mime_type || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const maxBytes = type === "image"
    ? WHATSAPP_MAX_IMAGE_BYTES_
    : WHATSAPP_MAX_AUDIO_BYTES_;
  const fileSize = Number(metadata.file_size);
  const supportedMimeType = type === "image"
    ? ["image/jpeg", "image/png"].includes(mimeType)
    : WHATSAPP_AUDIO_MIME_TYPES_.includes(mimeType);
  if (!supportedMimeType) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_UNSUPPORTED",
      message: "This media type cannot be previewed.",
    };
  }
  if (!Number.isFinite(fileSize) || fileSize < 1 || fileSize > maxBytes) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_TOO_LARGE",
      message: "This media file exceeds the preview size limit.",
    };
  }
  const mediaUrl = String(metadata.url || "");
  const hostMatch = mediaUrl.match(/^https:\/\/([a-z0-9.-]+)(?::443)?\//i);
  const host = hostMatch ? hostMatch[1].toLowerCase() : "";
  if (
    !host ||
    !(
      host === "fbsbx.com" ||
      host.endsWith(".fbsbx.com") ||
      host === "fbcdn.net" ||
      host.endsWith(".fbcdn.net")
    )
  ) {
    throw new Error("WhatsApp returned an invalid media URL.");
  }
  const mediaResponse = UrlFetchApp.fetch(mediaUrl, {
    method: "get",
    headers: { Authorization: "Bearer " + config.accessToken },
    followRedirects: false,
    muteHttpExceptions: true,
  });
  const mediaStatus = mediaResponse.getResponseCode();
  if (mediaStatus < 200 || mediaStatus >= 300) {
    throw new Error(`WhatsApp media download failed (HTTP ${mediaStatus}).`);
  }
  const bytes = mediaResponse.getBlob().getBytes();
  if (!bytes.length || bytes.length > maxBytes) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_TOO_LARGE",
      message: "This media file exceeds the preview size limit.",
    };
  }
  if (!whatsappMediaBytesMatchMime_(mimeType, bytes)) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_UNSUPPORTED",
      message: "WhatsApp media content does not match its file type.",
    };
  }
  return {
    success: true,
    mimeType,
    base64: Utilities.base64Encode(bytes),
  };
}

function sendWhatsAppBirthdayMessages_() {
  const initialConfig = getWhatsAppConfig_();
  if (initialConfig.automationEnabled !== "true" || initialConfig.schedulingEnabled !== "true") {
    return {
      success: false,
      code: "WHATSAPP_SCHEDULING_DISABLED",
      message: "Scheduled WhatsApp automation is disabled in Test Mode.",
      sent: 0,
      skipped: 0,
    };
  }
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
    "birthdayTemplate",
    "birthdayImageId",
    "approvedTemplateNames",
  ]);
  const approved = getApprovedWhatsAppTemplates_();
  if (!approved.valid || approved.templates.birthday !== config.birthdayTemplate) {
    return {
      success: false,
      code: "WHATSAPP_TEMPLATE_NOT_APPROVED",
      message: "The birthday template is not in the approved Test Mode template allowlist.",
      sent: 0,
      skipped: 0,
    };
  }
  const today = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd",
  );
  const [, month, day] = today.split("-").map(Number);
  const people = getRosterSnapshot_().filter((person) =>
    person.birthdate === `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` &&
    person.phone,
  );
  if (!people.length) return { success: true, sent: 0, skipped: 0 };
  const sendablePeople = [];
  let skipped = 0;
  people.forEach((person) => {
    const recipient = normalizeWhatsAppPhone_(person.phone, config.defaultCountryCode);
    if (
      !recipient ||
      !getWhatsAppFirstName_(person.name) ||
      !getWhatsAppAllowedRecipients_(config).has(recipient) ||
      !isWhatsAppConsentGranted_(String(person.id))
    ) {
      skipped++;
      return;
    }
    const state = reserveWhatsAppIdempotency_(
      `WHATSAPP_BIRTHDAY_SENT_${today}_${person.id}`,
    );
    if (!state.reserved) {
      skipped++;
      return;
    }
    sendablePeople.push({
      person,
      firstName: getWhatsAppFirstName_(person.name),
      recipient,
      stateKey: state.key,
    });
  });
  if (!sendablePeople.length) return { success: true, sent: 0, skipped };
  let mediaId;
  try {
    const image = DriveApp.getFileById(config.birthdayImageId).getBlob();
    mediaId = uploadWhatsAppImage_(image, "birthday-cake.png");
  } catch (error) {
    sendablePeople.forEach((entry) => releaseWhatsAppIdempotency_(entry.stateKey));
    return {
      success: true,
      sent: 0,
      skipped,
      failures: sendablePeople.map((entry) => ({
        personId: String(entry.person.id),
        code: "WHATSAPP_MEDIA_UPLOAD_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp birthday"),
      })),
    };
  }
  let sent = 0;
  const failures = [];
  sendablePeople.forEach(({ person, firstName, recipient, stateKey }) => {
    try {
      sendWhatsAppApiMessage_(recipient, {
        type: "template",
        template: {
          name: config.birthdayTemplate,
          language: { code: config.birthdayLanguage },
          components: [
            {
              type: "header",
              parameters: [{ type: "image", image: { id: mediaId } }],
            },
            {
              type: "body",
              parameters: [{ type: "text", text: firstName }],
            },
          ],
        },
      });
      markWhatsAppIdempotencySent_(stateKey);
      sent++;
    } catch (error) {
      releaseWhatsAppIdempotency_(stateKey);
      failures.push({
        personId: String(person.id),
        code: "WHATSAPP_SEND_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp birthday"),
      });
    }
  });
  return { success: true, sent, skipped, failed: failures.length, failures };
}

function installWhatsAppBirthdayTrigger() {
  getTestSpreadsheet_();
  const config = getWhatsAppConfig_();
  if (config.automationEnabled !== "true" || config.schedulingEnabled !== "true") {
    return {
      success: false,
      installed: false,
      code: "WHATSAPP_SCHEDULING_DISABLED",
      message: "Enable Test Mode WhatsApp automation and scheduling explicitly before installing a trigger.",
    };
  }
  requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
    "allowedRecipients",
    "birthdayTemplate",
    "birthdayImageId",
    "approvedTemplateNames",
  ]);
  const exists = ScriptApp.getProjectTriggers().some(
    (trigger) =>
      trigger.getHandlerFunction() === "sendWhatsAppBirthdayMessages_",
  );
  if (!exists) {
    ScriptApp.newTrigger("sendWhatsAppBirthdayMessages_")
      .timeBased()
      .everyDays(1)
      .atHour(9)
      .nearMinute(0)
      .create();
  }
  return { success: true, installed: !exists };
}

const PUSH_SUBSCRIPTIONS_SHEET_NAME_ = "Push Subscriptions";
const PUSH_NOTIFICATION_MAX_AGE_SECONDS_ = 604800;
const ATTENDANCE_OPEN_NOTIFICATION_STATE_KEY_ =
  "ATTENDANCE_OPEN_NOTIFICATION_STATE";

function getPushSubscriptionsSheet_() {
  const spreadsheet = getTestSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(PUSH_SUBSCRIPTIONS_SHEET_NAME_);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(PUSH_SUBSCRIPTIONS_SHEET_NAME_);
    sheet.getRange(1, 1, 1, 3).setValues([["Token", "Email", "Updated At"]]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function registerPushToken_(token, email) {
  const cleanToken = String(token || "").trim();
  const cleanEmail = String(email || "").toLowerCase().trim();
  if (
    !/^[A-Za-z0-9:_-]{20,4096}$/.test(cleanToken) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
  ) {
    return {
      success: false,
      code: "INVALID_PUSH_TOKEN",
      message: "رمز إشعارات الجهاز غير صالح.",
    };
  }
  const sheet = getPushSubscriptionsSheet_();
  const lastRow = sheet.getLastRow();
  const rows = lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, 3).getValues()
    : [];
  const existingIndex = rows.findIndex((row) => String(row[0]) === cleanToken);
  const record = [cleanToken, cleanEmail, new Date()];
  if (existingIndex === -1) sheet.appendRow(record);
  else sheet.getRange(existingIndex + 2, 1, 1, 3).setValues([record]);
  return { success: true };
}

function base64UrlEncode_(value) {
  return Utilities.base64EncodeWebSafe(value).replace(/=+$/, "");
}

function getFirebaseAccessToken_(serviceAccount) {
  const cache = CacheService.getScriptCache();
  const cachedToken = cache.get("FCM_ACCESS_TOKEN");
  if (cachedToken) return cachedToken;
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode_(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlEncode_(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: issuedAt,
    exp: issuedAt + 3600,
  }));
  const unsignedAssertion = header + "." + claims;
  const signature = base64UrlEncode_(
    Utilities.computeRsaSha256Signature(
      unsignedAssertion,
      serviceAccount.private_key,
    ),
  );
  const response = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "post",
    payload: {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsignedAssertion + "." + signature,
    },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) {
    console.error("Firebase OAuth token request failed.", response.getContentText());
    throw new Error("تعذر تهيئة خدمة Firebase للإشعارات.");
  }
  const tokenResult = JSON.parse(response.getContentText());
  if (!tokenResult.access_token) {
    throw new Error("لم تُرجع خدمة Firebase رمز وصول صالحاً.");
  }
  cache.put("FCM_ACCESS_TOKEN", tokenResult.access_token, 3300);
  return tokenResult.access_token;
}

function sendGlobalNotification_(
  message,
  adminEmail,
  title = "Lambas Bible",
  viewId = "notificationsView",
) {
  const body = String(message || "").replace(/\s+/g, " ").trim();
  if (!body || body.length > 300) {
    return {
      success: false,
      code: "INVALID_NOTIFICATION_MESSAGE",
      message: "اكتب رسالة من 1 إلى 300 حرف.",
    };
  }
  const sheet = getTestSpreadsheet_().getSheetByName(
    PUSH_SUBSCRIPTIONS_SHEET_NAME_,
  );
  const lastRow = sheet ? sheet.getLastRow() : 0;
  const rows = sheet && lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, 3).getValues()
    : [];
  const tokenRows = rows
    .map((row, index) => ({
      token: String(row[0] || "").trim(),
      rowIndex: index + 2,
    }))
    .filter((row) => row.token);
  if (!tokenRows.length) {
    return {
      success: false,
      code: "NO_PUSH_SUBSCRIPTIONS",
      sentCount: 0,
      failedCount: 0,
      message: "لا توجد أجهزة مسجلة لاستقبال الإشعارات. فعّل الإشعارات على جهاز واحد على الأقل.",
    };
  }

  const serviceAccountValue =
    getTestScriptProperties_().getProperty("FCM_SERVICE_ACCOUNT_JSON");
  if (!serviceAccountValue) {
    return {
      success: false,
      code: "PUSH_NOT_CONFIGURED",
      message: "أضف TEST_FCM_SERVICE_ACCOUNT_JSON إلى خصائص المشروع أولاً.",
    };
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccountValue);
  } catch (error) {
    return {
      success: false,
      code: "PUSH_CONFIGURATION_INVALID",
      message: "قيمة TEST_FCM_SERVICE_ACCOUNT_JSON ليست JSON صالحاً.",
    };
  }
  if (
    !serviceAccount.project_id ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    return {
      success: false,
      code: "PUSH_CONFIGURATION_INVALID",
      message: "ملف خدمة Firebase لا يحتوي على بيانات المشروع المطلوبة.",
    };
  }
  const accessToken = getFirebaseAccessToken_(serviceAccount);
  const notificationId = Utilities.getUuid();
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}/messages:send`;
  const requests = tokenRows.map((row) => ({
    url: endpoint,
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + accessToken },
    payload: JSON.stringify({
      message: {
        token: row.token,
        data: {
          title: String(title || "Lambas Bible"),
          body: body,
          notificationId: notificationId,
          viewId: String(viewId || "notificationsView"),
        },
        webpush: {
          headers: { TTL: String(PUSH_NOTIFICATION_MAX_AGE_SECONDS_) },
        },
      },
    }),
    muteHttpExceptions: true,
  }));
  let sentCount = 0;
  let failedCount = 0;
  const expiredRowIndexes = new Set();
  const failureReasons = new Set();
  for (let offset = 0; offset < requests.length; offset += 100) {
    const batch = UrlFetchApp.fetchAll(requests.slice(offset, offset + 100));
    batch.forEach((response, index) => {
      if (response.getResponseCode() === 200) {
        sentCount++;
        return;
      }
      failedCount++;
      const requestIndex = offset + index;
      try {
        const errorBody = JSON.parse(response.getContentText());
        const error = errorBody.error || {};
        const errorCode = Array.isArray(error.details)
          ? error.details.find((detail) => detail.errorCode)?.errorCode
          : "";
        const status = errorCode || error.status || `HTTP_${response.getResponseCode()}`;
        failureReasons.add(status);
        if (status === "UNREGISTERED" || status === "NOT_FOUND")
          expiredRowIndexes.add(tokenRows[requestIndex].rowIndex);
      } catch (error) {
        failureReasons.add(`HTTP_${response.getResponseCode()}`);
        console.warn("Could not parse a Firebase send error.", error);
      }
    });
  }
  if (expiredRowIndexes.size) {
    const expiredTokens = new Set(
      Array.from(expiredRowIndexes).map((rowIndex) =>
        String(tokenRows.find((row) => row.rowIndex === rowIndex)?.token || ""),
      ),
    );
    withScriptLock_(() => {
      const currentLastRow = sheet.getLastRow();
      const currentRows = currentLastRow >= 2
        ? sheet.getRange(2, 1, currentLastRow - 1, 1).getValues()
        : [];
      const currentIndexes = currentRows
        .map((row, index) =>
          expiredTokens.has(String(row[0])) ? index + 2 : 0,
        )
        .filter(Boolean)
        .sort((left, right) => right - left);
      currentIndexes.forEach((rowIndex) => sheet.deleteRow(rowIndex));
    });
  }
  console.info(
    "Global notification sent by " + String(adminEmail || "") +
      ": " + sentCount + " delivered, " + failedCount + " failed.",
  );
  return {
    success: sentCount > 0 || failedCount === 0,
    sentCount: sentCount,
    failedCount: failedCount,
    failureReasons: Array.from(failureReasons).sort(),
    code: sentCount === 0 ? "PUSH_DELIVERY_FAILED" : "",
    message: failedCount && sentCount === 0
      ? "تعذر تسليم الرسالة إلى أي جهاز."
      : "",
  };
}

function installAttendanceOpenNotificationTrigger() {
  const handler = "checkAttendanceOpenAndNotify_";
  const existing = ScriptApp.getProjectTriggers().some(
    (trigger) => trigger.getHandlerFunction() === handler,
  );
  if (!existing) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(1).create();
  }
  return { success: true, alreadyInstalled: existing };
}

function checkAttendanceOpenAndNotify_() {
  const now = new Date();
  const settings = getSettings();
  const occurrence = meetingOccurrenceAt_(now, settings);
  if (!occurrence) return { success: true, sentCount: 0, skipped: true };

  const properties = getTestScriptProperties_();
  const stateKey = ATTENDANCE_OPEN_NOTIFICATION_STATE_KEY_;
  const claim = withScriptLock_(() => {
    let state = null;
    const savedState = properties.getProperty(stateKey);
    if (savedState) {
      try {
        state = JSON.parse(savedState);
      } catch (error) {
        console.warn("Could not parse attendance notification state.", error);
      }
    }
    if (state?.sessionDate === occurrence.dateKey && state.status === "sent")
      return { claimed: false };
    if (
      state?.sessionDate === occurrence.dateKey &&
      state.status === "sending" &&
      now.getTime() - Number(state.startedAt) < 10 * 60 * 1000
    ) return { claimed: false };
    properties.setProperty(stateKey, JSON.stringify({
      sessionDate: occurrence.dateKey,
      status: "sending",
      startedAt: now.getTime(),
    }));
    return { claimed: true };
  });
  if (claim.success === false) return claim;
  if (!claim.claimed) return { success: true, sentCount: 0, skipped: true };

  let result;
  try {
    result = sendGlobalNotification_(
      "Attendance is open now.",
      "attendance-window-trigger",
      "Attendance is open",
      "currentAttendeesView",
    );
  } catch (error) {
    withScriptLock_(() => properties.deleteProperty(stateKey));
    throw error;
  }
  withScriptLock_(() => {
    if (result.success && result.sentCount > 0) {
      properties.setProperty(stateKey, JSON.stringify({
        sessionDate: occurrence.dateKey,
        status: "sent",
      }));
    } else {
      properties.deleteProperty(stateKey);
    }
  });
  if (!result.success || result.failedCount) {
    console.warn(
      "Attendance-open notification delivery was incomplete.",
      result.code || "",
      result.sentCount || 0,
      result.failedCount || 0,
      result.failureReasons || [],
    );
  }
  return result;
}

const OFFLINE_EVENT_PROPERTY_PREFIX_ = "OFFLINE_EVENT_";

function pruneOfflineEventProperties_(properties, now) {
  const expirationTime = now - 7 * 24 * 60 * 60 * 1000;
  const propertyValues = properties.getProperties();
  Object.keys(propertyValues).forEach((key) => {
    if (!key.startsWith(OFFLINE_EVENT_PROPERTY_PREFIX_)) return;
    const record = JSON.parse(propertyValues[key]);
    const recordedAt = Date.parse(record.timestamp);
    if (!Number.isFinite(recordedAt)) {
      throw new Error("Invalid offline event record timestamp.");
    }
    if (recordedAt < expirationTime) properties.deleteProperty(key);
  });
}

function syncOfflineEvents_(events, adminEmail) {
  if (!Array.isArray(events) || events.length === 0 || events.length > 20) {
    return {
      success: false,
      code: "INVALID_OFFLINE_BATCH",
      message: "دفعة المزامنة غير صالحة.",
    };
  }

  const results = [];
  let didPruneEventProperties = false;
  for (const event of events) {
    const eventId = String((event && event.eventId) || "");
    const timestamp = new Date((event && event.timestamp) || "");
    const now = Date.now();
    if (
      event &&
      event.queuedBy &&
      String(event.queuedBy).toLowerCase().trim() !==
        adminEmail.toLowerCase().trim()
    ) {
      results.push({
        eventId: eventId,
        status: "rejected",
        code: "OFFLINE_ACCOUNT_MISMATCH",
        message: "سجّل الدخول بالحساب الذي حفظ هذا الإجراء لمزامنته.",
      });
      continue;
    }
    if (
      !/^[A-Za-z0-9_-]{16,80}$/.test(eventId) ||
      isNaN(timestamp.getTime()) ||
      timestamp.getTime() > now + 5 * 60 * 1000 ||
      timestamp.getTime() < now - 7 * 24 * 60 * 60 * 1000
    ) {
      results.push({
        eventId: eventId,
        status: "rejected",
        code: "INVALID_OFFLINE_EVENT",
        message: "تعذر مزامنة حدث قديم أو غير صالح.",
      });
      continue;
    }

    const propertyKey = OFFLINE_EVENT_PROPERTY_PREFIX_ + eventId;
    const claim = withScriptLock_(() => {
      const properties = getTestScriptProperties_();
      if (!didPruneEventProperties) {
        pruneOfflineEventProperties_(properties, now);
        didPruneEventProperties = true;
      }
      const existingRecord = properties.getProperty(propertyKey);
      if (existingRecord) {
        const record = JSON.parse(existingRecord);
        if (record.status === "COMPLETE") {
          const failedResult = record.result &&
            (record.result.success === false || record.result.kind === "error");
          if (!failedResult) return { status: "complete", result: record.result || null };
        } else if (record.status === "PENDING") {
          return { status: "pending" };
        }
      }
      properties.setProperty(
        propertyKey,
        JSON.stringify({ status: "PENDING", timestamp: timestamp.toISOString() }),
      );
      return { status: "claimed" };
    });

    if (!claim || claim.success === false) {
      results.push({
        eventId: eventId,
        status: "pending",
        code: "SERVER_BUSY",
      });
      break;
    }
    if (claim.status === "complete") {
      results.push({
        eventId: eventId,
        status: "complete",
        result: claim.result,
      });
      continue;
    }
    if (claim.status === "pending") {
      results.push({ eventId: eventId, status: "pending" });
      break;
    }

    let eventResult;
    try {
      if (event.type === "scan" && event.qrText) {
        eventResult = withScriptLock_(() =>
          processScan(event.qrText, adminEmail, timestamp),
        );
      } else if (event.type === "add_student" && event.name) {
        eventResult = saveStudentAndGenerateCard_(event.name, adminEmail, {
          timestamp: timestamp,
          attendIfOpen: event.attendIfOpen === true,
          birthdate: event.birthdate,
          phone: event.phone,
        });
      } else {
        eventResult = {
          success: false,
          code: "INVALID_OFFLINE_EVENT",
          message: "نوع حدث المزامنة غير صالح.",
        };
      }
    } catch (error) {
      eventResult = {
        success: false,
        code: "OFFLINE_SYNC_FAILED",
        message: "تعذر مزامنة هذا الحدث.",
      };
    }

    const failed = eventResult.success === false || eventResult.kind === "error";
    const savedResult = withScriptLock_(() => {
      getTestScriptProperties_().setProperty(
        propertyKey,
        JSON.stringify({
          status: failed ? "FAILED" : "COMPLETE",
          timestamp: timestamp.toISOString(),
          result: eventResult,
        }),
      );
      return true;
    });
    results.push({
      eventId: eventId,
      status: savedResult ? "complete" : "pending",
      result: eventResult,
    });
    if (failed) break;
  }
  return { success: true, results: results };
}

function authorizationDenied_() {
  return {
    success: false,
    code: "AUTH_DENIED",
    message: "الحساب غير مصرح له باستخدام النظام.",
  };
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    return callback();
  } catch (error) {
    if (!locked) {
      return {
        success: false,
        code: "SERVER_BUSY",
        message: "الخادم مشغول حالياً، يرجى المحاولة بعد قليل.",
      };
    }
    throw error;
  } finally {
    if (locked) lock.releaseLock();
  }
}

function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== "string") {
    return {
      success: false,
      code: "AUTH_REQUIRED",
      message: "يرجى تسجيل الدخول مجدداً.",
    };
  }

  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    idToken,
  );
  const cacheKey =
    "id_token_" + Utilities.base64EncodeWebSafe(digest).replace(/=+$/, "");
  const cache = CacheService.getScriptCache();
  const cachedIdentity = cache.get(cacheKey);
  if (cachedIdentity) {
    const identity = JSON.parse(cachedIdentity);
    if (identity.expiresAt > Math.floor(Date.now() / 1000))
      return { success: true, email: identity.email };
  }

  try {
    const response = UrlFetchApp.fetch(
      "https://oauth2.googleapis.com/tokeninfo?id_token=" +
        encodeURIComponent(idToken),
      { muteHttpExceptions: true },
    );
    if (response.getResponseCode() !== 200) throw new Error("Invalid token");

    const tokenInfo = JSON.parse(response.getContentText());
    const expiresAt = Number(tokenInfo.exp);
    const email = String(tokenInfo.email || "")
      .toLowerCase()
      .trim();
    const verifiedEmail =
      tokenInfo.email_verified === true || tokenInfo.email_verified === "true";
    const validIssuer =
      tokenInfo.iss === "accounts.google.com" ||
      tokenInfo.iss === "https://accounts.google.com";
    if (
      tokenInfo.aud !== getRequiredScriptProperty_("GOOGLE_CLIENT_ID") ||
      !validIssuer ||
      !verifiedEmail ||
      !email ||
      expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error("Invalid token claims");
    }

    cache.put(
      cacheKey,
      JSON.stringify({ email: email, expiresAt: expiresAt }),
      Math.min(300, expiresAt - Math.floor(Date.now() / 1000)),
    );
    return { success: true, email: email };
  } catch (error) {
    return {
      success: false,
      code: "AUTH_INVALID",
      message: "تعذر التحقق من تسجيل الدخول. سجّل الدخول مجدداً.",
    };
  }
}

// =========================================================================
// 🔒 Admins & Permissions
// =========================================================================
function loadAdminsMap_() {
  if (cachedAdminsMap_) return cachedAdminsMap_;
  const map = new Map();
  try {
    const sheet =
      getTestSpreadsheet_().getSheetByName("Admins");
    if (sheet) {
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        const email = data[i][0]
          ? data[i][0].toString().toLowerCase().trim()
          : "";
        const name = data[i][1] ? data[i][1].toString().trim() : "";
        if (email) map.set(email, name || email);
      }
    }
  } catch (e) {}
  cachedAdminsMap_ = map;
  return map;
}

function isEmailAllowed(email) {
  if (!email) return false;
  return loadAdminsMap_().has(email.toString().toLowerCase().trim());
}

function getAdminNameByEmail(email) {
  if (!email) return "خادم عام";
  const cleanEmail = email.toLowerCase().trim();
  return loadAdminsMap_().get(cleanEmail) || cleanEmail;
}

function isSpreadsheetOwner_(email) {
  if (!email) return false;
  try {
    const ownerEmail = getTestSpreadsheet_()
      .getOwner()
      .getEmail();
    return String(ownerEmail || "").toLowerCase().trim() ===
      String(email).toLowerCase().trim();
  } catch (error) {
    return false;
  }
}

function getAdminsData() {
  const admins = [];
  try {
    const ownerEmail = getTestSpreadsheet_()
      .getOwner()
      .getEmail();
    if (ownerEmail)
      admins.push({
        email: ownerEmail.toLowerCase().trim(),
        name: getAdminNameByEmail(ownerEmail),
        isOwner: true,
      });

    const sheet =
      getTestSpreadsheet_().getSheetByName("Admins");
    if (sheet) {
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        const email = data[i][0]
          ? data[i][0].toString().toLowerCase().trim()
          : "";
        const name = data[i][1] ? data[i][1].toString().trim() : "";
        if (email && email !== ownerEmail.toLowerCase().trim()) {
          admins.push({ email: email, name: name || email, isOwner: false });
        }
      }
    }
  } catch (e) {}
  return admins;
}

function addAdmin(email, name, password) {
  if (!verifySettingsPassword(password))
    return { success: false, message: "❌ كلمة المرور غير صحيحة" };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim()))
    return { success: false, message: "⚠️ بريد إلكتروني غير صالح" };
  const cleanName = String(name || "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanName.length > 100 || cleanName.startsWith("="))
    return {
      success: false,
      code: "INVALID_NAME",
      message: "يجب أن يكون الاسم صالحاً وألا يتجاوز 100 حرف.",
    };
  try {
    let ss = getTestSpreadsheet_();
    let sheet = ss.getSheetByName("Admins");
    if (!sheet) {
      sheet = ss.insertSheet("Admins");
      sheet.getRange(1, 1, 1, 2).setValues([["Email", "Name"]]);
    }
    const data = sheet.getDataRange().getValues();
    const cleanEmail = email.toLowerCase().trim();
    for (let i = 1; i < data.length; i++) {
      if (
        data[i][0] &&
        data[i][0].toString().toLowerCase().trim() === cleanEmail
      ) {
        return { success: false, message: "⚠️ هذا الخادم مسجل بالفعل" };
      }
    }
    sheet.appendRow([cleanEmail, cleanName || cleanEmail]);
    cachedAdminsMap_ = null;
    return {
      success: true,
      message: "✅ تم إضافة الخادم بنجاح",
      admins: getAdminsData(),
    };
  } catch (e) {
    return {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر إتمام الطلب. حاول مرة أخرى.",
    };
  }
}

function deleteAdmin(email, password) {
  if (!verifySettingsPassword(password))
    return { success: false, message: "❌ كلمة المرور غير صحيحة" };
  try {
    let ss = getTestSpreadsheet_();
    let sheet = ss.getSheetByName("Admins");
    if (!sheet) return { success: false, message: "شيت Admins غير موجود" };
    const data = sheet.getDataRange().getValues();
    const cleanEmail = email.toLowerCase().trim();
    let deleted = false;
    for (let i = data.length - 1; i >= 1; i--) {
      if (
        data[i][0] &&
        data[i][0].toString().toLowerCase().trim() === cleanEmail
      ) {
        sheet.deleteRow(i + 1);
        deleted = true;
      }
    }
    if (deleted) {
      cachedAdminsMap_ = null;
      return {
        success: true,
        message: "✅ تم حذف الخادم بنجاح",
        admins: getAdminsData(),
      };
    }
    return { success: false, message: "❌ لم يتم العثور على الخادم" };
  } catch (e) {
    return {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر إتمام الطلب. حاول مرة أخرى.",
    };
  }
}

function updateAdminProfile(email, newName, password) {
  if (!verifySettingsPassword(password))
    return { success: false, message: "❌ كلمة المرور غير صحيحة" };
  const cleanName = String(newName || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanName || cleanName.length > 100 || cleanName.startsWith("="))
    return {
      success: false,
      code: "INVALID_NAME",
      message: "يرجى إدخال اسم لا يتجاوز 100 حرف.",
    };
  try {
    let ss = getTestSpreadsheet_();
    let sheet = ss.getSheetByName("Admins");
    if (!sheet) {
      sheet = ss.insertSheet("Admins");
      sheet.getRange(1, 1, 1, 2).setValues([["Email", "Name"]]);
    }
    const data = sheet.getDataRange().getValues();
    const cleanEmail = email.toLowerCase().trim();
    let found = false;
    for (let i = 1; i < data.length; i++) {
      if (
        data[i][0] &&
        data[i][0].toString().toLowerCase().trim() === cleanEmail
      ) {
        sheet.getRange(i + 1, 2).setValue(cleanName);
        found = true;
      }
    }
    if (!found) {
      sheet.appendRow([cleanEmail, cleanName]);
    }
    cachedAdminsMap_ = null;
    return {
      success: true,
      message: "✅ تم تحديث اسم الخادم بنجاح",
      name: cleanName,
    };
  } catch (e) {
    return {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر إتمام الطلب. حاول مرة أخرى.",
    };
  }
}

// =========================================================================
// ⚙️ Settings Functions
// =========================================================================
function getSettingsSheet_() {
  const ss = getTestSpreadsheet_();
  let sheet = ss.getSheetByName(SETTINGS_SHEET_NAME);
  if (!sheet) {
    const initialPassword = getRequiredScriptProperty_(
      INITIAL_SETTINGS_PASSWORD_PROPERTY,
    );
    if (initialPassword.length < 12) {
      throw new Error(
        "INITIAL_SETTINGS_PASSWORD must contain at least 12 characters",
      );
    }
    sheet = ss.insertSheet(SETTINGS_SHEET_NAME);
    sheet.getRange(1, 1, 6, 2).setValues([
      ["Key", "Value"],
      ["StartTime", DEFAULT_SETTINGS.startTime],
      ["EndTime", DEFAULT_SETTINGS.endTime],
      ["AcceptedDelay", DEFAULT_SETTINGS.acceptedDelay],
      ["Password", initialPassword],
      ["AllowedDays", DEFAULT_SETTINGS.allowedDays.join(",")],
    ]);
  }
  return sheet;
}

function getSettings() {
  if (cachedSettings_) return cachedSettings_;
  const sheet = getSettingsSheet_();
  const data = sheet.getDataRange().getValues();
  const settings = Object.assign({}, DEFAULT_SETTINGS);
  let hasSavedPassword = false;

  for (let i = 1; i < data.length; i++) {
    const key = data[i][0] ? data[i][0].toString().trim() : "";
    const value = data[i][1];
    if (key === "StartTime" && value)
      settings.startTime = value.toString().trim();
    if (key === "EndTime" && value) settings.endTime = value.toString().trim();
    if (key === "AcceptedDelay" && value !== "" && value !== null)
      settings.acceptedDelay = Number(value);
    if (key === "Password" && value !== "" && value !== null) {
      settings.password = String(value).trim();
      hasSavedPassword = true;
    }
    if (
      key === "AllowedDays" &&
      value !== "" &&
      value !== null &&
      value !== undefined
    ) {
      const parsedDays = value
        .toString()
        .split(",")
        .map((d) => parseInt(d.trim(), 10))
        .filter((d) => !isNaN(d) && d >= 0 && d <= 6);
      if (parsedDays.length > 0) settings.allowedDays = parsedDays;
    }
  }
  if (!hasSavedPassword) {
    settings.password = getRequiredScriptProperty_(
      INITIAL_SETTINGS_PASSWORD_PROPERTY,
    );
  }
  cachedSettings_ = settings;
  return settings;
}

function getPublicSettings_() {
  const { password, ...publicSettings } = getSettings();
  return publicSettings;
}

function verifySettingsPassword(password) {
  const settings = getSettings();
  return (
    String(password || "").trim() === String(settings.password || "").trim()
  );
}

function saveSettings(
  password,
  startTime,
  endTime,
  acceptedDelay,
  newPassword,
  allowedDays,
) {
  try {
    if (
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(startTime || "")) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(endTime || ""))
    ) {
      return {
        success: false,
        code: "INVALID_SCHEDULE",
        message: "يرجى إدخال مواعيد صحيحة.",
      };
    }
    const delay = Number(acceptedDelay);
    if (newPassword && String(newPassword).trim().length < 8) {
      return {
        success: false,
        code: "PASSWORD_TOO_SHORT",
        message: "يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.",
      };
    }
    if (newPassword && !/^\d+$/.test(String(newPassword).trim())) {
      return {
        success: false,
        code: "PASSWORD_DIGITS_ONLY",
        message: "يجب أن تتكون كلمة المرور الجديدة من أرقام فقط.",
      };
    }
    const days = Array.isArray(allowedDays)
      ? [
          ...new Set(
            allowedDays
              .map(Number)
              .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
          ),
        ]
      : [];
    if (
      !Number.isInteger(delay) ||
      delay < 0 ||
      delay > 240 ||
      days.length === 0
    ) {
      return {
        success: false,
        code: "INVALID_SCHEDULE",
        message: "تحقق من مدة السماح واختر يوماً واحداً على الأقل.",
      };
    }
    const current = getSettings();
    if (String(password).trim() !== String(current.password).trim()) {
      return { success: false, message: "❌ كلمة المرور الحالية غير صحيحة" };
    }
    const sheet = getSettingsSheet_();
    const data = sheet.getDataRange().getValues();
    let foundAllowedDaysRow = false;
    for (let i = 1; i < data.length; i++) {
      const key = data[i][0] ? data[i][0].toString().trim() : "";
      if (key === "StartTime") sheet.getRange(i + 1, 2).setValue(startTime);
      if (key === "EndTime") sheet.getRange(i + 1, 2).setValue(endTime);
      if (key === "AcceptedDelay") sheet.getRange(i + 1, 2).setValue(delay);
      if (
        key === "Password" &&
        newPassword &&
        String(newPassword).trim() !== ""
      ) {
        sheet.getRange(i + 1, 2).setValue(String(newPassword).trim());
      }
      if (key === "AllowedDays") {
        sheet.getRange(i + 1, 2).setValue(days.join(","));
        foundAllowedDaysRow = true;
      }
    }
    if (!foundAllowedDaysRow) sheet.appendRow(["AllowedDays", days.join(",")]);
    cachedSettings_ = null;
    return { success: true, message: "✅ تم حفظ الإعدادات بنجاح" };
  } catch (e) {
    return {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر إتمام الطلب. حاول مرة أخرى.",
    };
  }
}

// =========================================================================
// 📁 Card Sharing & Migration
// =========================================================================
function searchCardForShare(name, sharingState) {
  if (!name) return { status: "error", message: "الاسم فارغ" };
  const ss = getTestSpreadsheet_();
  const rosterSheet = ss.getSheetByName("Roster");
  if (!rosterSheet) return { status: "no_match" };
  ensureRosterSchema_(rosterSheet);

  const lastRow = rosterSheet.getLastRow();
  const data =
    lastRow >= 2 ? rosterSheet.getRange(2, 1, lastRow - 1, 6).getValues() : [];
  const cleanInput = normalizeName_(name);
  let matches = [];

  for (let i = 0; i < data.length && matches.length < 5; i++) {
    if (!data[i][0] || !data[i][1] || String(data[i][5] || "").toLowerCase() === "inactive") continue;
    let rowId = data[i][0].toString().trim();
    let rowName = data[i][1].toString().trim();
    let rowUrl = data[i][4] ? data[i][4].toString().trim() : "";

    if (normalizeName_(rowName).includes(cleanInput)) {
      let isNew = false;
      let fileId = "";
      let updatedAt = 0;
      if (rowUrl) {
        let matchId = rowUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
        if (matchId && matchId[1]) {
          fileId = matchId[1];
          try {
            let file = DriveApp.getFileById(fileId);
            updatedAt = file.getLastUpdated().getTime();
            let parents = file.getParents();
            while (parents.hasNext()) {
              if (
                parents.next().getId() ===
                getRequiredScriptProperty_("NEW_CARDS_FOLDER_ID")
              ) {
                isNew = true;
                break;
              }
            }
          } catch (e) {}
        }
      }
      matches.push({
        id: rowId,
        name: rowName,
        phone: String(data[i][3] || ""),
        driveUrl: rowUrl,
        fileId: fileId,
        isNew: isNew,
        updatedAt: updatedAt,
      });
    }
  }
  if (sharingState === "shared") {
    matches = matches.filter((match) => !match.isNew);
  } else if (sharingState === "unshared") {
    matches = matches.filter((match) => match.isNew);
  }
  matches.sort((left, right) => right.updatedAt - left.updatedAt);
  matches.forEach((match) => delete match.updatedAt);
  return matches.length > 0
    ? { status: "success", matches: matches }
    : { status: "no_match" };
}

function shareAndMoveCard(fileId) {
  if (!fileId) return { success: false };
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(String(fileId))) {
      return {
        success: false,
        code: "INVALID_CARD",
        message: "معرّف البطاقة غير صالح.",
      };
    }
    const rosterSheet =
      getTestSpreadsheet_().getSheetByName("Roster");
    if (!rosterSheet || rosterSheet.getLastRow() < 2) {
      return {
        success: false,
        code: "INVALID_CARD",
        message: "لم يتم العثور على البطاقة في سجل المخدومين.",
      };
    }
    const rosterCards = rosterSheet
      .getRange(2, 5, rosterSheet.getLastRow() - 1, 1)
      .getValues();
    const isRegisteredCard = rosterCards.some((row) => {
      const match = String(row[0] || "").match(/\/d\/([A-Za-z0-9_-]+)/);
      return match && match[1] === String(fileId);
    });
    if (!isRegisteredCard) {
      return {
        success: false,
        code: "INVALID_CARD",
        message: "لم يتم العثور على البطاقة في سجل المخدومين.",
      };
    }
    let file = DriveApp.getFileById(fileId);
    let mainFolder = DriveApp.getFolderById(
      getRequiredScriptProperty_("ACTIVE_CARDS_FOLDER_ID"),
    );
    let parents = file.getParents();
    let wasNew = false;
    while (parents.hasNext()) {
      let p = parents.next();
      if (p.getId() === getRequiredScriptProperty_("NEW_CARDS_FOLDER_ID")) {
        wasNew = true;
        p.removeFile(file);
      }
    }
    mainFolder.addFile(file);
    return { success: true };
  } catch (e) {
    return {
      success: false,
      code: "SERVER_ERROR",
      message: "تعذر نقل البطاقة. تحقق من صلاحيات Drive وحاول مجدداً.",
    };
  }
}

// =========================================================================
// ⏱️ Attendance & Processing functions
// =========================================================================
function computeDelayMinutes_(checkinDate, settings) {
  const parts = settings.startTime.split(":");
  const deadline = new Date(checkinDate);
  deadline.setHours(
    parseInt(parts[0], 10) || 0,
    (parseInt(parts[1], 10) || 0) + (Number(settings.acceptedDelay) || 0),
    0,
    0,
  );
  const diffMs = checkinDate.getTime() - deadline.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 60000);
}

function formatDuration_(totalMinutes) {
  const minutes = Math.round(totalMinutes);
  if (minutes < 60) return minutes + " دقيقة";
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? hours + " ساعة" : hours + " ساعة و" + rem + " دقيقة";
}

function recordDelay_(id, name, delayMinutes, checkinDate, adminName) {
  if (!delayMinutes || delayMinutes <= 0) return;
  const ss = getTestSpreadsheet_();
  let detailsSheet = ss.getSheetByName(DELAY_DETAILS_SHEET_NAME);
  if (!detailsSheet) {
    detailsSheet = ss.insertSheet(DELAY_DETAILS_SHEET_NAME);
    detailsSheet
      .getRange(1, 1, 1, 6)
      .setValues([["ID", "Name", "Attendance Date", "Check-in Time", "Delay Minutes", "Recorded By"]]);
  }
  const attendanceDate =
    checkinDate && typeof checkinDate.getTime === "function"
      ? checkinDate
      : new Date();
  detailsSheet.appendRow([
    id,
    name,
    new Date(attendanceDate.getFullYear(), attendanceDate.getMonth(), attendanceDate.getDate()),
    attendanceDate,
    delayMinutes,
    adminName || "",
  ]);

  let sheet = ss.getSheetByName(DELAYS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(DELAYS_SHEET_NAME);
    sheet
      .getRange(1, 1, 1, 5)
      .setValues([
        [
          "ID",
          "Name",
          "Total Delay (Minutes)",
          "Times Late",
          "Total Delay (Formatted)",
        ],
      ]);
  }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === id.toString().trim()) {
      const curTot = Number(data[i][2]) || 0;
      const curCnt = Number(data[i][3]) || 0;
      const newTot = curTot + delayMinutes;
      sheet
        .getRange(i + 1, 3, 1, 3)
        .setValues([[newTot, curCnt + 1, formatDuration_(newTot)]]);
      return;
    }
  }
  sheet.appendRow([id, name, delayMinutes, 1, formatDuration_(delayMinutes)]);
}

function isAttendanceTimeAllowed() {
  return isAttendanceTimeAllowedAt_(new Date(), getSettings());
}

function attendanceTimeParts_(date) {
  const spreadsheet = getTestSpreadsheet_();
  const timeZone =
    spreadsheet && spreadsheet.getSpreadsheetTimeZone
      ? spreadsheet.getSpreadsheetTimeZone()
      : Session.getScriptTimeZone();
  const parts = Utilities.formatDate(date, timeZone, "yyyy-MM-dd|HH|mm|u").split("|");
  return {
    dateKey: parts[0],
    day: Number(parts[3]) % 7,
    minute: Number(parts[1]) * 60 + Number(parts[2]),
  };
}

function previousAttendanceDateKey_(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const previousDate = new Date(Date.UTC(year, month - 1, day - 1));
  return [
    previousDate.getUTCFullYear(),
    String(previousDate.getUTCMonth() + 1).padStart(2, "0"),
    String(previousDate.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function meetingOccurrenceAt_(date, settings) {
  const local = attendanceTimeParts_(date);
  const [startHour, startMinute] = settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = settings.endTime.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end <= start) end += 24 * 60;
  const candidates = [
    { dateKey: local.dateKey, day: local.day, minute: local.minute },
    {
      dateKey: previousAttendanceDateKey_(local.dateKey),
      day: (local.day + 6) % 7,
      minute: local.minute + 24 * 60,
    },
  ];
  return candidates.find((candidate) =>
    settings.allowedDays.indexOf(candidate.day) !== -1 &&
    candidate.minute >= start &&
    candidate.minute <= end + 60,
  ) || null;
}

function isAttendanceTimeAllowedAt_(date, settings) {
  const occurrence = meetingOccurrenceAt_(date, settings);
  if (!occurrence) return false;
  const [startHour, startMinute] = settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = settings.endTime.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end <= start) end += 24 * 60;
  return occurrence.minute <= end;
}

function isCheckoutAllowed(checkoutDate, settings) {
  const occurrence = meetingOccurrenceAt_(checkoutDate, settings);
  if (!occurrence) return false;
  const [startHour, startMinute] = settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = settings.endTime.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end <= start) end += 24 * 60;
  return occurrence.minute >= end - 30 && occurrence.minute <= end + 60;
}

function isCurrentAttendanceWindowOpen_(date, settings) {
  return Boolean(meetingOccurrenceAt_(date, settings));
}

function attendanceWindowCloseReason_(date, settings) {
  const local = attendanceTimeParts_(date);
  const [startHour, startMinute] = settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = settings.endTime.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  if (
    end <= start &&
    settings.allowedDays.indexOf((local.day + 6) % 7) !== -1 &&
    local.minute > end + 60
  ) return "after_meeting";
  if (settings.allowedDays.indexOf(local.day) === -1) return "no_meeting_today";
  return local.minute < start ? "before_meeting" : "after_meeting";
}

function attendanceSessionDateKey_(date, settings) {
  const occurrence = meetingOccurrenceAt_(date, settings);
  return occurrence ? occurrence.dateKey : attendanceTimeParts_(date).dateKey;
}

function getAttendanceWindow_() {
  const now = new Date();
  const settings = getSettings();
  const windowOpen = isCurrentAttendanceWindowOpen_(now, settings);
  return {
    success: true,
    windowOpen: windowOpen,
    closeReason: windowOpen ? "" : attendanceWindowCloseReason_(now, settings),
    nextCheckMs: 30 * 1000,
  };
}

function getAttendanceContext_() {
  const now = new Date();
  const settings = getSettings();
  const spreadsheet = getTestSpreadsheet_();
  const sheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const lastRow = sheet ? sheet.getLastRow() : 0;
  const rows = sheet && lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, 8).getValues()
    : [];
  const sessionDate = attendanceSessionDateKey_(now, settings);
  const attendance = [];
  rows.forEach((row) => {
    if (
      !row[0] ||
      row[7] === "Cancelled" ||
      !(row[2] instanceof Date) ||
      attendanceSessionDateKey_(row[2], settings) !== sessionDate
    ) return;
    const id = String(row[0]).trim();
    attendance.push({
      id: id,
      qrId: encryptId(id),
      name: String(row[1] || ""),
      checkinTime: row[2].getTime(),
      checkoutTime: row[4] instanceof Date ? row[4].getTime() : null,
      checkedOut: Boolean(row[5]),
    });
  });
  return {
    success: true,
    serverTimestamp: now.getTime(),
    sessionDate: sessionDate,
    spreadsheetTimeZone: spreadsheet.getSpreadsheetTimeZone
      ? spreadsheet.getSpreadsheetTimeZone()
      : Session.getScriptTimeZone(),
    scriptTimeZone: Session.getScriptTimeZone(),
    settings: getPublicSettings_(),
    attendance: attendance,
  };
}

function getCurrentAttendees_() {
  const now = new Date();
  const settings = getSettings();
  const spreadsheet = getTestSpreadsheet_();
  const checkinSheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const lastRow = checkinSheet ? checkinSheet.getLastRow() : 0;
  const rows = checkinSheet && lastRow >= 2
    ? checkinSheet.getRange(2, 1, lastRow - 1, 8).getValues()
    : [];
  const todayKey = attendanceSessionDateKey_(now, settings);
  const attendees = rows
    .filter((row) =>
      row[0] &&
      row[7] !== "Cancelled" &&
      row[2] instanceof Date &&
      attendanceDateKey_(row[2]) === todayKey &&
      !row[4],
    )
    .map((row) => ({
      id: String(row[0]).trim(),
      name: String(row[1] || ""),
      checkinTime: row[2],
      checkedInBy: String(row[3] || ""),
    }));
  return {
    success: true,
    date: todayKey,
    windowOpen: isCurrentAttendanceWindowOpen_(now, settings),
    closeReason: isCurrentAttendanceWindowOpen_(now, settings)
      ? ""
      : attendanceWindowCloseReason_(now, settings),
    checkoutOpen: isCheckoutAllowed(now, settings),
    attendees: attendees,
  };
}

/*
 * Keep this section's time comparisons anchored to the spreadsheet's timezone.
 */

function getAttendanceAuditSheet_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName("Attendance Audit");
  if (!sheet) {
    sheet = spreadsheet.insertSheet("Attendance Audit");
  }
  const headers = [[
    "ID",
    "Name",
    "Check-in Time",
    "Action At",
    "Action By",
    "Action",
    "Details",
  ]];
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, 7).setValues(headers);
  } else if (sheet.getLastColumn() < 7) {
    sheet.getRange(1, 1, 1, 7).setValues(headers);
  }
  return sheet;
}

function appendAttendanceAudit_(spreadsheet, record, action, details, adminEmail, actionAt) {
  getAttendanceAuditSheet_(spreadsheet).appendRow([
    String(record[0]),
    String(record[1] || ""),
    record[2] || "",
    actionAt,
    getAdminNameByEmail(adminEmail),
    action,
    details || "",
  ]);
}

function checkoutAttendance_(id, adminEmail, emergencyReason, emergency) {
  const cleanId = String(id || "").trim();
  const reason = String(emergencyReason || "").replace(/\s+/g, " ").trim();
  if (emergency && (reason.length < 5 || reason.length > 500)) {
    return {
      kind: "error",
      code: "INVALID_EMERGENCY_REASON",
      message: "يجب إدخال سبب من 5 إلى 500 حرف.",
    };
  }
  const spreadsheet = getTestSpreadsheet_();
  const sheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const lastRow = sheet ? sheet.getLastRow() : 0;
  if (!cleanId || lastRow < 2) {
    return { kind: "error", code: "CHECKIN_NOT_FOUND", message: "لا يوجد حضور نشط لهذا الشخص." };
  }

  const now = new Date();
  const settings = getSettings();
  if (emergency) {
    if (!isCurrentAttendanceWindowOpen_(now, settings)) {
      return {
        kind: "error",
        code: "ATTENDANCE_WINDOW_CLOSED",
        message: "إدارة الحضور غير متاحة خارج وقت الاجتماع.",
      };
    }
  } else if (!isCheckoutAllowed(now, settings)) {
    return {
      kind: "error",
      code: "CHECKOUT_WINDOW_CLOSED",
      message: "وقت الانصراف الرسمي غير مفتوح حالياً.",
    };
  }

  const rows = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
  const todayKey = attendanceSessionDateKey_(now, settings);
  const index = rows.findIndex((row) =>
    String(row[0] || "").trim() === cleanId &&
    row[7] !== "Cancelled" &&
    row[2] instanceof Date &&
    attendanceDateKey_(row[2]) === todayKey &&
    !row[4],
  );
  if (index === -1) {
    return { kind: "error", code: "CHECKIN_NOT_FOUND", message: "لا يوجد حضور نشط لهذا الشخص." };
  }

  const record = rows[index];
  const delayMinutes = Number(record[6]) > 0
    ? Number(record[6])
    : parseDelayMinutes_(record[6]);
  const delayText = delayMinutes > 0 ? formatDuration_(delayMinutes) : "";
  sheet.getRange(index + 2, 5, 1, 2).setValues([[
    now,
    getAdminNameByEmail(adminEmail),
  ]]);
  setAttendanceMark_(
    spreadsheet.getSheetByName("Attendance"),
    cleanId,
    now,
    delayMinutes > 0 ? "+ " + delayText : "++",
  );
  appendAttendanceAudit_(
    spreadsheet,
    record,
    emergency ? "Emergency check-out" : "Check-out",
    emergency ? reason : delayText,
    adminEmail,
    now,
  );

  if (emergency) {
    let emergencySheet = spreadsheet.getSheetByName("Emergency Check-out");
    if (!emergencySheet) {
      emergencySheet = spreadsheet.insertSheet("Emergency Check-out");
      emergencySheet.getRange(1, 1, 1, 6).setValues([[
        "ID",
        "Name",
        "Check-in Time",
        "Check-out Time",
        "Reason",
        "Recorded By",
      ]]);
    }
    emergencySheet.appendRow([
      cleanId,
      record[1],
      record[2],
      now,
      reason,
      getAdminNameByEmail(adminEmail),
    ]);
  }
  return {
    kind: "out",
    id: cleanId,
    name: String(record[1] || ""),
    message: "تم تسجيل الانصراف.",
  };
}

function parseDelayMinutes_(value) {
  const text = String(value || "").trim();
  if (!text) return 0;
  const hours = Number((text.match(/(\d+)\s*ساعة/) || [])[1]) || 0;
  const minutes = Number((text.match(/(\d+)\s*دقيقة/) || [])[1]) || 0;
  if (hours || minutes) return hours * 60 + minutes;
  const number = Number(text.match(/\d+/)?.[0]) || 0;
  return number;
}

function setAttendanceMark_(sheet, id, date, mark) {
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 3) return;

  const dateHeaders = sheet.getRange(1, 3, 1, lastColumn - 2).getValues()[0];
  const columnIndex = dateHeaders.findIndex((header) => {
    return attendanceDateKey_(header) === attendanceDateKey_(date);
  });
  const targetRow = findExactRowIndexByValue_(sheet, 1, id, 2);
  if (targetRow !== -1 && columnIndex !== -1) {
    const attendanceMark = mark === "++"
      ? "++"
      : String(mark || "").startsWith("+")
        ? "+"
        : String(mark || "");
    const markRange = sheet.getRange(targetRow, columnIndex + 3);
    markRange.setValue(attendanceMark);
    if (typeof markRange.setBackground === "function") {
      markRange.setBackground(attendanceMarkColor_(attendanceMark));
    }
  }
}

function attendanceMarkColor_(mark) {
  if (mark === "++") return "#93c47d";
  if (String(mark || "").startsWith("+")) return "#f6b26b";
  if (mark === "-") return "#ffe599";
  return "#ffffff";
}

function parseAttendanceDate_(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    12,
  );
  return date.getFullYear() === Number(match[1]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[3])
    ? date
    : null;
}

function attendanceDateKey_(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return "";
  return attendanceTimeParts_(date).dateKey;
}

function getIndividualAttendance_(personId, fromDateValue, toDateValue) {
  const cleanId = String(personId || "").trim();
  const fromDate = parseAttendanceDate_(fromDateValue);
  const toDate = parseAttendanceDate_(toDateValue);
  if (!cleanId || cleanId.length > 120 || !fromDate || !toDate) {
    return {
      success: false,
      code: "INVALID_PERSON_ATTENDANCE_REQUEST",
      message: "يرجى اختيار شخص ونطاق تاريخ صالحين.",
    };
  }
  const fromDateKey = String(fromDateValue);
  const toDateKey = String(toDateValue);
  if (fromDateKey > toDateKey) {
    return {
      success: false,
      code: "INVALID_ATTENDANCE_RANGE",
      message: "يجب أن يكون تاريخ البداية قبل تاريخ النهاية أو مساوياً له.",
    };
  }

  const spreadsheet = getTestSpreadsheet_();
  const rosterSheet = spreadsheet.getSheetByName("Roster");
  const attendanceSheet = spreadsheet.getSheetByName("Attendance");
  if (!rosterSheet || !attendanceSheet || attendanceSheet.getLastColumn() < 3) {
    return {
      success: false,
      code: "ATTENDANCE_SHEETS_MISSING",
      message: "تعذر العثور على شيت الحضور أو قائمة المخدومين.",
    };
  }

  const rosterLastRow = rosterSheet.getLastRow();
  const rosterRows = rosterLastRow >= 2
    ? rosterSheet.getRange(2, 1, rosterLastRow - 1, 6).getValues()
    : [];
  const personRow = rosterRows.find((row) =>
    String(row[0] || "").trim() === cleanId &&
    String(row[5] || "").toLowerCase() !== "inactive"
  );
  if (!personRow || !personRow[1]) {
    return {
      success: false,
      code: "PERSON_NOT_FOUND",
      message: "لم يتم العثور على الشخص في القائمة النشطة.",
    };
  }

  const attendanceLastRow = attendanceSheet.getLastRow();
  const attendanceLastColumn = attendanceSheet.getLastColumn();
  const headers = attendanceSheet
    .getRange(1, 3, 1, attendanceLastColumn - 2)
    .getValues()[0];
  const latestMeetingDate = attendanceDateKey_(new Date());
  const attendanceDates = headers
    .map((header, index) => ({
      date: attendanceDateKey_(header),
      column: index + 2,
    }))
    .filter((entry) =>
      entry.date &&
      entry.date <= latestMeetingDate &&
      entry.date >= fromDateKey &&
      entry.date <= toDateKey
    );
  const attendanceRows = attendanceLastRow >= 2
    ? attendanceSheet
      .getRange(2, 1, attendanceLastRow - 1, attendanceLastColumn)
      .getValues()
    : [];
  const attendanceRow = attendanceRows.find((row) =>
    String(row[0] || "").trim() === cleanId
  ) || [];

  const checkinSheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const checkinLastRow = checkinSheet ? checkinSheet.getLastRow() : 0;
  const checkinRows = checkinSheet && checkinLastRow >= 2
    ? checkinSheet.getRange(2, 1, checkinLastRow - 1, 8).getValues()
    : [];
  const checkinsByDate = new Map();
  checkinRows.forEach((row) => {
    if (
      String(row[0] || "").trim() !== cleanId ||
      row[7] === "Cancelled" ||
      !(row[2] instanceof Date) ||
      !Number.isFinite(row[2].getTime())
    ) return;
    const date = attendanceDateKey_(row[2]);
    if (date >= fromDateKey && date <= toDateKey)
      checkinsByDate.set(date, row);
  });

  return {
    success: true,
    person: {
      id: cleanId,
      name: String(personRow[1]).trim(),
    },
    fromDate: fromDateKey,
    toDate: toDateKey,
    meetings: attendanceDates.map((entry) => {
      const mark = String(attendanceRow[entry.column] || "").trim();
      const checkin = checkinsByDate.get(entry.date) || [];
      const state = resolveIndividualAttendanceState_(mark, checkin);
      return {
        date: entry.date,
        // The cloned Attendance sheet stores date columns only; it has no meeting-type field.
        meetingType: "",
        state: state.state,
        mark: mark,
        delayMinutes: state.delayMinutes,
        delay: state.delayMinutes > 0
          ? formatDuration_(state.delayMinutes)
          : "",
      };
    }),
  };
}

function resolveIndividualAttendanceState_(mark, checkin) {
  const normalizedMark = String(mark || "").trim();
  const hasCheckin = Boolean(
    checkin[2] instanceof Date &&
    Number.isFinite(checkin[2].getTime()),
  );
  const delayMinutes =
    parseDelayMinutes_(checkin[6]) ||
    parseDelayMinutes_(normalizedMark.replace(/^\+\s*/, ""));
  if (hasCheckin)
    return {
      state: delayMinutes > 0 ? "late" : "present",
      delayMinutes: delayMinutes,
    };
  if (normalizedMark === "++")
    return { state: "present", delayMinutes: 0 };
  if (normalizedMark.startsWith("+"))
    return { state: "late", delayMinutes: delayMinutes };
  if (normalizedMark === "-")
    return { state: "absent", delayMinutes: 0 };
  return { state: "unknown", delayMinutes: 0 };
}

function getAttendanceDates_() {
  const attendanceSheet = getTestSpreadsheet_().getSheetByName("Attendance");
  if (!attendanceSheet || attendanceSheet.getLastColumn() < 3 || attendanceSheet.getLastRow() < 1) {
    return {
      success: false,
      code: "ATTENDANCE_SHEETS_MISSING",
      message: "تعذر العثور على أعمدة تواريخ الحضور.",
    };
  }
  const headers = attendanceSheet
    .getRange(1, 3, 1, attendanceSheet.getLastColumn() - 2)
    .getValues()[0];
  const dates = Array.from(new Set(
    headers.map((header) => attendanceDateKey_(header)).filter(Boolean),
  )).sort();
  return { success: true, dates: dates };
}

function getAttendanceDayReport_(dateValue, nameQuery, createSheet, requestedSheetType) {
  const targetDate = parseAttendanceDate_(dateValue);
  if (!targetDate) {
    return {
      success: false,
      code: "INVALID_ATTENDANCE_DATE",
      message: "اختر تاريخ حضور صالحاً.",
    };
  }

  const spreadsheet = getTestSpreadsheet_();
  const attendanceSheet = spreadsheet.getSheetByName("Attendance");
  const rosterSheet = spreadsheet.getSheetByName("Roster");
  if (!attendanceSheet || !rosterSheet || attendanceSheet.getLastColumn() < 3) {
    return {
      success: false,
      code: "ATTENDANCE_SHEETS_MISSING",
      message: "تعذر العثور على شيت الحضور أو قائمة المخدومين.",
    };
  }

  const attendanceLastRow = attendanceSheet.getLastRow();
  const attendanceLastColumn = attendanceSheet.getLastColumn();
  const targetKey = String(dateValue);
  const dateHeaders = attendanceSheet.getRange(
    1,
    3,
    1,
    attendanceLastColumn - 2,
  ).getValues()[0];
  const dateColumnOffset = dateHeaders.findIndex(
    (header) => attendanceDateKey_(header) === targetKey,
  );
  if (dateColumnOffset === -1) {
    return {
      success: false,
      code: "ATTENDANCE_DATE_NOT_FOUND",
      message: "لا يوجد عمود لهذا التاريخ في شيت الحضور.",
    };
  }

  const rosterLastRow = rosterSheet.getLastRow();
  const rosterRows = rosterLastRow >= 2
    ? rosterSheet.getRange(2, 1, rosterLastRow - 1, 4).getValues()
    : [];
  const attendanceRows = attendanceLastRow >= 2
    ? attendanceSheet.getRange(2, 1, attendanceLastRow - 1, 1).getValues()
    : [];
  const attendanceMarks = attendanceLastRow >= 2
    ? attendanceSheet.getRange(
        2,
        dateColumnOffset + 3,
        attendanceLastRow - 1,
        1,
      ).getValues()
    : [];
  const marksById = new Map();
  attendanceRows.forEach((row, index) => {
    if (row[0] !== "" && row[0] !== null && row[0] !== undefined) {
      marksById.set(String(row[0]).trim(), String(attendanceMarks[index][0] || "").trim());
    }
  });

  const checkinSheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const checkinLastRow = checkinSheet ? checkinSheet.getLastRow() : 0;
  const checkinRows = checkinSheet && checkinLastRow >= 2
    ? checkinSheet.getRange(2, 1, checkinLastRow - 1, 8).getValues()
    : [];
  const checkinsById = new Map();
  checkinRows.forEach((row) => {
    if (
      !row[0] ||
      row[7] === "Cancelled" ||
      !row[2] ||
      typeof row[2].getTime !== "function" ||
      attendanceDateKey_(row[2]) !== targetKey
    ) return;
    checkinsById.set(String(row[0]).trim(), row);
  });
  const people = rosterRows
    .filter((row) => row[0] !== "" && row[0] !== null && row[1])
    .map((row) => {
      const id = String(row[0]).trim();
      const mark = marksById.get(id) || "";
      const checkin = checkinsById.get(id) || [];
      const attendanceState = resolveAttendanceState_(mark, checkin);
      return {
        id: id,
        name: String(row[1]),
        mark: attendanceState.mark,
        attended: attendanceState.state !== "absent",
        state: attendanceState.state,
        delayMinutes: attendanceState.delayMinutes,
        delay: attendanceState.delayMinutes > 0 ? formatDuration_(attendanceState.delayMinutes) : "",
      };
    });
  const attendees = people.filter((person) => person.attended);
  const query = normalizeName_(nameQuery);
  const matches = query
    ? people.filter((person) => normalizeName_(person.name).includes(query))
    : [];
  const response = {
    success: true,
    date: targetKey,
    count: attendees.length,
    people: people,
    matches: matches.map((person) => ({
      id: person.id,
      name: person.name,
      attended: person.attended,
      state: person.state,
      mark: person.mark,
      delayMinutes: person.delayMinutes,
      delay: person.delay,
    })),
  };

  if (createSheet) {
    const sheetType = ["attendees", "absents", "both"].includes(requestedSheetType)
      ? requestedSheetType
      : ["attendees", "absents", "both"].includes(createSheet)
        ? createSheet
      : "both";
    const sheetSuffix = sheetType === "both"
      ? ""
      : sheetType === "attendees"
        ? " - Attendees"
        : " - Absentees";
    const sheetName = "Attendance " + targetKey + sheetSuffix;
    let reportSheet = spreadsheet.getSheetByName(sheetName);
    const alreadyExists = Boolean(reportSheet);
    const exportedPeople = people.filter((person) =>
      sheetType === "both" ||
      (sheetType === "attendees" && person.attended) ||
      (sheetType === "absents" && !person.attended),
    );
    response.exportedCount = exportedPeople.length;
    if (!reportSheet) reportSheet = spreadsheet.insertSheet(sheetName);
    if (typeof reportSheet.clearContents === "function") reportSheet.clearContents();
    const namesOnly = sheetType === "absents";
    const reportRows = [namesOnly ? ["Name"] : ["Name", "Attendance Mark", "Delay"]];
    exportedPeople.forEach((person) => {
      reportRows.push(namesOnly
        ? [person.name]
        : [
            person.name,
            person.attended ? person.state === "delayed" ? "+" : "++" : "",
            person.state === "delayed" ? person.delay : "",
          ]);
    });
    const columnCount = namesOnly ? 1 : 3;
    reportSheet.getRange(1, 1, reportRows.length, columnCount).setValues(reportRows);
    const reportRange = reportSheet.getRange(1, 1, reportRows.length, columnCount);
    reportRange
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle");
    reportSheet
      .getRange(1, 1, 1, columnCount)
      .setBackground("#f5bd55")
      .setFontColor("#182333")
      .setFontWeight("bold");
    if (!namesOnly && exportedPeople.length) {
      reportSheet
        .getRange(2, 2, exportedPeople.length, 1)
        .setBackgrounds(exportedPeople.map((person) => [
          attendanceMarkColor_(
            person.attended ? person.state === "delayed" ? "+" : "++" : "",
          ),
        ]));
    }
    formatAttendanceReportSheet_(reportSheet);
    response.report = {
      name: sheetName,
      sheetId: reportSheet.getSheetId(),
      alreadyExists: alreadyExists,
      type: sheetType,
    };
  }
  return response;
}

function formatAttendanceReportSheet_(sheet) {
  if (
    typeof sheet.getLastRow !== "function" ||
    typeof sheet.getRange !== "function"
  ) return;
  const rowCount = Math.max(1, sheet.getLastRow());
  const columnCount = Math.max(
    1,
    typeof sheet.getLastColumn === "function" ? sheet.getLastColumn() : 3,
  );
  const table = sheet.getRange(1, 1, rowCount, columnCount);
  if (typeof table.setHorizontalAlignment === "function")
    table.setHorizontalAlignment("center");
  if (typeof table.setVerticalAlignment === "function")
    table.setVerticalAlignment("middle");
  if (typeof table.setWrap === "function") table.setWrap(true);
  if (typeof table.setBorder === "function")
    table.setBorder(true, true, true, true, true, true);
  if (typeof table.setFontSize === "function") table.setFontSize(14);
  const header = sheet.getRange(1, 1, 1, columnCount);
  if (typeof header.setBackground === "function")
    header.setBackground("#f5bd55");
  if (typeof header.setFontColor === "function")
    header.setFontColor("#182333");
  if (typeof header.setFontWeight === "function")
    header.setFontWeight("bold");
  if (typeof header.setFontSize === "function") header.setFontSize(16);
  if (typeof sheet.setColumnWidth === "function") {
    sheet.setColumnWidth(1, 420);
    if (columnCount > 1) sheet.setColumnWidth(2, 220);
    if (columnCount > 2) sheet.setColumnWidth(3, 180);
  }
}

function configureTestPdfExport_(sheet, repeatedRows, parameters) {
  if (typeof sheet.setFrozenRows === "function") {
    sheet.setFrozenRows(repeatedRows);
  }
  Object.assign(parameters, {
    portrait: "false",
    size: "A4",
    fitw: "true",
    scale: "2",
    fzr: "true",
    sheetnames: "false",
    printtitle: "false",
    pagenumbers: "true",
    gridlines: "false",
    top_margin: "0.35",
    bottom_margin: "0.35",
    left_margin: "0.35",
    right_margin: "0.35",
  });
}

function getTestExportFolder_() {
  const enabled = PropertiesService.getScriptProperties().getProperty(
    "TEST_MODE_ENABLED",
  );
  if (enabled !== "true") {
    throw new Error("Test Mode is not enabled for this deployment.");
  }
  const folderId = getRequiredScriptProperty_("EXPORT_FOLDER_ID");
  const folder = DriveApp.getFolderById(folderId);
  if (folder.getDescription() !== "LAMBAS_TEST_ONLY") {
    throw new Error("The configured export folder is not marked test-only.");
  }
  return folder;
}

function cleanupTemporaryTestExport_(temporarySpreadsheet) {
  const temporaryResourceId = temporarySpreadsheet.getId();
  try {
    DriveApp.getFileById(temporaryResourceId).setTrashed(true);
    return null;
  } catch (error) {
    console.error(
      "Could not remove temporary Test Mode export " + temporaryResourceId + ".",
      error,
    );
    return {
      success: false,
      code: "TEMP_EXPORT_CLEANUP_FAILED",
      message: "The export could not be completed because its temporary file could not be removed.",
      temporaryResourceId: temporaryResourceId,
    };
  }
}

function isValidTestExportDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split("-").map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] &&
    date.getUTCMonth() === parts[1] - 1 &&
    date.getUTCDate() === parts[2];
}

function isStaleTestExportName_(name, createdAtMs) {
  const dailyMatch =
    /^TEST_TMP_EXPORT_DAILY_(\d{4}-\d{2}-\d{2})_(\d{13})$/.exec(
      String(name || ""),
    );
  if (
    dailyMatch &&
    isValidTestExportDate_(dailyMatch[1])
  ) {
    return Math.abs(Number(dailyMatch[2]) - createdAtMs) <= 5 * 60 * 1000;
  }
  const individualMatch =
    /^TEST_TMP_EXPORT_INDIVIDUAL_[A-Za-z0-9_-]{1,80}_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})_(\d{13})$/.exec(
      String(name || ""),
    );
  return Boolean(
    individualMatch &&
      isValidTestExportDate_(individualMatch[1]) &&
      isValidTestExportDate_(individualMatch[2]) &&
      individualMatch[1] <= individualMatch[2] &&
      Math.abs(Number(individualMatch[3]) - createdAtMs) <= 5 * 60 * 1000,
  );
}

// Run manually from the dedicated Test Mode GAS project when needed.
// Only files directly in TEST_EXPORT_FOLDER_ID with exact generated names,
// valid report dates, and a creation time at least 24 hours old are trashed.
function reconcileStaleTestExports() {
  const minimumAgeMs = 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - minimumAgeMs;
  const failedResourceIds = [];
  let trashedCount = 0;
  const exportFolder = getTestExportFolder_();
  const files = exportFolder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const resourceId = file.getId();
    const createdAt = file.getDateCreated();
    const createdAtMs = createdAt && typeof createdAt.getTime === "function"
      ? createdAt.getTime()
      : NaN;
    if (
      file.getMimeType() !== "application/vnd.google-apps.spreadsheet" ||
      !isFinite(createdAtMs) ||
      createdAtMs > cutoff ||
      !isStaleTestExportName_(file.getName(), createdAtMs)
    ) {
      continue;
    }
    try {
      file.setTrashed(true);
      trashedCount++;
    } catch (error) {
      console.error(
        "Could not reconcile stale Test Mode export " + resourceId + ".",
        error,
      );
      failedResourceIds.push(resourceId);
    }
  }
  if (failedResourceIds.length) {
    return {
      success: false,
      code: "TEMP_EXPORT_RECONCILIATION_FAILED",
      message: "One or more stale Test Mode exports could not be removed.",
      trashedCount: trashedCount,
      failedResourceIds: failedResourceIds,
    };
  }
  return { success: true, trashedCount: trashedCount };
}

function exportIndividualAttendanceReportFile_(
  personId,
  fromDate,
  toDate,
  format,
) {
  const exportFormat = String(format || "").toLowerCase();
  if (!["pdf", "xlsx"].includes(exportFormat)) {
    return {
      success: false,
      code: "INVALID_EXPORT_FORMAT",
      message: "صيغة التصدير غير مدعومة.",
    };
  }
  const report = getIndividualAttendance_(personId, fromDate, toDate);
  if (!report.success) return report;

  let temporarySpreadsheet = null;
  let exportResult = null;
  try {
    const exportFolder = getTestExportFolder_();
    const safeId = String(report.person.id)
      .replace(/[^A-Za-z0-9_-]/g, "_")
      .slice(0, 80) || "unknown";
    temporarySpreadsheet = SpreadsheetApp.create(
      `TEST_TMP_EXPORT_INDIVIDUAL_${safeId}_${report.fromDate}_${report.toDate}_${Date.now()}`,
    );
    DriveApp.getFileById(temporarySpreadsheet.getId()).moveTo(exportFolder);
    const sheets = temporarySpreadsheet.getSheets();
    const sheet = sheets && sheets.length ? sheets[0] : null;
    if (!sheet) throw new Error("Temporary export sheet is missing.");
    sheet.setName("Individual attendance");
    const rows = [
      ["Person", report.person.name, "ID", report.person.id],
      ["From", report.fromDate, "To", report.toDate],
      ["Date", "Meeting type", "Attendance", "Delay"],
      ...report.meetings.map((meeting) => [
        meeting.date,
        meeting.meetingType || "",
        meeting.state,
        meeting.delay || "",
      ]),
    ];
    sheet.getRange(1, 1, rows.length, 4).setValues(rows);
    formatAttendanceReportSheet_(sheet);
    if (typeof sheet.getRange === "function") {
      const header = sheet.getRange(3, 1, 1, 4);
      if (typeof header.setBackground === "function")
        header.setBackground("#f5bd55");
      if (typeof header.setFontColor === "function")
        header.setFontColor("#182333");
      if (typeof header.setFontWeight === "function")
        header.setFontWeight("bold");
    }

    const parameters = {
      format: exportFormat,
      gid: sheet.getSheetId(),
    };
    if (exportFormat === "pdf") {
      configureTestPdfExport_(sheet, 3, parameters);
    }
    const query = Object.keys(parameters)
      .map((key) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(parameters[key])}`
      )
      .join("&");
    const url =
      `https://docs.google.com/spreadsheets/d/${temporarySpreadsheet.getId()}/export?${query}`;
    const response = UrlFetchApp.fetch(url, {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) {
      exportResult = {
        success: false,
        code: "REPORT_EXPORT_FAILED",
        message: "تعذر إنشاء ملف التقرير. حاول مرة أخرى.",
      };
    } else {
      const blob = response.getBlob();
      exportResult = {
        success: true,
        fromDate: report.fromDate,
        toDate: report.toDate,
        format: exportFormat,
        filename:
          `individual-attendance-${safeId}-${report.fromDate}-${report.toDate}.${exportFormat}`,
        contentType: exportFormat === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        base64: Utilities.base64Encode(blob.getBytes()),
      };
    }
  } catch (error) {
    console.error("Individual attendance export failed.", error);
    exportResult = {
      success: false,
      code: "REPORT_EXPORT_FAILED",
      message: "تعذر إنشاء ملف التقرير. حاول مرة أخرى.",
    };
  }
  if (temporarySpreadsheet) {
    const cleanupFailure = cleanupTemporaryTestExport_(temporarySpreadsheet);
    if (cleanupFailure) return cleanupFailure;
  }
  return exportResult;
}

function exportDailyAttendanceReportFile_(date, type, format) {
  if (!["pdf", "xlsx"].includes(String(format || "").toLowerCase())) {
    return {
      success: false,
      code: "INVALID_EXPORT_FORMAT",
      message: "صيغة التصدير غير مدعومة.",
    };
  }
  const report = getAttendanceDayReport_(date, "", true, type);
  if (!report.success || !report.report) return report;

  const sourceSpreadsheet = getTestSpreadsheet_();
  const sourceSheet = sourceSpreadsheet.getSheetByName(report.report.name);
  if (!sourceSheet) {
    return {
      success: false,
      code: "REPORT_SHEET_MISSING",
      message: "تعذر العثور على ورقة التقرير للتصدير.",
    };
  }

  let temporarySpreadsheet = null;
  let exportResult = null;
  try {
    const exportFolder = getTestExportFolder_();
    temporarySpreadsheet = SpreadsheetApp.create(
      `TEST_TMP_EXPORT_DAILY_${report.date}_${Date.now()}`,
    );
    DriveApp.getFileById(temporarySpreadsheet.getId()).moveTo(exportFolder);
    const temporarySheet = sourceSheet.copyTo(temporarySpreadsheet);
    temporarySheet.setName("Attendance " + report.date);
    formatAttendanceReportSheet_(temporarySheet);
    temporarySpreadsheet.getSheets().forEach((sheet) => {
      if (sheet.getSheetId() !== temporarySheet.getSheetId())
        temporarySpreadsheet.deleteSheet(sheet);
    });

    const exportFormat = String(format).toLowerCase();
    const parameters = {
      format: exportFormat,
      gid: temporarySheet.getSheetId(),
    };
    if (exportFormat === "pdf") {
      configureTestPdfExport_(temporarySheet, 1, parameters);
    }
    const query = Object.keys(parameters)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(parameters[key])}`)
      .join("&");
    const url = `https://docs.google.com/spreadsheets/d/${temporarySpreadsheet.getId()}/export?${query}`;
    const response = UrlFetchApp.fetch(url, {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) {
      exportResult = {
        success: false,
        code: "REPORT_EXPORT_FAILED",
        message: "تعذر إنشاء ملف التقرير. حاول مرة أخرى.",
      };
    } else {
      const blob = response.getBlob();
      exportResult = {
        success: true,
        date: report.date,
        format: exportFormat,
        filename: `attendance-${report.date}.${exportFormat}`,
        contentType: exportFormat === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        base64: Utilities.base64Encode(blob.getBytes()),
      };
    }
  } catch (error) {
    console.error("Attendance report export failed.", error);
    exportResult = {
      success: false,
      code: "REPORT_EXPORT_FAILED",
      message: "تعذر إنشاء ملف التقرير. حاول مرة أخرى.",
    };
  }
  if (temporarySpreadsheet) {
    const cleanupFailure = cleanupTemporaryTestExport_(temporarySpreadsheet);
    if (cleanupFailure) return cleanupFailure;
  }
  return exportResult;
}

function resolveAttendanceState_(mark, checkin) {
  const delayMinutes = parseDelayMinutes_(checkin[6]);
  const markDelayMinutes = parseDelayMinutes_(mark.replace(/^\+\s*/, ""));
  const effectiveDelayMinutes = delayMinutes || markDelayMinutes;
  const hasCheckin = Boolean(checkin[2] && typeof checkin[2].getTime === "function");
  const state = hasCheckin || mark === "++"
    ? effectiveDelayMinutes > 0 || /^\+\s*(?!\+)/.test(mark)
      ? "delayed"
      : "on_time"
    : mark.startsWith("+")
      ? "delayed"
      : "absent";
  return { state: state, delayMinutes: effectiveDelayMinutes, mark: mark };
}

function getAttendanceTrends_(requestedMeetings) {
  const meetings = Number.isInteger(Number(requestedMeetings))
    ? Math.min(24, Math.max(1, Number(requestedMeetings)))
    : 8;
  const spreadsheet = getTestSpreadsheet_();
  const attendanceSheet = spreadsheet.getSheetByName("Attendance");
  const rosterSheet = spreadsheet.getSheetByName("Roster");
  if (!attendanceSheet || !rosterSheet || attendanceSheet.getLastColumn() < 3) {
    return {
      success: false,
      code: "ATTENDANCE_SHEETS_MISSING",
      message: "تعذر العثور على شيت الحضور أو قائمة المخدومين.",
    };
  }
  const lastColumn = attendanceSheet.getLastColumn();
  const headers = attendanceSheet.getRange(1, 3, 1, lastColumn - 2).getValues()[0];
  const todayKey = attendanceSessionDateKey_(new Date(), getSettings());
  const dates = Array.from(new Set(
    headers.map((header) => attendanceDateKey_(header))
      .filter((date) => date && date <= todayKey),
  )).sort().slice(-meetings);
  const attendanceLastRow = attendanceSheet.getLastRow();
  const attendanceRows = attendanceLastRow >= 2
    ? attendanceSheet.getRange(2, 1, attendanceLastRow - 1, lastColumn).getValues()
    : [];
  const rosterLastRow = rosterSheet.getLastRow();
  const rosterRows = rosterLastRow >= 2
    ? rosterSheet.getRange(2, 1, rosterLastRow - 1, 4).getValues()
    : [];
  const rosterIds = new Set(rosterRows.filter((row) => row[0] && row[1]).map((row) => String(row[0]).trim()));
  const rowsById = new Map(attendanceRows.map((row) => [String(row[0] || "").trim(), row]));
  const checkinSheet = spreadsheet.getSheetByName("Check-in & Check-out");
  const checkinLastRow = checkinSheet ? checkinSheet.getLastRow() : 0;
  const checkinRows = checkinSheet && checkinLastRow >= 2
    ? checkinSheet.getRange(2, 1, checkinLastRow - 1, 8).getValues()
    : [];
  const checkinsByDateAndId = new Map();
  checkinRows.forEach((row) => {
    if (
      !row[0] ||
      row[7] === "Cancelled" ||
      !row[2] ||
      typeof row[2].getTime !== "function"
    ) return;
    const key = attendanceDateKey_(row[2]) + "|" + String(row[0]).trim();
    checkinsByDateAndId.set(key, row);
  });

  const trends = dates.map((date) => {
    const dateOffset = headers.findIndex((header) => attendanceDateKey_(header) === date);
    let attended = 0;
    let delayed = 0;
    rosterIds.forEach((id) => {
      const attendanceRow = rowsById.get(id) || [];
      const mark = String(attendanceRow[dateOffset + 2] || "").trim();
      const checkin = checkinsByDateAndId.get(date + "|" + id) || [];
      const state = resolveAttendanceState_(mark, checkin);
      if (state.state !== "absent") attended++;
      if (state.state === "delayed") delayed++;
    });
    return {
      date: date,
      attended: attended,
      absent: rosterIds.size - attended,
      delayed: delayed,
      total: rosterIds.size,
      attendanceRate: rosterIds.size ? Math.round(attended * 100 / rosterIds.size) : 0,
    };
  });
  return { success: true, trends: trends };
}

function getFollowupCandidates_() {
  const spreadsheet = getTestSpreadsheet_();
  const attendanceSheet = spreadsheet.getSheetByName("Attendance");
  const rosterSheet = spreadsheet.getSheetByName("Roster");
  if (!attendanceSheet || !rosterSheet) {
    return {
      success: false,
      code: "ATTENDANCE_SHEETS_MISSING",
      message: "تعذر العثور على شيت الحضور أو قائمة المخدومين.",
    };
  }

  const attendanceLastRow = attendanceSheet.getLastRow();
  const attendanceLastColumn = attendanceSheet.getLastColumn();
  if (attendanceLastRow < 2 || attendanceLastColumn < 3) {
    return { success: true, followups: [] };
  }
  ensureRosterSchema_(rosterSheet);
  const attendanceRows = attendanceSheet
    .getRange(1, 1, attendanceLastRow, attendanceLastColumn)
    .getValues();
  const currentTimestamp = new Date();
  const todayKey = attendanceSessionDateKey_(currentTimestamp, getSettings());
  const meetingColumns = attendanceRows[0]
    .map((header, index) => ({ date: attendanceDateKey_(header), index: index }))
    .filter((column) => column.index >= 2 && column.date && column.date <= todayKey)
    .sort((left, right) => right.date.localeCompare(left.date));
  if (meetingColumns.length < 2) return { success: true, followups: [] };

  const rosterLastRow = rosterSheet.getLastRow();
  const rosterRows = rosterLastRow >= 2
    ? rosterSheet.getRange(2, 1, rosterLastRow - 1, 6).getValues()
    : [];
  const scriptProperties = getTestScriptProperties_();
  const attendanceById = new Map();
  attendanceRows.slice(1).forEach((row) => {
    const id = String(row[0] || "").trim();
    if (id) attendanceById.set(id, row);
  });
  const candidates = [];
  const isPresentForDate = (id, column, attendanceRow) => {
    return Boolean(String(attendanceRow[column.index] || "").trim());
  };
  rosterRows.forEach((row) => {
    if (!row[0] || !row[1] || String(row[5] || "").toLowerCase() === "inactive") return;
    const id = String(row[0]).trim();
    const attendanceRow = attendanceById.get(id);
    if (!attendanceRow) return;
    let missedMeetings = 0;
    let lastAttended = "";
    for (const column of meetingColumns) {
      if (isPresentForDate(id, column, attendanceRow)) break;
      missedMeetings++;
    }
    if (missedMeetings < 3) return;
    for (const column of meetingColumns.slice(missedMeetings)) {
      if (isPresentForDate(id, column, attendanceRow)) {
        lastAttended = column.date;
        break;
      }
    }
    if (!lastAttended) return;
    const completedKey = scriptProperties.getProperty(
      "FOLLOWUP_COMPLETED_" + id,
    );
    if (completedKey === lastAttended) return;
    candidates.push({
      id: id,
      name: String(row[1]),
      missedMeetings: missedMeetings,
      lastAttended: lastAttended,
      lastMissed: meetingColumns[0].date,
    });
  });
  candidates.sort((left, right) =>
    right.missedMeetings - left.missedMeetings ||
    left.lastAttended.localeCompare(right.lastAttended) ||
    left.name.localeCompare(right.name),
  );

  return {
    success: true,
    followups: candidates,
  };
}

function completeFollowup_(id) {
  const cleanId = String(id || "").trim();
  if (!cleanId) {
    return { success: false, code: "FOLLOWUP_NOT_FOUND" };
  }
  const candidate = getFollowupCandidates_().followups.find(
    (person) => person.id === cleanId,
  );
  if (!candidate) return { success: false, code: "FOLLOWUP_NOT_FOUND" };

  getTestScriptProperties_().setProperty(
    "FOLLOWUP_COMPLETED_" + cleanId,
    candidate.lastAttended,
  );
  const sheet = getTestSpreadsheet_().getSheetByName("Follow-up");
  if (sheet && sheet.getLastRow() >= 2) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (let index = rows.length - 1; index >= 0; index--) {
      if (String(rows[index][0]).trim() === cleanId) sheet.deleteRow(index + 2);
    }
  }
  return { success: true };
}

function removeDelayForAttendance_(id, attendanceDate) {
  const spreadsheet = getTestSpreadsheet_();
  const detailSheet = spreadsheet.getSheetByName(DELAY_DETAILS_SHEET_NAME);
  if (!detailSheet || detailSheet.getLastRow() < 2) return;
  const rows = detailSheet
    .getRange(2, 1, detailSheet.getLastRow() - 1, 6)
    .getValues();
  const targetKey = attendanceDateKey_(attendanceDate);
  const index = rows.findIndex(
    (row) =>
      String(row[0]).trim() === String(id).trim() &&
      attendanceDateKey_(row[2]) === targetKey,
  );
  if (index === -1) return;

  const removedMinutes = Number(rows[index][4]) || 0;
  detailSheet.deleteRow(index + 2);
  const summarySheet = spreadsheet.getSheetByName(DELAYS_SHEET_NAME);
  if (!summarySheet || summarySheet.getLastRow() < 2) return;
  const summaryRows = summarySheet
    .getRange(2, 1, summarySheet.getLastRow() - 1, 5)
    .getValues();
  const summaryIndex = summaryRows.findIndex(
    (row) => String(row[0]).trim() === String(id).trim(),
  );
  if (summaryIndex === -1) return;
  const total = Math.max(0, (Number(summaryRows[summaryIndex][2]) || 0) - removedMinutes);
  const count = Math.max(0, (Number(summaryRows[summaryIndex][3]) || 0) - 1);
  if (count === 0) summarySheet.deleteRow(summaryIndex + 2);
  else {
    summarySheet.getRange(summaryIndex + 2, 3, 1, 3).setValues([[
      total,
      count,
      formatDuration_(total),
    ]]);
  }
}

function cancelCheckin_(id, adminEmail) {
  const cleanId = String(id || "").trim();
  const spreadsheet = getTestSpreadsheet_();
  const sheet = spreadsheet.getSheetByName("Check-in & Check-out");
  if (!cleanId || !sheet || sheet.getLastRow() < 2) {
    return { success: false, code: "CHECKIN_NOT_FOUND" };
  }
  const now = new Date();
  const todayKey = attendanceSessionDateKey_(now, getSettings());
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  const index = rows.findIndex(
    (row) =>
      String(row[0] || "").trim() === cleanId &&
      row[7] !== "Cancelled" &&
      row[2] &&
      typeof row[2].getTime === "function" &&
      attendanceDateKey_(row[2]) === todayKey,
  );
  if (index === -1) return { success: false, code: "CHECKIN_NOT_FOUND" };
  const record = rows[index];
  if (record[4]) return { success: false, code: "CHECKOUT_ALREADY_RECORDED" };

  appendAttendanceAudit_(
    spreadsheet,
    record,
    "Check-in cancelled",
    "",
    adminEmail,
    new Date(),
  );
  sheet.deleteRow(index + 2);
  setAttendanceMark_(spreadsheet.getSheetByName("Attendance"), cleanId, record[2], "");
  removeDelayForAttendance_(cleanId, record[2]);
  return { success: true };
}

function processScan(scannedInput, adminEmail, capturedTimestamp) {
  try {
    const email = (adminEmail || "").toLowerCase().trim();
    if (!isEmailAllowed(email)) {
      return {
        kind: "error",
        icon: "🔒",
        title: "الحساب غير مصرح له!",
        name: "",
        message: "لا تملك صلاحية لتسجيل الحضور.",
      };
    }
    const realId = decryptId(scannedInput);
    if (!realId)
      return {
        kind: "error",
        icon: "❌",
        title: "كود غير صالح!",
        name: "",
        message: "يرجى مسح كارت صحيح.",
      };

    const ss = getTestSpreadsheet_();
    const rosterSheet = ss.getSheetByName("Roster");
    const checkinSheet = ss.getSheetByName("Check-in & Check-out");
    if (!rosterSheet || !checkinSheet) {
      return {
        kind: "error",
        icon: "❌",
        title: "خطأ في إعداد النظام",
        name: "",
        message: "تحقق من وجود شيت Roster وCheck-in & Check-out.",
      };
    }
    const rosterRow = findExactRowByValue_(rosterSheet, 1, realId, 2, 2);
    const personName = rosterRow ? rosterRow[1] : "";
    if (!personName)
      return {
        kind: "error",
        icon: "❌",
        title: "كود غير مسجل!",
        name: "",
        message: "الرقم غير مسجل بالقاعدة.",
      };

    const adminLogText = getAdminNameByEmail(email);
    const timestamp = capturedTimestamp
      ? new Date(capturedTimestamp)
      : new Date();
    if (isNaN(timestamp.getTime())) {
      return {
        kind: "error",
        code: "INVALID_TIMESTAMP",
        icon: "❌",
        title: "وقت التسجيل غير صالح",
        name: personName,
        message: "تعذر التحقق من وقت المسح.",
      };
    }
    const todayStr = attendanceSessionDateKey_(timestamp, getSettings());
    const settings = getSettings();
    const checkinLastRow = checkinSheet.getLastRow();
    const attendanceData =
      checkinLastRow >= 2
        ? checkinSheet.getRange(2, 1, checkinLastRow - 1, 8).getValues()
        : [];
    let rowIdx = -1,
      existingCheckIn = null;

    for (let j = 0; j < attendanceData.length; j++) {
      if (attendanceData[j][7] === "Cancelled") continue;
      if (
        attendanceData[j][0] &&
        attendanceData[j][0].toString().trim() === realId &&
        attendanceData[j][2] instanceof Date &&
        attendanceSessionDateKey_(attendanceData[j][2], getSettings()) === todayStr
      ) {
        rowIdx = j + 2;
        existingCheckIn = attendanceData[j][2];
        break;
      }
    }

    if (rowIdx !== -1) {
      if (attendanceData[rowIdx - 2][5]) {
        return {
          kind: "warn",
          icon: "⚠️",
          title: "مسجّل حضور وانصراف!",
          name: personName,
          message: "تم رصد حضور وانصراف مسبقاً اليوم.",
        };
      }
      if (isCheckoutAllowed(timestamp, settings)) {
        checkinSheet.getRange(rowIdx, 5).setValue(timestamp);
        checkinSheet.getRange(rowIdx, 6).setValue(adminLogText);
        const delayMin = computeDelayMinutes_(existingCheckIn, settings);

        setAttendanceMark_(
          ss.getSheetByName("Attendance"),
          realId,
          timestamp,
          delayMin > 0 ? "+" : "++",
        );
        return {
          kind: "out",
          icon: "👋",
          title: "تم تسجيل الانصراف!",
          name: personName,
          message:
            "وقت الانصراف: " +
            Utilities.formatDate(
              timestamp,
              Session.getScriptTimeZone(),
              "hh:mm a",
            ),
        };
      } else {
        return {
          kind: "warn",
          icon: "⚠️",
          title: "مسجّل حضور بالفعل!",
          name: personName,
          message: "تم تسجيل الحضور اليوم.",
        };
      }
    }

    if (!isAttendanceTimeAllowedAt_(timestamp, settings)) {
      return {
        kind: "closed",
        icon: "🕒",
        title: "النظام مغلق الآن!",
        name: "",
        message: "يستقبل التسجيل في المواعيد الرسمية فقط.",
      };
    }

    const delayMin = computeDelayMinutes_(timestamp, settings);
    const delayText = delayMin > 0 ? formatDuration_(delayMin) : "";
    if (delayMin > 0)
      recordDelay_(realId, personName, delayMin, timestamp, adminLogText);

    checkinSheet.appendRow([
      realId,
      personName,
      timestamp,
      adminLogText,
      "",
      "",
      delayText,
      "Active",
    ]);
    setAttendanceMark_(
      ss.getSheetByName("Attendance"),
      realId,
      timestamp,
      delayMin > 0 ? "+" : "++",
    );
    if (delayMin > 0) {
      return {
        kind: "late",
        icon: "⏱",
        title: "تم الحضور - متأخر",
        name: personName,
        message: "مقدار التأخير: " + delayText,
      };
    }
    return {
      kind: "success",
      icon: "✓",
      title: "تم تسجيل الحضور بنجاح!",
      name: personName,
      message: "🎯 في الموعد المحدد",
    };
  } catch (e) {
    const errorMessage = String(e && e.message ? e.message : e);
    if (errorMessage.includes("QR_SECRET_KEY")) {
      return {
        kind: "error",
        code: "QR_KEY_NOT_CONFIGURED",
        icon: "⚙️",
        title: "إعداد النظام غير مكتمل",
        name: "",
        message:
          "خاصية TEST_QR_SECRET_KEY غير مضبوطة في خصائص مشروع Test Mode.",
      };
    }
    return {
      kind: "error",
      code: "ATTENDANCE_FAILED",
      icon: "❌",
      title: "خطأ",
      name: "",
      message: "تعذر إتمام تسجيل الحضور. حاول مرة أخرى.",
    };
  }
}

function normalizeName_(name) {
  return String(name || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getRosterSnapshot_() {
  const rosterSheet =
    getTestSpreadsheet_().getSheetByName("Roster");
  if (!rosterSheet) return null;
  ensureRosterSchema_(rosterSheet);
  const lastRow = rosterSheet.getLastRow();
  const data =
    lastRow >= 2 ? rosterSheet.getRange(2, 1, lastRow - 1, 6).getValues() : [];
  return data
    .filter((row) =>
      row[0] !== "" &&
      row[0] !== null &&
      row[1] &&
      String(row[5] || "").toLowerCase() !== "inactive",
    )
    .map((row) => ({
      id: String(row[0]).trim(),
      name: String(row[1]).trim(),
      birthdate: normalizeRosterBirthdate_(row[2]),
      phone: String(row[3] || "").trim(),
    }));
}

function normalizeRosterBirthdate_(value) {
  if (!value) return "";
  let month;
  let day;
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const formatted = Utilities.formatDate(
      value,
      Session.getScriptTimeZone(),
      "MM-dd",
    );
    [month, day] = formatted.split("-").map(Number);
  } else {
    const text = String(value).trim();
    const fullDate = text.match(/^\d{4}[-/](\d{1,2})[-/](\d{1,2})$/);
    const monthDay = text.match(/^(\d{1,2})[-/](\d{1,2})$/);
    if (fullDate) [, month, day] = fullDate.map(Number);
    else if (monthDay) [, month, day] = monthDay.map(Number);
    else return "";
  }
  const validDate = new Date(Date.UTC(2000, month - 1, day));
  if (
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    validDate.getUTCMonth() !== month - 1 ||
    validDate.getUTCDate() !== day
  ) return "";
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeRosterPhone_(value) {
  const phone = String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (phone.length > 32 || (phone && !/^[+0-9().\- ]+$/.test(phone))) return null;
  return phone;
}

function ensureRosterSchema_(rosterSheet) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    return ensureRosterSchemaUnlocked_(rosterSheet);
  } finally {
    if (locked) lock.releaseLock();
  }
}

function ensureRosterSchemaUnlocked_(rosterSheet) {
  const headers = ["ID", "Name", "Birthdate", "Phone", "Drive Link", "Status"];
  const lastRow = rosterSheet.getLastRow();
  const lastColumn = Math.max(
    1,
    typeof rosterSheet.getLastColumn === "function"
      ? rosterSheet.getLastColumn()
      : 6,
  );
  const currentHeaders = lastRow
    ? rosterSheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    : [];
  const normalizedHeaders = currentHeaders.map((header) =>
    String(header || "").toLowerCase().replace(/[^a-z]/g, ""),
  );
  const expectedHeaders = headers.map((header) =>
    header.toLowerCase().replace(/[^a-z]/g, ""),
  );
  if (expectedHeaders.every((header, index) => normalizedHeaders[index] === header)) {
    formatRosterPhoneColumn_(rosterSheet);
    return false;
  }
  const currentRows = lastRow
    ? rosterSheet.getRange(1, 1, lastRow, lastColumn).getValues()
    : [];

  const findHeader = (patterns) => normalizedHeaders.findIndex((header) =>
    patterns.some((pattern) => pattern.test(header)),
  );
  const hasNamedColumns = normalizedHeaders.includes("id") && normalizedHeaders.includes("name");
  const indexes = {
    id: findHeader([/^id$/]),
    name: findHeader([/^name$/, /attendee/, /person/]),
    birthdate: findHeader([/birth/, /birthday/, /dob/]),
    drive: findHeader([/drive/, /cardurl/, /link/]),
    phone: findHeader([/phone/, /mobile/, /telephone/]),
    status: findHeader([/^status$/, /active/]),
  };
  if (!hasNamedColumns) {
    indexes.id = 0;
    indexes.name = 1;
  }
  if (indexes.drive < 0 && currentHeaders.length >= 3) indexes.drive = 2;
  if (indexes.status < 0 && currentHeaders.length >= 4) indexes.status = 3;

  const migratedRows = [headers];
  currentRows.slice(1).forEach((row) => {
    migratedRows.push([
      indexes.id >= 0 ? row[indexes.id] || "" : "",
      indexes.name >= 0 ? row[indexes.name] || "" : "",
      indexes.birthdate >= 0 ? normalizeRosterBirthdate_(row[indexes.birthdate]) : "",
      indexes.phone >= 0 ? normalizeRosterPhone_(row[indexes.phone]) || "" : "",
      indexes.drive >= 0 ? row[indexes.drive] || "" : "",
      indexes.status >= 0 ? row[indexes.status] || "" : "Active",
    ]);
  });

  if (lastRow) {
    const backupName = `Roster Backup ${new Date().getTime()}`;
    const spreadsheet = getTestSpreadsheet_();
    if (typeof spreadsheet.insertSheet === "function") {
      const backupSheet = spreadsheet.insertSheet(backupName);
      backupSheet.getRange(1, 1, currentRows.length, lastColumn).setValues(currentRows);
    }
  }
  formatRosterPhoneColumn_(rosterSheet);
  rosterSheet.getRange(1, 1, migratedRows.length, headers.length).setValues(migratedRows);
  return true;
}

function formatRosterPhoneColumn_(rosterSheet) {
  const rowCount = Math.max(1, rosterSheet.getLastRow());
  const phoneRange = rosterSheet.getRange(1, 4, rowCount, 1);
  if (typeof phoneRange.setNumberFormat === "function")
    phoneRange.setNumberFormat("@");
}

function getRosterManagement_() {
  const rosterSheet = getTestSpreadsheet_().getSheetByName("Roster");
  if (!rosterSheet) {
    return {
      success: false,
      code: "ROSTER_MISSING",
      message: "شيت Roster غير موجود.",
    };
  }
  ensureRosterSchema_(rosterSheet);
  const lastRow = rosterSheet.getLastRow();
  const rows = lastRow >= 2
    ? rosterSheet.getRange(2, 1, lastRow - 1, 6).getValues()
    : [];
  return {
    success: true,
    people: rows
      .filter((row) => row[0] !== "" && row[0] !== null && row[1])
      .map((row) => ({
        id: String(row[0]).trim(),
        name: String(row[1]).trim(),
        birthdate: normalizeRosterBirthdate_(row[2]),
        phone: String(row[3] || "").trim(),
        driveUrl: String(row[4] || "").trim(),
        active: String(row[5] || "").toLowerCase() !== "inactive",
      })),
  };
}

  function updateRosterPerson_(id, name, active, adminEmail, profile = {}) {
  const cleanId = String(id || "").trim();
  const cleanName = String(name || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!cleanId || !cleanName || cleanName.startsWith("=") || cleanName.length > 120) {
    return {
      success: false,
      code: "INVALID_ROSTER_UPDATE",
      message: "يرجى إدخال اسم صالح لا يتجاوز 120 حرفاً.",
    };
  }
  const spreadsheet = getTestSpreadsheet_();
  const rosterSheet = spreadsheet.getSheetByName("Roster");
  if (!rosterSheet || rosterSheet.getLastRow() < 2) {
    return { success: false, code: "ROSTER_MISSING", message: "شيت Roster غير موجود." };
  }
  ensureRosterSchema_(rosterSheet);
  const normalizedName = normalizeName_(cleanName);
  const isActive = active !== false;
  const birthdateInput = profile.birthdate === undefined
    ? undefined
    : normalizeRosterBirthdate_(profile.birthdate);
  if (profile.birthdate && !birthdateInput)
    return { success: false, code: "INVALID_BIRTHDATE", message: "يرجى إدخال شهر ويوم صالحين." };
  const phone = profile.phone === undefined
    ? undefined
    : normalizeRosterPhone_(profile.phone);
  if (phone === null) {
    return { success: false, code: "INVALID_PHONE", message: "يرجى إدخال رقم هاتف صالح." };
  }

  const preflight = withScriptLock_(() => {
    const rows = rosterSheet.getRange(2, 1, rosterSheet.getLastRow() - 1, 6).getValues();
    const rowIndex = rows.findIndex((row) => String(row[0]).trim() === cleanId);
    if (rowIndex === -1)
      return { success: false, code: "PERSON_NOT_FOUND", message: "لم يتم العثور على الشخص." };
    const duplicate = isActive && rows.find((row, index) =>
      index !== rowIndex && row[1] &&
      String(row[5] || "").toLowerCase() !== "inactive" &&
      normalizeName_(row[1]) === normalizedName,
    );
    if (duplicate) {
      return {
        success: false,
        code: "DUPLICATE_NAME",
        name: String(duplicate[1]),
        id: String(duplicate[0]),
        message: "يوجد شخص نشط مسجل بهذا الاسم بالفعل.",
      };
    }
    const current = rows[rowIndex];
    return {
      success: true,
      current: current,
      oldName: String(current[1]),
      oldActive: String(current[5] || "").toLowerCase() !== "inactive",
      oldDriveUrl: String(current[4] || "").trim(),
      birthdate: birthdateInput === undefined
        ? normalizeRosterBirthdate_(current[2])
        : birthdateInput,
      phone: phone === undefined ? String(current[3] || "").trim() : phone,
    };
  });
  if (!preflight.success) return preflight;

  const { current, oldName, oldActive, oldDriveUrl, birthdate } = preflight;
  const savedPhone = preflight.phone;
  let driveUrl = oldDriveUrl;
  if (oldName !== cleanName) {
    const regenerated = generateAllCardsFromRoster(cleanId, {
      force: true,
      deferRosterUpdate: true,
      nameOverride: cleanName,
    });
    const newCard = regenerated && Array.isArray(regenerated.cards)
      ? regenerated.cards.find((card) => String(card.id) === cleanId)
      : null;
    if (!regenerated || !regenerated.success || !newCard || !newCard.driveUrl) {
      return {
        success: false,
        code: "CARD_GENERATION_FAILED",
        message: "تعذر إنشاء البطاقة الجديدة؛ لم يتم حذف البطاقة السابقة أو تحديث الاسم.",
      };
    }
    driveUrl = newCard.driveUrl;
  }
  const saveResult = withScriptLock_(() => {
    const rows = rosterSheet.getRange(2, 1, rosterSheet.getLastRow() - 1, 6).getValues();
    const rowIndex = rows.findIndex((row) => String(row[0]).trim() === cleanId);
    const latest = rows[rowIndex];
    if (
      rowIndex === -1 ||
      String(latest[1]) !== oldName ||
      String(latest[4] || "").trim() !== oldDriveUrl
    ) {
      return {
        success: false,
        code: "ROSTER_CHANGED",
        message: "تغير سجل الشخص أثناء إنشاء البطاقة. أعد فتح الملف وحاول مرة أخرى.",
      };
    }
    const duplicate = isActive && rows.find((row, index) =>
      index !== rowIndex && row[1] &&
      String(row[5] || "").toLowerCase() !== "inactive" &&
      normalizeName_(row[1]) === normalizedName,
    );
    if (duplicate) {
      return {
        success: false,
        code: "DUPLICATE_NAME",
        name: String(duplicate[1]),
        id: String(duplicate[0]),
        message: "يوجد شخص نشط مسجل بهذا الاسم بالفعل.",
      };
    }
    rosterSheet.getRange(rowIndex + 2, 1, 1, 6).setValues([[
      latest[0],
      cleanName,
      birthdate,
      savedPhone,
      driveUrl,
      isActive ? "Active" : "Inactive",
    ]]);

    if (oldName !== cleanName) {
      [
        ["Attendance", 2],
        ["Check-in & Check-out", 2],
        ["Follow-up", 2],
      ].forEach(([sheetName, nameColumn]) => {
        const sheet = spreadsheet.getSheetByName(sheetName);
        if (!sheet || sheet.getLastRow() < 2) return;
        const nameRows = sheet.getRange(2, 1, sheet.getLastRow() - 1, nameColumn).getValues();
        nameRows.forEach((row, index) => {
          if (String(row[0]).trim() === cleanId)
            sheet.getRange(index + 2, nameColumn).setValue(cleanName);
        });
      });
    }

    let auditSheet = spreadsheet.getSheetByName("Roster Audit");
    if (!auditSheet) {
      auditSheet = spreadsheet.insertSheet("Roster Audit");
      auditSheet.getRange(1, 1, 1, 7).setValues([[
        "ID", "Previous Name", "New Name", "Previous Status",
        "New Status", "Updated At", "Updated By",
      ]]);
    }
    auditSheet.appendRow([
      cleanId,
      oldName,
      cleanName,
      oldActive ? "Active" : "Inactive",
      isActive ? "Active" : "Inactive",
      new Date(),
      getAdminNameByEmail(adminEmail),
    ]);
    return { success: true };
  });
  if (!saveResult.success) {
    if (driveUrl !== oldDriveUrl) {
      const newFileMatch = driveUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
        driveUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      if (newFileMatch && newFileMatch[1]) {
        try {
          DriveApp.getFileById(newFileMatch[1]).setTrashed(true);
        } catch (error) {
          console.error("Could not remove an unused replacement roster card.", error);
        }
      }
    }
    return saveResult;
  }

  let oldCardCleanupFailed = false;
  if (oldName !== cleanName && oldDriveUrl && oldDriveUrl !== driveUrl) {
    const oldFileMatch = oldDriveUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
      oldDriveUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (oldFileMatch && oldFileMatch[1]) {
      try {
        DriveApp.getFileById(oldFileMatch[1]).setTrashed(true);
      } catch (error) {
        oldCardCleanupFailed = true;
        console.error("Could not remove the replaced roster card.", error);
      }
    }
  }
  return {
    success: true,
    person: {
      id: cleanId,
      name: cleanName,
      birthdate,
      phone: savedPhone,
      driveUrl,
      active: isActive,
      oldCardCleanupFailed,
    },
  };
}

function findExactRowIndexByValue_(sheet, column, value, startRow) {
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return -1;

  const searchRange = sheet.getRange(startRow, column, lastRow - startRow + 1, 1);
  if (typeof searchRange.createTextFinder === "function") {
    const match = searchRange
      .createTextFinder(String(value))
      .matchEntireCell(true)
      .matchCase(true)
      .findNext();
    return match ? match.getRow() : -1;
  }

  const values = searchRange.getValues();
  const index = values.findIndex(
    (row) => String(row[0] || "").trim() === String(value).trim(),
  );
  return index === -1 ? -1 : startRow + index;
}

function findExactRowByValue_(sheet, column, value, startRow, columnCount) {
  const rowIndex = findExactRowIndexByValue_(sheet, column, value, startRow);
  return rowIndex === -1
    ? null
    : sheet.getRange(rowIndex, 1, 1, columnCount).getValues()[0];
}

function editDistanceAtMostOne_(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex++;
      rightIndex++;
      continue;
    }
    if (++edits > 1) return false;
    if (left.length > right.length) leftIndex++;
    else if (right.length > left.length) rightIndex++;
    else {
      leftIndex++;
      rightIndex++;
    }
  }
  if (leftIndex < left.length || rightIndex < right.length) edits++;
  return edits <= 1;
}

function verifyOrSuggestName(inputName) {
  const cleanInput = normalizeName_(inputName);
  if (!cleanInput) return { status: "error", message: "الاسم فارغ" };
  const data = (getRosterSnapshot_() || []).map((person) => {
    const normalizedName = normalizeName_(person.name);
    return {
      id: person.id,
      name: person.name,
      normalizedName: normalizedName,
      nameTokens: normalizedName.split(" "),
    };
  });
  const exactMatch = data.find((person) => person.normalizedName === cleanInput);
  if (exactMatch)
    return {
      status: "exact_match",
      id: exactMatch.id,
      name: exactMatch.name,
    };

  const queryTokens = cleanInput.split(" ");
  const matches = data
    .map((person) => ({
      id: person.id,
      name: person.name,
      score: scoreNameTokens_(person.nameTokens, queryTokens),
    }))
    .filter((person) => person.score >= 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.name.length - right.name.length ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 8)
    .map(({ id, name }) => ({ id, name }));
  return matches.length > 0
    ? { status: "suggestions", matches: matches }
    : { status: "no_match" };
}

function scoreNameTokens_(nameTokens, queryTokens) {
  let score = 0;
  for (const queryToken of queryTokens) {
    let bestScore = 0;
    for (const nameToken of nameTokens) {
      if (nameToken === queryToken) bestScore = Math.max(bestScore, 100);
      else if (nameToken.startsWith(queryToken))
        bestScore = Math.max(bestScore, 80);
      else if (nameToken.includes(queryToken))
        bestScore = Math.max(bestScore, 60);
      else if (
        queryToken.length >= 4 &&
        editDistanceAtMostOne_(nameToken, queryToken)
      )
        bestScore = Math.max(bestScore, 40);
    }
    if (!bestScore) return -1;
    score += bestScore;
  }
  return score;
}

function saveStudentAndGenerateCard_(name, adminEmail, options = {}) {
  const cleanName = String(name || "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanName)
    return {
      success: false,
      code: "NAME_REQUIRED",
      message: "يرجى إدخال اسم المخدوم.",
    };
  if (cleanName.startsWith("="))
    return {
      success: false,
      code: "INVALID_NAME",
      message: "لا يمكن أن يبدأ الاسم بعلامة =.",
    };
  if (cleanName.length > 120)
    return {
      success: false,
      code: "NAME_TOO_LONG",
      message: "يجب ألا يتجاوز الاسم 120 حرفاً.",
    };
  const birthdate = options.birthdate
    ? normalizeRosterBirthdate_(options.birthdate)
    : "";
  if (options.birthdate && !birthdate) {
    return {
      success: false,
      code: "INVALID_BIRTHDATE",
      message: "يرجى إدخال شهر ويوم صالحين.",
    };
  }
  const phone = normalizeRosterPhone_(options.phone);
  if (phone === null) {
    return {
      success: false,
      code: "INVALID_PHONE",
      message: "يرجى إدخال رقم هاتف صالح.",
    };
  }

  const cleanEmail = String(adminEmail || "")
    .toLowerCase()
    .trim();
  const ss = getTestSpreadsheet_();
  const rosterSheet = ss.getSheetByName("Roster");
  if (!rosterSheet)
    return {
      success: false,
      code: "ROSTER_MISSING",
      message: "شيت Roster غير موجود.",
    };
  ensureRosterSchema_(rosterSheet);

  const reservation = withScriptLock_(() => {
    const lastRow = rosterSheet.getLastRow();
    const rosterData =
      lastRow >= 2
        ? rosterSheet.getRange(2, 1, lastRow - 1, 6).getValues()
        : [];
    const normalizedName = normalizeName_(cleanName);
    for (const row of rosterData) {
      if (
        row[1] &&
        String(row[5] || "").toLowerCase() !== "inactive" &&
        normalizeName_(row[1]) === normalizedName
      ) {
        return {
          success: false,
          code: "DUPLICATE_NAME",
          name: String(row[1]),
          id: String(row[0]),
          message: "يوجد مخدوم مسجل بهذا الاسم بالفعل.",
        };
      }
    }

    const maxId = rosterData.reduce(
      (maximum, row) => Math.max(maximum, Number(row[0]) || 0),
      0,
    );
    const newId = maxId + 1;
    const adminName = getAdminNameByEmail(cleanEmail);
    const newSheet = ss.getSheetByName("New");
    const checkinSheet = ss.getSheetByName("Check-in & Check-out");
    const attendanceSheet = ss.getSheetByName("Attendance");
    const attendanceTimestamp = options.timestamp
      ? new Date(options.timestamp)
      : new Date();

    if (newSheet)
      newSheet.appendRow([
        attendanceTimestamp,
        cleanName,
        cleanEmail,
        adminName,
      ]);
    rosterSheet.appendRow([newId, cleanName, birthdate, phone, "", "Active"]);
    if (attendanceSheet) attendanceSheet.appendRow([newId, cleanName]);

    const shouldAttend = options.attendIfOpen !== false;
    const settings = getSettings();
    if (
      checkinSheet &&
      shouldAttend &&
      isAttendanceTimeAllowedAt_(attendanceTimestamp, settings)
    ) {
      const checkinTime = attendanceTimestamp;
      const delayMin = computeDelayMinutes_(checkinTime, settings);
      checkinSheet.appendRow([
        newId,
        cleanName,
        checkinTime,
        adminName,
        "",
        "",
        delayMin > 0 ? formatDuration_(delayMin) : "",
        "Active",
      ]);
      setAttendanceMark_(
        attendanceSheet,
        newId,
        checkinTime,
        delayMin > 0 ? "+" : "++",
      );
      if (delayMin > 0)
        recordDelay_(
          newId,
          cleanName,
          delayMin,
          checkinTime,
          getAdminNameByEmail(adminEmail),
        );
    }
    return { success: true, id: newId, name: cleanName };
  });

  if (!reservation.success) return reservation;
  const cardRes = generateAllCardsFromRoster(reservation.id);
  const generatedCard = cardRes && Array.isArray(cardRes.cards)
    ? cardRes.cards.find((card) => String(card.id) === String(reservation.id))
    : null;
  const cardUrl = generatedCard ? generatedCard.driveUrl : "";
  let whatsapp = null;
  if (phone) {
    if (cardUrl && isWhatsAppConfiguredForQr_()) {
      whatsapp = sendWhatsAppQrToServant_(reservation.id, "", adminEmail);
    } else {
      whatsapp = {
        success: false,
        code: cardUrl ? "WHATSAPP_NOT_CONFIGURED" : "CARD_GENERATION_FAILED",
      };
    }
  }
  return {
    ...reservation,
    driveUrl: cardUrl,
    cardGenerationFailed: !cardUrl,
    whatsapp,
    code: cardUrl ? "STUDENT_CREATED" : "STUDENT_CREATED_CARD_FAILED",
  };
}

function generateStudentCard_(studentId) {
  const normalizedId = String(studentId || "").trim();
  const rosterSheet = getTestSpreadsheet_().getSheetByName("Roster");
  if (!normalizedId || !rosterSheet || rosterSheet.getLastRow() < 2) {
    return {
      success: false,
      code: "STUDENT_NOT_FOUND",
      message: "لم يتم العثور على المخدوم.",
    };
  }
  ensureRosterSchema_(rosterSheet);

  const rows = rosterSheet.getRange(2, 1, rosterSheet.getLastRow() - 1, 6).getValues();
  const student = rows.find((row) => String(row[0]) === normalizedId);
  if (!student || String(student[5] || "").toLowerCase() === "inactive") {
    return {
      success: false,
      code: "STUDENT_NOT_FOUND",
      message: "لم يتم العثور على المخدوم.",
    };
  }
  if (String(student[4] || "").includes("drive.google.com")) {
    return { success: true, id: student[0], driveUrl: student[4] };
  }

  const cardResult = generateAllCardsFromRoster(student[0]);
  const generatedCard = cardResult && Array.isArray(cardResult.cards)
    ? cardResult.cards.find((card) => String(card.id) === normalizedId)
    : null;
  if (!generatedCard || !generatedCard.driveUrl) {
    return {
      success: false,
      code: "CARD_GENERATION_FAILED",
      message: "تعذر إنشاء بطاقة المخدوم. حاول مرة أخرى.",
    };
  }
  return { success: true, id: student[0], driveUrl: generatedCard.driveUrl };
}

function generateAllCardsFromRoster(targetStudentId, options = {}) {
  try {
    const folderId = getRequiredScriptProperty_("NEW_CARDS_FOLDER_ID");
    const squareTemplateImageId = getRequiredScriptProperty_(
      "CARD_TEMPLATE_IMAGE_ID",
    );
    const blankSlidesTemplateId = getRequiredScriptProperty_(
      "CARD_SLIDES_TEMPLATE_ID",
    );

    const ss = getTestSpreadsheet_();
    const rosterSheet = ss.getSheetByName("Roster");
    ensureRosterSchema_(rosterSheet);
    const rosterLastRow = rosterSheet.getLastRow();
    if (rosterLastRow < 2) return { success: true, cards: [] };
    const data = rosterSheet.getRange(2, 1, rosterLastRow - 1, 6).getValues();
    const folder = DriveApp.getFolderById(folderId);
    const templateImageBlob = DriveApp.getFileById(
      squareTemplateImageId,
    ).getBlob();

    let generatedCards = [];
    for (let i = 0; i < data.length; i++) {
      const studentId = data[i][0];
      const studentName =
        options.nameOverride && String(options.nameOverrideId || targetStudentId) === String(studentId)
          ? options.nameOverride
          : data[i][1];
      if (targetStudentId && String(targetStudentId) !== String(studentId))
        continue;
      if (String(data[i][5] || "").toLowerCase() === "inactive") continue;
      if (
        !options.force &&
        data[i][4] &&
        String(data[i][4]).includes("drive.google.com")
      )
        continue;

      const encryptedToken = encryptId(studentId);
      const qrSizePx = 350;
      const qrApiUrl =
        "https://api.qrserver.com/v1/create-qr-code/?size=" +
        qrSizePx + "x" + qrSizePx +
        "&format=png&margin=16&ecc=M&data=" +
        encodeURIComponent(encryptedToken);
      const qrResponse = UrlFetchApp.fetch(qrApiUrl, { muteHttpExceptions: true });
      if (qrResponse.getResponseCode() !== 200) {
        throw new Error("QR image service returned HTTP " + qrResponse.getResponseCode());
      }
      const qrBlob = qrResponse
        .getBlob()
        .setName(studentName + ".png");

      const tempFile = DriveApp.getFileById(blankSlidesTemplateId).makeCopy(
        "Temp_" + studentId,
        folder,
      );
      try {
        const presentation = SlidesApp.openById(tempFile.getId());
        const slide = presentation.getSlides()[0];
        slide.getPageElements().forEach((el) => el.remove());
        slide.insertImage(templateImageBlob, 0, -20, 400, 600);
        const qrX = 120;
        const qrY = 300;
        const qrW = 160;
        const qrH = 160;
        slide.insertImage(qrBlob, qrX, qrY, qrW, qrH);
        const textBox = slide.insertTextBox(
          studentName.toString().trim(),
          65,
          469,
          240,
          30,
        );
        textBox
          .getText()
          .getParagraphStyle()
          .setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
        textBox
          .getText()
          .getTextStyle()
          .setFontSize(25)
          .setBold(true)
          .setForegroundColor("#3e1e04")
          .setFontFamily("Segoe UI");
        presentation.saveAndClose();

        const exportUrl =
          "https://docs.google.com/presentation/d/" +
          presentation.getId() +
          "/export/png?id=" +
          presentation.getId() +
          "&pageid=" +
          slide.getObjectId();
        const response = UrlFetchApp.fetch(exportUrl, {
          headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
          muteHttpExceptions: true,
        });

        if (response.getResponseCode() !== 200) {
          throw new Error("Slides card export returned HTTP " + response.getResponseCode());
        }
        const finalFile = folder.createFile(
          response.getBlob().setName(studentName + ".png"),
        );
        finalFile.setSharing(
          DriveApp.Access.ANYONE_WITH_LINK,
          DriveApp.Permission.VIEW,
        );
        const driveUrl = finalFile.getUrl();
        if (!options.deferRosterUpdate)
          rosterSheet.getRange(i + 2, 5).setValue(driveUrl);
        generatedCards.push({
          id: studentId,
          name: studentName,
          driveUrl: driveUrl,
        });
      } finally {
        tempFile.setTrashed(true);
      }
    }
    return { success: true, cards: generatedCards };
  } catch (e) {
    console.error("Card generation failed:", e);
    return {
      success: false,
      code: "CARD_GENERATION_FAILED",
      message: "تعذر إنشاء بطاقة المخدوم.",
    };
  }
}
