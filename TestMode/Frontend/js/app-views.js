function showToast(message, type = "error", duration = 5000) {
  const container = document.getElementById("toastContainer");
  while (container.children.length >= 4) {
    container.firstElementChild.remove();
  }
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.dataset.message = message;
  const text = document.createElement("span");
  text.className = "toast-message";
  text.innerText = translateText(message);
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "toast-dismiss";
  dismiss.setAttribute("data-i18n-aria-label", "dismissNotification");
  dismiss.setAttribute(
    "aria-label",
    translations[currentLang].dismissNotification,
  );
  dismiss.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
  dismiss.addEventListener("click", () => toast.remove());
  toast.append(text, dismiss);
  toast.style.setProperty(
    "--toast-out-delay",
    `${Math.max(0, duration - 250)}ms`,
  );
  container.appendChild(toast);
  let pointerStart = null;
  toast.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    pointerStart = { x: event.clientX, y: event.clientY };
  });
  toast.addEventListener("pointerup", (event) => {
    if (!pointerStart) return;
    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    pointerStart = null;
    if (Math.abs(deltaX) > 65 && Math.abs(deltaX) > Math.abs(deltaY)) {
      toast.remove();
    }
  });
  toast.addEventListener("pointercancel", () => {
    pointerStart = null;
  });
  setTimeout(() => {
    toast.remove();
  }, duration);
  return toast;
}

async function runButtonAction(button, action) {
  if (!button || button.disabled) return;
  const label = button.querySelector(".current-attendees-action-label") ||
    button.querySelector("span") || button;
  const originalText = label.textContent;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  label.textContent = translations[currentLang].loadingAction;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    label.textContent = originalText;
  }
}

function toggleToolbarMenu() {
  const toggle = document.getElementById("toolbarMenuButton");
  const menu = document.getElementById("toolbarMenu");
  if (!toggle || !menu) return;
  const isExpanded = toggle.getAttribute("aria-expanded") === "true";
  toggle.setAttribute("aria-expanded", String(!isExpanded));
  menu.hidden = isExpanded;
}

function closeToolbarMenu(returnFocus = false) {
  const toggle = document.getElementById("toolbarMenuButton");
  const menu = document.getElementById("toolbarMenu");
  if (!toggle || !menu || menu.hidden) return;
  toggle.setAttribute("aria-expanded", "false");
  menu.hidden = true;
  if (returnFocus) toggle.focus();
}

if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function"
) {
  document.addEventListener("click", (event) => {
    const menuWrap = document.querySelector(".toolbar-menu-wrap");
    if (menuWrap && !menuWrap.contains(event.target)) closeToolbarMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeToolbarMenu(true);
  });
}

function handleHomeNavigation() {
  const viewId = currentActiveViewId;
  if (
    (viewId === "adminSettingsView" || viewId === "scheduleSettingsView") &&
    hasUnsavedSettingsChanges(viewId)
  ) {
    const dialog = document.getElementById("settingsExitDialog");
    if (!dialog.open) dialog.showModal();
    return;
  }
  showView("dashboardView");
}

function discardSettingsAndGoHome() {
  const dialog = document.getElementById("settingsExitDialog");
  if (dialog.open) dialog.close();
  discardSettingsChanges(currentActiveViewId);
  showView("dashboardView");
}

function continueSettingsEditing() {
  const dialog = document.getElementById("settingsExitDialog");
  if (dialog.open) dialog.close();
}

function showSearchLoader(container) {
  const wrapper = document.createElement("div");
  wrapper.className = "search-loading";
  wrapper.setAttribute("role", "status");
  wrapper.setAttribute("aria-live", "polite");
  const bars = document.createElement("div");
  bars.className = "loader-bars";
  bars.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 5; index++) {
    bars.appendChild(document.createElement("span"));
  }
  const label = document.createElement("div");
  label.className = "search-loading-label";
  label.setAttribute("data-i18n", "searching");
  label.textContent = translations[currentLang].searching;
  wrapper.append(bars, label);
  container.replaceChildren(wrapper);
}

function showReportSkeleton(
  container,
  rows = 3,
  label = translations[currentLang].loadingReport,
) {
  const skeleton = document.createElement("div");
  skeleton.className = "report-loading";
  skeleton.setAttribute("role", "status");
  skeleton.setAttribute("aria-label", label);
  for (let index = 0; index < rows; index++) {
    const row = document.createElement("div");
    row.className = "report-skeleton-row";
    row.innerHTML = "<span></span><span></span>";
    skeleton.appendChild(row);
  }
  container.replaceChildren(skeleton);
}

function showView(viewId, pushHistory = true) {
  hideLoader();
  const viewChanged = currentActiveViewId !== viewId;
  closeToolbarMenu();
  document
    .getElementById("mainContainer")
    .classList.toggle("is-dashboard-view", viewId === "dashboardView");
  if (currentActiveViewId && currentActiveViewId !== viewId)
    resetView(currentActiveViewId);
  if (viewId !== "currentAttendeesView" && currentAttendeesRefreshTimer) {
    window.clearInterval(currentAttendeesRefreshTimer);
    currentAttendeesRefreshTimer = 0;
  }
  if (viewId !== "dashboardView" && currentAttendeesWindowTimer) {
    window.clearTimeout(currentAttendeesWindowTimer);
    currentAttendeesWindowTimer = 0;
  }

  if (viewId !== "adminSettingsView") {
    const lockEl = document.getElementById("adminSettingsLock");
    const formEl = document.getElementById("adminSettingsForm");
    if (lockEl) lockEl.style.display = "block";
    if (formEl) formEl.style.display = "none";
    const pw = document.getElementById("adminGatePassword");
    if (pw) pw.value = "";
    resetPasswordVisibility("adminGatePassword");
    resetPasswordVisibility("cfgNewPassword");
  }
  if (viewId !== "scheduleSettingsView") {
    const lockEl = document.getElementById("scheduleSettingsLock");
    const formEl = document.getElementById("scheduleSettingsForm");
    if (lockEl) lockEl.style.display = "block";
    if (formEl) formEl.style.display = "none";
    const pw = document.getElementById("scheduleGatePassword");
    if (pw) pw.value = "";
    resetPasswordVisibility("scheduleGatePassword");
  }

  [
    "loginView",
    "testModePasswordView",
    "dashboardView",
    "scanView",
    "searchView",
    "cardShareView",
    "cardPreviewView",
    "addView",
    "whatsAppView",
    "adminSettingsView",
    "appSettingsView",
    "rosterView",
    "attendeeProfileView",
    "birthdaysView",
    "individualPersonView",
    "notificationsView",
    "scheduleSettingsView",
    "resultView",
    "analyticsDashboardView",
    "attendanceReportView",
    "followupView",
    "currentAttendeesView",
    "offlineQueueView",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.style.display = id === viewId ? "flex" : "none";
    }
  });
  const activeView = document.getElementById(viewId);
  if (activeView && currentActiveViewId !== viewId) {
    activeView.classList.remove("view-enter-forward", "view-enter-back");
    const enterClass = pushHistory ? "view-enter-forward" : "view-enter-back";
    window.requestAnimationFrame(() => {
      if (currentActiveViewId !== viewId || activeView.style.display === "none")
        return;
      activeView.classList.add(enterClass);
      window.setTimeout(() => {
        activeView.classList.remove("view-enter-forward", "view-enter-back");
      }, 200);
    });
  }

  const homeBtn = document.getElementById("homeBtn");
  const toolbarMenuButton = document.getElementById("toolbarMenuButton");
  const toolbarMenu = document.getElementById("toolbarMenu");
  const adminToolbarButton = document.getElementById("adminToolbarButton");
  const syncToolbarButton = document.getElementById("syncNowToolbarButton");
  const appSettingsToolbarButton = document.getElementById(
    "appSettingsToolbarButton",
  );
  if (toolbarMenuButton) {
    toolbarMenuButton.hidden = !currentUser || viewId === "loginView";
  }
  if (toolbarMenu && (!currentUser || viewId === "loginView")) {
    toolbarMenu.hidden = true;
    toolbarMenuButton?.setAttribute("aria-expanded", "false");
  }
  if (adminToolbarButton) {
    adminToolbarButton.hidden = !currentUser || viewId === "loginView";
  }
  if (syncToolbarButton) {
    syncToolbarButton.hidden = !currentUser || viewId === "loginView";
  }
  if (appSettingsToolbarButton) {
    appSettingsToolbarButton.hidden = !currentUser || viewId === "loginView";
  }
  if (viewId === "dashboardView" || viewId === "loginView") {
    homeBtn.style.display = "none";
    document.getElementById("mainContainer").classList.remove("has-home-navigation");
  } else {
    homeBtn.style.display = "flex";
    document.getElementById("mainContainer").classList.add("has-home-navigation");
  }

  if (pushHistory && currentActiveViewId !== viewId && viewId !== "loginView") {
    history.pushState({ view: viewId }, "", "");
  }

  currentActiveViewId = viewId;
  updateAppNotificationBadge();
  if (
    viewId === "analyticsDashboardView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive()) &&
    typeof loadAnalyticsDashboard === "function"
  ) {
    loadAnalyticsDashboard();
  }
  const mainContainer = document.getElementById("mainContainer");
  mainContainer.scrollTo({ top: 0, behavior: "instant" });
  window.requestAnimationFrame(() => {
    if (currentActiveViewId === viewId) {
      mainContainer.scrollTo({ top: 0, behavior: "instant" });
    }
  });

  if (
    viewId === "attendanceReportView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    selectAttendanceReportTab(attendanceReportTab, true);
  }
  if (
    viewId === "followupView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    loadFollowups();
  }
  if (
    viewId === "birthdaysView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    loadBirthdays();
  }
  if (
    viewId === "whatsAppView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    loadWhatsAppMessages();
  }
  if (
    viewId === "individualPersonView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    loadIndividualPeople();
  }
  if (viewId === "notificationsView" && viewChanged) renderAppNotifications();
  if (
    viewId === "currentAttendeesView" &&
    viewChanged &&
    (typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive())
  ) {
    showCurrentAttendeesSkeleton();
    loadCurrentAttendees(false);
    currentAttendeesRefreshTimer = window.setInterval(
      () => loadCurrentAttendees(false),
      30000,
    );
  }
  if (viewId === "dashboardView") {
    if (
      typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive()
    ) {
        scheduleRosterRefresh();
      refreshCurrentAttendeesWindow();
      if (typeof refreshAttendanceContext === "function") {
        refreshAttendanceContext();
      }
      recordAppOpeningNotification();
      checkCachedBirthdayNotifications();
    }
  }
  if (viewId === "scanView") {
    if (
      typeof isFirstRunTutorialActive !== "function" ||
      !isFirstRunTutorialActive()
    )
      setTimeout(startLiveScanner, 150);
  }
}

function localDateInputValue(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function getPastAttendanceDates(
  dates,
  today = localDateInputValue(new Date()),
) {
  return dates
    .filter((date) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return false;
      const [year, month, day] = date.split("-").map(Number);
      const parsed = new Date(year, month - 1, day);
      return (
        parsed.getFullYear() === year &&
        parsed.getMonth() === month - 1 &&
        parsed.getDate() === day
      );
    })
    .sort();
}

function formatAttendanceDateOption(date, today) {
  const [year, month, day] = date.split("-").map(Number);
  const formattedDate = new Date(year, month - 1, day, 12).toLocaleDateString(
    currentLang === "ar" ? "ar" : "en",
    { year: "numeric", month: "short", day: "numeric" },
  );
  return date === today
    ? `${translations[currentLang].today} · ${formattedDate}`
    : formattedDate;
}

function openAttendanceReport(tab = "attendance") {
  const alreadyOpen = currentActiveViewId === "attendanceReportView";
  attendanceReportTab = tab === "trends" ? "trends" : "attendance";
  showView("attendanceReportView");
  if (alreadyOpen) selectAttendanceReportTab(tab);
}

function openFollowupView() {
  const alreadyOpen = currentActiveViewId === "followupView";
  showView("followupView");
  if (alreadyOpen) loadFollowups();
}

function openAppSettings() {
  if (!currentUser) return;
  showView("appSettingsView");
  loadWhatsAppAutomationStatus();
}

function openRosterManagement() {
  showView("rosterView");
  loadRosterManagement();
}

function scheduleRosterRefresh() {
  if (rosterRefreshTimer) window.clearTimeout(rosterRefreshTimer);
  if (!currentUser) return;
  rosterRefreshTimer = window.setTimeout(async () => {
    rosterRefreshTimer = 0;
    if (
      navigator.onLine &&
      document.visibilityState !== "hidden" &&
      currentActiveViewId !== "scanView"
    ) await refreshRosterCache();
    scheduleRosterRefresh();
  }, 300000);
}

function openBirthdaysView() {
  showView("birthdaysView");
}

function openWhatsAppInbox() {
  showView("whatsAppView");
}

async function loadWhatsAppMessages() {
  const container = document.getElementById("whatsAppMessages");
  showReportSkeleton(container, 3);
  try {
    const result = await apiCall("get_whatsapp_messages");
    if (!result?.success || !Array.isArray(result.messages)) {
      throw new Error(
        result?.message || translations[currentLang].whatsAppMessagesFailed,
      );
    }
    renderWhatsAppMessages(result.messages, container);
  } catch (error) {
    container.replaceChildren();
    showToast(
      error.message || translations[currentLang].whatsAppMessagesFailed,
      "error",
    );
  }
}

function renderWhatsAppMessages(messages, container) {
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = translations[currentLang].whatsAppMessagesEmpty;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel whatsapp-messages";
  messages.forEach((message) => {
    const row = document.createElement("article");
    row.className = "whatsapp-message";
    const heading = document.createElement("strong");
    heading.textContent = [message.name, message.phone]
      .filter(Boolean)
      .join(" · ");
    const body = document.createElement("p");
    body.textContent = message.message || "";
    const timestamp = document.createElement("small");
    const parsedTimestamp = new Date(message.timestamp);
    timestamp.textContent = Number.isNaN(parsedTimestamp.getTime())
      ? ""
      : parsedTimestamp.toLocaleString(currentLang === "ar" ? "ar" : "en");
    const direction = document.createElement("small");
    direction.textContent =
      message.direction === "outbound"
        ? translations[currentLang].whatsAppOutbound
        : translations[currentLang].whatsAppInbound;
    row.append(heading, body, timestamp, direction);
    if (message.direction === "inbound" && message.phone) {
      const form = document.createElement("form");
      form.className = "whatsapp-reply-form";
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 4096;
      input.required = true;
      input.placeholder = translations[currentLang].whatsAppReplyPlaceholder;
      input.setAttribute("aria-label", translations[currentLang].whatsAppReplyPlaceholder);
      const button = document.createElement("button");
      button.type = "submit";
      button.className = "btn secondary";
      button.textContent = translations[currentLang].whatsAppReply;
      form.append(input, button);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const reply = input.value.trim();
        if (!reply || button.disabled) return;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
          const result = await apiCall("send_whatsapp_text", {
            phone: message.phone,
            message: reply,
          });
          if (!result?.success) {
            throw new Error(
              result?.message || translations[currentLang].whatsAppReplyFailed,
            );
          }
          showToast(translations[currentLang].whatsAppReplySent, "success");
          await loadWhatsAppMessages();
        } catch (error) {
          showToast(
            error.message || translations[currentLang].whatsAppReplyFailed,
            "error",
          );
        } finally {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      });
      row.appendChild(form);
    }
    panel.appendChild(row);
  });
  container.replaceChildren(panel);
}

