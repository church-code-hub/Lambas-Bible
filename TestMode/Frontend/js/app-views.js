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
  document
    .getElementById("mainContainer")
    .classList.toggle("is-whatsapp-view", viewId === "whatsAppView");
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
      const activeViewDisplay =
        id === "loginView" ||
        id === "testModePasswordView" ||
        id === "whatsAppView"
          ? "grid"
          : "flex";
      el.style.display = id === viewId ? activeViewDisplay : "none";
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
  const appSidebar = document.getElementById("appSidebar");
  const appNavigationVisible =
    Boolean(currentUser) &&
    viewId !== "loginView" &&
    viewId !== "testModePasswordView";
  if (appSidebar) appSidebar.hidden = !appNavigationVisible;
  document
    .getElementById("mainContainer")
    .classList.toggle("has-app-navigation", appNavigationVisible);
  const toolbarMenuButton = document.getElementById("toolbarMenuButton");
  const toolbarMenu = document.getElementById("toolbarMenu");
  const adminToolbarButton = document.getElementById("adminToolbarButton");
  const syncToolbarButton = document.getElementById("syncNowToolbarButton");
  const appSettingsToolbarButton = document.getElementById(
    "appSettingsToolbarButton",
  );
  if (toolbarMenuButton) {
    toolbarMenuButton.hidden = !appNavigationVisible;
  }
  if (toolbarMenu && !appNavigationVisible) {
    toolbarMenu.hidden = true;
    toolbarMenuButton?.setAttribute("aria-expanded", "false");
  }
  if (adminToolbarButton) {
    adminToolbarButton.hidden = !appNavigationVisible;
  }
  if (syncToolbarButton) {
    syncToolbarButton.hidden = !appNavigationVisible;
  }
  if (appSettingsToolbarButton) {
    appSettingsToolbarButton.hidden = !appNavigationVisible;
  }
  if (homeBtn) {
    homeBtn.style.display = appNavigationVisible ? "flex" : "none";
  }
  const navigationViewByScreen = {
    addView: "rosterView",
    attendeeProfileView: "rosterView",
    birthdaysView: "rosterView",
    cardPreviewView: "rosterView",
    cardShareView: "rosterView",
    followupView: "rosterView",
    individualPersonView: "rosterView",
    notificationsView: "dashboardView",
    resultView: "scanView",
    searchView: "scanView",
    adminSettingsView: "appSettingsView",
    scheduleSettingsView: "appSettingsView",
    offlineQueueView: "appSettingsView",
  };
  const activeNavigationView = navigationViewByScreen[viewId] || viewId;
  document.querySelectorAll("[data-nav-view]").forEach((button) => {
    if (button.dataset.navView === activeNavigationView) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  });

  if (viewId === "dashboardView" || viewId === "loginView") {
    document.getElementById("mainContainer").classList.remove("has-home-navigation");
  } else {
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
    if (typeof loadDashboardOverview === "function") {
      loadDashboardOverview();
    }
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
  whatsAppBindUi();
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
