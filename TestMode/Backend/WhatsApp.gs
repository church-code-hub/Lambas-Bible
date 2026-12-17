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
  else if (!templatesResult.templates.qr_unsent)
    missingProperties.push("TEST_WHATSAPP_APPROVED_TEMPLATE_NAMES (qr_unsent required)");
  const apiReady = apiPropertiesPresent && apiVersionValid &&
    /^[0-9]{5,32}$/.test(config.phoneNumberId || "");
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
      inbox: Boolean(config.phoneNumberId),
      inboundWebhook: Boolean(
        config.phoneNumberId && gatewayReady,
      ),
      deliveryStatus: Boolean(
        config.phoneNumberId && gatewayReady,
      ),
      qrMedia: apiReady && templatesResult.valid &&
        Boolean(templatesResult.templates.qr_unsent),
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

function diagnoseWhatsAppDelivery_() {
  const config = getWhatsAppConfig_();
  const status = getWhatsAppAutomationStatus_();
  const templates = getApprovedWhatsAppTemplates_();
  const missingApiProperties = [];
  if (!String(config.accessToken || "").trim()) {
    missingApiProperties.push("TEST_WHATSAPP_ACCESS_TOKEN");
  }
  if (!String(config.phoneNumberId || "").trim()) {
    missingApiProperties.push("TEST_WHATSAPP_PHONE_NUMBER_ID");
  }
  if (!/^[0-9]{5,32}$/.test(config.phoneNumberId || "")) {
    missingApiProperties.push("TEST_WHATSAPP_PHONE_NUMBER_ID (invalid)");
  }
  if (!/^v\d+\.\d+$/.test(config.graphVersion)) {
    missingApiProperties.push("TEST_WHATSAPP_GRAPH_API_VERSION (invalid)");
  }

  const checks = [
    {
      id: "configuration",
      status: status.providerImplemented && templates.valid ? "ready" : "blocked",
      missingProperties: status.missingProperties,
    },
    {
      id: "templates",
      status: templates.valid ? "configured" : "blocked",
      templateNames: templates.valid ? Object.values(templates.templates) : [],
    },
    diagnoseWhatsAppMetaConnection_(config, missingApiProperties),
    {
      id: "deliveryWebhook",
      status: String(config.gatewayToken || "").trim() &&
          /^[0-9]{5,32}$/.test(config.phoneNumberId || "")
        ? "configured"
        : "blocked",
    },
    diagnoseWhatsAppRecentDelivery_(),
  ];

  return {
    success: true,
    checkedAt: new Date().toISOString(),
    checks,
  };
}

function diagnoseWhatsAppMetaConnection_(config, missingProperties) {
  if (missingProperties.length) {
    return {
      id: "metaConnection",
      status: "not_run",
      missingProperties,
    };
  }

  try {
    const response = UrlFetchApp.fetch(
      whatsappGraphUrl_(
        config,
        config.phoneNumberId + "?fields=id,display_phone_number,verified_name",
      ),
      {
        method: "get",
        headers: { Authorization: "Bearer " + config.accessToken },
        muteHttpExceptions: true,
      },
    );
    const httpStatus = response.getResponseCode();
    let body;
    try {
      body = JSON.parse(response.getContentText() || "{}");
    } catch (error) {
      return {
        id: "metaConnection",
        status: "failed",
        httpStatus,
        detail: "Meta returned an invalid JSON response.",
      };
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return {
        id: "metaConnection",
        status: "failed",
        httpStatus,
        detail: "Meta returned an invalid response object.",
      };
    }

    if (httpStatus < 200 || httpStatus >= 300 || body.error) {
      const providerError = body.error || {};
      return {
        id: "metaConnection",
        status: "failed",
        httpStatus,
        providerCode: providerError.code || "",
        providerSubcode: providerError.error_subcode || "",
        detail: sanitizeWhatsAppDiagnosticText_(
          providerError.message || "Meta rejected the phone number access check.",
        ),
      };
    }
    if (String(body.id || "") !== String(config.phoneNumberId)) {
      return {
        id: "metaConnection",
        status: "failed",
        httpStatus,
        detail: "Meta did not return the configured WhatsApp phone number ID.",
      };
    }
    return {
      id: "metaConnection",
      status: "ready",
      httpStatus,
    };
  } catch (error) {
    const detail = sanitizeWhatsAppDiagnosticText_(
      error && error.message ? error.message : error,
    );
    console.warn("WhatsApp Meta connection check failed.", detail);
    return {
      id: "metaConnection",
      status: "failed",
      detail,
    };
  }
}