function openNotificationsView() {
  showView("notificationsView");
  renderAppNotifications();
  markAppNotificationsRead();
}

function getAppNotifications() {
  try {
    const saved = JSON.parse(localStorage.getItem("app_notifications_v1") || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    return [];
  }
}

function dismissAppNotification(key) {
  const notifications = getAppNotifications().filter(
    (item) => item.key !== key,
  );
  try {
    localStorage.setItem("app_notifications_v1", JSON.stringify(notifications));
  } catch (error) {
    console.error("Could not save the dismissed notification.", error);
    showToast(translations[currentLang].notificationDismissFailed, "error");
    return;
  }
  updateAppNotificationBadge();
  renderAppNotifications();
}

function updateAppNotificationBadge() {
  const badge = document.getElementById("notificationsMenuBadge");
  if (!badge) return;
  const count = getAppNotifications().filter((item) => !item.read).length;
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.hidden = count === 0;
}

function sendSystemNotification(title, body, tag, viewId = "") {
  if (typeof Notification === "undefined" || Notification.permission !== "granted")
    return;
  const options = {
    body,
    tag,
    icon: "./Assets/icons/icon-192.png",
    data: { viewId },
  };
  if (navigator.serviceWorker) {
    navigator.serviceWorker.ready
      .then((registration) => {
        if (registration.showNotification)
          return registration.showNotification(title, options);
        const notification = new Notification(title, options);
        notification.onclick = () => {
          window.focus();
          if (viewId) showView(viewId);
        };
        return notification;
      })
      .catch((error) =>
        console.warn("Could not display the device notification.", error),
      );
  } else {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      if (viewId) showView(viewId);
    };
  }
}

function recordAppNotification(key, title, body, viewId = "") {
  const notifications = getAppNotifications();
  if (notifications.some((item) => item.key === key)) return;
  notifications.unshift({
    key,
    title,
    body,
    viewId,
    createdAt: new Date().toISOString(),
    read: false,
  });
  try {
    localStorage.setItem("app_notifications_v1", JSON.stringify(notifications.slice(0, 60)));
  } catch (error) {}
  updateAppNotificationBadge();
  showToast(`${translateText(title)} · ${translateText(body)}`, "info", 8000);
  sendSystemNotification(translateText(title), translateText(body), key, viewId);
  if (currentActiveViewId === "notificationsView") renderAppNotifications();
}

function renderAppNotifications() {
  const container = document.getElementById("notificationResults");
  if (!container) return;
  updatePushPermissionControl();
  const composer = document.getElementById("globalNotificationComposer");
  if (composer) composer.hidden = currentUser?.isOwner !== true;
  const notifications = getAppNotifications();
  if (!notifications.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = translations[currentLang].noNotifications;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel notification-list";
  notifications.forEach((item) => {
    const row = document.createElement("article");
    row.className = `notification-item${item.read ? " is-read" : ""}`;
    let swipeStart = null;
    const open = document.createElement("button");
    open.type = "button";
    open.className = "notification-open";
    if (item.viewId) {
      open.addEventListener("click", () => {
        item.read = true;
        try {
          localStorage.setItem("app_notifications_v1", JSON.stringify(notifications));
        } catch (error) {
          console.warn("Could not update the notification read state.", error);
        }
        updateAppNotificationBadge();
        showView(item.viewId);
      });
    }
    row.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      swipeStart = { x: event.clientX, y: event.clientY };
    });
    row.addEventListener("pointerup", (event) => {
      if (!swipeStart) return;
      const deltaX = event.clientX - swipeStart.x;
      const deltaY = event.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(deltaX) > 70 && Math.abs(deltaX) > Math.abs(deltaY)) {
        dismissAppNotification(item.key);
      }
    });
    row.addEventListener("pointercancel", () => {
      swipeStart = null;
    });
    const heading = document.createElement("strong");
    heading.textContent = translateText(item.title);
    const message = document.createElement("p");
    message.textContent = translateText(item.body);
    const date = document.createElement("small");
    date.textContent = new Date(item.createdAt).toLocaleString(
      currentLang === "ar" ? "ar" : "en",
    );
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "notification-dismiss";
    dismiss.setAttribute("data-i18n-aria-label", "dismissNotification");
    dismiss.setAttribute(
      "aria-label",
      translations[currentLang].dismissNotification,
    );
    dismiss.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    dismiss.addEventListener("click", (event) => {
      event.stopPropagation();
      dismissAppNotification(item.key);
    });
    open.append(heading, message, date);
    row.append(open, dismiss);
    panel.appendChild(row);
  });
  container.replaceChildren(panel);
}

function updatePushPermissionControl() {
  const button = document.getElementById("enableBrowserNotificationsButton");
  if (!button || typeof Notification === "undefined") return;
  button.hidden = Notification.permission === "granted";
}

function markAppNotificationsRead() {
  const notifications = getAppNotifications().map((item) => ({ ...item, read: true }));
  try {
    localStorage.setItem("app_notifications_v1", JSON.stringify(notifications));
  } catch (error) {}
  updateAppNotificationBadge();
  renderAppNotifications();
}

function loadFirebaseMessagingSdk() {
  if (window.firebase?.messaging) return Promise.resolve();
  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = () =>
        reject(new Error("Firebase messaging could not be loaded."));
      document.head.appendChild(script);
    });
  return loadScript(
    "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
  ).then(() =>
    loadScript(
      "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js",
    ),
  );
}

function birthdayDayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

async function requestPushPermissionIfNeeded() {
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return Notification.requestPermission();
}

