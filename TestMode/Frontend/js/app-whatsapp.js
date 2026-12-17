const whatsAppUiState = {
  conversations: [],
  messages: [],
  mediaCache: new Map(),
  mediaCacheBytes: 0,
  mediaCacheGeneration: 0,
  mediaLoading: new Set(),
  templates: {},
  connectionStatus: null,
  activePhone: "",
  filter: "all",
  search: "",
  loading: null,
  isLoading: false,
  sending: false,
  campaignRunning: false,
  qrOffset: 0,
  pollTimer: null,
  listenersBound: false,
  generation: 0,
  diagnosticsRunning: false,
};

function whatsAppElement(id) {
  return document.getElementById(id);
}

function whatsAppClearMediaState() {
  whatsAppUiState.mediaCache.clear();
  whatsAppUiState.mediaCacheBytes = 0;
  whatsAppUiState.mediaCacheGeneration++;
  whatsAppUiState.mediaLoading.clear();
}

function whatsAppCacheMedia(messageId, media) {
  const maxCacheBytes = 24 * 1024 * 1024;
  const mediaBytes = media.base64.length;
  const previous = whatsAppUiState.mediaCache.get(messageId);
  if (previous) {
    whatsAppUiState.mediaCache.delete(messageId);
    whatsAppUiState.mediaCacheBytes -= previous.base64.length;
  }
  if (mediaBytes > maxCacheBytes) return;
  while (whatsAppUiState.mediaCache.size && (
    whatsAppUiState.mediaCacheBytes + mediaBytes > maxCacheBytes
  )) {
    const oldestEntry = whatsAppUiState.mediaCache.entries().next().value;
    if (!oldestEntry) break;
    whatsAppUiState.mediaCache.delete(oldestEntry[0]);
    whatsAppUiState.mediaCacheBytes -= oldestEntry[1].base64.length;
  }
  whatsAppUiState.mediaCache.set(messageId, media);
  whatsAppUiState.mediaCacheBytes += mediaBytes;
}

function whatsAppText(key, values = {}) {
  let text = translations?.[currentLang]?.[key] || key;
  Object.entries(values).forEach(([name, value]) => {
    text = text.replaceAll(`{${name}}`, String(value));
  });
  return text;
}

function whatsAppSetLiveStatus(key, values = {}) {
  const live = whatsAppElement("whatsAppLiveStatus");
  if (live) live.textContent = whatsAppText(key, values);
}

function whatsAppSetConversationError(message) {
  const error = whatsAppElement("whatsAppConversationError");
  if (!error) return;
  error.textContent = message || "";
  error.hidden = !message;
}

function whatsAppActionError(result, fallbackKey) {
  if (result?.code === "OWNER_REQUIRED")
    return whatsAppText("whatsAppCampaignOwnerOnly");
  return result?.message || whatsAppText(fallbackKey);
}

function whatsAppFormatDate(value, options = {}) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(currentLang === "ar" ? "ar" : "en", options);
}

function whatsAppFormatConversationTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const locale = currentLang === "ar" ? "ar" : "en";
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return date.toLocaleTimeString(locale, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString(locale, {
    month: "numeric",
    day: "numeric",
  });
}

function whatsAppParseTemplatePreview(value) {
  const lines = String(value || "").split(/\r?\n/);
  const match = lines[0]?.match(/^Template:\s*(.+)$/);
  if (!match) return null;
  const variablesLine = lines.find((line) => line.startsWith("Variables: "));
  return {
    name: match[1].trim(),
    variables: variablesLine ? variablesLine.slice("Variables: ".length) : "",
    hasImage: lines.includes("Image attached"),
  };
}

function whatsAppGetMediaType(message) {
  return message?.type === "template" && message.mediaReference
    ? "image"
    : message?.type || "";
}

function whatsAppContactInitials(name, phone = "") {
  const initials = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("");
  return initials || String(phone || "").replace(/\D/g, "").slice(-2);
}

function whatsAppIsMobileLayout() {
  return Boolean(window.matchMedia?.("(max-width: 760px)").matches);
}

function whatsAppBackToConversationList() {
  const previousPhone = whatsAppUiState.activePhone;
  whatsAppUiState.activePhone = "";
  whatsAppClearMediaState();
  whatsAppRenderConversations();
  whatsAppRenderMessages();
  const list = whatsAppElement("whatsAppConversations");
  const previousConversation = Array.from(
    list?.querySelectorAll("[data-phone]") || [],
  ).find((button) => button.dataset.phone === previousPhone);
  (previousConversation || whatsAppElement("whatsAppSearch"))?.focus();
}

function whatsAppGetActiveConversation() {
  return whatsAppUiState.conversations.find(
    (conversation) => conversation.phone === whatsAppUiState.activePhone,
  );
}

function whatsAppWindowIsOpen(conversation) {
  if (!conversation) return false;
  if (typeof conversation.windowOpen === "boolean")
    return conversation.windowOpen;
  const latest = Date.parse(conversation.lastInboundAt || "");
  const age = Date.now() - latest;
  return Number.isFinite(latest) && age >= 0 && age < 24 * 60 * 60 * 1000;
}

function whatsAppRenderConnectionStatus() {
  const container = whatsAppElement("whatsAppConnectionStatus");
  const statusText = whatsAppElement("whatsAppAutomationStatus");
  if (!container) return;
  const status = whatsAppUiState.connectionStatus;
  container.replaceChildren();
  if (!status) {
    if (statusText)
      statusText.textContent = whatsAppText("whatsAppConnectionFailed");
    const qrButton = whatsAppElement("whatsAppQrCampaignButton");
    const birthdayButton = whatsAppElement("whatsAppBirthdayCampaignButton");
    if (qrButton) qrButton.disabled = true;
    if (birthdayButton) birthdayButton.disabled = true;
    return;
  }

  const features = status.features || {};
  const items = [
    [
      "whatsAppSendingSetup",
      features.textMessaging
        ? "whatsAppSettingsPresent"
        : "whatsAppSettingsMissing",
    ],
    [
      "whatsAppTemplatesSetup",
      features.templates ? "whatsAppSettingsPresent" : "whatsAppSettingsMissing",
    ],
    [
      "whatsAppInboxSetup",
      features.inbox ? "whatsAppSettingsPresent" : "whatsAppSettingsMissing",
    ],
    [
      "whatsAppWebhookSetup",
      features.inboundWebhook
        ? "whatsAppSettingsPresent"
        : "whatsAppSettingsMissing",
    ],
    [
      "whatsAppAutomationSetup",
      status.enabled ? "whatsAppEnabled" : "whatsAppDisabled",
    ],
  ];
  items.forEach(([labelKey, valueKey]) => {
    const term = document.createElement("dt");
    term.textContent = whatsAppText(labelKey);
    const value = document.createElement("dd");
    value.textContent = whatsAppText(valueKey);
    container.append(term, value);
  });

  const missing = Array.isArray(status.missingProperties)
    ? status.missingProperties
    : [];
  const missingTerm = document.createElement("dt");
  missingTerm.textContent = whatsAppText("whatsAppMissingConfiguration");
  const missingValue = document.createElement("dd");
  missingValue.textContent = missing.length
    ? missing.join(", ")
    : whatsAppText("whatsAppAllCredentialsPresent");
  container.append(missingTerm, missingValue);

  if (statusText) {
    statusText.textContent = status.providerImplemented
      ? whatsAppText("whatsAppConnectionConfigured")
      : whatsAppText("whatsAppConnectionIncomplete");
  }
  const qrButton = whatsAppElement("whatsAppQrCampaignButton");
  if (qrButton)
    qrButton.disabled =
      !navigator.onLine ||
      whatsAppUiState.campaignRunning ||
      features.qrMedia !== true;
  const birthdayButton = whatsAppElement("whatsAppBirthdayCampaignButton");
  if (birthdayButton)
    birthdayButton.disabled =
      !navigator.onLine ||
      whatsAppUiState.campaignRunning ||
      features.birthdayCampaign !== true;
}

