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

