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