function whatsAppDiagnosticDetails(check) {
  const missing = Array.isArray(check.missingProperties)
    ? check.missingProperties.join(", ")
    : "";
  if (check.id === "configuration") {
    return missing
      ? whatsAppText("whatsAppDiagnosticMissingProperties", { properties: missing })
      : whatsAppText("whatsAppDiagnosticConfigurationReady");
  }
  if (check.id === "templates") {
    const templates = Array.isArray(check.templateNames)
      ? check.templateNames.join(", ")
      : "";
    return templates
      ? whatsAppText("whatsAppDiagnosticTemplatesConfigured", { templates })
      : whatsAppText("whatsAppDiagnosticTemplatesMissing");
  }
  if (check.id === "metaConnection") {
    if (check.status === "not_run") {
      return missing
        ? whatsAppText("whatsAppDiagnosticMissingProperties", { properties: missing })
        : whatsAppText("whatsAppDiagnosticMetaNotChecked");
    }
    if (check.status === "ready") {
      return whatsAppText("whatsAppDiagnosticMetaConnected", {
        httpStatus: check.httpStatus || "",
      });
    }
    const providerCode = check.providerCode
      ? `Meta ${whatsAppText("whatsAppDiagnosticErrorCode", { code: check.providerCode })}`
      : "";
    const httpStatus = check.httpStatus
      ? `HTTP ${check.httpStatus}`
      : "";
    return [httpStatus, providerCode, check.detail].filter(Boolean).join(" · ") ||
      whatsAppText("whatsAppDiagnosticMetaNotChecked");
  }
  if (check.id === "deliveryWebhook") {
    return check.status === "configured"
      ? whatsAppText("whatsAppDiagnosticWebhookNotVerified")
      : whatsAppText("whatsAppDiagnosticWebhookMissing");
  }
  if (check.id === "recentDelivery") {
    const counts = check.counts || {};
    if (check.status === "not_run") {
      return check.detail || whatsAppText("whatsAppDiagnosticNoHistory");
    }
    const summary = whatsAppText("whatsAppDiagnosticDeliveryCounts", {
      accepted: counts.accepted || 0,
      sent: counts.sent || 0,
      delivered: counts.delivered || 0,
      read: counts.read || 0,
      failed: counts.failed || 0,
    });
    const stale = check.staleAcceptedCount
      ? whatsAppText("whatsAppDiagnosticStaleAccepted", {
        count: check.staleAcceptedCount,
      })
      : "";
    const failure = check.latestFailure
      ? whatsAppText("whatsAppDiagnosticLatestFailure", {
        detail: check.latestFailure,
      })
      : "";
    return [summary, stale, failure, check.detail].filter(Boolean).join(" · ");
  }
  return check.detail || "";
}

function whatsAppRenderDiagnostics(result) {
  const container = whatsAppElement("whatsAppDiagnostics");
  if (!container) return;
  container.replaceChildren();
  if (
    !result?.success ||
    !Array.isArray(result.checks) ||
    !result.checks.length ||
    result.checks.some((check) => !check || typeof check.id !== "string")
  ) {
    const error = document.createElement("p");
    error.textContent =
      result?.message || whatsAppText("whatsAppDiagnosticsFailed");
    container.appendChild(error);
    container.hidden = false;
    return;
  }

  const labels = {
    configuration: "whatsAppDiagnosticConfiguration",
    templates: "whatsAppDiagnosticTemplates",
    metaConnection: "whatsAppDiagnosticMetaConnection",
    deliveryWebhook: "whatsAppDiagnosticDeliveryWebhook",
    recentDelivery: "whatsAppDiagnosticRecentSends",
  };
  result.checks.forEach((check) => {
    const item = document.createElement("section");
    const allowedStates = [
      "ready",
      "configured",
      "blocked",
      "failed",
      "warning",
      "not_run",
    ];
    const state = allowedStates.includes(check.status) ? check.status : "not_run";
    item.className = "whatsapp-diagnostic-item";
    item.dataset.state = state;
    const heading = document.createElement("div");
    heading.className = "whatsapp-diagnostic-heading";
    const title = document.createElement("strong");
    title.textContent = whatsAppText(
      labels[check.id] || "whatsAppDiagnosticRecentSends",
    );
    const stateLabel = document.createElement("span");
    stateLabel.textContent = whatsAppText(`whatsAppDiagnosticState${state}`);
    heading.append(title, stateLabel);
    item.appendChild(heading);
    const detail = whatsAppDiagnosticDetails(check);
    if (detail) {
      const description = document.createElement("p");
      description.textContent = detail;
      item.appendChild(description);
    }
    container.appendChild(item);
  });
  container.hidden = false;
}