function diagnoseWhatsAppRecentDelivery_() {
  const counts = {
    accepted: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
  };
  try {
    const sheet = getTestSpreadsheet_().getSheetByName("WhatsApp Messages");
    if (!sheet || sheet.getLastRow() < 2) {
      return { id: "recentDelivery", status: "not_run", counts };
    }

    const lastColumn = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map((value) => String(value || "").trim());
    const directionColumn = headers.indexOf("Direction");
    const statusColumn = headers.indexOf("Status");
    const receivedAtColumn = headers.indexOf("Received At");
    const failureColumn = headers.indexOf("Delivery Failure");
    if ([directionColumn, statusColumn, receivedAtColumn].some((column) => column < 0)) {
      return {
        id: "recentDelivery",
        status: "failed",
        counts,
        detail: "The WhatsApp message sheet is missing delivery status columns.",
      };
    }

    const maxOutboundRecords = 50;
    const rowBatchSize = 1000;
    const messageIdColumn = headers.indexOf("WhatsApp Message ID");
    let outboundCount = 0;
    let latestOutbound = null;
    let latestFailure = "";
    let staleAcceptedCount = 0;
    const now = Date.now();
    let lastRowToScan = sheet.getLastRow();

    while (lastRowToScan >= 2 && outboundCount < maxOutboundRecords) {
      const firstRowToScan = Math.max(2, lastRowToScan - rowBatchSize + 1);
      const rows = sheet.getRange(
        firstRowToScan,
        1,
        lastRowToScan - firstRowToScan + 1,
        lastColumn,
      ).getValues();
      for (let index = rows.length - 1; index >= 0; index--) {
        const row = rows[index];
        if (String(row[directionColumn] || "").toLowerCase() !== "outbound") continue;
        outboundCount++;
        const messageStatus = String(row[statusColumn] || "").toLowerCase();
        if (Object.prototype.hasOwnProperty.call(counts, messageStatus)) {
          counts[messageStatus]++;
        }
        if (!latestOutbound) {
          latestOutbound = {
            status: messageStatus || "unknown",
            messageIdPresent: messageIdColumn >= 0 && Boolean(row[messageIdColumn]),
          };
        }
        if (!latestFailure && messageStatus === "failed" && failureColumn >= 0) {
          latestFailure = sanitizeWhatsAppDiagnosticText_(row[failureColumn]);
        }
        const receivedAt = row[receivedAtColumn] instanceof Date
          ? row[receivedAtColumn].getTime()
          : Date.parse(String(row[receivedAtColumn] || ""));
        if (
          messageStatus === "accepted" &&
          Number.isFinite(receivedAt) &&
          now - receivedAt >= 10 * 60 * 1000
        ) staleAcceptedCount++;
        if (outboundCount >= maxOutboundRecords) break;
      }
      lastRowToScan = firstRowToScan - 1;
    }

    if (!outboundCount) return { id: "recentDelivery", status: "not_run", counts };
    const result = {
      id: "recentDelivery",
      status: counts.failed ? "failed" : staleAcceptedCount ? "warning" : "ready",
      counts,
      outboundCount,
      latestOutbound,
      staleAcceptedCount,
    };
    if (latestFailure) result.latestFailure = latestFailure;
    return result;
  } catch (error) {
    const detail = sanitizeWhatsAppDiagnosticText_(
      error && error.message ? error.message : error,
    );
    console.error("WhatsApp delivery history check failed.", detail);
    return {
      id: "recentDelivery",
      status: "failed",
      counts,
      detail,
    };
  }
}