async function enablePushNotifications() {
  if (pushEnableInFlight) return;
  const config = APP_CONFIG.firebaseConfig;
  const missingFirebaseFields = [
    "apiKey",
    "authDomain",
    "projectId",
    "messagingSenderId",
    "appId",
  ].filter((field) => !String(config?.[field] || "").trim());
  const missingVapidKey = !String(APP_CONFIG.firebaseVapidKey || "").trim();
  if (missingFirebaseFields.length || missingVapidKey) {
    console.warn(
      "Push configuration is missing from this deployed app.",
      missingFirebaseFields,
      missingVapidKey ? ["firebaseVapidKey"] : [],
    );
    showToast(translations[currentLang].pushSetupRequired, "error");
    return;
  }
  if (typeof Notification === "undefined" || !navigator.serviceWorker) {
    showToast(
      translations[currentLang].browserNotificationsUnsupported,
      "error",
    );
    return;
  }
  const button = document.getElementById("enableBrowserNotificationsButton");
  pushEnableInFlight = true;
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  try {
    const permission = await requestPushPermissionIfNeeded();
    if (permission !== "granted") {
      showToast(translations[currentLang].browserNotificationsDenied, "info");
      return;
    }
    await loadFirebaseMessagingSdk();
    if (!firebase.apps.length) firebase.initializeApp(config);
    const registration = await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    const messaging = firebase.messaging();
    if (!pushMessageHandlerRegistered && typeof messaging.onMessage === "function") {
      messaging.onMessage((payload) => {
        const data = payload.data || {};
        recordAppNotification(
          `push:${data.notificationId || Date.now()}`,
          data.title || "Lambas Bible",
          data.body || "",
          data.viewId || "notificationsView",
        );
      });
      pushMessageHandlerRegistered = true;
    }
    const token = await messaging.getToken({
      vapidKey: APP_CONFIG.firebaseVapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) throw new Error(translations[currentLang].pushTokenUnavailable);
    const result = await apiCall("register_push_token", { token });
    if (!result || !result.success)
      throw new Error(
        result?.message || translations[currentLang].pushRegistrationFailed,
      );
    showToast(translations[currentLang].browserNotificationsEnabled, "success");
  } catch (error) {
    console.error("Could not enable push notifications.", error);
    showToast(
      error.message || translations[currentLang].pushRegistrationFailed,
      "error",
    );
  } finally {
    pushEnableInFlight = false;
    updatePushPermissionControl();
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

async function sendGlobalNotification() {
  if (currentUser?.isOwner !== true) {
    showToast(translations[currentLang].globalNotificationOwnerOnly, "error");
    return;
  }
  const input = document.getElementById("globalNotificationMessage");
  const message = input.value.trim();
  if (!message) {
    showToast(translations[currentLang].globalNotificationRequired, "error");
    return;
  }
  const button = document.querySelector(
    "#globalNotificationComposer .btn",
  );
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    const result = await apiCall("send_global_notification", { message });
    if (!result || !result.success) {
      const isPermissionDenied =
        result?.failureReasons?.includes("PERMISSION_DENIED");
      const errorKey = {
        NO_PUSH_SUBSCRIPTIONS: "globalNotificationNoDevices",
        PUSH_NOT_CONFIGURED: "globalNotificationPushNotConfigured",
        PUSH_CONFIGURATION_INVALID: "globalNotificationPushConfigInvalid",
      }[result?.code] || "globalNotificationDeliveryFailed";
      const reasons = Array.isArray(result?.failureReasons)
        ? result.failureReasons.join(", ")
        : "";
      const errorMessage = isPermissionDenied
        ? translations[currentLang].globalNotificationPermissionDenied
        : translations[currentLang][errorKey] ||
        result?.message ||
        translations[currentLang].globalNotificationFailed;
      throw new Error(
        !isPermissionDenied && reasons
          ? `${errorMessage} (${reasons})`
          : errorMessage,
      );
    }
    input.value = "";
    const sentMessage = result.failedCount
      ? translations[currentLang].globalNotificationPartial
          .replace("{sent}", String(result.sentCount))
          .replace("{failed}", String(result.failedCount))
      : translations[currentLang].globalNotificationSent.replace(
          "{count}",
          String(result.sentCount),
        );
    showToast(
      sentMessage,
      "success",
    );
  } catch (error) {
    showToast(
      error.message || translations[currentLang].globalNotificationFailed,
      "error",
    );
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function requestBrowserNotifications() {
  return enablePushNotifications();
}

function notifyBirthdayRoster(roster) {
  if (!Array.isArray(roster)) return;
  const today = new Date();
  const start = getBirthdayWeekStart(today);
  const birthdayKeys = new Set(
    roster.map((person) => String(person.birthdate || "")),
  );
  const hasBirthdayThisWeek = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + index,
    );
    return birthdayKeys.has(
      `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    );
  }).some(Boolean);
  if (!hasBirthdayThisWeek) return;
  recordAppNotification(
    `birthdays-week:${localDateInputValue(start)}`,
    "birthdayNotificationTitle",
    "birthdayNotificationBody",
    "birthdaysView",
  );
}

function checkCachedBirthdayNotifications() {
  if (typeof getCachedRoster !== "function" || !currentUser) return;
  getCachedRoster().then(notifyBirthdayRoster).catch(() => {});
}

function recordAppOpeningNotification() {
  const today = localDateInputValue(new Date());
  recordAppNotification(
    `app-open:${today}`,
    "appOpenedNotificationTitle",
    "appOpenedNotificationBody",
  );
}

function updateAttendanceWindowState(windowOpen) {
  currentAttendeesWindowOpen = windowOpen;
}

const DASHBOARD_TILE_IDS = [
  "tutorialScanAction",
  "tutorialSearchAction",
  "tutorialAddAction",
  "tutorialRosterAction",
  "currentAttendeesTile",
  "birthdaysAction",
  "individualSearchAction",
  "tutorialShareAction",
  "tutorialReportsAction",
  "analyticsDashboardAction",
  "tutorialFollowupAction",
  "tutorialSheetAction",
  "tutorialScheduleAction",
];
let currentDashboardPreferences = {
  layout: "two",
  order: DASHBOARD_TILE_IDS.slice(),
  hidden: [],
  size: "standard",
  showLabels: true,
  tileSizes: {},
};
let dashboardEditDraft = null;
let dashboardEditAccountEmail = "";
let dashboardPointerDrag = null;
let dashboardResize = null;
const DASHBOARD_AREAS = [
  "all",
  "attendance",
  "people",
  "reports",
  "communication",
  "administration",
];

function setDashboardArea(area) {
  const selectedArea = DASHBOARD_AREAS.includes(area) ? area : "all";
  const grid = document.querySelector("#dashboardView > .dashboard-actions-grid");
  if (!grid) return;
  grid.dataset.dashboardArea = selectedArea;
  document.querySelectorAll("#dashboardAreaNav [data-dashboard-area]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.dashboardArea === selectedArea),
    );
  });
}

let dashboardLongPressTimer = 0;
let dashboardLongPressPointer = null;
let dashboardSuppressClickForId = "";

function clearDashboardLongPress() {
  if (dashboardLongPressTimer) window.clearTimeout(dashboardLongPressTimer);
  dashboardLongPressTimer = 0;
  dashboardLongPressPointer = null;
}

function startDashboardLongPress(event) {
  if (event.pointerType === "mouse" || dashboardEditDraft) return;
  const tile = event.target.closest("#dashboardView .dashboard-actions-grid > .tile");
  if (
    !tile ||
    tile.disabled ||
    (typeof isFirstRunTutorialActive === "function" &&
      isFirstRunTutorialActive())
  ) return;
  clearDashboardLongPress();
  dashboardLongPressPointer = {
    id: event.pointerId,
    tileId: tile.id,
    x: event.clientX,
    y: event.clientY,
  };
  dashboardLongPressTimer = window.setTimeout(() => {
    const pointer = dashboardLongPressPointer;
    clearDashboardLongPress();
    if (!pointer) return;
    dashboardSuppressClickForId = pointer.tileId;
    window.setTimeout(() => {
      if (dashboardSuppressClickForId === pointer.tileId) {
        dashboardSuppressClickForId = "";
      }
    }, 1200);
    enterDashboardEditMode();
  }, 650);
}

function moveDashboardLongPress(event) {
  const pointer = dashboardLongPressPointer;
  if (!pointer || event.pointerId !== pointer.id) return;
  if (
    Math.abs(event.clientX - pointer.x) > 10 ||
    Math.abs(event.clientY - pointer.y) > 10
  ) clearDashboardLongPress();
}

function finishDashboardLongPress(event) {
  if (
    dashboardLongPressPointer &&
    event.pointerId === dashboardLongPressPointer.id
  ) clearDashboardLongPress();
}

function suppressLongPressClick(event) {
  if (!dashboardSuppressClickForId) return;
  const tile = event.target.closest(".tile");
  if (!tile || tile.id !== dashboardSuppressClickForId) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  dashboardSuppressClickForId = "";
}

function defaultDashboardPreferences() {
  return {
    layout: "two",
    order: DASHBOARD_TILE_IDS.slice(),
    hidden: [],
    size: "standard",
    showLabels: true,
    tileSizes: {},
  };
}

function dashboardPreferenceKey() {
  const email = String(currentUser?.email || "").trim().toLowerCase();
  return `app_dashboard_preferences_${encodeURIComponent(email || "anonymous")}`;
}

function normalizeDashboardPreferences(value) {
  const defaults = defaultDashboardPreferences();
  const input = value && typeof value === "object" ? value : {};
  const tileSizes = {};
  if (input.tileSizes && typeof input.tileSizes === "object") {
    DASHBOARD_TILE_IDS.forEach((id) => {
      if (["compact", "standard", "wide", "tall"].includes(input.tileSizes[id])) {
        tileSizes[id] = input.tileSizes[id];
      }
    });
  }
  const order = Array.isArray(input.order)
    ? input.order.filter((id, index, list) =>
        DASHBOARD_TILE_IDS.includes(id) && list.indexOf(id) === index)
    : [];
  DASHBOARD_TILE_IDS.forEach((id) => {
    if (!order.includes(id)) order.push(id);
  });
  return {
    layout: ["one", "two", "three"].includes(input.layout)
      ? input.layout
      : defaults.layout,
    order,
    hidden: [],
    size: ["compact", "standard", "wide"].includes(input.size)
      ? input.size
      : defaults.size,
    showLabels: input.showLabels !== false,
    tileSizes,
  };
}

function loadDashboardPreferencesForAccount() {
  if (dashboardEditDraft) cancelDashboardEdit();
  if (!currentUser?.email) {
    currentDashboardPreferences = defaultDashboardPreferences();
    applyDashboardPreferences();
    return;
  }
  const accountKey = dashboardPreferenceKey();
  let saved;
  try {
    saved = localStorage.getItem(accountKey);
  } catch (error) {
    currentDashboardPreferences = defaultDashboardPreferences();
    console.warn("Could not read dashboard preferences.", error);
    applyDashboardPreferences();
    return;
  }
  if (saved !== null) {
    try {
      currentDashboardPreferences = normalizeDashboardPreferences(JSON.parse(saved));
    } catch (error) {
      currentDashboardPreferences = defaultDashboardPreferences();
      console.warn("Could not parse account dashboard preferences.", error);
    }
    // The former preference was shared by accounts on this device. Once this
    // account has its own value, do not let that legacy value leak to another.
    try {
      localStorage.removeItem("app_dashboard_layout");
    } catch (error) {
      console.warn("Could not remove the legacy dashboard preference.", error);
    }
  } else {
    currentDashboardPreferences = defaultDashboardPreferences();
    let legacyLayout = null;
    try {
      legacyLayout = localStorage.getItem("app_dashboard_layout");
    } catch (error) {
      console.warn("Could not read the legacy dashboard preference.", error);
    }
    if (["one", "two", "three"].includes(legacyLayout)) {
      currentDashboardPreferences.layout = legacyLayout;
      try {
        localStorage.setItem(accountKey, JSON.stringify(currentDashboardPreferences));
        localStorage.removeItem("app_dashboard_layout");
      } catch (error) {
        console.warn("Could not migrate the legacy dashboard preference.", error);
      }
    }
  }
  applyDashboardPreferences();
}

if (typeof document !== "undefined") {
  const dashboardShortcutGrid = document.querySelector(
    "#dashboardView > .dashboard-actions-grid",
  );
  dashboardShortcutGrid?.addEventListener("pointerdown", startDashboardLongPress);
  document.addEventListener("pointermove", moveDashboardLongPress);
  document.addEventListener("pointerup", finishDashboardLongPress);
  document.addEventListener("pointercancel", finishDashboardLongPress);
  document.addEventListener("click", suppressLongPressClick, true);
}

function saveDashboardPreferences(preferences) {
  currentDashboardPreferences = normalizeDashboardPreferences(preferences);
  if (currentUser?.email) {
    try {
      localStorage.setItem(
        dashboardPreferenceKey(),
        JSON.stringify(currentDashboardPreferences),
      );
    } catch (error) {
      console.warn("Could not save dashboard preferences.", error);
    }
  }
  applyDashboardPreferences();
}

function applyDashboardPreferences() {
  const dashboard = document.getElementById("dashboardView");
  if (!dashboard) return;
  const preferences = currentDashboardPreferences;
  dashboard.dataset.layout = preferences.layout;
  dashboard.querySelectorAll("[data-dashboard-layout]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardLayout === preferences.layout));
  });
  dashboard.dataset.tileSize = preferences.size;
  dashboard.classList.toggle("dashboard-labels-hidden", !preferences.showLabels);
  const primaryGrid = dashboard.querySelector(":scope > .dashboard-actions-grid");
  if (!primaryGrid) return;
  const tileById = new Map(
    DASHBOARD_TILE_IDS.map((id) => [id, document.getElementById(id)]),
  );
  const allGrid = [];
  const visibleTiles = preferences.order
    .map((id) => tileById.get(id))
    .filter(Boolean);
  visibleTiles.forEach((tile) => {
    tile.hidden = false;
    allGrid.push(tile);
  });
  allGrid.forEach((tile) => {
    const id = tile.id;
    tile.classList.remove("dashboard-tile-compact", "dashboard-tile-standard", "dashboard-tile-wide", "dashboard-tile-tall");
    const size = preferences.tileSizes[id] || "standard";
    tile.classList.add(`dashboard-tile-${size}`);
    primaryGrid.appendChild(tile);
  });
  const labelToggle = document.getElementById("dashboardLabelsToggle");
  if (labelToggle) labelToggle.checked = preferences.showLabels;
  document.querySelectorAll("[data-dashboard-size]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardSize === preferences.size));
  });
}

function setDashboardLayout(layout) {
  const availableLayouts = ["one", "two", "three"];
  const selectedLayout = availableLayouts.includes(layout) ? layout : "two";
  const dashboard = document.getElementById("dashboardView");
  if (!dashboard) return;
  dashboard.dataset.layout = selectedLayout;
  dashboard.querySelectorAll("[data-dashboard-layout]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.dashboardLayout === selectedLayout),
    );
  });
  if (dashboardEditDraft) {
    dashboardEditDraft.layout = selectedLayout;
  } else {
    saveDashboardPreferences({
      ...(currentDashboardPreferences || defaultDashboardPreferences()),
      layout: selectedLayout,
    });
  }
}

function enterDashboardEditMode() {
  if (dashboardEditDraft) return;
  dashboardEditDraft = normalizeDashboardPreferences(currentDashboardPreferences);
  dashboardEditAccountEmail = String(currentUser?.email || "").trim().toLowerCase();
  const dashboard = document.getElementById("dashboardView");
  const editor = document.getElementById("dashboardEditor");
  const list = document.getElementById("dashboardEditorList");
  if (!dashboard || !editor || !list) {
    dashboardEditDraft = null;
    return;
  }
  document.getElementById("dashboardEditButton").hidden = true;
  document.getElementById("dashboardAreaNav").hidden = true;
  dashboard.querySelectorAll(".dashboard-layout-switcher").forEach((control) => {
    control.hidden = true;
  });
  editor.hidden = false;
  dashboardPointerDrag = null;
  dashboardEditDraft.order.forEach((id) => {
    const tile = document.getElementById(id);
    if (!tile) return;
    const item = document.createElement("div");
    item.className = "dashboard-editor-item";
    item.dataset.tileId = id;
    const reorder = document.createElement("div");
    reorder.className = "dashboard-editor-reorder";
    const drag = document.createElement("button");
    drag.type = "button";
    drag.className = "dashboard-editor-drag";
    drag.setAttribute("data-i18n-aria-label", "dashboardDragShortcut");
    drag.setAttribute("aria-label", translations[currentLang].dashboardDragShortcut);
    const dragIcon = document.createElement("i");
    dragIcon.className = "fa-solid fa-grip-lines";
    dragIcon.setAttribute("aria-hidden", "true");
    drag.appendChild(dragIcon);
    drag.addEventListener("pointerdown", (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      dashboardPointerDrag = { id, pointerId: event.pointerId };
      item.classList.add("is-dragging");
    });
    const up = document.createElement("button");
    up.type = "button";
    up.className = "dashboard-editor-move";
    up.setAttribute("data-i18n-aria-label", "dashboardMoveUp");
    up.setAttribute("aria-label", translations[currentLang].dashboardMoveUp);
    up.textContent = "↑";
    up.onclick = () => moveDashboardShortcut(id, -1);
    const down = document.createElement("button");
    down.type = "button";
    down.className = "dashboard-editor-move";
    down.setAttribute("data-i18n-aria-label", "dashboardMoveDown");
    down.setAttribute("aria-label", translations[currentLang].dashboardMoveDown);
    down.textContent = "↓";
    down.onclick = () => moveDashboardShortcut(id, 1);
    reorder.append(drag, up, down);
    const resizeEast = document.createElement("button");
    resizeEast.type = "button";
    resizeEast.className = "dashboard-resize-handle dashboard-resize-east";
    resizeEast.setAttribute("data-i18n-aria-label", "dashboardResizeWidth");
    resizeEast.setAttribute("aria-label", translations[currentLang].dashboardResizeWidth);
    resizeEast.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "east"),
    );
    resizeEast.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "east"),
    );
    const resizeSouth = document.createElement("button");
    resizeSouth.type = "button";
    resizeSouth.className = "dashboard-resize-handle dashboard-resize-south";
    resizeSouth.setAttribute("data-i18n-aria-label", "dashboardResizeHeight");
    resizeSouth.setAttribute("aria-label", translations[currentLang].dashboardResizeHeight);
    resizeSouth.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "south"),
    );
    resizeSouth.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "south"),
    );
    const resizeCorner = document.createElement("button");
    resizeCorner.type = "button";
    resizeCorner.className = "dashboard-resize-handle dashboard-resize-corner";
    resizeCorner.setAttribute("data-i18n-aria-label", "dashboardResizeShortcut");
    resizeCorner.setAttribute("aria-label", translations[currentLang].dashboardResizeShortcut);
    resizeCorner.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "corner"),
    );
    resizeCorner.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "corner"),
    );
    item.append(reorder, tile, resizeEast, resizeSouth, resizeCorner);
    list.appendChild(item);
    tile.hidden = false;
    item.dataset.originalDisabled = String(tile.disabled);
    tile.disabled = true;
  });
  document.addEventListener("pointermove", moveDashboardPointer, { passive: false });
  document.addEventListener("pointerup", endDashboardPointer);
  document.addEventListener("pointercancel", endDashboardPointer);
  applyDashboardEditorDraft();
}

function moveDashboardPointer(event) {
  if (!dashboardPointerDrag || event.pointerId !== dashboardPointerDrag.pointerId) return;
  const list = document.getElementById("dashboardEditorList");
  const dragged = list?.querySelector(`[data-tile-id="${dashboardPointerDrag.id}"]`);
  const target = document.elementFromPoint(event.clientX, event.clientY)
    ?.closest(".dashboard-editor-item");
  if (!list || !dragged || !target || target === dragged || !list.contains(target)) return;
  event.preventDefault();
  const rect = target.getBoundingClientRect();
  const insertAfter = event.clientY > rect.top + rect.height / 2;
  list.insertBefore(dragged, insertAfter ? target.nextSibling : target);
  dashboardEditDraft.order = [...list.querySelectorAll(".dashboard-editor-item")]
    .map((item) => item.dataset.tileId);
}

function endDashboardPointer(event) {
  if (!dashboardPointerDrag || event.pointerId !== dashboardPointerDrag.pointerId) return;
  document.querySelector(".dashboard-editor-item.is-dragging")?.classList.remove("is-dragging");
  dashboardPointerDrag = null;
}

function resizeDashboardWithKeyboard(event, id, axis) {
  const horizontalSize = {
    ArrowLeft: "compact",
    ArrowRight: "wide",
  };
  const verticalSize = {
    ArrowUp: "standard",
    ArrowDown: "tall",
  };
  const size = axis === "east"
    ? horizontalSize[event.key]
    : axis === "south"
      ? verticalSize[event.key]
      : horizontalSize[event.key] || verticalSize[event.key];
  if (!size) return;
  event.preventDefault();
  setDashboardTileSize(id, size);
}

function setDashboardTileSize(id, size) {
  if (!dashboardEditDraft || !["compact", "standard", "wide", "tall"].includes(size)) return;
  dashboardEditDraft.tileSizes[id] = size;
  const tile = document.getElementById(id);
  if (!tile) return;
  tile.classList.remove(
    "dashboard-tile-compact",
    "dashboard-tile-standard",
    "dashboard-tile-wide",
    "dashboard-tile-tall",
  );
  tile.classList.add(`dashboard-tile-${size}`);
}

function startDashboardResize(event, id, axis) {
  if (event.button !== undefined && event.button !== 0) return;
  event.preventDefault();
  const tile = document.getElementById(id);
  if (!tile) return;
  dashboardResize = {
    id,
    axis,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    tile,
  };
  tile.classList.add("is-resizing");
  document.addEventListener("pointermove", moveDashboardResize, { passive: false });
  document.addEventListener("pointerup", endDashboardResize);
  document.addEventListener("pointercancel", endDashboardResize);
}

function moveDashboardResize(event) {
  if (
    !dashboardResize ||
    event.pointerId !== dashboardResize.pointerId
  ) return;
  event.preventDefault();
  const deltaX = event.clientX - dashboardResize.startX;
  const deltaY = event.clientY - dashboardResize.startY;
  const size = dashboardEditDraft.tileSizes[dashboardResize.id] || "standard";
  let nextSize = size;
  if (dashboardResize.axis === "east" || dashboardResize.axis === "corner") {
    if (deltaX > 60) nextSize = "wide";
    else if (deltaX < -60) nextSize = "compact";
  }
  if (dashboardResize.axis === "south" || dashboardResize.axis === "corner") {
    if (deltaY > 40) nextSize = "tall";
    else if (deltaY < -40) nextSize = "standard";
  }
  if (nextSize !== size) {
    setDashboardTileSize(dashboardResize.id, nextSize);
  }
}

function endDashboardResize(event) {
  if (!dashboardResize || event.pointerId !== dashboardResize.pointerId) return;
  dashboardResize.tile.classList.remove("is-resizing");
  document.removeEventListener("pointermove", moveDashboardResize);
  document.removeEventListener("pointerup", endDashboardResize);
  document.removeEventListener("pointercancel", endDashboardResize);
  dashboardResize = null;
}

function moveDashboardShortcut(id, offset) {
  if (!dashboardEditDraft) return;
  const list = document.getElementById("dashboardEditorList");
  const item = list?.querySelector(`[data-tile-id="${id}"]`);
  const sibling = item?.[offset < 0 ? "previousElementSibling" : "nextElementSibling"];
  if (!item || !sibling) return;
  list.insertBefore(item, offset < 0 ? sibling : sibling.nextSibling);
  dashboardEditDraft.order = [...list.querySelectorAll(".dashboard-editor-item")]
    .map((entry) => entry.dataset.tileId);
}

function setDashboardDraftSize(size) {
  if (!dashboardEditDraft || !["compact", "standard", "wide"].includes(size)) return;
  dashboardEditDraft.size = size;
  document.getElementById("dashboardView").dataset.tileSize = size;
  document.querySelectorAll("[data-dashboard-size]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardSize === size));
  });
}

function setDashboardDraftLabels(visible) {
  if (!dashboardEditDraft) return;
  dashboardEditDraft.showLabels = Boolean(visible);
  document.getElementById("dashboardView")
    .classList.toggle("dashboard-labels-hidden", !dashboardEditDraft.showLabels);
}

function applyDashboardEditorDraft() {
  if (!dashboardEditDraft) return;
  const dashboard = document.getElementById("dashboardView");
  dashboard.dataset.tileSize = dashboardEditDraft.size;
  dashboard.classList.toggle("dashboard-labels-hidden", !dashboardEditDraft.showLabels);
  document.querySelectorAll("#dashboardEditorList .dashboard-editor-item").forEach((item) => {
    const tile = item.querySelector(".tile");
    if (!tile) return;
    tile.classList.remove("dashboard-tile-compact", "dashboard-tile-standard", "dashboard-tile-wide", "dashboard-tile-tall");
    const size = dashboardEditDraft.tileSizes[item.dataset.tileId] || "standard";
    tile.classList.add(`dashboard-tile-${size}`);
  });
}

function finishDashboardEdit() {
  const dashboard = document.getElementById("dashboardView");
  const editor = document.getElementById("dashboardEditor");
  const list = document.getElementById("dashboardEditorList");
  list?.querySelectorAll(".dashboard-editor-item").forEach((item) => {
    const tile = item.querySelector(".tile");
    if (tile) {
      tile.disabled = item.dataset.originalDisabled === "true";
      dashboard?.querySelector(":scope > .dashboard-actions-grid")?.appendChild(tile);
    }
  });
  list?.replaceChildren();
  document.removeEventListener("pointermove", moveDashboardPointer);
  document.removeEventListener("pointerup", endDashboardPointer);
  document.removeEventListener("pointercancel", endDashboardPointer);
  dashboardPointerDrag = null;
  document.removeEventListener("pointermove", moveDashboardResize);
  document.removeEventListener("pointerup", endDashboardResize);
  document.removeEventListener("pointercancel", endDashboardResize);
  dashboardResize = null;
  if (editor) editor.hidden = true;
  if (dashboard) {
    document.getElementById("dashboardEditButton").hidden = false;
    document.getElementById("dashboardAreaNav").hidden = false;
  }
  dashboardEditDraft = null;
  dashboardEditAccountEmail = "";
  applyDashboardPreferences();
}

function saveDashboardEdit() {
  if (!dashboardEditDraft) return;
  const activeEmail = String(currentUser?.email || "").trim().toLowerCase();
  if (!activeEmail || activeEmail !== dashboardEditAccountEmail) {
    finishDashboardEdit();
    return;
  }
  dashboardEditDraft.order = [...document.querySelectorAll("#dashboardEditorList .dashboard-editor-item")]
    .map((item) => item.dataset.tileId);
  currentDashboardPreferences = normalizeDashboardPreferences(dashboardEditDraft);
  if (currentUser?.email) {
    try {
      localStorage.setItem(dashboardPreferenceKey(), JSON.stringify(currentDashboardPreferences));
    } catch (error) {
      console.warn("Could not save dashboard preferences.", error);
    }
  }
  finishDashboardEdit();
}

function cancelDashboardEdit() {
  if (!dashboardEditDraft) return;
  finishDashboardEdit();
}

function resetDashboardDraft() {
  if (!dashboardEditDraft ||
      !window.confirm(translations[currentLang].confirmDashboardReset)) return;
  dashboardEditDraft = defaultDashboardPreferences();
  setDashboardLayout(dashboardEditDraft.layout);
  const list = document.getElementById("dashboardEditorList");
  dashboardEditDraft.order.forEach((id) => {
    const item = list.querySelector(`[data-tile-id="${id}"]`);
    if (item) list.appendChild(item);
  });
  applyDashboardEditorDraft();
}

async function loadRosterManagement() {
  const container = document.getElementById("rosterManagementResults");
  showReportSkeleton(container);
  try {
    const applyResult = (result) => {
      if (currentActiveViewId !== "rosterView") return;
      if (!result || !result.success || !Array.isArray(result.people)) {
        throw new Error(
          result && result.message
            ? result.message
            : translations[currentLang].offlineSyncFailed,
        );
      }
      rosterManagementPeople = result.people.filter(
        (person) => person.active !== false,
      );
      renderRosterManagement();
    };
    const result = await apiCall("get_roster_management", {}, applyResult);
    applyResult(result);
  } catch (error) {
    if (currentActiveViewId !== "rosterView") return;
    container.replaceChildren();
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  }
}

function filterRosterManagement() {
  renderRosterManagement();
}

function renderRosterManagement() {
  const container = document.getElementById("rosterManagementResults");
  const query = normalizeSearchName(
    document.getElementById("rosterSearchInput").value,
  );
  const people = rosterManagementPeople.filter(
    (person) => !query || normalizeSearchName(person.name).includes(query),
  );
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = translations[currentLang].rosterNoMatches;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel roster-people-list";
  people.forEach((person) => {
    const row = document.createElement("article");
    row.className = "roster-person-row";
    const details = document.createElement("div");
    details.className = "roster-person-details";
    const title = document.createElement("button");
    title.type = "button";
    title.className = "roster-person-open";
    title.textContent = person.name;
    title.addEventListener("click", () => beginRosterPersonEdit(row, person));
    const id = document.createElement("small");
    id.textContent = `#${person.id}`;
    details.append(title, id);
    row.append(details);
    panel.appendChild(row);
  });
  container.replaceChildren(panel);
  updateOnlineOnlyControls();
}

function beginRosterPersonEdit(row, person) {
  openAttendeeProfile(person.id);
}

function openAttendeeProfile(id) {
  const person = rosterManagementPeople.find(
    (entry) => String(entry.id) === String(id),
  );
  if (!person) return;
  currentProfilePersonId = String(person.id);
  document.getElementById("attendeeProfileName").value = person.name || "";
  document.getElementById("attendeeProfilePhone").value = person.phone || "";
  const [month = "", day = ""] = String(person.birthdate || "").split("-");
  document.getElementById("attendeeProfileBirthMonth").value = month;
  document.getElementById("attendeeProfileBirthDay").value = day;
  showView("attendeeProfileView");
  loadRosterProfileAttendance(person);
}

async function copyAttendeePhone() {
  const phone = document.getElementById("attendeeProfilePhone").value.trim();
  if (!phone) {
    showToast(translations[currentLang].phoneNumberMissing, "info");
    return;
  }
  try {
    await navigator.clipboard.writeText(phone);
    showToast(translations[currentLang].phoneCopied, "success");
  } catch (error) {
    showToast(translations[currentLang].phoneCopyFailed, "error");
  }
}

async function saveAttendeeProfile(event) {
  event.preventDefault();
  if (!navigator.onLine) {
    showToast(translations[currentLang].individualOnlineRequired, "error");
    updateOnlineOnlyControls();
    return;
  }
  const person = rosterManagementPeople.find(
    (entry) => String(entry.id) === currentProfilePersonId,
  );
  if (!person) return;
  const name = document.getElementById("attendeeProfileName").value.trim();
  const phone = document.getElementById("attendeeProfilePhone").value.trim();
  const month = document.getElementById("attendeeProfileBirthMonth").value;
  const day = document.getElementById("attendeeProfileBirthDay").value;
  if (Boolean(month) !== Boolean(day)) {
    showToast(translations[currentLang].birthdayDateInvalid, "error");
    return;
  }
  if (phone && !/^[+0-9().\-\s]+$/.test(phone)) {
    showToast(translations[currentLang].phoneNumberInvalid, "error");
    return;
  }
  let birthdate = "";
  if (month && day) {
    const parsedDate = new Date(Date.UTC(2000, Number(month) - 1, Number(day)));
    if (
      parsedDate.getUTCMonth() !== Number(month) - 1 ||
      parsedDate.getUTCDate() !== Number(day)
    ) {
      showToast(translations[currentLang].birthdayDateInvalid, "error");
      return;
    }
    birthdate = `${month}-${day}`;
  }
  const submitButton = document.getElementById("saveAttendeeProfileButton");
  if (submitButton.disabled) return;
  submitButton.disabled = true;
  submitButton.dataset.busy = "true";
  submitButton.setAttribute("aria-busy", "true");
  showLoader(translations[currentLang].loadingAction);
  try {
    const result = await apiCall("update_roster_person", {
      id: person.id,
      name,
      active: true,
      birthdate,
      phone,
    });
    if (!result || !result.success)
      throw new Error(
        result && result.message
          ? result.message
          : translations[currentLang].offlineSyncFailed,
      );
    Object.assign(person, result.person || {}, { birthdate, phone });
    showToast(
      result.person?.oldCardCleanupFailed
        ? translations[currentLang].oldCardCleanupFailed
        : translations[currentLang].rosterSaved,
      result.person?.oldCardCleanupFailed ? "info" : "success",
    );
    await refreshRosterCache();
  } catch (error) {
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    hideLoader();
    submitButton.disabled = !navigator.onLine;
    delete submitButton.dataset.busy;
    submitButton.removeAttribute("aria-busy");
  }
}

function deactivateProfilePerson() {
  const person = rosterManagementPeople.find(
    (entry) => String(entry.id) === currentProfilePersonId,
  );
  if (person) return deactivateRosterPerson(person);
}

async function loadBirthdays() {
  const requestId = ++birthdayRequestId;
  const container = document.getElementById("birthdayResults");
  showReportSkeleton(container, 4);
  const applyResult = (result) => {
    if (
      requestId !== birthdayRequestId ||
      currentActiveViewId !== "birthdaysView" ||
      !result ||
      result.success !== true ||
      !Array.isArray(result.roster)
    ) return;
    birthdayPeople = result.roster;
    renderBirthdays();
  };
  try {
    const result = await apiCall("get_roster", {}, applyResult);
    if (!result || result.success !== true) {
      throw new Error(result?.message || translations[currentLang].offlineSyncFailed);
    }
    applyResult(result);
  } catch (error) {
    if (requestId !== birthdayRequestId) return;
    container.replaceChildren();
    const note = document.createElement("p");
    note.className = "report-note";
    note.textContent = error.message || translations[currentLang].offlineSyncFailed;
    container.appendChild(note);
  }
}

function renderBirthdays(now = new Date()) {
  const container = document.getElementById("birthdayResults");
  const fromValue = document.getElementById("birthdayDateFrom").value;
  const toValue = document.getElementById("birthdayDateTo").value;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = getBirthdayWeekStart(today);
  const parseDateInput = (value) => {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return parsed.getFullYear() === Number(match[1]) &&
      parsed.getMonth() === Number(match[2]) - 1 &&
      parsed.getDate() === Number(match[3])
      ? parsed
      : null;
  };
  const start = fromValue ? parseDateInput(fromValue) : weekStart;
  const end = toValue
    ? parseDateInput(toValue)
    : new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);
  if (!start || !end) return;
  const upcoming = [];
  birthdayPeople.forEach((person) => {
    const match = String(person.birthdate || "").match(/^(\d{2})-(\d{2})$/);
    if (!match) return;
    const month = Number(match[1]) - 1;
    const day = Number(match[2]);
    for (let year = start.getFullYear(); year <= end.getFullYear(); year++) {
      const occurrence = new Date(year, month, day);
      if (
        occurrence.getMonth() !== month ||
        occurrence.getDate() !== day ||
        occurrence < start ||
        occurrence > end
      ) continue;
      upcoming.push({
        ...person,
        occurrence,
        daysUntil: birthdayDayNumber(occurrence) - birthdayDayNumber(today),
      });
    }
  });
  upcoming.sort(
    (left, right) =>
      left.occurrence - right.occurrence ||
      left.name.localeCompare(right.name),
  );
  if (!upcoming.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = birthdayPeople.length
      ? translations[currentLang].noBirthdaysInRange
      : translations[currentLang].noBirthdays;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel birthdays-list";
  upcoming.forEach((person) => {
    const row = document.createElement("article");
    row.className = "birthday-person-row";
    const name = document.createElement("strong");
    name.textContent = person.name;
    const date = document.createElement("span");
    date.textContent = person.occurrence.toLocaleDateString(
      currentLang === "ar" ? "ar" : "en",
      { year: "numeric", month: "long", day: "numeric" },
    );
    const timing = document.createElement("small");
    if (!fromValue && !toValue) {
      timing.textContent = person.daysUntil === 0
        ? translations[currentLang].birthdayToday
        : birthdayTimingLabel(person.daysUntil);
      row.append(name, date, timing);
    } else {
      row.append(name, date);
    }
    panel.appendChild(row);
  });
  container.replaceChildren(panel);
}

function birthdayTimingLabel(daysUntil) {
  const key = daysUntil < 0 ? "birthdayDaysAgo" : "birthdayInDays";
  const template = translations[currentLang]?.[key] || translations.ar[key];
  return template.replace("{days}", String(Math.abs(daysUntil)));
}

function applyBirthdayDateFilter() {
  const fromValue = document.getElementById("birthdayDateFrom").value;
  const toValue = document.getElementById("birthdayDateTo").value;
  if (!fromValue || !toValue || fromValue > toValue) {
    showToast(translations[currentLang].birthdayRangeInvalid, "error");
    return;
  }
  renderBirthdays();
}

function resetBirthdayDateFilter() {
  document.getElementById("birthdayDateFrom").value = "";
  document.getElementById("birthdayDateTo").value = "";
  renderBirthdays();
}

async function deactivateRosterPerson(person) {
  const confirmation = translations[
    currentLang
  ].confirmDeleteRosterPerson.replace("{name}", person.name);
  if (!window.confirm(confirmation)) return;
  showLoader(translations[currentLang].loadingAction);
  try {
    const result = await apiCall("update_roster_person", {
      id: person.id,
      name: person.name,
      active: false,
    });
    if (!result || !result.success) {
      throw new Error(
        result && result.message
          ? result.message
          : translations[currentLang].offlineSyncFailed,
      );
    }
    rosterManagementPeople = rosterManagementPeople.filter(
      (entry) => String(entry.id) !== String(person.id),
    );
    renderRosterManagement();
    if (currentActiveViewId === "attendeeProfileView")
      showView("rosterView");
    showToast(translations[currentLang].rosterPersonDeleted, "success");
    await refreshRosterCache();
  } catch (error) {
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    hideLoader();
  }
}

async function openCurrentAttendeesView() {
  if (currentAttendeesOpenRequestInFlight || !navigator.onLine) return;
  const sourceViewId = currentActiveViewId;
  const tile = document.getElementById("currentAttendeesTile");
  currentAttendeesOpenRequestInFlight = true;
  if (tile) {
    tile.disabled = true;
    tile.setAttribute("aria-busy", "true");
  }
  try {
    let revalidatedWindowResult = null;
    const result = await apiCall("get_attendance_window", {}, (freshResult) => {
      if (
        !freshResult ||
        !freshResult.success ||
        typeof freshResult.windowOpen !== "boolean"
      )
        return;
      revalidatedWindowResult = freshResult;
      updateAttendanceWindowState(freshResult.windowOpen);
      currentAttendeesWindowCloseReason = freshResult.closeReason || "";
      updateCurrentAttendeesTileState();
      if (freshResult.windowOpen && currentActiveViewId === sourceViewId) {
        showView("currentAttendeesView");
      } else if (
        !freshResult.windowOpen &&
        currentActiveViewId === "currentAttendeesView"
      ) {
        showView(sourceViewId);
        showToast(
          translations[currentLang].currentAttendeesCannotOpen.replace(
            "{reason}",
            attendanceWindowCloseMessage(freshResult.closeReason),
          ),
          "info",
        );
      }
    });
    const effectiveResult = revalidatedWindowResult || result;
    if (currentActiveViewId !== sourceViewId) return;
    if (
      !effectiveResult ||
      !effectiveResult.success ||
      typeof effectiveResult.windowOpen !== "boolean"
    ) {
      throw new Error(
        effectiveResult && effectiveResult.message
          ? effectiveResult.message
          : translations[currentLang].attendanceWindowCheckFailed,
      );
    }
    updateAttendanceWindowState(effectiveResult.windowOpen);
    currentAttendeesWindowCloseReason = effectiveResult.closeReason || "";
    updateCurrentAttendeesTileState();
    if (!effectiveResult.windowOpen) {
      showToast(
        translations[currentLang].currentAttendeesCannotOpen.replace(
          "{reason}",
          attendanceWindowCloseMessage(effectiveResult.closeReason),
        ),
        "info",
      );
      return;
    }
    const alreadyOpen = currentActiveViewId === "currentAttendeesView";
    showView("currentAttendeesView");
    if (alreadyOpen) loadCurrentAttendees();
  } catch (error) {
    if (currentActiveViewId === sourceViewId) {
      showToast(
        error.message || translations[currentLang].attendanceWindowCheckFailed,
        "error",
      );
    }
  } finally {
    currentAttendeesOpenRequestInFlight = false;
    if (tile) {
      tile.disabled = !navigator.onLine;
      tile.removeAttribute("aria-busy");
    }
  }
}

function showCurrentAttendeesSkeleton() {
  const container = document.getElementById("currentAttendeesResults");
  if (!container) return;
  const skeleton = document.createElement("div");
  skeleton.className = "report-loading current-attendees-loading";
  skeleton.setAttribute("role", "status");
  skeleton.setAttribute("aria-label", translations[currentLang].loadingReport);
  for (let index = 0; index < 3; index++) {
    const row = document.createElement("div");
    row.className = "report-skeleton-row";
    row.innerHTML = "<span></span><span></span><span></span>";
    skeleton.appendChild(row);
  }
  container.replaceChildren(skeleton);
}

function updateCurrentAttendees() {
  return loadCurrentAttendees(
    true,
    translations[currentLang].updatingAttendance,
  );
}

async function refreshCurrentAttendeesWindow() {
  if (currentAttendeesWindowTimer) {
    window.clearTimeout(currentAttendeesWindowTimer);
    currentAttendeesWindowTimer = 0;
  }
  if (
    typeof isFirstRunTutorialActive === "function" &&
    isFirstRunTutorialActive()
  )
    return;
  const requestId = ++currentAttendeesWindowRequestId;
  const requestStartedAt = Date.now();
  let nextWindowCheckMs = 30000;
  const tile = document.getElementById("currentAttendeesTile");
  if (!tile) return;
  tile.disabled = true;
  tile.setAttribute("aria-busy", "true");
  if (
    !currentUser ||
    !navigator.onLine ||
    currentActiveViewId !== "dashboardView"
  ) {
    tile.removeAttribute("aria-busy");
    return;
  }
  try {
    const result = await apiCall("get_attendance_window", {}, (freshResult) => {
      if (requestId !== currentAttendeesWindowRequestId) return;
      if (
        !freshResult ||
        !freshResult.success ||
        typeof freshResult.windowOpen !== "boolean"
      )
        return;
      updateAttendanceWindowState(freshResult.windowOpen);
      currentAttendeesWindowCloseReason = freshResult.closeReason || "";
      if (Number.isFinite(Number(freshResult.nextCheckMs))) {
        nextWindowCheckMs = Number(freshResult.nextCheckMs);
      }
      updateCurrentAttendeesTileState();
    });
    if (requestId !== currentAttendeesWindowRequestId) return;
    if (!result || !result.success || typeof result.windowOpen !== "boolean") {
      throw new Error(
        result && result.message
          ? result.message
          : "Invalid attendance window response",
      );
    }
    updateAttendanceWindowState(result.windowOpen);
    currentAttendeesWindowCloseReason = result.closeReason || "";
    if (Number.isFinite(Number(result?.nextCheckMs))) {
      nextWindowCheckMs = Number(result.nextCheckMs);
    }
  } catch (error) {
    console.error("Could not check the current-attendance window.", error);
    nextWindowCheckMs = 10000;
  } finally {
    if (requestId === currentAttendeesWindowRequestId) {
      tile.disabled = !navigator.onLine;
      updateCurrentAttendeesTileState();
      tile.removeAttribute("aria-busy");
      if (
        navigator.onLine &&
        currentUser &&
        currentActiveViewId === "dashboardView" &&
        (typeof isFirstRunTutorialActive !== "function" ||
          !isFirstRunTutorialActive())
      ) {
        const delay = Math.max(
          1000,
          nextWindowCheckMs - (Date.now() - requestStartedAt),
        );
        currentAttendeesWindowTimer = window.setTimeout(
          refreshCurrentAttendeesWindow,
          Math.min(delay, 2147483647),
        );
      }
    }
  }
}

function updateCurrentAttendeesTileState() {
  const tile = document.getElementById("currentAttendeesTile");
  if (!tile) return;
  const isClosed = !currentAttendeesWindowOpen;
  tile.classList.toggle("is-window-closed", isClosed);
  tile.setAttribute("aria-disabled", String(!navigator.onLine));
  const badge = document.getElementById("currentAttendeesClosedBadge");
  if (badge) badge.hidden = !isClosed;
}

async function loadCurrentAttendees(
  showLoading = true,
  loaderText = "Loading current attendance...",
) {
  const availability = document.getElementById("currentAttendeesAvailability");
  const container = document.getElementById("currentAttendeesResults");
  if (currentActiveViewId !== "currentAttendeesView") return;
  if (
    !showLoading &&
    (document.hidden || document.getElementById("emergencyCheckoutDialog").open)
  )
    return;
  if (currentAttendeesRequestInFlight) {
    currentAttendeesRefreshPending = true;
    return;
  }
  currentAttendeesRequestInFlight = true;
  const requestId = ++currentAttendeesRequestId;
  const mainContainer = document.getElementById("mainContainer");
  const scrollPosition = mainContainer.scrollTop;
  if (showLoading) showLoader(loaderText);
  try {
    const applyResult = (result) => {
      if (
        requestId !== currentAttendeesRequestId ||
        currentActiveViewId !== "currentAttendeesView"
      )
        return;
      if (!result || !result.success || !Array.isArray(result.attendees)) {
        throw new Error(
          result && result.message
            ? result.message
            : translations[currentLang].offlineSyncFailed,
        );
      }
      const snapshot = JSON.stringify(result);
      availability.textContent = result.windowOpen
        ? translations[currentLang].attendanceWindowOpen
        : attendanceWindowCloseMessage(result.closeReason);
      availability.classList.toggle("is-open", result.windowOpen);
      availability.classList.toggle("is-closed", !result.windowOpen);
      const refreshButton = document.getElementById(
        "refreshCurrentAttendeesButton",
      );
      if (refreshButton)
        refreshButton.disabled = !navigator.onLine || !result.windowOpen;
      if (!result.windowOpen) {
        currentAttendeesWindowOpen = false;
        currentAttendeesWindowCloseReason = result.closeReason || "";
        currentAttendeesCheckoutOpen = false;
        currentAttendeesData = [];
        const closed = document.createElement("p");
        closed.className = "report-note";
        closed.textContent = attendanceWindowCloseMessage(result.closeReason);
        container.replaceChildren(closed);
        currentAttendeesSnapshot = snapshot;
        return;
      }
      if (!showLoading && snapshot === currentAttendeesSnapshot) return;
      currentAttendeesSnapshot = snapshot;
      currentAttendeesData = result.attendees;
      currentAttendeesCheckoutOpen = result.checkoutOpen;
      renderCurrentAttendees(result.checkoutOpen);
      mainContainer.scrollTop = scrollPosition;
    };
    const result = await apiCall("get_current_attendees", {}, applyResult);
    applyResult(result);
  } catch (error) {
    if (requestId !== currentAttendeesRequestId) return;
    availability.textContent =
      error.message || translations[currentLang].offlineSyncFailed;
    availability.classList.add("is-closed");
    if (showLoading)
      showToast(
        error.message || translations[currentLang].offlineSyncFailed,
        "error",
      );
  } finally {
    currentAttendeesRequestInFlight = false;
    if (currentAttendeesRefreshPending) {
      currentAttendeesRefreshPending = false;
      if (currentActiveViewId === "currentAttendeesView") {
        window.setTimeout(() => loadCurrentAttendees(false), 0);
      }
    }
    if (showLoading) hideLoader();
  }
}

function attendanceWindowCloseMessage(reason) {
  const messageKey = {
    before_meeting: "attendanceWindowBeforeMeeting",
    after_meeting: "attendanceWindowAfterMeeting",
    no_meeting_today: "attendanceWindowNoMeetingToday",
  }[reason];
  return (
    translations[currentLang][messageKey] ||
    translations[currentLang].attendanceWindowClosed
  );
}

function renderCurrentAttendees(checkoutOpen) {
  const container = document.getElementById("currentAttendeesResults");
  const query = document
    .getElementById("currentAttendeesSearch")
    .value.trim()
    .toLocaleLowerCase();
  const attendees = currentAttendeesData.filter((person) =>
    `${person.name || ""} ${person.checkedInBy || ""}`
      .toLocaleLowerCase()
      .includes(query),
  );
  if (!attendees.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = currentAttendeesData.length
      ? translations[currentLang].currentAttendeesNoMatches
      : translations[currentLang].noCurrentAttendees;
    container.replaceChildren(empty);
    return;
  }
  const panel = document.createElement("section");
  panel.className = "report-panel";
  const heading = document.createElement("div");
  heading.className = "report-panel-heading";
  const title = document.createElement("strong");
  title.textContent = `${translations[currentLang].currentAttendeesTitle} · ${attendees.length}`;
  heading.appendChild(title);
  panel.appendChild(heading);
  const table = document.createElement("div");
  table.className = "current-attendees-table";
  table.setAttribute("role", "table");
  const header = document.createElement("div");
  header.className = "current-attendees-row current-attendees-header";
  header.setAttribute("role", "row");
  [
    translations[currentLang].studentNameLabel,
    translations[currentLang].currentAttendeesAdminTime,
    translations[currentLang].currentAttendeesActions,
  ].forEach((label) => {
    const cell = document.createElement("strong");
    cell.setAttribute("role", "columnheader");
    cell.textContent = label;
    header.appendChild(cell);
  });
  table.appendChild(header);
  attendees.forEach((person) => {
    const row = document.createElement("div");
    row.className = "current-attendees-row";
    row.setAttribute("role", "row");
    const nameCell = document.createElement("strong");
    nameCell.setAttribute("role", "cell");
    nameCell.dataset.label = translations[currentLang].studentNameLabel;
    nameCell.textContent = person.name;
    const metaCell = document.createElement("div");
    metaCell.className = "current-attendees-meta";
    metaCell.setAttribute("role", "cell");
    metaCell.dataset.label = translations[currentLang].currentAttendeesAdminTime;
    const admin = document.createElement("span");
    admin.textContent = person.checkedInBy || "—";
    const time = document.createElement("time");
    time.dateTime = person.checkinTime
      ? new Date(person.checkinTime).toISOString()
      : "";
    time.textContent = person.checkinTime
      ? new Date(person.checkinTime).toLocaleTimeString(
          currentLang === "ar" ? "ar" : "en",
          { hour: "2-digit", minute: "2-digit" },
        )
      : "";
    metaCell.append(admin, time);
    const actions = document.createElement("div");
    actions.className = "current-attendees-actions";
    actions.setAttribute("role", "cell");
    actions.dataset.label = translations[currentLang].currentAttendeesActions;
    const actionMenu = document.createElement("details");
    actionMenu.className = "row-action-menu";
    const actionTrigger = document.createElement("summary");
    actionTrigger.title = translations[currentLang].moreActions;
    actionTrigger.setAttribute("aria-label", translations[currentLang].moreActions);
    actionTrigger.innerHTML = '<i class="fa-solid fa-ellipsis" aria-hidden="true"></i>';
    const actionItems = document.createElement("div");
    actionItems.className = "row-action-menu-items";
    actionMenu.append(actionTrigger, actionItems);
    actions.appendChild(actionMenu);
    const addActionButton = (className, iconName, label, onClick) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `btn secondary ${className}`;
      button.dataset.onlineOnly = "";
      button.setAttribute("aria-label", label);
      button.title = label;
      const icon = document.createElement("i");
      icon.className = `fa-solid ${iconName}`;
      icon.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "current-attendees-action-label";
      text.textContent = label;
      button.append(icon, text);
      button.addEventListener("click", () => {
        actionMenu.open = false;
        runButtonAction(button, onClick);
      });
      actionItems.appendChild(button);
    };
    addActionButton(
      checkoutOpen ? "current-attendees-checkout" : "emergency-checkout-button",
      checkoutOpen ? "fa-right-from-bracket" : "fa-triangle-exclamation",
      checkoutOpen
        ? translations[currentLang].attendanceCheckout
        : translations[currentLang].emergencyCheckout,
      checkoutOpen
        ? () => checkoutAttendance(person.id)
        : () => showEmergencyCheckoutDialog(person),
    );
    addActionButton(
      "attendance-cancel-button",
      "fa-xmark",
      translations[currentLang].attendanceCancelCheckin,
      () => cancelAttendanceCheckin(person.id),
    );
    row.append(nameCell, metaCell, actions);
    table.appendChild(row);
  });
  panel.appendChild(table);
  container.replaceChildren(panel);
  updateOnlineOnlyControls();
}

function filterCurrentAttendees() {
  renderCurrentAttendees(currentAttendeesCheckoutOpen);
}

function showEmergencyCheckoutDialog(person) {
  currentEmergencyCheckoutId = person.id;
  document.getElementById("emergencyCheckoutAttendee").textContent =
    person.name;
  const reason = document.getElementById("emergencyCheckoutReason");
  reason.value = "";
  const dialog = document.getElementById("emergencyCheckoutDialog");
  if (!dialog.open) dialog.showModal();
  window.setTimeout(() => reason.focus(), 0);
}

function closeEmergencyCheckoutDialog() {
  const dialog = document.getElementById("emergencyCheckoutDialog");
  if (dialog.open) dialog.close();
  currentEmergencyCheckoutId = "";
}

async function submitEmergencyCheckout(event) {
  event.preventDefault();
  const id = currentEmergencyCheckoutId;
  const actionKey = `emergency:${id}`;
  if (!id || currentAttendeeActionsInFlight.has(actionKey)) return;
  const reasonInput = document.getElementById("emergencyCheckoutReason");
  const cleanReason = reasonInput.value.replace(/\s+/g, " ").trim();
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    reasonInput.setCustomValidity(
      translations[currentLang].emergencyCheckoutReason,
    );
    reasonInput.reportValidity();
    return;
  }
  reasonInput.setCustomValidity("");
  currentAttendeeActionsInFlight.add(actionKey);
  const submit = document.getElementById("emergencyCheckoutSubmit");
  submit.disabled = true;
  submit.setAttribute("aria-busy", "true");
  const submitLabel = submit.textContent;
  submit.textContent = translations[currentLang].loadingAction;
  try {
    const result = await apiCall("emergency_checkout_attendance", {
      id: id,
      reason: cleanReason,
    });
    if (!result || result.kind !== "out") {
      throw new Error(
        result && result.message
          ? result.message
          : translations[currentLang].offlineSyncFailed,
      );
    }
    if (typeof refreshAttendanceContext === "function")
      refreshAttendanceContext();
    closeEmergencyCheckoutDialog();
    showToast(translations[currentLang].emergencyCheckoutCompleted, "success");
    await loadCurrentAttendees();
  } catch (error) {
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    currentAttendeeActionsInFlight.delete(actionKey);
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    submit.textContent = submitLabel;
  }
}