async function whatsAppRunDiagnostics() {
  const button = whatsAppElement("whatsAppRunDiagnosticsButton");
  if (!button || whatsAppUiState.diagnosticsRunning) return;
  whatsAppUiState.diagnosticsRunning = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  whatsAppSetLiveStatus("whatsAppDiagnosticsRunning");
  try {
    const result = await apiCall("diagnose_whatsapp_delivery");
    if (
      !result?.success ||
      !Array.isArray(result.checks) ||
      !result.checks.length ||
      result.checks.some((check) => !check || typeof check.id !== "string")
    ) {
      throw new Error(
        result?.message || whatsAppText("whatsAppDiagnosticsFailed"),
      );
    }
    whatsAppRenderDiagnostics(result);
    whatsAppSetLiveStatus("whatsAppDiagnosticsComplete");
  } catch (error) {
    whatsAppRenderDiagnostics({
      success: false,
      message: error?.message || whatsAppText("whatsAppDiagnosticsFailed"),
    });
    whatsAppSetLiveStatus("whatsAppDiagnosticsFailed");
  } finally {
    whatsAppUiState.diagnosticsRunning = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function whatsAppRenderTemplateOptions() {
  const select = whatsAppElement("whatsAppTemplateSelect");
  if (!select) return;
  const templates = whatsAppUiState.templates;
  const selected = select.value;
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = whatsAppText("whatsAppTemplateLabel");
  select.appendChild(placeholder);

  Object.entries(templates).forEach(([type, templateName]) => {
    const option = document.createElement("option");
    option.value = templateName;
    option.textContent = `${whatsAppText(
      type === "qr_unsent"
        ? "whatsAppQrCampaign"
        : type === "checkout_all"
          ? "whatsAppCheckoutCampaign"
          : "whatsAppBirthdayCampaign",
    )} (${templateName})`;
    select.appendChild(option);
  });
  if (Object.values(templates).includes(selected)) select.value = selected;
}

function whatsAppSelectedTemplateType() {
  const templateName = whatsAppElement("whatsAppTemplateSelect")?.value || "";
  return Object.keys(whatsAppUiState.templates).find(
    (type) => whatsAppUiState.templates[type] === templateName,
  ) || "";
}

function whatsAppTemplateUsesAutomaticData(type) {
  return type === "qr_unsent" || type === "birthday";
}

function whatsAppHandleTemplateSelectionChange() {
  if (whatsAppTemplateUsesAutomaticData(whatsAppSelectedTemplateType())) {
    const parameters = whatsAppElement("whatsAppTemplateParameters");
    if (parameters) parameters.value = "";
  }
  whatsAppRenderMessages();
}

function whatsAppRenderConversations() {
  const container = whatsAppElement("whatsAppConversations");
  if (!container) return;
  container.setAttribute("aria-busy", String(whatsAppUiState.isLoading));
  const query = whatsAppUiState.search.trim().toLocaleLowerCase();
  const conversations = whatsAppUiState.conversations.filter((conversation) => {
    if (
      whatsAppUiState.filter === "unread" &&
      Number(conversation.unreadCount || 0) <= 0
    )
      return false;
    const searchValue = `${conversation.name || ""} ${conversation.phone || ""}`
      .toLocaleLowerCase();
    return !query || searchValue.includes(query);
  });
  container.replaceChildren();
  if (!conversations.length) {
    const hasConversations = whatsAppUiState.conversations.length > 0;
    if (whatsAppUiState.isLoading && !hasConversations && !query) {
      const loading = document.createElement("p");
      loading.className = "whatsapp-loading-state";
      loading.textContent = whatsAppText("whatsAppLoadingConversations");
      container.appendChild(loading);
      return;
    }
    const empty = document.createElement("div");
    empty.className = "whatsapp-empty-state";
    const title = document.createElement("strong");
    title.textContent = whatsAppText(
      query
        ? "whatsAppNoSearchResults"
        : whatsAppUiState.filter === "unread" && hasConversations
          ? "whatsAppNoUnreadConversations"
          : "whatsAppNoConversations",
    );
    empty.appendChild(title);
    if (!hasConversations && !query && whatsAppUiState.filter === "all") {
      const hint = document.createElement("p");
      hint.textContent = whatsAppText("whatsAppNoConversationsHint");
      empty.appendChild(hint);
    }
    container.appendChild(empty);
    return;
  }

  conversations.forEach((conversation) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "whatsapp-conversation";
    button.dataset.phone = conversation.phone;
    button.setAttribute(
      "aria-current",
      String(conversation.phone === whatsAppUiState.activePhone),
    );
    const avatar = document.createElement("span");
    avatar.className = "whatsapp-conversation-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = whatsAppContactInitials(
      conversation.name,
      conversation.phone,
    );
    const name = document.createElement("span");
    name.className = "whatsapp-conversation-name";
    name.textContent =
      conversation.name || whatsAppText("whatsAppUnknownContact");
    const time = document.createElement("time");
    time.className = "whatsapp-conversation-time";
    time.dateTime = conversation.lastMessageAt || "";
    time.textContent = whatsAppFormatConversationTime(
      conversation.lastMessageAt,
    );
    const phone = document.createElement("span");
    phone.className = "whatsapp-conversation-phone";
    phone.textContent = conversation.phone || "";
    const preview = document.createElement("span");
    preview.className = "whatsapp-conversation-preview";
    const templatePreview = conversation.lastMessageType === "template"
      ? whatsAppParseTemplatePreview(conversation.lastMessage)
      : null;
    const isMediaPlaceholder =
      ["image", "audio"].includes(conversation.lastMessageType) &&
      conversation.lastMessage === `[${conversation.lastMessageType} message]`;
    preview.textContent = templatePreview
      ? whatsAppText("whatsAppTemplateConversationPreview", {
        name: templatePreview.name,
      })
      : isMediaPlaceholder
        ? whatsAppText(
          conversation.lastMessageType === "image"
            ? "whatsAppImageMessage"
            : "whatsAppAudioMessage",
        )
        : conversation.lastMessage || "";
    button.append(avatar, name, time, phone, preview);

    const unreadCount = Number(conversation.unreadCount || 0);
    if (unreadCount > 0) {
      const unread = document.createElement("span");
      unread.className = "whatsapp-unread-count";
      unread.textContent = String(unreadCount);
      unread.setAttribute(
        "aria-label",
        whatsAppText("whatsAppUnreadCount", { count: unreadCount }),
      );
      button.appendChild(unread);
    }
    container.appendChild(button);
  });
}

function whatsAppGetDisplayStatus(message) {
  const status = String(message && message.status || "");
  if (status !== "accepted") return status;
  const sentAt = Date.parse(message.timestamp || "");
  const deliveryStatusTimeoutMs = 10 * 60 * 1000;
  return !Number.isFinite(sentAt) || Date.now() - sentAt >= deliveryStatusTimeoutMs
    ? "unconfirmed"
    : status;
}