function sanitizeWhatsAppDiagnosticText_(value) {
  return String(value || "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/access_token[=:]\s*[^&\s]+/gi, "access_token=[redacted]")
    .slice(0, 200);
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
    let result;
    if (intent.type === "qr_unsent") {
      const roster = getRosterManagement_();
      if (!roster.success) throw new Error(roster.message || "Could not load the Test Mode roster.");
      const person = roster.people.find((entry) =>
        String(entry.id) === intent.personId
      );
      if (!person) throw new Error("The Test Mode contact was not found.");
      result = sendWhatsAppQrTemplateForPerson_(
        person,
        intent.recipient,
        payload.language,
      );
      if (!result.success) {
        const error = new Error(result.message || "Could not send the QR template.");
        error.code = result.code;
        throw error;
      }
    } else {
      result = sendWhatsAppApiMessage_(intent.recipient, {
        type: "template",
        template,
      });
    }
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
        code: error && error.code || "WHATSAPP_SEND_FAILED",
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
    /^v\d+\.\d+$/.test(config.graphVersion) &&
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

function recordWhatsAppConsent_(personId, optedIn) {
  const cleanPersonId = String(personId || "").trim();
  if (!/^[0-9A-Za-z_-]{1,128}$/.test(cleanPersonId) ||
      typeof optedIn !== "boolean") {
    return {
      success: false,
      code: "WHATSAPP_CONSENT_INVALID",
      message: "A valid Test Mode contact and consent value are required.",
    };
  }
  return withScriptLock_(() => {
    const spreadsheet = getTestSpreadsheet_();
    let sheet = spreadsheet.getSheetByName("WhatsApp Consent");
    if (!sheet) {
      sheet = spreadsheet.insertSheet("WhatsApp Consent");
      sheet.getRange(1, 1, 1, 2).setValues([["Person ID", "Opted In"]]);
      sheet.setFrozenRows(1);
    } else if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
      sheet.getRange(1, 1, 1, 2).setValues([["Person ID", "Opted In"]]);
    }

    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    const values = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
    const headers = values[0].map((value) => String(value || "").trim());
    const idColumn = headers.indexOf("Person ID");
    const consentColumn = headers.indexOf("Opted In");
    if (idColumn < 0 || consentColumn < 0) {
      return {
        success: false,
        code: "WHATSAPP_CONSENT_SCHEMA_INVALID",
        message: "The Test Mode WhatsApp Consent sheet has invalid headers.",
      };
    }

    const existingIndex = values.slice(1).findIndex((row) =>
      String(row[idColumn] || "").trim() === cleanPersonId
    );
    if (existingIndex < 0) {
      const row = Array(lastColumn).fill("");
      row[idColumn] = cleanPersonId;
      row[consentColumn] = optedIn;
      sheet.appendRow(row);
    } else {
      const rowNumber = existingIndex + 2;
      sheet.getRange(rowNumber, idColumn + 1).setValue(cleanPersonId);
      sheet.getRange(rowNumber, consentColumn + 1).setValue(optedIn);
    }
    return { success: true, personId: cleanPersonId, optedIn };
  });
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

function normalizeWhatsAppRecipient_(phone, config) {
  const normalized = normalizeWhatsAppPhone_(phone, config.defaultCountryCode);
  if (!normalized) {
    throw new Error("Enter a valid phone number with country code.");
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
  ]);
  const recipient = normalizeWhatsAppRecipient_(phone, config);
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
  const config = requireWhatsAppConfig_(["accessToken", "phoneNumberId"]);
  const normalizedRecipient = normalizeWhatsAppRecipient_(recipient, config);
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
        "accepted",
        "",
      );
    } catch (error) {
      console.error("WhatsApp accepted the send but its inbox record failed.", error);
    }
    return {
      success: true,
      recipient: normalizedRecipient,
      messageId,
      status: "accepted",
    };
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

function getWhatsAppQrFileId_(person) {
  const directId = String(person && person.fileId || "").trim();
  if (directId) return directId;
  const driveUrl = String(person && person.driveUrl || "");
  const fileMatch = driveUrl.match(/\/d\/([A-Za-z0-9_-]+)/) ||
    driveUrl.match(/[?&]id=([A-Za-z0-9_-]+)/);
  return fileMatch ? fileMatch[1] : "";
}

