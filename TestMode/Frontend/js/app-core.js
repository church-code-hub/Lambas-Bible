var keepaliveRequestBytes = 0;

function runAppearanceTransition(update) {
  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    update();
    return;
  }
  const transitionGeneration = ++appearanceTransitionGeneration;
  window.clearTimeout(appearanceTransitionTimeout);
  document.body.classList.remove("appearance-transitioning");
  update();
  window.requestAnimationFrame(() => {
    if (transitionGeneration !== appearanceTransitionGeneration) return;
    document.body.classList.add("appearance-transitioning");
    appearanceTransitionTimeout = window.setTimeout(() => {
      document.body.classList.remove("appearance-transitioning");
    }, 180);
  });
}

function setLanguage(lang) {
  lang = translations[lang] ? lang : "ar";
  const changeLanguage = () => {
    currentLang = lang;
    localStorage.setItem("app_lang", lang);
    const root = document.getElementById("htmlRoot");
    root.setAttribute("lang", lang);
    root.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    document
      .getElementById("languageArabicOption")
      ?.setAttribute("aria-pressed", String(lang === "ar"));
    document
      .getElementById("languageEnglishOption")
      ?.setAttribute("aria-pressed", String(lang === "en"));
    document
      .querySelectorAll("[data-setup-language]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.setupLanguage === lang),
        ),
      );
    updateOfflineStatus();

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (
        translations[lang][key] &&
        !el.classList.contains("password-visibility-btn")
      )
        el.innerText = translations[lang][key];
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (translations[lang][key])
        el.setAttribute("placeholder", translations[lang][key]);
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (translations[lang][key])
        el.setAttribute("title", translations[lang][key]);
    });
    document.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
      const key = el.getAttribute("data-i18n-aria-label");
      if (translations[lang][key])
        el.setAttribute("aria-label", translations[lang][key]);
    });
    document
      .querySelectorAll(".password-visibility-btn[data-i18n]")
      .forEach((el) => {
        el.setAttribute("aria-label", translations[lang][el.dataset.i18n]);
        el.setAttribute("title", translations[lang][el.dataset.i18n]);
      });
    document.querySelectorAll("[data-i18n-alt]").forEach((el) => {
      const key = el.getAttribute("data-i18n-alt");
      if (translations[lang][key])
        el.setAttribute("alt", translations[lang][key]);
    });
    document.querySelectorAll(".toast[data-message]").forEach((el) => {
      const message = el.querySelector(".toast-message");
      if (message) message.textContent = translateText(el.dataset.message);
    });
    const resultTitle = document.getElementById("rTitle");
    const resultMessage = document.getElementById("rMsg");
    if (resultTitle.dataset.message)
      resultTitle.textContent = translateText(resultTitle.dataset.message);
    if (resultMessage.dataset.message)
      resultMessage.textContent = translateText(resultMessage.dataset.message);
    document
      .querySelectorAll(".search-suggestions-heading[data-translation-key]")
      .forEach((el) => {
        const prefix =
          el.dataset.translationKey === "searchSuggestions" ? "💡 " : "";
        el.textContent = prefix + translateText(el.dataset.translationKey);
      });
    document
      .querySelectorAll(".card-result-status[data-i18n-key]")
      .forEach((el) => {
        el.textContent = translations[lang][el.dataset.i18nKey];
      });
    document.querySelectorAll(".admin-del-btn[data-i18n-key]").forEach((el) => {
      el.textContent = translateText("Delete");
    });
    document
      .querySelectorAll(".admin-owner-tag[data-i18n-key]")
      .forEach((el) => {
        el.textContent = translateText("Owner");
      });
    document.querySelectorAll(".search-empty[data-i18n-key]").forEach((el) => {
      el.textContent = "❌ " + translations[lang][el.dataset.i18nKey];
    });
    const addStatus = document.querySelector("#addResult [data-message]");
    if (addStatus)
      addStatus.textContent = translateText(addStatus.dataset.message);
    const queuedAddStatus = document.querySelector(
      "#addResult .offline-add-queued-result",
    );
    if (queuedAddStatus) {
      queuedAddStatus.textContent = [
        queuedAddStatus.dataset.personName,
        translations[lang].offlineAddQueued,
        queuedAddStatus.dataset.attendIfOpen === "true"
          ? translations[lang].offlineAttendYes
          : translations[lang].offlineAttendNo,
      ].join(" · ");
    }
    const addLink = document.querySelector("#addResult a[data-message]");
    if (addLink)
      addLink.lastChild.textContent = translateText(addLink.dataset.message);
    if (
      currentLoaderText &&
      document.getElementById("loader").style.display === "flex"
    ) {
      document.getElementById("loaderText").innerText =
        translateText(currentLoaderText);
    }
    const loginError = document.getElementById("loginError");
    if (loginError.dataset.message)
      loginError.innerText = translateText(loginError.dataset.message);
    if (currentActiveViewId === "offlineQueueView") renderOfflineQueue();
    if (currentActiveViewId === "attendanceReportView") {
      if (attendanceReportTab === "trends") loadAttendanceTrends();
      else loadAttendanceReportDates();
    }
    if (
      currentActiveViewId === "analyticsDashboardView" &&
      typeof rerenderAnalyticsDashboard === "function"
    )
      rerenderAnalyticsDashboard();
    if (currentActiveViewId === "followupView") renderFollowupResults();
    if (currentActiveViewId === "currentAttendeesView") loadCurrentAttendees();
    if (currentActiveViewId === "rosterView") renderRosterManagement();
    if (
      currentActiveViewId === "whatsAppView" &&
      typeof rerenderWhatsAppView === "function"
    )
      rerenderWhatsAppView();
    if (
      currentActiveViewId === "individualPersonView" &&
      typeof refreshIndividualPersonView === "function"
    )
      refreshIndividualPersonView();
    if (currentActiveViewId === "appSettingsView") {
      updateOfflineStatus();
      loadWhatsAppAutomationStatus();
    }
    if (
      currentActiveViewId === "attendeeProfileView" &&
      rosterProfileAttendanceReport
    )
      renderRosterProfileAttendance(rosterProfileAttendanceReport);
    const tutorialDialog = document.getElementById("firstRunTutorial");
    if (
      tutorialDialog?.classList.contains("is-active") &&
      typeof renderFirstRunTutorialStep === "function"
    )
      renderFirstRunTutorialStep();
  };
  if (currentLang === lang) changeLanguage();
  else runAppearanceTransition(changeLanguage);
}