function whatsAppRenderMessages() {
  const container = whatsAppElement("whatsAppMessages");
  const conversation = whatsAppGetActiveConversation();
  const inbox = whatsAppElement("whatsAppInboxLayout");
  const activeContact = whatsAppElement("whatsAppActiveContact");
  const activePhone = whatsAppElement("whatsAppActivePhone");
  const activeAvatar = whatsAppElement("whatsAppActiveAvatar");
  const windowStatus = whatsAppElement("whatsAppActiveWindow");
  const replyForm = whatsAppElement("whatsAppReplyForm");
  const replyInput = whatsAppElement("whatsAppReplyInput");
  const sendButton = whatsAppElement("whatsAppSendButton");
  const imageButton = whatsAppElement("whatsAppImageButton");
  const templateSelect = whatsAppElement("whatsAppTemplateSelect");
  const templateButton = whatsAppElement("whatsAppSendTemplateButton");
  const templateParameters = whatsAppElement("whatsAppTemplateParameters");
  const templateParametersLabel = whatsAppElement(
    "whatsAppTemplateParametersLabel",
  );
  const templateHelp = whatsAppElement("whatsAppTemplateHelp");
  const windowOpen = whatsAppWindowIsOpen(conversation);
  const hasConversation = Boolean(conversation);
  const hasTemplates = Object.keys(whatsAppUiState.templates).length > 0;
  const templateMode = hasConversation && !windowOpen;
  const templatesAvailable = hasConversation && hasTemplates;
  const templateParametersVisible =
    templatesAvailable &&
    !whatsAppTemplateUsesAutomaticData(whatsAppSelectedTemplateType());

  inbox?.classList.toggle("has-active-conversation", hasConversation);
  if (activeContact) {
    activeContact.textContent = hasConversation
      ? conversation.name || whatsAppText("whatsAppUnknownContact")
      : whatsAppText("whatsAppSelectConversation");
  }
  if (activeAvatar) {
    activeAvatar.textContent = hasConversation
      ? whatsAppContactInitials(conversation.name, conversation.phone)
      : "";
  }
  if (activePhone) activePhone.textContent = hasConversation ? conversation.phone : "";
  if (windowStatus) {
    windowStatus.textContent = hasConversation
      ? whatsAppText(windowOpen ? "whatsAppWindowOpen" : "whatsAppWindowClosed")
      : "";
  }
  if (replyForm)
    replyForm.classList.toggle("is-template-mode", templateMode);
  if (replyInput) {
    replyInput.disabled = !hasConversation || !windowOpen;
    replyInput.hidden = templateMode;
  }
  if (sendButton) sendButton.disabled = !hasConversation || !windowOpen;
  if (sendButton) sendButton.hidden = templateMode;
  if (imageButton) {
    imageButton.hidden = !hasConversation || !windowOpen;
    imageButton.disabled =
      !hasConversation || !windowOpen || whatsAppUiState.sending;
  }

  if (templateSelect) {
    templateSelect.hidden = !templatesAvailable;
    templateSelect.disabled = !templatesAvailable || whatsAppUiState.sending;
  }
  if (templateButton) {
    templateButton.hidden = !templatesAvailable;
    templateButton.disabled =
      !templatesAvailable || !templateSelect?.value || whatsAppUiState.sending;
  }
  if (templateParameters) {
    templateParameters.hidden = !templateParametersVisible;
    templateParameters.disabled =
      !templateParametersVisible || whatsAppUiState.sending;
  }
  if (templateParametersLabel)
    templateParametersLabel.hidden = !templateParametersVisible;
  if (templateHelp) {
    const showTemplateHelp =
      hasConversation && (!windowOpen || templatesAvailable);
    templateHelp.hidden = !showTemplateHelp;
    templateHelp.textContent = !templatesAvailable
      ? whatsAppText("whatsAppNoApprovedTemplatesHelp")
      : templateSelect?.value
        ? whatsAppText("whatsAppTemplateHelp")
        : whatsAppText("whatsAppTemplateSelectionHelp");
  }

  if (!container) return;
  container.setAttribute(
    "aria-busy",
    String(whatsAppUiState.isLoading && hasConversation),
  );
  const previousPhone = container.dataset.phone || "";
  const distanceFromBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight;
  const shouldFollowLatest =
    previousPhone !== whatsAppUiState.activePhone ||
    container.childElementCount === 0 ||
    distanceFromBottom <= 48;
  container.dataset.phone = whatsAppUiState.activePhone;
  container.replaceChildren();
  if (!conversation) {
    const placeholder = document.createElement("div");
    placeholder.className = "whatsapp-thread-placeholder";
    const title = document.createElement("strong");
    title.textContent = whatsAppText("whatsAppSelectConversation");
    const hint = document.createElement("p");
    hint.textContent = whatsAppText("whatsAppSelectConversationHint");
    placeholder.append(title, hint);
    container.appendChild(placeholder);
    return;
  }
  const messages = whatsAppUiState.messages
    .filter((message) => message.phone === conversation.phone)
    .slice()
    .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = whatsAppUiState.isLoading
      ? "whatsapp-loading-state"
      : "whatsapp-thread-placeholder";
    if (whatsAppUiState.isLoading) {
      empty.textContent = whatsAppText("whatsAppLoadingMessages");
    } else {
      empty.textContent = whatsAppText("whatsAppMessagesEmpty");
    }
    container.appendChild(empty);
    return;
  }

  let previousDate = "";
  messages.forEach((message) => {
    const messageDate = new Date(message.timestamp || "");
    const dateLabel = Number.isNaN(messageDate.getTime())
      ? ""
      : messageDate.toLocaleDateString(currentLang === "ar" ? "ar" : "en", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        });
    if (dateLabel && dateLabel !== previousDate) {
      const separator = document.createElement("div");
      separator.className = "whatsapp-date-separator";
      separator.textContent = dateLabel;
      container.appendChild(separator);
      previousDate = dateLabel;
    }
    const bubble = document.createElement("article");
    bubble.className = `whatsapp-message-bubble ${
      message.direction === "outbound" ? "is-outbound" : "is-inbound"
    }`;
    const templatePreview = message.type === "template"
      ? whatsAppParseTemplatePreview(message.message)
      : null;
    const mediaType = whatsAppGetMediaType(message);
    const isPreviewableMedia = ["image", "audio"].includes(mediaType);
    const isMediaPlaceholder = isPreviewableMedia &&
      message.message === `[${mediaType} message]`;
    if (templatePreview) {
      const templateLabel = document.createElement("small");
      templateLabel.className = "whatsapp-template-message-label";
      templateLabel.textContent = whatsAppText("whatsAppTemplateMessageLabel");
      const templateName = document.createElement("strong");
      templateName.className = "whatsapp-template-message-name";
      templateName.textContent = templatePreview.name;
      bubble.append(templateLabel, templateName);
      if (templatePreview.variables) {
        const values = document.createElement("p");
        values.className = "whatsapp-template-message-values";
        values.textContent = whatsAppText("whatsAppTemplateMessageValues", {
          values: templatePreview.variables,
        });
        bubble.appendChild(values);
      }
      if (templatePreview.hasImage || mediaType === "image") {
        const imageLabel = document.createElement("small");
        imageLabel.className = "whatsapp-template-message-image";
        imageLabel.textContent = whatsAppText("whatsAppTemplateImageIncluded");
        bubble.appendChild(imageLabel);
      }
      const bodyNote = document.createElement("small");
      bodyNote.className = "whatsapp-template-body-note";
      bodyNote.textContent = whatsAppText("whatsAppTemplateBodyUnavailable");
      bubble.appendChild(bodyNote);
    } else if (message.message && !isMediaPlaceholder) {
      const content = document.createElement("p");
      content.className = "whatsapp-message-content";
      content.textContent = message.message;
      bubble.appendChild(content);
    }
    if (isPreviewableMedia) {
      whatsAppRenderMediaMessage(message, bubble);
    } else if (message.type && !["text", "template"].includes(message.type)) {
      const mediaNote = document.createElement("small");
      mediaNote.textContent = whatsAppText("whatsAppMediaUnsupported");
      bubble.appendChild(mediaNote);
    }
    const meta = document.createElement("div");
    meta.className = "whatsapp-message-meta";
    const time = document.createElement("time");
    time.dateTime = message.timestamp || "";
    time.textContent = whatsAppFormatDate(message.timestamp, {
      timeStyle: "short",
    });
    meta.appendChild(time);
    if (message.direction === "outbound" && message.status) {
      const status = document.createElement("span");
      const displayStatus = whatsAppGetDisplayStatus(message);
      const statusKey = `whatsAppStatus${displayStatus
        .charAt(0)
          .toUpperCase()}${displayStatus.slice(1)}`;
      status.textContent = whatsAppText(statusKey);
      meta.appendChild(status);
    }
    bubble.appendChild(meta);
    if (message.deliveryFailure) {
      const failure = document.createElement("small");
      failure.className = "whatsapp-message-error";
      failure.textContent = message.deliveryFailure;
      bubble.appendChild(failure);
    }
    container.appendChild(bubble);
  });
  if (shouldFollowLatest) container.scrollTop = container.scrollHeight;
}