function selectAttendanceReportTab(tab, forceReload = false) {
  attendanceReportTab = tab === "trends" ? "trends" : "attendance";
  const attendancePanel = document.getElementById("attendanceTabPanel");
  const trendsPanel = document.getElementById("trendsTabPanel");
  const attendanceButton = document.getElementById("attendanceTabButton");
  const trendsButton = document.getElementById("trendsTabButton");
  const tabs = document.querySelector(".report-tabs");
  const isTrends = attendanceReportTab === "trends";
  tabs.dataset.activeTab = attendanceReportTab;
  attendancePanel.hidden = isTrends;
  trendsPanel.hidden = !isTrends;
  const activePanel = isTrends ? trendsPanel : attendancePanel;
  activePanel.classList.remove("report-panel-enter");
  window.requestAnimationFrame(() =>
    activePanel.classList.add("report-panel-enter"),
  );
  attendanceButton.classList.toggle("is-active", !isTrends);
  trendsButton.classList.toggle("is-active", isTrends);
  attendanceButton.setAttribute("aria-selected", String(!isTrends));
  trendsButton.setAttribute("aria-selected", String(isTrends));
  if (
    typeof isFirstRunTutorialActive === "function" &&
    isFirstRunTutorialActive()
  ) {
    const result = document.getElementById(
      isTrends ? "attendanceTrendsResults" : "attendanceReportResults",
    );
    if (result) {
      const preview = document.createElement("p");
      preview.className = "tutorial-preview report-note";
      preview.textContent = translations[currentLang].tutorialPreview;
      result.replaceChildren(preview);
    }
    return;
  }
  if (isTrends) loadAttendanceTrends();
  else if (
    forceReload ||
    document.getElementById("attendanceReportDate").options.length <= 1
  ) {
    loadAttendanceReportDates();
  }
}

