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
    } else if (action === "diagnose_whatsapp_delivery") {
      result = diagnoseWhatsAppDelivery_();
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
        whatsappOptIn: data.whatsappOptIn === true,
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
  if (options.whatsappOptIn === true && !phone) {
    return {
      success: false,
      code: "WHATSAPP_PHONE_REQUIRED",
      message: "أدخل رقم هاتف قبل تسجيل الموافقة على واتساب.",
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
  if (options.whatsappOptIn === true) {
    let consent;
    try {
      consent = recordWhatsAppConsent_(String(reservation.id), true);
    } catch (error) {
      console.error("Could not record WhatsApp consent for the new servant.", error);
      consent = {
        success: false,
        code: "WHATSAPP_CONSENT_SAVE_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp consent"),
      };
    }
    if (!consent.success) {
      whatsapp = consent;
    } else if (!cardUrl) {
      whatsapp = {
        success: false,
        code: "CARD_GENERATION_FAILED",
      };
    } else {
      try {
        whatsapp = sendWhatsAppQrTemplateToServant_(reservation.id);
      } catch (error) {
        console.error("Could not send the QR template after recording consent.", error);
        whatsapp = {
          success: false,
          code: "WHATSAPP_SEND_FAILED",
          message: safeBackendErrorMessage_(error, "WhatsApp QR"),
        };
      }
    }
  } else if (phone) {
    whatsapp = {
      success: false,
      skipped: true,
      code: "WHATSAPP_OPT_IN_REQUIRED",
    };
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