function whatsAppRenderMediaMessage(message, bubble) {
  const mediaReference = String(message.mediaReference || "");
  const mediaType = whatsAppGetMediaType(message);
  const cached = whatsAppUiState.mediaCache.get(message.id);
  const mediaContainer = document.createElement("div");
  mediaContainer.className = "whatsapp-message-media";
  if (cached) {
    if (mediaType === "image") {
      const image = document.createElement("img");
      image.alt = message.message && message.message !== "[image message]"
        ? message.message
        : whatsAppText("whatsAppImagePreview");
      image.loading = "lazy";
      image.decoding = "async";
      image.src = `data:${cached.mimeType};base64,${cached.base64}`;
      mediaContainer.appendChild(image);
    } else {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "none";
      audio.setAttribute(
        "aria-label",
        message.message && message.message !== "[audio message]"
          ? message.message
          : whatsAppText("whatsAppAudioPlayback"),
      );
      audio.src = `data:${cached.mimeType};base64,${cached.base64}`;
      mediaContainer.appendChild(audio);
    }
  } else if (!mediaReference) {
    const unavailable = document.createElement("small");
    unavailable.textContent = whatsAppText("whatsAppMediaUnavailable");
    mediaContainer.appendChild(unavailable);
  } else {
    const loading = whatsAppUiState.mediaLoading.has(message.id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn secondary whatsapp-media-load-button";
    button.disabled = loading;
    button.textContent = whatsAppText(
      loading
        ? "whatsAppLoadingMedia"
        : mediaType === "image"
          ? "whatsAppLoadImage"
          : "whatsAppLoadAudio",
    );
    button.addEventListener("click", () => whatsAppLoadMedia(message.id));
    mediaContainer.appendChild(button);
  }
  bubble.appendChild(mediaContainer);
}

async function whatsAppLoadMedia(messageId) {
  if (whatsAppUiState.mediaLoading.has(messageId)) return;
  const message = whatsAppUiState.messages.find(
    (item) =>
      item.id === messageId &&
      ["image", "audio"].includes(whatsAppGetMediaType(item)),
  );
  const phone = whatsAppUiState.activePhone;
  const mediaCacheGeneration = whatsAppUiState.mediaCacheGeneration;
  if (!message || !phone || !message.mediaReference) return;
  whatsAppUiState.mediaLoading.add(messageId);
  whatsAppRenderMessages();
  whatsAppSetLiveStatus("whatsAppLoadingMedia");
  try {
    const result = await apiCall("get_whatsapp_media", { messageId });
    if (!result?.success)
      throw new Error(
        result?.code === "WHATSAPP_MEDIA_TOO_LARGE"
          ? whatsAppText("whatsAppMediaTooLarge")
          : result?.message || whatsAppText("whatsAppMediaLoadFailed"),
      );
    const mimeType = String(result.mimeType || "").toLowerCase();
    const mediaType = whatsAppGetMediaType(message);
    const allowedMimeTypes = mediaType === "image"
      ? ["image/jpeg", "image/png"]
      : ["audio/aac", "audio/amr", "audio/mp4", "audio/mpeg", "audio/ogg"];
    const base64 = String(result.base64 || "");
    const maxLength = Math.ceil(
      (mediaType === "image" ? 5 : 16) * 1024 * 1024 / 3,
    ) * 4;
    if (
      !allowedMimeTypes.includes(mimeType) ||
      !base64 ||
      base64.length > maxLength ||
      base64.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
    ) {
      throw new Error(whatsAppText("whatsAppMediaLoadFailed"));
    }
    if (
      phone !== whatsAppUiState.activePhone ||
      mediaCacheGeneration !== whatsAppUiState.mediaCacheGeneration
    )
      return;
    whatsAppCacheMedia(messageId, { mimeType, base64 });
    whatsAppSetLiveStatus("whatsAppMediaLoaded");
  } catch (error) {
    if (phone === whatsAppUiState.activePhone)
      whatsAppSetConversationError(
        error?.message || whatsAppText("whatsAppMediaLoadFailed"),
      );
  } finally {
    whatsAppUiState.mediaLoading.delete(messageId);
    if (phone === whatsAppUiState.activePhone) whatsAppRenderMessages();
  }
}

function rerenderWhatsAppView() {
  whatsAppRenderConnectionStatus();
  whatsAppRenderTemplateOptions();
  whatsAppRenderConversations();
  whatsAppRenderMessages();
}

async function loadWhatsAppMessages() {
  if (whatsAppUiState.loading) return whatsAppUiState.loading;
  const generation = whatsAppUiState.generation;
  whatsAppSetConversationError("");
  whatsAppUiState.isLoading = true;
  whatsAppRenderConversations();
  whatsAppRenderMessages();
  whatsAppUiState.loading = (async () => {
    try {
      const result = await apiCall("get_whatsapp_messages");
      if (!result?.success || !Array.isArray(result.messages)) {
        throw new Error(
          result?.message || whatsAppText("whatsAppMessagesFailed"),
        );
      }
      if (generation !== whatsAppUiState.generation) return result;
      whatsAppUiState.messages = result.messages;
      whatsAppUiState.conversations = Array.isArray(result.conversations)
        ? result.conversations
        : [];
      let activeConversationRemoved = false;
      if (
        whatsAppUiState.activePhone &&
        !whatsAppUiState.conversations.some(
          (conversation) => conversation.phone === whatsAppUiState.activePhone,
        )
      ) {
        whatsAppUiState.activePhone = "";
        activeConversationRemoved = true;
      }
      if (
        !whatsAppUiState.activePhone &&
        whatsAppUiState.conversations.length &&
        !whatsAppIsMobileLayout()
      )
        whatsAppUiState.activePhone = whatsAppUiState.conversations[0].phone;
      rerenderWhatsAppView();
      if (
        activeConversationRemoved &&
        currentActiveViewId === "whatsAppView" &&
        whatsAppIsMobileLayout()
      )
        whatsAppElement("whatsAppSearch")?.focus();
      return result;
    } catch (error) {
      if (generation === whatsAppUiState.generation)
        whatsAppSetConversationError(
          error?.message || whatsAppText("whatsAppMessagesFailed"),
        );
      throw error;
    } finally {
      if (generation === whatsAppUiState.generation) {
        whatsAppUiState.loading = null;
        whatsAppUiState.isLoading = false;
        rerenderWhatsAppView();
      }
    }
  })();
  return whatsAppUiState.loading;
}

async function whatsAppRefreshAfterSend() {
  try {
    await loadWhatsAppMessages();
  } catch (error) {
    whatsAppSetConversationError(
      error?.message || whatsAppText("whatsAppMessagesFailed"),
    );
  }
}

async function loadWhatsAppAutomationStatus() {
  if (!["whatsAppView", "appSettingsView"].includes(currentActiveViewId)) return;
  const generation = whatsAppUiState.generation;
  try {
    const result = await apiCall("get_whatsapp_automation_status");
    if (!result?.success) {
      throw new Error(
        result?.message || whatsAppText("whatsAppConnectionFailed"),
      );
    }
    if (generation !== whatsAppUiState.generation) return;
    whatsAppUiState.connectionStatus = result;
    whatsAppUiState.templates =
      result.approvedTemplates && typeof result.approvedTemplates === "object"
        ? result.approvedTemplates
        : {};
    rerenderWhatsAppView();
  } catch (error) {
    if (generation !== whatsAppUiState.generation) return;
    whatsAppUiState.connectionStatus = null;
    whatsAppUiState.templates = {};
    whatsAppRenderConnectionStatus();
    whatsAppRenderTemplateOptions();
    const status = whatsAppElement("whatsAppAutomationStatus");
    if (status)
      status.textContent =
        error?.message || whatsAppText("whatsAppConnectionFailed");
  }
}

async function whatsAppOpenConversation(phone) {
  const conversation = whatsAppUiState.conversations.find(
    (item) => item.phone === phone,
  );
  if (!conversation) return;
  if (whatsAppUiState.activePhone !== phone) {
    whatsAppClearMediaState();
  }
  whatsAppUiState.activePhone = phone;
  whatsAppRenderConversations();
  whatsAppRenderMessages();
  whatsAppElement("whatsAppActiveContact")?.focus();
  if (Number(conversation.unreadCount || 0) <= 0) return;
  try {
    const result = await apiCall("mark_whatsapp_read", { phone });
    if (!result?.success)
      throw new Error(result?.message || whatsAppText("whatsAppMessagesFailed"));
    conversation.unreadCount = 0;
    whatsAppUiState.messages.forEach((message) => {
      if (message.phone === phone && message.direction === "inbound")
        message.read = true;
    });
    whatsAppRenderConversations();
  } catch (error) {
    whatsAppSetConversationError(
      error?.message || whatsAppText("whatsAppMessagesFailed"),
    );
  }
}

async function whatsAppSendText(event) {
  event.preventDefault();
  const input = whatsAppElement("whatsAppReplyInput");
  const phone = whatsAppUiState.activePhone;
  const message = input?.value.trim() || "";
  if (!phone || !message || whatsAppUiState.sending) return;
  if (!whatsAppWindowIsOpen(whatsAppGetActiveConversation())) {
    whatsAppSetConversationError(whatsAppText("whatsAppTemplateRequired"));
    return;
  }
  const generation = whatsAppUiState.generation;
  whatsAppUiState.sending = true;
  whatsAppRenderMessages();
  whatsAppSetLiveStatus("whatsAppMessageSending");
  try {
    const result = await apiCall("send_whatsapp_text", { phone, message });
    if (!result?.success) {
      const failure = new Error(
        result?.message || whatsAppText("whatsAppMessageSendFailed"),
      );
      failure.code = result?.code;
      throw failure;
    }
    if (generation !== whatsAppUiState.generation) return;
    input.value = "";
    whatsAppSetLiveStatus("whatsAppMessageSent");
    await whatsAppRefreshAfterSend();
  } catch (error) {
    if (generation === whatsAppUiState.generation)
      whatsAppSetConversationError(
        error?.message || whatsAppText("whatsAppMessageSendFailed"),
      );
    if (
      generation === whatsAppUiState.generation &&
      error?.code === "WHATSAPP_TEMPLATE_REQUIRED"
    ) {
      whatsAppRenderMessages();
      whatsAppElement("whatsAppTemplateSelect")?.focus();
    }
  } finally {
    if (generation === whatsAppUiState.generation) {
      whatsAppUiState.sending = false;
      whatsAppRenderMessages();
    }
  }
}

async function whatsAppSendImage() {
  const input = whatsAppElement("whatsAppImageInput");
  const file = input?.files?.[0];
  if (!file || whatsAppUiState.sending) return;
  if (
    !["image/png", "image/jpeg"].includes(
      String(file.type || "").toLowerCase(),
    )
  ) {
    whatsAppSetConversationError(whatsAppText("whatsAppImageTypeInvalid"));
    input.value = "";
    return;
  }
  if (file.size < 1 || file.size > 5 * 1024 * 1024) {
    whatsAppSetConversationError(whatsAppText("whatsAppImageTooLarge"));
    input.value = "";
    return;
  }
  const phone = whatsAppUiState.activePhone;
  if (!phone || !whatsAppWindowIsOpen(whatsAppGetActiveConversation())) {
    whatsAppSetConversationError(whatsAppText("whatsAppTemplateRequired"));
    input.value = "";
    return;
  }

  const generation = whatsAppUiState.generation;
  whatsAppUiState.sending = true;
  whatsAppRenderMessages();
  whatsAppSetLiveStatus("whatsAppImageSending");
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result));
      reader.addEventListener("error", () =>
        reject(
          reader.error || new Error(whatsAppText("whatsAppImageSendFailed")),
        ),
      );
      reader.readAsDataURL(file);
    });
    const separator = String(dataUrl || "").indexOf(",");
    const base64 = separator >= 0
      ? String(dataUrl).slice(separator + 1)
      : "";
    if (!base64) throw new Error(whatsAppText("whatsAppImageSendFailed"));
    if (
      generation !== whatsAppUiState.generation ||
      phone !== whatsAppUiState.activePhone
    )
      return;
    const result = await apiCall("send_whatsapp_image", {
      phone,
      mimeType: file.type.toLowerCase(),
      base64,
    });
    if (!result?.success)
      throw new Error(
        result?.message || whatsAppText("whatsAppImageSendFailed"),
      );
    if (generation !== whatsAppUiState.generation) return;
    whatsAppSetLiveStatus("whatsAppImageSent");
    await whatsAppRefreshAfterSend();
  } catch (error) {
    if (generation === whatsAppUiState.generation) {
      whatsAppSetConversationError(
        error?.message || whatsAppText("whatsAppImageSendFailed"),
      );
    }
  } finally {
    input.value = "";
    if (generation === whatsAppUiState.generation) {
      whatsAppUiState.sending = false;
      whatsAppRenderMessages();
    }
  }
}

