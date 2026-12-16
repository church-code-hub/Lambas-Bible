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