function sendWhatsAppImageHeaderTemplate_(
  recipient,
  templateName,
  languageCode,
  mediaId,
  bodyText,
) {
  return sendWhatsAppApiMessage_(recipient, {
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        {
          type: "header",
          parameters: [{
            type: "image",
            image: { id: mediaId },
          }],
        },
        {
          type: "body",
          parameters: [{ type: "text", text: bodyText }],
        },
      ],
    },
  });
}

function sendWhatsAppQrTemplateForPerson_(
  person,
  phone,
  languageValue,
  bodyTextValue,
) {
  if (!person || !person.active) {
    return {
      success: false,
      code: "WHATSAPP_RECIPIENT_NOT_FOUND",
      message: "The active Test Mode contact was not found.",
    };
  }
  const personId = String(person.id || "").trim();
  if (!isWhatsAppConsentGranted_(personId)) {
    return {
      success: false,
      code: "WHATSAPP_OPT_IN_REQUIRED",
      message: "Recipient consent is not recorded for this Test Mode contact.",
    };
  }
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
  ]);
  const templates = getApprovedWhatsAppTemplates_();
  const templateName = templates.valid && templates.templates.qr_unsent;
  if (!templateName) {
    return {
      success: false,
      code: "WHATSAPP_TEMPLATE_NOT_APPROVED",
      message: "An approved QR image-header template is required.",
    };
  }
  const recipient = normalizeWhatsAppRecipient_(
    phone || person.phone,
    config,
  );
  const fileId = getWhatsAppQrFileId_(person);
  if (!fileId) {
    return {
      success: false,
      code: "CARD_GENERATION_FAILED",
      message: "This Test Mode contact does not have a generated QR card.",
    };
  }
  const firstName = String(person.name || "").trim().split(/\s+/)[0];
  if (!firstName) {
    return {
      success: false,
      code: "WHATSAPP_NAME_REQUIRED",
      message: "The Test Mode contact needs a first name for this template.",
    };
  }
  const bodyText = typeof bodyTextValue === "string" && bodyTextValue.trim()
    ? bodyTextValue.trim()
    : firstName;
  const mediaId = uploadWhatsAppImage_(
    DriveApp.getFileById(fileId).getBlob(),
    "servant-qr.png",
  );
  return sendWhatsAppImageHeaderTemplate_(
    recipient,
    templateName,
    validWhatsAppLanguage_(languageValue) ||
      validWhatsAppLanguage_(config.templateLanguage) || "en",
    mediaId,
    bodyText,
  );
}

function sendWhatsAppQrTemplateToServant_(id) {
  const roster = getRosterManagement_();
  if (!roster.success) return roster;
  const person = roster.people.find((entry) => String(entry.id) === String(id));
  if (!person || !person.active) {
    return {
      success: false,
      code: "PERSON_NOT_FOUND",
      message: "الشخص غير موجود أو غير نشط.",
    };
  }
  return sendWhatsAppQrTemplateForPerson_(person, person.phone);
}