async function whatsAppSendTemplate() {
  const phone = whatsAppUiState.activePhone;
  const templateName = whatsAppElement("whatsAppTemplateSelect")?.value || "";
  const automaticData = whatsAppTemplateUsesAutomaticData(
    whatsAppSelectedTemplateType(),
  );
  const parameters = automaticData
    ? ""
    : whatsAppElement("whatsAppTemplateParameters")?.value.trim();
  if (!phone || !templateName || whatsAppUiState.sending) return;
  const values = parameters
    ? parameters.split(/\r?\n/).map((value) => value.trim())
    : [];
  if (values.length > 10 || values.some((value) => value.length > 1024)) {
    whatsAppSetConversationError(
      whatsAppText("whatsAppTemplateUnavailable"),
    );
    return;
  }
  const generation = whatsAppUiState.generation;
  whatsAppUiState.sending = true;
  whatsAppRenderMessages();
  whatsAppSetLiveStatus("whatsAppMessageSending");
  try {
    const request = {
      phone,
      templateName,
      language: whatsAppUiState.connectionStatus?.templateLanguage || "en",
    };
    if (!automaticData) request.parameters = values;
    const result = await apiCall("send_whatsapp_template", request);
    if (!result?.success)
      throw new Error(
        result?.message || whatsAppText("whatsAppMessageSendFailed"),
      );
    if (generation !== whatsAppUiState.generation) return;
    whatsAppElement("whatsAppTemplateParameters").value = "";
    whatsAppSetLiveStatus("whatsAppMessageSent");
    await whatsAppRefreshAfterSend();
  } catch (error) {
    if (generation === whatsAppUiState.generation)
      whatsAppSetConversationError(
        error?.message || whatsAppText("whatsAppMessageSendFailed"),
      );
  } finally {
    if (generation === whatsAppUiState.generation) {
      whatsAppUiState.sending = false;
      whatsAppRenderMessages();
    }
  }
}