async function loadAttendanceReportDates() {
  const requestId = ++attendanceReportRequestId;
  const select = document.getElementById("attendanceReportDate");
  if (!select) return;
  select.disabled = true;
  select.dataset.busy = "true";
  const loadingOption = document.createElement("option");
  loadingOption.value = "";
  loadingOption.textContent = translations[currentLang].attendanceDatesLoading;
  select.replaceChildren(loadingOption);
  document.getElementById("attendanceReportResults").hidden = false;
  document.getElementById("attendanceSearchResult").hidden = true;
  document.getElementById("attendanceSearchAgainButton").hidden = true;
  showReportSkeleton(document.getElementById("attendanceReportResults"));
  document.getElementById("attendanceSearchResult").replaceChildren();
  try {
    const applyResult = async (result) => {
      if (
        requestId !== attendanceReportRequestId ||
        currentActiveViewId !== "attendanceReportView" ||
        attendanceReportTab !== "attendance"
      )
        return;
      if (!result || !result.success || !Array.isArray(result.dates)) {
        throw new Error(
          result && result.message
            ? result.message
            : translations[currentLang].attendanceDatesFailed,
        );
      }
      select.replaceChildren();
      const today = localDateInputValue(new Date());
      const dates = getPastAttendanceDates(result.dates, today);
      if (!dates.length) {
        const emptyOption = document.createElement("option");
        emptyOption.value = "";
        emptyOption.textContent =
          translations[currentLang].attendanceDatesEmpty;
        select.appendChild(emptyOption);
        document.getElementById("attendanceReportResults").replaceChildren();
        return;
      }
      dates.forEach((date) => {
        const option = document.createElement("option");
        option.value = date;
        option.textContent = formatAttendanceDateOption(date, today);
        select.appendChild(option);
      });
      select.value = dates[dates.length - 1];
      delete select.dataset.busy;
      select.disabled = false;
      await loadAttendanceReport();
    };
    const result = await apiCall("get_attendance_dates", {}, applyResult);
    await applyResult(result);
  } catch (error) {
    if (requestId !== attendanceReportRequestId) return;
    select.replaceChildren();
    const errorOption = document.createElement("option");
    errorOption.value = "";
    errorOption.textContent = translations[currentLang].attendanceDatesFailed;
    select.appendChild(errorOption);
    showToast(
      error.message || translations[currentLang].attendanceDatesFailed,
      "error",
    );
  } finally {
    if (requestId === attendanceReportRequestId) {
      delete select.dataset.busy;
      select.disabled = !navigator.onLine;
    }
  }
}

