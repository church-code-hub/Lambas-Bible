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