function sendWhatsAppQrForPerson_(person, phone) {
  const config = requireWhatsAppConfig_([
    "accessToken",
    "phoneNumberId",
  ]);
  const recipient = normalizeWhatsAppRecipient_(phone, config);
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
  if (!isWhatsAppConsentGranted_(String(person.id))) {
    return {
      success: false,
      code: "WHATSAPP_OPT_IN_REQUIRED",
      message: "Recipient consent is not recorded for this Test Mode contact.",
    };
  }
  let recipient;
  let config;
  try {
    config = requireWhatsAppConfig_([
      "accessToken",
      "phoneNumberId",
    ]);
    recipient = normalizeWhatsAppRecipient_(targetPhone, config);
    assertWhatsAppFreeFormWindow_(recipient);
  } catch (error) {
    return {
      success: false,
      code: error && error.code || "WHATSAPP_SEND_FAILED",
      message: safeBackendErrorMessage_(error, "WhatsApp QR"),
    };
  }
  const savedRecipient = normalizeWhatsAppPhone_(
    person.phone,
    config.defaultCountryCode,
  );
  if (recipient !== savedRecipient) {
    const saved = updateRosterPerson_(person.id, person.name, true, adminEmail, {
      phone: targetPhone,
    });
    if (!saved.success) return saved;
    person.phone = targetPhone;
  }
  try {
    const fileId = getWhatsAppQrFileId_(person);
    if (!fileId) {
      throw new Error("This servant does not have a generated QR card yet.");
    }
    return sendWhatsAppQrForPerson_(
      { ...person, fileId },
      recipient,
    );
  } catch (error) {
    console.error("Could not send servant QR through WhatsApp.", error);
    return {
      success: false,
      code: error && error.code === "WHATSAPP_TEMPLATE_REQUIRED"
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
      const result = sendWhatsAppQrTemplateForPerson_(person, person.phone);
      if (!result.success) {
        const error = new Error(result.message || "Could not send the QR template.");
        error.code = result.code;
        throw error;
      }
      markWhatsAppIdempotencySent_(state.key);
      summary.sent++;
    } catch (error) {
      if (reservationKey) releaseWhatsAppIdempotency_(reservationKey);
      summary.failed++;
      if (summary.failures.length < 5) {
        summary.failures.push({
          name: person.name,
          code: error && error.code || "WHATSAPP_SEND_FAILED",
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
  const templateType = templates.valid
    ? Object.keys(templates.templates).find((type) =>
      templates.templates[type] === name
    )
    : "";
  if (!templateType) {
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
  const values = parameters === undefined ? [] : parameters;
  if (!Array.isArray(values) || values.length > 10 ||
      values.some((value) => typeof value !== "string" || value.length > 1024)) {
    return {
      success: false,
      code: "INVALID_TEMPLATE_PARAMETERS",
      message: "Template parameters must be up to 10 text values of 1,024 characters or less.",
    };
  }
  const languageCode =
    validWhatsAppLanguage_(language) ||
    validWhatsAppLanguage_(getWhatsAppConfig_().templateLanguage) ||
    "en";
  if (templateType === "qr_unsent") {
    const recipient = getWhatsAppActivePersonByPhone_(phone);
    if (!recipient.success) return recipient;
    try {
      return sendWhatsAppQrTemplateForPerson_(
        recipient.person,
        recipient.phone,
        languageCode,
      );
    } catch (error) {
      return {
        success: false,
        code: error && error.code || "WHATSAPP_SEND_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp QR template"),
      };
    }
  }
  if (templateType === "birthday") {
    const recipient = getWhatsAppActivePersonByPhone_(phone);
    if (!recipient.success) return recipient;
    const firstName = getWhatsAppFirstName_(recipient.person.name);
    if (!firstName) {
      return {
        success: false,
        code: "WHATSAPP_RECIPIENT_NAME_REQUIRED",
        message: "The Test Mode contact needs a name before sending this template.",
      };
    }
    const config = getWhatsAppConfig_();
    if (!config.birthdayImageId) {
      return {
        success: false,
        code: "WHATSAPP_NOT_CONFIGURED",
        message: "The Test Mode birthday image is not configured.",
      };
    }
    try {
      const mediaId = uploadWhatsAppImage_(
        DriveApp.getFileById(config.birthdayImageId).getBlob(),
        "birthday-cake.png",
      );
      return sendWhatsAppImageHeaderTemplate_(
        recipient.phone,
        name,
        validWhatsAppLanguage_(language) ||
          validWhatsAppLanguage_(config.birthdayLanguage) || "en",
        mediaId,
        firstName,
      );
    } catch (error) {
      return {
        success: false,
        code: error && error.code || "WHATSAPP_SEND_FAILED",
        message: safeBackendErrorMessage_(error, "WhatsApp birthday template"),
      };
    }
  }
  const components = values.length
    ? [{
      type: "body",
      parameters: values.map((text) => ({ type: "text", text })),
    }]
    : [];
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

function getWhatsAppActivePersonByPhone_(phone) {
  const config = getWhatsAppConfig_();
  const recipientPhone = normalizeWhatsAppPhone_(
    phone,
    config.defaultCountryCode,
  );
  if (!recipientPhone) {
    return {
      success: false,
      code: "INVALID_PHONE",
      message: "Enter a valid phone number.",
    };
  }
  const roster = getRosterManagement_();
  if (!roster.success) return roster;
  const person = roster.people.find((entry) =>
    entry.active &&
    normalizeWhatsAppPhone_(entry.phone, config.defaultCountryCode) ===
      recipientPhone
  );
  if (!person) {
    return {
      success: false,
      code: "WHATSAPP_RECIPIENT_NOT_FOUND",
      message: "The phone number does not belong to an active Test Mode contact.",
    };
  }
  return { success: true, person, phone: recipientPhone };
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
    normalized.changes.forEach((value) => {
      if (value.phoneNumberId !== String(config.phoneNumberId)) return;
      value.messages.forEach((message) => {
        const sender = normalizeWhatsAppPhone_(message.from, config.defaultCountryCode);
        if (!sender) return;
        if (recordWhatsAppInboundMessage_(message, sender)) saved++;
      });
      value.statuses.forEach((status) => {
        const recipient = normalizeWhatsAppPhone_(status.recipient_id, config.defaultCountryCode);
        if (!recipient) return;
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
    if (type === "template") {
      const preview = whatsappTemplateMessagePreview_(
        message.template,
        status !== "failed",
      );
      extracted.content = preview.content;
      extracted.mediaReference = preview.mediaReference;
    }
    sheet.appendRow([
      new Date(), recipient, "outbound", type,
      safeWhatsAppCell_(extracted.content), messageId || "", status || "sent",
      recipient, recipient, extracted.mediaReference,
      safeWhatsAppCell_(failure || ""), false, latestInbound || "",
      "", "", status === "failed" ? new Date() : "",
    ]);
  });
}

function whatsappTemplateMessagePreview_(template, includeMedia) {
  const name = String(template && template.name || "approved template")
    .replace(/[\r\n]/g, " ")
    .slice(0, 128);
  const components = template && Array.isArray(template.components)
    ? template.components
    : [];
  const variables = [];
  let mediaReference = "";
  let hasImage = false;
  components.forEach((component) => {
    if (!component || !Array.isArray(component.parameters)) return;
    component.parameters.forEach((parameter) => {
      if (component.type === "body" && parameter.type === "text") {
        const value = String(parameter.text || "").replace(/\s+/g, " ").trim();
        if (value) variables.push(value);
      }
      if (component.type === "header" && parameter.type === "image") {
        const imageId = String(parameter.image && parameter.image.id || "").trim();
        if (/^[A-Za-z0-9._:-]{1,256}$/.test(imageId)) {
          hasImage = true;
          if (includeMedia) mediaReference = imageId;
        }
      }
    });
  });
  const lines = [`Template: ${name}`];
  if (variables.length) lines.push(`Variables: ${variables.join(", ")}`);
  if (hasImage && includeMedia) lines.push("Image attached");
  return {
    content: lines.join("\n").slice(0, 4096),
    mediaReference,
  };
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
    recipient = normalizeWhatsAppRecipient_(phone, config);
  } catch (error) {
    return {
      success: false,
      code: "INVALID_PHONE",
      message: safeBackendErrorMessage_(error, "WhatsApp inbox"),
    };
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
  const headers = whatsappHeaderColumnMap_(sheet);
  const lastRow = sheet.getLastRow();
  const rows = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn())
    .getValues();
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
  const mediaType = type === "template" && mediaId ? "image" : type;
  if (
    !["image", "audio"].includes(mediaType) ||
    !/^[A-Za-z0-9._:-]{1,256}$/.test(mediaId)
  ) {
    return {
      success: false,
      code: "WHATSAPP_MEDIA_UNSUPPORTED",
      message: "This media type cannot be previewed.",
    };
  }
  normalizeWhatsAppRecipient_(row[headers.Phone], config);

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
  const maxBytes = mediaType === "image"
    ? WHATSAPP_MAX_IMAGE_BYTES_
    : WHATSAPP_MAX_AUDIO_BYTES_;
  const fileSize = Number(metadata.file_size);
  const supportedMimeType = mediaType === "image"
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