async function loadFollowups() {
  const requestId = ++attendanceReportRequestId;
  const container = document.getElementById("followupResults");
  showReportSkeleton(container);
  try {
    const applyResult = (result) => {
      if (
        requestId !== attendanceReportRequestId ||
        currentActiveViewId !== "followupView"
      )
        return;
      if (!result || !result.success) throw new Error(result && result.message);
      followupReportPeople = Array.isArray(result.followups)
        ? result.followups.slice().sort((left, right) =>
            Number(right.missedMeetings) - Number(left.missedMeetings) ||
            String(left.lastAttended || "").localeCompare(
              String(right.lastAttended || ""),
            ),
          )
        : [];
      renderFollowupResults();
      updateOnlineOnlyControls();
    };
    const result = await apiCall("get_followups", {}, applyResult);
    applyResult(result);
  } catch (error) {
    if (requestId !== attendanceReportRequestId) return;
    container.replaceChildren();
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  }
}

function filterFollowups() {
  renderFollowupResults();
}

function renderFollowupResults() {
  const container = document.getElementById("followupResults");
  const query = document
    .getElementById("followupPersonQuery")
    .value.trim()
    .toLocaleLowerCase();
  const people = followupReportPeople.filter((person) =>
    String(person.name || "")
      .toLocaleLowerCase()
      .includes(query),
  );
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    if (query && followupReportPeople.length) {
      empty.textContent = translations[currentLang].followupNoMatches;
    } else if (!query) {
      empty.textContent = translations[currentLang].noFollowups;
    } else {
      return;
    }
    container.replaceChildren(empty);
    return;
  }
  container.replaceChildren();
  const panel = document.createElement("section");
  panel.className = "report-panel";
  const heading = document.createElement("div");
  heading.className = "report-panel-heading";
  heading.textContent = translations[currentLang].followupsTitle;
  panel.appendChild(heading);
  people.forEach((person) => {
    const item = document.createElement("article");
    item.className = "attendance-person-card followup-person-card";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = person.name;
    const note = document.createElement("small");
    note.style.cssText = "display:block;color:var(--text-sub);margin-top:4px;";
    note.textContent = [
      translations[currentLang].followupMissedMeetings.replace(
        "{count}",
        String(person.missedMeetings),
      ),
      `${translations[currentLang].followupLastAttended}: ${formatAttendanceDateOption(
        person.lastAttended,
        localDateInputValue(new Date()),
      )}`,
    ].join(" · ");
    details.append(name, note);
    const completeButton = document.createElement("button");
    completeButton.type = "button";
    completeButton.className = "btn secondary";
    completeButton.dataset.onlineOnly = "";
    completeButton.style.cssText = "width:auto;margin:0;padding:8px 10px;";
    completeButton.textContent = translations[currentLang].markFollowupComplete;
    completeButton.addEventListener("click", () =>
      completeAttendanceFollowup(person.id),
    );
    item.append(details, completeButton);
    panel.appendChild(item);
  });
  container.appendChild(panel);
  updateOnlineOnlyControls();
}

async function completeAttendanceFollowup(id) {
  try {
    const result = await apiCall("complete_followup", { id: id });
    if (!result || !result.success) throw new Error(result && result.message);
    showToast(translations[currentLang].followupCompleted, "success");
    await loadFollowups();
  } catch (error) {
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  }
}

function renderAttendanceReport(report, query, created) {
  const list = document.getElementById("attendanceReportResults");
  const searchResult = document.getElementById("attendanceSearchResult");
  const searchAgainButton = document.getElementById(
    "attendanceSearchAgainButton",
  );
  attendanceReportData = report;
  list.replaceChildren();
  searchResult.replaceChildren();
  list.hidden = Boolean(query);
  searchResult.hidden = !query;
  searchAgainButton.hidden = !query;
  const attendanceFilter = document.getElementById(
    "attendanceStatusFilter",
  ).value;
  const visiblePeople = report.people.filter(
    (person) =>
      attendanceFilter === "all" ||
      (attendanceFilter === "attended" && person.attended) ||
      (attendanceFilter === "absent" && !person.attended),
  );
  const resultPanel = query ? document.createElement("section") : null;
  if (resultPanel) {
    resultPanel.className = "report-panel";
    const heading = document.createElement("div");
    heading.className = "report-panel-heading";
    heading.textContent = translations[currentLang].attendanceSearchResults;
    resultPanel.appendChild(heading);
  }

  if (!query) {
    const summary = document.createElement("p");
    summary.className = "report-panel-heading";
    const absentCount = report.people.length - report.count;
    const attendanceSummary =
      attendanceFilter === "attended"
        ? translations[currentLang].attendanceSummaryAttended.replace(
            "{count}",
            report.count,
          )
        : attendanceFilter === "absent"
          ? translations[currentLang].attendanceSummaryAbsent.replace(
              "{count}",
              absentCount,
            )
          : translations[currentLang].attendanceSummaryAll
              .replace("{attended}", report.count)
              .replace("{absent}", absentCount);
    summary.textContent = `${report.date} · ${attendanceSummary}`;
    const panel = document.createElement("section");
    panel.className = "report-panel";
    panel.appendChild(summary);
    const table = document.createElement("div");
    table.className = "attendance-report-table";
    table.setAttribute("role", "table");
    const header = document.createElement("div");
    header.className = "attendance-report-row attendance-report-header";
    header.setAttribute("role", "row");
    const nameHeader = document.createElement("strong");
    nameHeader.setAttribute("role", "columnheader");
    nameHeader.textContent = translations[currentLang].studentNameLabel;
    const stateHeader = document.createElement("strong");
    stateHeader.setAttribute("role", "columnheader");
    stateHeader.textContent = translations[currentLang].attendanceStateLabel;
    header.append(nameHeader, stateHeader);
    table.appendChild(header);
    if (!visiblePeople.length) {
      const empty = document.createElement("p");
      empty.className = "search-empty";
      empty.textContent = translations[currentLang].attendanceFilterNoResults;
      table.appendChild(empty);
    }
    visiblePeople.forEach((person) => {
      const item = document.createElement("div");
      item.className = "attendance-report-row";
      item.setAttribute("role", "row");
      const name = document.createElement("strong");
      name.setAttribute("role", "cell");
      name.textContent = person.name;
      const state = document.createElement("span");
      state.setAttribute("role", "cell");
      state.className = `attendance-state attendance-state-${person.state || (person.attended ? "on_time" : "absent")}`;
      state.textContent =
        person.state === "delayed"
          ? person.delay
            ? translations[currentLang].attendanceWithDelay.replace(
                "{delay}",
                person.delay,
              )
            : translations[currentLang].attendanceDelayed
          : person.attended
            ? translations[currentLang].attendanceOnTime
            : translations[currentLang].absent;
      item.append(name, state);
      table.appendChild(item);
    });
    panel.appendChild(table);
    list.appendChild(panel);
  }

  if (query) {
    if (!report.matches.length) {
      const empty = document.createElement("p");
      empty.className = "search-empty";
      empty.textContent = translations[currentLang].attendanceNoMatches;
      resultPanel.appendChild(empty);
    }
    report.matches.forEach((person) => {
      const item = document.createElement("div");
      item.className = "attendance-report-match";
      const name = document.createElement("strong");
      name.textContent = person.name;
      const state = document.createElement("span");
      state.className = `attendance-state attendance-state-${person.state || (person.attended ? "on_time" : "absent")}`;
      state.textContent =
        person.state === "delayed"
          ? person.delay
            ? translations[currentLang].attendanceWithDelay.replace(
                "{delay}",
                person.delay,
              )
            : translations[currentLang].attendanceDelayed
          : person.attended
            ? translations[currentLang].attendanceOnTime
            : translations[currentLang].absent;
      item.append(name, state);
      resultPanel.appendChild(item);
    });
  }
  if (resultPanel) searchResult.appendChild(resultPanel);
  if (created && report.report) showAttendanceSheetResult(report);
}