function toggleLanguage() {
  setLanguage(currentLang === "ar" ? "en" : "ar");
}

function applyTheme(mode) {
  const preference = normalizeAppearancePreference(appearancePreference);
  preference.mode = mode === "system" ? "system" : mode === "light" ? "light" : "dark";
  appearanceDraft = preference;
  applyAppearancePreference(preference, true);
}

const appearancePalettes = ["classic", "midnight", "emerald", "pearl", "royal"];
const appearanceStyles = ["glass", "solid", "minimal"];
const appearanceDensities = ["comfortable", "compact"];
const appearanceCornerStyles = ["rounded", "soft", "square"];
var appearanceDraft = null;

function normalizeAppearancePreference(value) {
  const fallback = {
    version: 1,
    mode: "system",
    palette: "classic",
    style: "glass",
    density: "comfortable",
    corners: "rounded",
  };
  if (!value || typeof value !== "object") return fallback;
  return {
    version: 1,
    mode: ["system", "light", "dark"].includes(value.mode)
      ? value.mode
      : fallback.mode,
    palette: appearancePalettes.includes(value.palette)
      ? value.palette
      : fallback.palette,
    style: appearanceStyles.includes(value.style)
      ? value.style
      : fallback.style,
    density: appearanceDensities.includes(value.density)
      ? value.density
      : fallback.density,
    corners: appearanceCornerStyles.includes(value.corners)
      ? value.corners
      : fallback.corners,
  };
}

function resolveAppearanceMode(mode) {
  if (mode === "light" || mode === "dark") return mode;
  return window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

function applyAppearancePreference(value, persist) {
  const preference = normalizeAppearancePreference(value);
  const resolvedMode = resolveAppearanceMode(preference.mode);
  appearanceDraft = preference;
  const changeTheme = () => {
    currentThemeMode = resolvedMode;
    localStorage.setItem("app_theme", resolvedMode);
    if (persist) {
      localStorage.setItem("app_appearance_v1", JSON.stringify(preference));
      appearancePreference = preference;
    }
    const root = document.documentElement;
    const body = document.body;
    root.dataset.theme = resolvedMode;
    body.dataset.theme = resolvedMode;
    root.dataset.palette = preference.palette;
    body.dataset.palette = preference.palette;
    root.dataset.visualStyle = preference.style;
    body.dataset.visualStyle = preference.style;
    root.dataset.density = preference.density;
    body.dataset.density = preference.density;
    root.dataset.corners = preference.corners;
    body.dataset.corners = preference.corners;
    root.classList.toggle("theme-light", resolvedMode === "light");
    root.classList.toggle("theme-dark", resolvedMode === "dark");
    body.classList.toggle("theme-light", resolvedMode === "light");
    body.classList.toggle("theme-dark", resolvedMode === "dark");

    document.querySelectorAll("[data-appearance-mode]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.appearanceMode === preference.mode),
      );
    });
    document.querySelectorAll("[data-theme-palette]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.themePalette === preference.palette),
      );
    });
    document.querySelectorAll("[data-theme-style]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.themeStyle === preference.style),
      );
    });
    document.querySelectorAll("[data-theme-density]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.themeDensity === preference.density),
      );
    });
    document.querySelectorAll("[data-theme-corners]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.themeCorners === preference.corners),
      );
    });
    document
      .getElementById("themeLightOption")
      ?.setAttribute("aria-pressed", String(preference.mode === "light"));
    document
      .getElementById("themeDarkOption")
      ?.setAttribute("aria-pressed", String(preference.mode === "dark"));
    document.querySelectorAll("[data-setup-theme]").forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.setupTheme === resolvedMode),
      ),
    );
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) {
      themeColor.setAttribute(
        "content",
        resolvedMode === "light" ? "#edf3f7" : "#111827",
      );
    }
  };
  runAppearanceTransition(changeTheme);
  return preference;
}