async function whatsAppRunQrCampaign() {
  if (whatsAppUiState.campaignRunning) return;
  if (!window.confirm(whatsAppText("whatsAppQrCampaignConfirm"))) return;
  whatsAppUiState.campaignRunning = true;
  const generation = whatsAppUiState.generation;
  const button = whatsAppElement("whatsAppQrCampaignButton");
  if (button) button.disabled = true;
  whatsAppRenderConnectionStatus();
  try {
    const dateKey = new Date().toISOString().slice(0, 10);
    const result = await apiCall("send_whatsapp_qr_all", {
      offset: whatsAppUiState.qrOffset,
      idempotencyKey: `qr-all-${dateKey}`,
    });
    if (!result?.success)
      throw new Error(whatsAppActionError(result, "whatsAppCampaignFailed"));
    if (generation !== whatsAppUiState.generation) return;
    whatsAppUiState.qrOffset = result.complete
      ? 0
      : Number(result.nextOffset || whatsAppUiState.qrOffset);
    const status = whatsAppElement("whatsAppCampaignStatus");
    if (status) {
      status.textContent = whatsAppText("whatsAppQrCampaignProgress", {
        sent: result.sent || 0,
        failed: Number.isFinite(result.failed)
          ? result.failed
          : Array.isArray(result.failures)
            ? result.failures.length
            : 0,
        skipped: result.skipped || 0,
        next: result.nextOffset || 0,
        total: result.total || 0,
      });
    }
  } catch (error) {
    if (generation !== whatsAppUiState.generation) return;
    const status = whatsAppElement("whatsAppCampaignStatus");
    if (status)
      status.textContent =
        error?.message || whatsAppText("whatsAppCampaignFailed");
  } finally {
    if (generation === whatsAppUiState.generation) {
      whatsAppUiState.campaignRunning = false;
      if (button)
        button.disabled =
          !navigator.onLine ||
          !whatsAppUiState.connectionStatus?.features?.qrMedia;
      whatsAppRenderConnectionStatus();
    }
  }
}