async function loadAttendanceTrends() {
  const container = document.getElementById("attendanceTrendsResults");
  const requestId = ++attendanceTrendsRequestId;
  showReportSkeleton(container, 3);
  try {
    const payload = {
      meetings: Number(
        document.getElementById("attendanceTrendMeetings").value,
      ),
    };
    const applyResult = (result) => {
      if (
        requestId !== attendanceTrendsRequestId ||
        currentActiveViewId !== "attendanceReportView" ||
        attendanceReportTab !== "trends"
      )
        return;
      if (!result || !result.success || !Array.isArray(result.trends)) {
        throw new Error(
          result && result.message
            ? result.message
            : translations[currentLang].attendanceTrendNoData,
        );
      }
      renderAttendanceTrends(result.trends);
    };
    const result = await apiCall("get_attendance_trends", payload, applyResult);
    applyResult(result);
  } catch (error) {
    if (requestId !== attendanceTrendsRequestId) return;
    container.replaceChildren();
    showToast(
      error.message || translations[currentLang].attendanceTrendNoData,
      "error",
    );
  }
}

function renderAttendanceTrends(trends) {
  const container = document.getElementById("attendanceTrendsResults");
  const summaryContainer = document.getElementById("attendanceTrendSummary");
  if (!trends.length) {
    const empty = document.createElement("p");
    empty.className = "report-note";
    empty.textContent = translations[currentLang].attendanceTrendNoData;
    container.replaceChildren(empty);
    summaryContainer.replaceChildren();
    return;
  }
  const summary = getAttendanceTrendSummary(trends);
  const summaryGrid = document.createElement("dl");
  summaryGrid.className = "attendance-trend-summary-grid";
  const latestDate = formatAttendanceDateOption(
    summary.latest.date,
    localDateInputValue(new Date()),
  );
  const changeText =
    summary.changePoints === null
      ? translations[currentLang].attendanceTrendNoComparison
      : translations[currentLang].attendanceTrendChangeValue.replace(
          "{change}",
          `${summary.changePoints > 0 ? "+" : ""}${summary.changePoints}`,
        );
  [
    {
      label: translations[currentLang].attendanceTrendSummaryOverall,
      value: `${summary.overallRate}%`,
      note: "",
    },
    {
      label: translations[currentLang].attendanceTrendSummaryLatest,
      value: `${summary.latest.attendanceRate}%`,
      note: latestDate,
    },
    {
      label: translations[currentLang].attendanceTrendSummaryChange,
      value: changeText,
      note: "",
      isTextValue: summary.changePoints === null,
    },
    {
      label: translations[currentLang].attendanceTrendSummaryLate,
      value: new Intl.NumberFormat(currentLang).format(summary.lateTotal),
      note: "",
    },
  ].forEach((metric) => {
    const item = document.createElement("div");
    item.className = "attendance-trend-metric";
    const label = document.createElement("dt");
    label.textContent = metric.label;
    const value = document.createElement("dd");
    value.textContent = metric.value;
    if (metric.isTextValue) value.classList.add("is-text-value");
    item.append(label, value);
    if (metric.note) {
      const note = document.createElement("span");
      note.className = "attendance-trend-metric-note";
      note.textContent = metric.note;
      item.appendChild(note);
    }
    summaryGrid.appendChild(item);
  });
  summaryContainer.replaceChildren(summaryGrid);

  const list = document.createElement("div");
  list.className = "attendance-trend-list";
  summary.ordered.forEach((trend) => {
    const item = document.createElement("article");
    item.className = "attendance-trend-item";
    const date = document.createElement("strong");
    date.textContent = formatAttendanceDateOption(
      trend.date,
      localDateInputValue(new Date()),
    );
    const stats = document.createElement("span");
    stats.textContent = [
      `${translations[currentLang].attendanceTrendAttendedLabel}: ${trend.attended}/${trend.total}`,
      `${translations[currentLang].attendanceTrendAbsentLabel}: ${trend.absent}`,
      `${translations[currentLang].attendanceTrendDelayedLabel}: ${trend.delayed}`,
    ].join(" · ");
    const rate = document.createElement("strong");
    rate.className = "attendance-trend-rate";
    rate.textContent = `${trend.attendanceRate}%`;
    const meter = document.createElement("div");
    meter.className = "attendance-trend-meter";
    meter.setAttribute("role", "meter");
    meter.setAttribute("aria-valuemin", "0");
    meter.setAttribute("aria-valuemax", "100");
    meter.setAttribute("aria-valuenow", String(trend.attendanceRate));
    meter.setAttribute(
      "aria-label",
      translations[currentLang].attendanceTrendRateMeterLabel
        .replace("{date}", date.textContent)
        .replace("{rate}", String(trend.attendanceRate)),
    );
    const meterFill = document.createElement("span");
    meterFill.className = "attendance-trend-meter-fill";
    meterFill.style.width = `${trend.attendanceRate}%`;
    meter.appendChild(meterFill);
    item.append(date, stats, meter, rate);
    list.appendChild(item);
  });
  container.replaceChildren(list);
}

function getAttendanceTrendSummary(trends) {
  const ordered = trends.slice().sort((left, right) =>
    String(left.date).localeCompare(String(right.date)),
  );
  const valid = ordered.every((trend) => {
    const counts = [trend.attended, trend.absent, trend.delayed, trend.total];
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(String(trend.date)) &&
      counts.every((count) => Number.isInteger(count) && count >= 0) &&
      trend.attended + trend.absent === trend.total &&
      trend.delayed <= trend.attended &&
      Number.isInteger(trend.attendanceRate) &&
      trend.attendanceRate >= 0 &&
      trend.attendanceRate <= 100
    );
  });
  if (!valid) {
    throw new Error(translations[currentLang].attendanceTrendInvalidData);
  }
  const totalSlots = ordered.reduce((total, trend) => total + trend.total, 0);
  const totalAttended = ordered.reduce(
    (total, trend) => total + trend.attended,
    0,
  );
  return {
    ordered,
    latest: ordered[ordered.length - 1],
    overallRate: totalSlots
      ? Math.round((totalAttended * 100) / totalSlots)
      : 0,
    changePoints:
      ordered.length > 1
        ? ordered[ordered.length - 1].attendanceRate -
          ordered[0].attendanceRate
        : null,
    lateTotal: ordered.reduce((total, trend) => total + trend.delayed, 0),
  };
}

function startAttendanceSearchAgain() {
  const input = document.getElementById("attendancePersonQuery");
  input.value = "";
  if (attendanceReportData) {
    renderAttendanceReport(attendanceReportData, "", false);
  }
  input.focus();
}

function filterAttendanceReport() {
  if (attendanceReportData) {
    renderAttendanceReport(
      attendanceReportData,
      document.getElementById("attendancePersonQuery").value.trim(),
      false,
    );
  }
}

function showAttendanceSheetResult(report) {
  const dialog = document.getElementById("attendanceSheetResultDialog");
  const date = formatAttendanceDateOption(
    report.date,
    localDateInputValue(new Date()),
  );
  const selectedCount = Number(report.exportedCount) || 0;
  const sheetType = report.report.type || "both";
  const selectionLabel =
    translations[currentLang][
      sheetType === "attendees"
        ? "attendanceSheetAttendees"
        : sheetType === "absents"
          ? "attendanceSheetAbsents"
          : "attendanceSheetBoth"
    ];
  const sheetMessage = report.report.alreadyExists
    ? translations[currentLang].attendanceSheetAlreadyExistsMessage
    : translations[currentLang].attendanceSheetCreatedMessage
        .replace("{total}", String(selectedCount))
        .replace("{attended}", String(report.count));
  document.getElementById("attendanceSheetResultMessage").textContent =
    `${sheetMessage} · ${selectionLabel} · ${date}`;
  document.getElementById("attendanceSheetOpenLink").href =
    `${GOOGLE_SHEET_URL}#gid=${report.report.sheetId}`;
  currentAttendanceReportExport = {
    date: report.date,
    type: report.report.type || "both",
  };
  if (!dialog.open) dialog.showModal();
}

async function downloadAttendanceExport(format) {
  if (
    attendanceExportInFlight ||
    !currentAttendanceReportExport ||
    !["pdf", "xlsx"].includes(format)
  ) return;
  const resultDialog = document.getElementById("attendanceSheetResultDialog");
  const optionsDialog = document.getElementById("attendanceExportDialog");
  const button = optionsDialog.open
    ? document.getElementById("attendanceExportSubmit")
    : resultDialog.open
    ? document.getElementById(
        format === "pdf" ? "attendanceSheetPdfLink" : "attendanceSheetExcelLink",
      )
    : document.getElementById("attendanceExportButton");
  const label = button.querySelector("span") || button;
  const previousLabel = label.textContent;
  attendanceExportInFlight = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  label.textContent = translations[currentLang].downloadingAttendanceFile;
  try {
    const result = await apiCall("export_daily_attendance_report", {
      ...currentAttendanceReportExport,
      format,
    });
    if (!result || !result.success || !result.base64) {
      throw new Error(result?.message || translations[currentLang].attendanceExportFailed);
    }
    const bytes = Uint8Array.from(atob(result.base64), (character) =>
      character.charCodeAt(0),
    );
    const blob = new Blob([bytes], { type: result.contentType });
    const objectUrl = URL.createObjectURL(blob);
    const downloadLink = document.createElement("a");
    downloadLink.href = objectUrl;
    downloadLink.download = result.filename;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast(translations[currentLang].attendanceExportReady, "success");
    if (optionsDialog.open) optionsDialog.close();
  } catch (error) {
    showToast(error.message || translations[currentLang].attendanceExportFailed, "error");
  } finally {
    attendanceExportInFlight = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    label.textContent = previousLabel;
  }
}

function openAttendanceExportDialog() {
  const date = document.getElementById("attendanceReportDate").value;
  if (!date) {
    showToast(translations[currentLang].attendancePersonPlaceholder, "info");
    return;
  }
  document.getElementById("attendanceExportDialog").showModal();
}

var attendanceImagePartObjectUrls = [];

function wrapAttendanceImageText(context, value, maxWidth) {
  const words = String(value || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let line = "";
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate;
      return;
    }
    if (line) lines.push(line);
    if (context.measureText(word).width <= maxWidth) {
      line = word;
      return;
    }
    const characters = Array.from(word);
    line = "";
    characters.forEach((character) => {
      const next = line + character;
      if (line && context.measureText(next).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line = next;
      }
    });
  });
  if (line) lines.push(line);
  return lines;
}

function paginateAttendanceImageRows(rowHeights, maximumHeight, fixedHeight) {
  const rows = rowHeights.length ? rowHeights : [];
  const availableHeight = Math.max(1, maximumHeight - fixedHeight);
  const pages = [];
  let startIndex = 0;
  let pageHeight = 0;
  rows.forEach((rowHeight, index) => {
    const safeHeight = Math.max(1, Number(rowHeight) || 1);
    if (pageHeight && pageHeight + safeHeight > availableHeight) {
      pages.push({ startIndex, endIndex: index });
      startIndex = index;
      pageHeight = 0;
    }
    pageHeight += safeHeight;
  });
  if (rows.length) pages.push({ startIndex, endIndex: rows.length });
  else pages.push({ startIndex: 0, endIndex: 0 });
  return pages;
}

async function runAttendanceExport(event) {
  event.preventDefault();
  const date = document.getElementById("attendanceReportDate").value;
  if (!date) {
    showToast(translations[currentLang].attendancePersonPlaceholder, "info");
    return;
  }
  const type = document.getElementById("attendanceExportPeople").value;
  const format = document.getElementById("attendanceExportFormat").value;
  currentAttendanceReportExport = { date, type };
  if (format === "sheets") {
    document.getElementById("attendanceExportDialog").close();
    createAttendanceReportSheet(type);
    return;
  }
  if (format === "png") {
    await downloadAttendancePng(date, type);
    return;
  }
  await downloadAttendanceExport(format);
}

