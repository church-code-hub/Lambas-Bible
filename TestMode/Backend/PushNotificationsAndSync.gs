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
          whatsappOptIn: event.whatsappOptIn === true,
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