function previewAppearance(partial) {
  const preference = normalizeAppearancePreference({
    ...(appearanceDraft || normalizeAppearancePreference(appearancePreference)),
    ...partial,
  });
  return applyAppearancePreference(preference, false);
}

function setAppearanceMode(mode) {
  previewAppearance({ mode });
}

function setAppearancePalette(palette) {
  previewAppearance({ palette });
}

function setAppearanceStyle(style) {
  previewAppearance({ style });
}

function setAppearanceDensity(density) {
  previewAppearance({ density });
}

function setAppearanceCorners(corners) {
  previewAppearance({ corners });
}

function applyThemeStudio() {
  const preference = normalizeAppearancePreference(appearanceDraft);
  applyAppearancePreference(preference, true);
  showToast(translations[currentLang].themeApplied, "success");
}

function cancelThemeStudio() {
  appearanceDraft = normalizeAppearancePreference(appearancePreference);
  applyAppearancePreference(appearanceDraft, false);
}

function resetThemeStudio() {
  const preference = {
    version: 1,
    mode: "system",
    palette: "classic",
    style: "glass",
    density: "comfortable",
    corners: "rounded",
  };
  applyAppearancePreference(preference, true);
  showToast(translations[currentLang].themeReset, "success");
}

if (typeof window !== "undefined" && window.matchMedia) {
  const appearanceMedia = window.matchMedia("(prefers-color-scheme: light)");
  const applySystemAppearance = () => {
    const preference = normalizeAppearancePreference(appearancePreference);
    if (preference.mode === "system")
      applyAppearancePreference(preference, false);
  };
  if (appearanceMedia.addEventListener) {
    appearanceMedia.addEventListener("change", applySystemAppearance);
  } else if (appearanceMedia.addListener) {
    appearanceMedia.addListener(applySystemAppearance);
  }
}

function toggleTheme() {
  if (currentThemeMode === "dark") applyTheme("light");
  else applyTheme("dark");
}

function isReadApiAction(action) {
  if (action.startsWith("get_test_analytics_")) return false;
  return (
    (action.startsWith("get_") &&
      !action.startsWith("get_whatsapp_")) ||
    ["search", "search_card_share"].includes(action)
  );
}

function createApiCacheKey(action, payload) {
  const canonicalPayload = Object.fromEntries(
    Object.entries(payload).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );
  return JSON.stringify([
    String(currentUser?.email || "")
      .toLowerCase()
      .trim(),
    action,
    canonicalPayload,
  ]);
}

function isSuccessfulApiResponse(response) {
  return Boolean(
    response &&
    response.success !== false &&
    response.kind !== "error" &&
    response.status !== "error" &&
    !response.code,
  );
}

async function apiCall(action, payload = {}, onRevalidate = null) {
  if (!navigator.onLine || backendReachabilityState === false) {
    return performApiCall(action, payload);
  }
  if (!navigator.onLine) {
    throw new Error("Test Mode APIs require an online connection.");
  }
  if (
    !testModeServerVerified &&
    action !== "check_test_access"
  ) {
    throw new Error("Test Mode backend verification is required.");
  }
  if (
    testModeServerVerified &&
    !testModePasswordUnlocked &&
    !["check_test_access", "verify_test_mode_password"].includes(action)
  ) {
    throw new Error("Unlock Test Mode before using its application APIs.");
  }
  const cacheable =
    isReadApiAction(action) &&
    typeof currentUser?.email === "string" &&
    typeof getCachedApiResponse === "function";
  if (!cacheable) return performApiCall(action, payload);

  const cacheKey = createApiCacheKey(action, payload);
  let cachedResponse = null;
  try {
    cachedResponse = await getCachedApiResponse(cacheKey);
  } catch (error) {
    console.error("Could not read cached API response.", error);
  }

  if (!cachedResponse) {
    const freshResponse = await performApiCall(action, payload);
    if (isSuccessfulApiResponse(freshResponse)) {
      try {
        await saveCachedApiResponse(cacheKey, freshResponse);
      } catch (error) {
        console.error("Could not save API response to cache.", error);
      }
    }
    return freshResponse;
  }

  performApiCall(action, payload, true)
    .then(async (freshResponse) => {
      if (!isSuccessfulApiResponse(freshResponse)) return;
      try {
        await saveCachedApiResponse(cacheKey, freshResponse);
      } catch (error) {
        console.error("Could not refresh cached API response.", error);
      }
      if (typeof onRevalidate === "function") {
        try {
          await onRevalidate(freshResponse);
        } catch (error) {
          console.error("Could not apply refreshed API response.", error);
        }
      }
    })
    .catch((error) => {
      console.warn(`Could not revalidate cached ${action} response.`, error);
    });
  return cachedResponse;
}