async function downloadAttendancePng(date, type) {
  if (attendanceExportInFlight) return;
  const button = document.getElementById("attendanceExportSubmit");
  const label = button.querySelector("span") || button;
  const previousLabel = label.textContent;
  attendanceExportInFlight = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  label.textContent = translations[currentLang].downloadingAttendanceFile;
  try {
    const result = await apiCall("get_attendance_day", { date });
    if (!result || !result.success || !Array.isArray(result.people))
      throw new Error(result?.message || translations[currentLang].attendanceExportFailed);
    const people = result.people.filter((person) =>
      type === "attendees"
        ? person.attended
        : type === "absents"
          ? !person.attended
          : true,
    );
    const namesOnly = type === "absents";
    const columns = namesOnly
      ? [translations[currentLang].studentNameLabel]
      : [
          translations[currentLang].studentNameLabel,
          translations[currentLang].attendanceStateLabel,
          translations[currentLang].delayLabel,
        ];
    const canvas = document.createElement("canvas");
    const width = 1400;
    const margin = 52;
    const titleHeight = 100;
    const headerHeight = 76;
    const footerHeight = 48;
    const maximumCanvasHeight = 14000;
    const fixedPageHeight = titleHeight + headerHeight + footerHeight + margin;
    canvas.width = width;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(translations[currentLang].attendanceExportFailed);
    context.direction = currentLang === "ar" ? "rtl" : "ltr";
    context.textAlign = "center";
    context.textBaseline = "middle";
    const widths = namesOnly
      ? [width - margin * 2]
      : [
          (width - margin * 2) * 0.54,
          (width - margin * 2) * 0.24,
          (width - margin * 2) * 0.22,
        ];
    const rows = [columns, ...people.map((person) =>
      namesOnly
        ? [person.name]
        : [
            person.name,
            person.state === "delayed"
              ? translations[currentLang].attendanceDelayed
              : person.attended
                ? translations[currentLang].attendanceOnTime
                : translations[currentLang].absent,
            person.delay || "",
          ],
    )];
    const bodyRows = rows.slice(1).map((row) => {
      context.font = "500 23px Arial, sans-serif";
      const wrapped = row.map((value, columnIndex) =>
          wrapAttendanceImageText(context, value, widths[columnIndex] - 28),
      );
      const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length));
      return {
          cells: wrapped,
          height: Math.max(66, lineCount * 30 + 24),
      };
    });
    const pages = paginateAttendanceImageRows(
      bodyRows.map((row) => row.height),
      maximumCanvasHeight,
      fixedPageHeight,
    );
    const imageParts = [];
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      const page = pages[pageIndex];
      const pageRows = bodyRows.slice(page.startIndex, page.endIndex);
      const pageHeight =
          fixedPageHeight +
          pageRows.reduce((total, row) => total + row.height, 0);
      canvas.height = pageHeight;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.direction = currentLang === "ar" ? "rtl" : "ltr";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = "#182333";
      context.font = "700 30px Arial, sans-serif";
      context.fillText(
          pageIndex === 0
            ? `${translations[currentLang].attendanceReports} · ${date}`
            : `${translations[currentLang].attendanceReportContinuation} · ${date}`,
          width / 2,
          titleHeight / 2,
      );
      let y = titleHeight;
      rows[0].forEach((value, columnIndex) => {
          const cellWidth = widths[columnIndex];
          context.fillStyle = "#f5bd55";
          context.fillRect(margin + widths.slice(0, columnIndex).reduce((sum, item) => sum + item, 0), y, cellWidth, headerHeight);
          context.strokeStyle = "#6b7280";
          context.lineWidth = 2;
          const x = margin + widths.slice(0, columnIndex).reduce((sum, item) => sum + item, 0);
          context.strokeRect(x, y, cellWidth, headerHeight);
          context.fillStyle = "#182333";
          context.font = "700 25px Arial, sans-serif";
          context.fillText(String(value || ""), x + cellWidth / 2, y + headerHeight / 2, cellWidth - 24);
      });
      y += headerHeight;
      pageRows.forEach((row, rowIndex) => {
          let x = margin;
          row.cells.forEach((lines, columnIndex) => {
            const cellWidth = widths[columnIndex];
            context.fillStyle = rowIndex % 2 === 0 ? "#ffffff" : "#f4f6f8";
            context.fillRect(x, y, cellWidth, row.height);
            context.strokeStyle = "#6b7280";
            context.lineWidth = 2;
            context.strokeRect(x, y, cellWidth, row.height);
            context.fillStyle = "#182333";
            context.font = "500 23px Arial, sans-serif";
            const lineHeight = 30;
            const startY =
              y + row.height / 2 - ((lines.length - 1) * lineHeight) / 2;
            lines.forEach((line, lineIndex) =>
              context.fillText(
                line,
                x + cellWidth / 2,
                startY + lineIndex * lineHeight,
                cellWidth - 28,
              ),
            );
            x += cellWidth;
          });
          y += row.height;
      });
      if (pageIndex === pages.length - 1) {
          context.fillStyle = "#596579";
          context.font = "500 18px Arial, sans-serif";
          context.fillText(
            translations[currentLang].attendanceReportEnd,
            width / 2,
            canvas.height - footerHeight / 2,
          );
      }
      const blob = await new Promise((resolve, reject) =>
          canvas.toBlob((image) =>
            image
              ? resolve(image)
              : reject(new Error(translations[currentLang].attendanceExportFailed)),
          "image/png"),
      );
      imageParts.push(blob);
    }
    if (imageParts.length === 1) {
      const objectUrl = URL.createObjectURL(imageParts[0]);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `attendance-${date}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } else {
      const dialog = document.getElementById("attendanceImagePartsDialog");
      const links = document.getElementById("attendanceImagePartsLinks");
      attendanceImagePartObjectUrls.forEach((objectUrl) =>
        URL.revokeObjectURL(objectUrl),
      );
      attendanceImagePartObjectUrls = [];
      links.replaceChildren();
      const message = document.getElementById("attendanceImagePartsMessage");
      message.textContent =
          translations[currentLang].attendanceImagePartsMessage.replace(
            "{count}",
            String(imageParts.length),
          );
      imageParts.forEach((blob, index) => {
          const objectUrl = URL.createObjectURL(blob);
          attendanceImagePartObjectUrls.push(objectUrl);
          const link = document.createElement("a");
          link.className = "btn secondary";
          link.href = objectUrl;
          link.download = `attendance-${date}-part-${String(index + 1).padStart(2, "0")}-of-${String(imageParts.length).padStart(2, "0")}.png`;
          link.textContent = `${translations[currentLang].attendanceImagePart} ${index + 1} / ${imageParts.length}`;
          links.appendChild(link);
      });
      if (!dialog.dataset.cleanupBound) {
          dialog.addEventListener("close", () => {
            attendanceImagePartObjectUrls.forEach((objectUrl) =>
              URL.revokeObjectURL(objectUrl),
            );
            attendanceImagePartObjectUrls = [];
          });
          dialog.dataset.cleanupBound = "true";
      }
      dialog.showModal();
    }
    showToast(translations[currentLang].attendanceExportReady, "success");
    document.getElementById("attendanceExportDialog").close();
  } catch (error) {
    showToast(error.message || translations[currentLang].attendanceExportFailed, "error");
  } finally {
    attendanceExportInFlight = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    label.textContent = previousLabel;
  }
}

function closeAttendanceSheetResult() {
  const dialog = document.getElementById("attendanceSheetResultDialog");
  if (dialog.open) dialog.close();
}

async function loadAttendanceReport(createSheet = false, sheetType = "both") {
  const requestId = ++attendanceReportRequestId;
  const date = document.getElementById("attendanceReportDate").value;
  const query = document.getElementById("attendancePersonQuery").value.trim();
  if (!date) {
    showToast(translations[currentLang].attendancePersonPlaceholder, "info");
    return;
  }
  const searching = Boolean(query) && !createSheet;
  document.getElementById("attendanceReportResults").hidden = searching;
  document.getElementById("attendanceSearchResult").hidden = !searching;
  document.getElementById("attendanceSearchAgainButton").hidden = !searching;
  document.getElementById("attendanceReportResults").replaceChildren();
  document.getElementById("attendanceSearchResult").replaceChildren();
  showReportSkeleton(
    searching
      ? document.getElementById("attendanceSearchResult")
      : document.getElementById("attendanceReportResults"),
    3,
    createSheet
      ? translations[currentLang].creatingAttendanceSheet
      : translations[currentLang].loadingReport,
  );
  const sheetButton = document.getElementById("attendanceExportSubmit");
  if (createSheet) {
    sheetButton.disabled = true;
    sheetButton.setAttribute("aria-busy", "true");
    showLoader(translations[currentLang].creatingAttendanceSheet);
  }
  try {
    const action = createSheet
      ? "create_daily_attendance_report"
      : "get_attendance_day";
    const payload = {
      date,
      name: query,
      type: createSheet ? sheetType : undefined,
    };
    const applyResult = (result) => {
      if (
        requestId !== attendanceReportRequestId ||
        currentActiveViewId !== "attendanceReportView" ||
        attendanceReportTab !== "attendance"
      )
        return;
      if (!result || !result.success) throw new Error(result && result.message);
      renderAttendanceReport(result, createSheet ? "" : query, createSheet);
    };
    const result = await apiCall(
      action,
      payload,
      createSheet ? null : applyResult,
    );
    applyResult(result);
  } catch (error) {
    if (requestId !== attendanceReportRequestId) return;
    document.getElementById("attendanceReportResults").replaceChildren();
    document.getElementById("attendanceReportResults").hidden = false;
    document.getElementById("attendanceSearchResult").hidden = true;
    document.getElementById("attendanceSearchAgainButton").hidden = true;
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    if (createSheet) {
      hideLoader();
      sheetButton.disabled = !navigator.onLine;
      sheetButton.removeAttribute("aria-busy");
    }
  }
}

function createAttendanceReportSheet(sheetType = "both") {
  loadAttendanceReport(true, sheetType);
}

async function checkoutAttendance(id) {
  const actionKey = `checkout:${id}`;
  if (currentAttendeeActionsInFlight.has(actionKey)) return;
  if (!window.confirm(translations[currentLang].confirmAttendanceCheckout))
    return;
  currentAttendeeActionsInFlight.add(actionKey);
  showLoader("Recording attendance check-out...");
  try {
    const result = await apiCall("checkout_attendance", { id: id });
    hideLoader();
    if (!result || result.kind !== "out") {
      throw new Error(
        result && result.message
          ? result.message
          : translations[currentLang].attendanceCheckout,
      );
    }
    if (typeof refreshAttendanceContext === "function")
      refreshAttendanceContext();
    showToast(translations[currentLang].attendanceCheckoutCompleted, "success");
    if (currentActiveViewId === "currentAttendeesView")
      await loadCurrentAttendees();
    else await loadAttendanceReport();
  } catch (error) {
    hideLoader();
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    currentAttendeeActionsInFlight.delete(actionKey);
  }
}

async function cancelAttendanceCheckin(id) {
  if (!currentUser) return;
  const actionKey = `cancel:${id}`;
  if (currentAttendeeActionsInFlight.has(actionKey)) return;
  if (!window.confirm(translations[currentLang].confirmCancelCheckin)) return;
  currentAttendeeActionsInFlight.add(actionKey);
  showLoader("Cancelling attendance check-in...");
  try {
    const result = await apiCall("cancel_checkin", { id: id });
    hideLoader();
    if (!result || !result.success) {
      if (result && result.code === "CHECKOUT_ALREADY_RECORDED") {
        throw new Error(translations[currentLang].checkoutAlreadyRecorded);
      }
      throw new Error(result && result.message);
    }
    if (typeof refreshAttendanceContext === "function")
      refreshAttendanceContext();
    showToast(translations[currentLang].attendanceCancelSuccess, "success");
    if (currentActiveViewId === "currentAttendeesView")
      await loadCurrentAttendees();
    else await loadAttendanceReport();
  } catch (error) {
    hideLoader();
    showToast(
      error.message || translations[currentLang].offlineSyncFailed,
      "error",
    );
  } finally {
    currentAttendeeActionsInFlight.delete(actionKey);
  }
}

window.addEventListener("popstate", function (e) {
  if (e.state && e.state.view) showView(e.state.view, false);
  else showView(currentUser ? "dashboardView" : "loginView", false);
});

function resetView(viewId) {
  if (viewId === "searchView") {
    document.getElementById("searchNameInput").value = "";
    document.getElementById("searchResults").innerHTML = "";
  } else if (viewId === "individualPersonView") {
    resetIndividualPersonView();
  } else if (viewId === "scanView") {
    clearScanFeedback();
    stopLiveScanner();
    stopLaptopKioskClock();
    if (document.fullscreenElement === document.getElementById("scanView"))
      document.exitFullscreen?.().catch(() => {});
  } else if (viewId === "addView") {
    document.getElementById("newStudentName").value = "";
    document.getElementById("newStudentPhone").value = "";
    document.getElementById("newStudentBirthdate").value = "";
    document.getElementById("addResult").innerHTML = "";
  } else if (viewId === "cardShareView") {
    document.getElementById("shareNameInput").value = "";
    document.getElementById("shareResults").innerHTML = "";
  } else if (viewId === "whatsAppView") {
    document.getElementById("whatsAppMessages").replaceChildren();
    if (typeof whatsAppClearMediaState === "function")
      whatsAppClearMediaState();
  } else if (viewId === "attendanceReportView") {
    attendanceReportRequestId++;
    attendanceReportTab = "attendance";
    document.getElementById("attendancePersonQuery").value = "";
    document.getElementById("attendanceStatusFilter").value = "all";
    attendanceReportData = null;
    document.getElementById("attendanceReportResults").replaceChildren();
    document.getElementById("attendanceSearchResult").replaceChildren();
    document.getElementById("attendanceReportResults").hidden = false;
    document.getElementById("attendanceSearchResult").hidden = true;
    document.getElementById("attendanceSearchAgainButton").hidden = true;
    document.getElementById("attendanceTrendsResults").replaceChildren();
    const select = document.getElementById("attendanceReportDate");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = translations[currentLang].attendanceDatesLoading;
    select.replaceChildren(placeholder);
    document.getElementById("attendanceTabPanel").hidden = false;
    document.getElementById("trendsTabPanel").hidden = true;
    document.getElementById("attendanceTabButton").classList.add("is-active");
    document.getElementById("trendsTabButton").classList.remove("is-active");
    document
      .getElementById("attendanceTabButton")
      .setAttribute("aria-selected", "true");
    document
      .getElementById("trendsTabButton")
      .setAttribute("aria-selected", "false");
  } else if (viewId === "followupView") {
    attendanceReportRequestId++;
    document.getElementById("followupPersonQuery").value = "";
    document.getElementById("followupResults").replaceChildren();
  } else if (viewId === "currentAttendeesView") {
    currentAttendeesRequestId++;
    currentAttendeesSnapshot = "";
    document.getElementById("currentAttendeesAvailability").replaceChildren();
    document.getElementById("currentAttendeesResults").replaceChildren();
  }
}

function openAdminSettings() {
  showView("adminSettingsView");
}
function openScheduleSettings() {
  showView("scheduleSettingsView");
}

window.addEventListener("online", async () => {
  showToast(translations[currentLang].connectionRestored, "info");
  await updateOfflineStatus();
  if (typeof refreshAttendanceContext === "function") {
    refreshAttendanceContext();
  }
  initializeGoogleSignIn();
  if (currentUser && !googleIdToken) {
    beginSessionRestore(currentUser.email);
    return;
  }
  await refreshRosterCache();
  if (currentActiveViewId === "dashboardView") refreshCurrentAttendeesWindow();
});
window.addEventListener("offline", async () => {
  await updateOfflineStatus();
  showToast(translations[currentLang].offlineMsg, "info");
});

function initializeNumericPasswords() {
  document.querySelectorAll(".numeric-password").forEach((input) => {
    input.addEventListener("input", () => {
      const digitsOnly = input.value.replace(/\D/g, "");
      if (input.value !== digitsOnly) input.value = digitsOnly;
    });
  });
  document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const isVisible = input.type === "text";
      input.type = isVisible ? "password" : "text";
      const labelKey = isVisible ? "showPassword" : "hidePassword";
      button.dataset.i18n = labelKey;
      const icon = button.querySelector("i");
      if (icon) {
        icon.classList.toggle("fa-eye", !isVisible);
        icon.classList.toggle("fa-eye-slash", isVisible);
      }
      button.setAttribute("aria-label", translations[currentLang][labelKey]);
      button.setAttribute("title", translations[currentLang][labelKey]);
    });
  });
}

function resetPasswordVisibility(inputId) {
  const input = document.getElementById(inputId);
  const button = document.querySelector(`[data-password-toggle="${inputId}"]`);
  if (!input || !button) return;
  input.type = "password";
  button.dataset.i18n = "showPassword";
  const icon = button.querySelector("i");
  if (icon) {
    icon.classList.add("fa-eye");
    icon.classList.remove("fa-eye-slash");
  }
  button.setAttribute("aria-label", translations[currentLang].showPassword);
  button.setAttribute("title", translations[currentLang].showPassword);
}
