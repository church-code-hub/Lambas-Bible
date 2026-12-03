const whatsAppUiState = {
  conversations: [],
  messages: [],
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
};

function whatsAppElement(id) {
  return document.getElementById(id);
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

function whatsAppSetRefreshing(isRefreshing) {
  const button = whatsAppElement("refreshWhatsAppMessagesButton");
  if (!button) return;
  button.classList.toggle("is-refreshing", isRefreshing);
  button.setAttribute("aria-busy", String(isRefreshing));
  const label = button.querySelector("[data-whatsapp-refresh-label]");
  if (label)
    label.textContent = whatsAppText(
      isRefreshing
        ? "whatsAppRefreshingMessages"
        : "refreshWhatsAppMessages",
    );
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

function whatsAppIsMobileLayout() {
  return Boolean(window.matchMedia?.("(max-width: 760px)").matches);
}

function whatsAppBackToConversationList() {
  const previousPhone = whatsAppUiState.activePhone;
  whatsAppUiState.activePhone = "";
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
    const initials = (conversation.name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => Array.from(part)[0])
      .join("");
    avatar.textContent =
      initials ||
      String(conversation.phone || "")
        .replace(/\D/g, "")
        .slice(-2);
    const name = document.createElement("span");
    name.className = "whatsapp-conversation-name";
    name.textContent =
      conversation.name || whatsAppText("whatsAppUnknownContact");
    const time = document.createElement("time");
    time.className = "whatsapp-conversation-time";
    time.dateTime = conversation.lastMessageAt || "";
    time.textContent = whatsAppFormatDate(conversation.lastMessageAt, {
      dateStyle: "short",
      timeStyle: "short",
    });
    const phone = document.createElement("span");
    phone.className = "whatsapp-conversation-phone";
    phone.textContent = conversation.phone || "";
    const preview = document.createElement("span");
    preview.className = "whatsapp-conversation-preview";
    preview.textContent = conversation.lastMessage || "";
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

function whatsAppRenderMessages() {
  const container = whatsAppElement("whatsAppMessages");
  const conversation = whatsAppGetActiveConversation();
  const inbox = whatsAppElement("whatsAppInboxLayout");
  const activeContact = whatsAppElement("whatsAppActiveContact");
  const activePhone = whatsAppElement("whatsAppActivePhone");
  const windowStatus = whatsAppElement("whatsAppActiveWindow");
  const replyInput = whatsAppElement("whatsAppReplyInput");
  const sendButton = whatsAppElement("whatsAppSendButton");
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

  inbox?.classList.toggle("has-active-conversation", hasConversation);
  if (activeContact) {
    activeContact.textContent = hasConversation
      ? conversation.name || whatsAppText("whatsAppUnknownContact")
      : whatsAppText("whatsAppSelectConversation");
  }
  if (activePhone) activePhone.textContent = hasConversation ? conversation.phone : "";
  if (windowStatus) {
    windowStatus.textContent = hasConversation
      ? whatsAppText(windowOpen ? "whatsAppWindowOpen" : "whatsAppWindowClosed")
      : "";
  }
  if (replyInput) replyInput.disabled = !hasConversation || !windowOpen;
  if (sendButton) sendButton.disabled = !hasConversation || !windowOpen;

  const templateVisible = hasConversation && !windowOpen && hasTemplates;
  if (templateSelect) {
    templateSelect.hidden = !templateVisible;
    templateSelect.disabled = !templateVisible || whatsAppUiState.sending;
  }
  if (templateButton) {
    templateButton.hidden = !templateVisible;
    templateButton.disabled =
      !templateVisible || !templateSelect?.value || whatsAppUiState.sending;
  }
  if (templateParameters) {
    templateParameters.hidden = !templateVisible;
    templateParameters.disabled = !templateVisible || whatsAppUiState.sending;
  }
  if (templateParametersLabel) templateParametersLabel.hidden = !templateVisible;
  if (templateHelp) templateHelp.hidden = !templateVisible;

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
    const content = document.createElement("p");
    content.className = "whatsapp-message-content";
    content.textContent = message.message || "";
    bubble.appendChild(content);
    if (message.type && message.type !== "text") {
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
      const statusKey = `whatsAppStatus${message.status
        .charAt(0)
        .toUpperCase()}${message.status.slice(1)}`;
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
  whatsAppSetRefreshing(true);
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
        whatsAppSetRefreshing(false);
        rerenderWhatsAppView();
      }
    }
  })();
  return whatsAppUiState.loading;
}

async function loadWhatsAppAutomationStatus() {
  if (currentActiveViewId !== "whatsAppView") return;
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
    await loadWhatsAppMessages();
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

async function whatsAppSendTemplate() {
  const phone = whatsAppUiState.activePhone;
  const templateName = whatsAppElement("whatsAppTemplateSelect")?.value || "";
  const parameters = whatsAppElement("whatsAppTemplateParameters")
    ?.value.trim();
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
    const result = await apiCall("send_whatsapp_template", {
      phone,
      templateName,
      language: whatsAppUiState.connectionStatus?.templateLanguage || "en",
      parameters: values,
    });
    if (!result?.success)
      throw new Error(
        result?.message || whatsAppText("whatsAppMessageSendFailed"),
      );
    if (generation !== whatsAppUiState.generation) return;
    whatsAppElement("whatsAppTemplateParameters").value = "";
    whatsAppSetLiveStatus("whatsAppMessageSent");
    await loadWhatsAppMessages();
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
    whatsAppElement("refreshWhatsAppMessagesButton")?.addEventListener(
      "click",
      () => {
        Promise.all([
          loadWhatsAppMessages(),
          loadWhatsAppAutomationStatus(),
        ]).catch((error) =>
          console.error("Could not refresh the WhatsApp inbox.", error),
        );
      },
    );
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
    whatsAppElement("whatsAppTemplateSelect")?.addEventListener(
      "change",
      whatsAppRenderMessages,
    );
    whatsAppElement("whatsAppSendTemplateButton")?.addEventListener(
      "click",
      whatsAppSendTemplate,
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
  whatsAppUiState.templates = {};
  whatsAppUiState.connectionStatus = null;
  whatsAppUiState.activePhone = "";
  whatsAppUiState.search = "";
  whatsAppUiState.filter = "all";
  whatsAppUiState.loading = null;
  whatsAppUiState.isLoading = false;
  whatsAppSetRefreshing(false);
  whatsAppUiState.sending = false;
  whatsAppUiState.campaignRunning = false;
  whatsAppUiState.qrOffset = 0;
  if (whatsAppElement("whatsAppSearch"))
    whatsAppElement("whatsAppSearch").value = "";
  if (whatsAppElement("whatsAppReplyInput"))
    whatsAppElement("whatsAppReplyInput").value = "";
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
