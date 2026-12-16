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