async function performApiCall(
  action,
  payload = {},
  isBackgroundRevalidation = false,
) {
  if (!navigator.onLine) {
    throw new Error("Test Mode APIs require an online connection.");
  }
  if (
    !testModeServerVerified &&
    action !== "check_test_access"
  ) {
    throw new Error("Test Mode backend verification is required.");
  }
  if (
    testModeServerVerified &&
    !testModePasswordUnlocked &&
    !["check_test_access", "verify_test_mode_password"].includes(action)
  ) {
    throw new Error("Unlock Test Mode before using its application APIs.");
  }
  if (!API_URL) throw new Error("Application is not configured.");
  const requestBody = {
    ...payload,
    action: action,
    idToken: googleIdToken,
    testModeSessionToken: testModeSessionToken,
    requestId:
      "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
  };
  const serializedBody = JSON.stringify(requestBody);
  const requestSize = new Blob([serializedBody]).size;
  const keepaliveLimit = 60 * 1024;
  const useKeepalive =
    requestSize <= keepaliveLimit &&
    keepaliveRequestBytes + requestSize <= keepaliveLimit;
  if (useKeepalive) keepaliveRequestBytes += requestSize;
  const controller = new AbortController();
  const timeoutMs = [
    "add_student",
    "generate_student_card",
    "sync_offline_events",
    "send_whatsapp_qr",
    "send_whatsapp_qr_all",
    "send_whatsapp_text",
    "send_whatsapp_image",
    "get_whatsapp_media",
  ].includes(action)
    ? 180000
    : 30000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const isUserAction = [
    "scan",
    "search",
    "search_card_share",
    "share_move_card",
    "add_student",
    "generate_student_card",
    "verify_settings_password",
    "save_settings",
    "add_admin",
    "delete_admin",
    "update_admin_profile",
    "checkout_attendance",
    "emergency_checkout_attendance",
    "cancel_checkin",
    "complete_followup",
    "send_whatsapp_qr",
    "send_whatsapp_qr_all",
    "send_whatsapp_text",
    "send_whatsapp_image",
  ].includes(action);
  const finishUserAction =
    isUserAction && !isBackgroundRevalidation ? beginUserActionRequest() : null;
  activeApiRequestCount++;
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: serializedBody,
      keepalive: useKeepalive,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const result = await response.json();
    backendReachabilityState = true;
    if (typeof updateOfflineStatus === "function") {
      updateOfflineStatus().catch((error) =>
        console.error("Could not update connection status.", error),
      );
    }
    if (result.code === "AUTH_INVALID" && action !== "check_auth") {
      googleIdToken = "";
      testModeServerVerified = false;
      testModePasswordUnlocked = false;
      testModeSessionToken = "";
      testModeSyncSessionToken = "";
      localStorage.removeItem("google_id_token");
      sessionStorage.removeItem("google_id_token");
      if (currentUser) beginSessionRestore(currentUser.email);
      else logoutUser(result.message || "❌ Unauthorized account.");
    } else if (result.code === "AUTH_DENIED") {
      logoutUser(result.message || "❌ Unauthorized account.");
    } else if (result.code === "TEST_MODE_SESSION_REQUIRED") {
      testModeSessionToken = "";
      testModePasswordUnlocked = false;
      testModeSyncSessionToken = "";
      if (currentUser) {
        logoutUser(translations[currentLang].testModeSessionExpired);
      }
    }
    if (
      !isReadApiAction(action) &&
      action !== "check_auth" &&
      result &&
      result.success !== false &&
      typeof clearCachedApiResponses === "function"
    ) {
      clearCachedApiResponses().catch((error) => {
        console.error("Could not invalidate cached API responses.", error);
      });
    }
    return result;
  } catch (error) {
    backendReachabilityState = false;
    if (typeof updateOfflineStatus === "function") {
      updateOfflineStatus().catch((statusError) =>
        console.error("Could not update connection status.", statusError),
      );
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (useKeepalive)
      keepaliveRequestBytes = Math.max(0, keepaliveRequestBytes - requestSize);
    activeApiRequestCount = Math.max(0, activeApiRequestCount - 1);
    if (finishUserAction) finishUserAction();
  }
}