async function whatsAppRunBirthdayCampaign() {
  if (whatsAppUiState.campaignRunning) return;
  if (!window.confirm(whatsAppText("whatsAppBirthdayCampaignConfirm"))) return;
  whatsAppUiState.campaignRunning = true;
  const generation = whatsAppUiState.generation;
  const button = whatsAppElement("whatsAppBirthdayCampaignButton");
  if (button) button.disabled = true;
  whatsAppRenderConnectionStatus();
  try {
    const result = await apiCall("send_whatsapp_birthday_campaign");
    if (!result?.success)
      throw new Error(whatsAppActionError(result, "whatsAppCampaignFailed"));
    if (generation !== whatsAppUiState.generation) return;
    const status = whatsAppElement("whatsAppCampaignStatus");
    if (status) {
      status.textContent = whatsAppText("whatsAppCampaignProgress", {
        sent: result.sent || 0,
        failed: Number.isFinite(result.failed)
          ? result.failed
          : Array.isArray(result.failures)
            ? result.failures.length
            : 0,
        skipped: result.skipped || 0,
      });
    }
  } catch (error) {
    if (generation !== whatsAppUiState.generation) return;
    const status = whatsAppElement("whatsAppCampaignStatus");
    if (status)
      status.textContent =
        error?.message || whatsAppText("whatsAppCampaignFailed");
  } finally {
    if (generation === whatsAppUiState.generation) {
      whatsAppUiState.campaignRunning = false;
      if (button)
        button.disabled =
          !navigator.onLine ||
          !whatsAppUiState.connectionStatus?.features?.birthdayCampaign;
      whatsAppRenderConnectionStatus();
    }
  }
}

function whatsAppBindUi() {
  if (!whatsAppUiState.listenersBound) {
    whatsAppUiState.listenersBound = true;
    whatsAppElement("whatsAppSearch")?.addEventListener("input", (event) => {
      whatsAppUiState.search = event.target.value || "";
      whatsAppRenderConversations();
    });
    whatsAppElement("whatsAppConversations")?.addEventListener(
      "click",
      (event) => {
        const button = event.target.closest("[data-phone]");
        if (button) whatsAppOpenConversation(button.dataset.phone);
      },
    );
    document
      .querySelectorAll("[data-whatsapp-filter]")
      .forEach((button) =>
        button.addEventListener("click", () => {
          whatsAppUiState.filter = button.dataset.whatsappFilter;
          document
            .querySelectorAll("[data-whatsapp-filter]")
            .forEach((filterButton) => {
              const active =
                filterButton.dataset.whatsappFilter === whatsAppUiState.filter;
              filterButton.classList.toggle("is-active", active);
              filterButton.setAttribute("aria-pressed", String(active));
            });
          whatsAppRenderConversations();
        }),
      );
    whatsAppElement("whatsAppReplyForm")?.addEventListener(
      "submit",
      whatsAppSendText,
    );
    whatsAppElement("whatsAppImageButton")?.addEventListener("click", () =>
      whatsAppElement("whatsAppImageInput")?.click(),
    );
    whatsAppElement("whatsAppImageInput")?.addEventListener(
      "change",
      whatsAppSendImage,
    );
    whatsAppElement("whatsAppTemplateSelect")?.addEventListener(
      "change",
      whatsAppHandleTemplateSelectionChange,
    );
    whatsAppElement("whatsAppSendTemplateButton")?.addEventListener(
      "click",
      whatsAppSendTemplate,
    );
    whatsAppElement("whatsAppRunDiagnosticsButton")?.addEventListener(
      "click",
      whatsAppRunDiagnostics,
    );
    whatsAppElement("whatsAppQrCampaignButton")?.addEventListener(
      "click",
      whatsAppRunQrCampaign,
    );
    whatsAppElement("whatsAppBirthdayCampaignButton")?.addEventListener(
      "click",
      whatsAppRunBirthdayCampaign,
    );
    whatsAppElement("whatsAppBackToConversations")?.addEventListener(
      "click",
      whatsAppBackToConversationList,
    );
    document.addEventListener("visibilitychange", () => {
      if (
        !document.hidden &&
        currentActiveViewId === "whatsAppView" &&
        navigator.onLine
      ) {
        loadWhatsAppMessages().catch((error) =>
          console.warn(
            "WhatsApp inbox refresh failed after visibility change.",
            error,
          ),
        );
      }
    });
    window.addEventListener("online", () => {
      if (currentActiveViewId === "whatsAppView") {
        Promise.all([
          loadWhatsAppMessages(),
          loadWhatsAppAutomationStatus(),
        ]).catch((error) =>
          console.warn("WhatsApp inbox reconnect refresh failed.", error),
        );
      }
    });
  }
  if (!whatsAppUiState.pollTimer) {
    whatsAppUiState.pollTimer = window.setInterval(() => {
      if (
        !document.hidden &&
        navigator.onLine &&
        currentActiveViewId === "whatsAppView" &&
        !whatsAppUiState.sending &&
        !whatsAppUiState.loading
      ) {
        loadWhatsAppMessages().catch((error) =>
          console.warn("WhatsApp inbox polling failed.", error),
        );
      }
    }, 30000);
  }
}

function openWhatsAppInbox() {
  showView("whatsAppView");
  whatsAppBindUi();
  rerenderWhatsAppView();
  Promise.all([loadWhatsAppMessages(), loadWhatsAppAutomationStatus()]).catch(
    (error) => console.error("Could not open the WhatsApp inbox.", error),
  );
}

function clearWhatsAppPrivateState() {
  whatsAppUiState.generation++;
  if (whatsAppUiState.pollTimer) {
    window.clearInterval(whatsAppUiState.pollTimer);
    whatsAppUiState.pollTimer = null;
  }
  whatsAppUiState.conversations = [];
  whatsAppUiState.messages = [];
  whatsAppClearMediaState();
  whatsAppUiState.templates = {};
  whatsAppUiState.connectionStatus = null;
  whatsAppUiState.activePhone = "";
  whatsAppUiState.search = "";
  whatsAppUiState.filter = "all";
  whatsAppUiState.loading = null;
  whatsAppUiState.isLoading = false;
  whatsAppUiState.sending = false;
  whatsAppUiState.campaignRunning = false;
  whatsAppUiState.qrOffset = 0;
  if (whatsAppElement("whatsAppSearch"))
    whatsAppElement("whatsAppSearch").value = "";
  if (whatsAppElement("whatsAppReplyInput"))
    whatsAppElement("whatsAppReplyInput").value = "";
  if (whatsAppElement("whatsAppImageInput"))
    whatsAppElement("whatsAppImageInput").value = "";
  if (whatsAppElement("whatsAppTemplateParameters"))
    whatsAppElement("whatsAppTemplateParameters").value = "";
  if (whatsAppElement("whatsAppTemplateSelect"))
    whatsAppElement("whatsAppTemplateSelect").value = "";
  document
    .querySelectorAll("[data-whatsapp-filter]")
    .forEach((button) => {
      const active = button.dataset.whatsappFilter === "all";
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  whatsAppElement("whatsAppCampaignStatus")?.replaceChildren();
  whatsAppElement("whatsAppLiveStatus")?.replaceChildren();
  whatsAppSetConversationError("");
  rerenderWhatsAppView();
}

document.addEventListener("DOMContentLoaded", whatsAppBindUi, { once: true });
