const APP_CONFIG = window.LAMBAS_CONFIG || {};
const API_URL = APP_CONFIG.apiUrl || "";
const GOOGLE_SHEET_URL = APP_CONFIG.googleSheetUrl || "";
if (window.LAMBAS_TEST_STORAGE_READY !== true) {
  throw new Error("Test Mode storage isolation is required.");
}
const OFFLINE_SESSION_KEY = "app_offline_session_email";

var currentUser = null;
var googleIdToken =
  localStorage.getItem("google_id_token") ||
  sessionStorage.getItem("google_id_token") ||
  "";
if (googleIdToken) localStorage.setItem("google_id_token", googleIdToken);
var html5QrCode = null;
var isScannerRunning = false;
var isScannerStarting = false;
var isLaptopScanMode = false;
var paymentFeedbackTimer = 0;
var scanRequestGeneration = 0;
var paymentScanAudioContext = null;
var scannerStartGeneration = 0;
var scannerStartPromise = null;
var scannerStopPromise = null;
var selectedLaptopCameraId = "";
var preferredLaptopResolution = "1920x1080";
var laptopZoomDefault = null;
var isScanSoundEnabled = true;
var laptopScannerClockTimer = 0;
var laptopScannerOnlineHandler = null;
var qrLibraryPromise = null;
var isProcessingScan = false;
var scanQrDebounceEntries = new Map();
var activeScannedQrText = "";
var lastDetectedQrText = "";
var scanQrAbsenceTimer = 0;
var currentAttendanceEventId = "";
var currentAttendanceContext = null;
var attendanceContextRefreshPromise = null;
var isNameSearchRunning = false;
var isCardSearchRunning = false;
var pushMessageHandlerRegistered = false;
var isSyncingOfflineQueue = false;
var userActionRequestCount = 0;
var activeApiRequestCount = 0;
var backendReachabilityState = null;
var googleSignInInitialized = false;
var testModeServerVerified = false;
var testModePasswordUnlocked = false;
var testModeSessionToken = "";
var testModeSyncSessionToken = "";
var testModeLogoutInProgress = false;
var pendingTestModeIdentity = null;
var pendingSessionRestoreEmail = "";
var isSilentSessionRestore = false;
var offlineDatabasePromise = null;
var cachedRosterPromise = null;
var offlineRosterSearchCache = null;
var rosterRefreshTimer = 0;
var verifiedPassword = "";
var scheduleSettingsSnapshot = null;
var adminSettingsSnapshot = null;
var currentLoaderText = "";
var currentActiveViewId = "loginView";
var attendanceReportTab = "attendance";
var attendanceReportRequestId = 0;
var attendanceTrendsRequestId = 0;
var attendanceReportData = null;
var currentAttendanceReportExport = null;
var attendanceExportInFlight = false;
var pushEnableInFlight = false;
var followupReportPeople = [];
var rosterManagementPeople = [];
var currentProfilePersonId = "";
var birthdayPeople = [];
var birthdayRequestId = 0;
var currentAttendeesRequestId = 0;
var currentAttendeesSnapshot = "";
var currentAttendeesData = [];
var currentAttendeesRequestInFlight = false;
var currentAttendeesRefreshPending = false;
var currentAttendeesCheckoutOpen = false;
var currentAttendeesRefreshTimer = 0;
var currentAttendeesWindowTimer = 0;
var currentAttendeesWindowRequestId = 0;
var currentAttendeesWindowOpen = false;
var currentAttendeesWindowCloseReason = "";
var currentAttendeesOpenRequestInFlight = false;
var currentAttendeeActionsInFlight = new Set();
var currentEmergencyCheckoutId = "";
var appearanceTransitionTimeout = 0;
var appearanceTransitionGeneration = 0;
var currentLang = localStorage.getItem("app_lang") || "ar";
var appearancePreference =
  (() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("app_appearance_v1") || "null",
      );
      if (saved?.version === 1) return saved;
    } catch {}
    const legacyMode = localStorage.getItem("app_theme");
    return legacyMode === "light" || legacyMode === "dark"
      ? {
          version: 1,
          mode: legacyMode,
          palette: "classic",
          style: "glass",
        }
      : null;
  })();
var currentThemeMode =
  appearancePreference?.mode === "system"
    ? ((window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: light)").matches)
      ? "light"
      : "dark")
    : appearancePreference?.mode ||
  localStorage.getItem("app_theme") ||
  (window.matchMedia &&
  window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark");

function beginUserActionRequest() {
  userActionRequestCount++;
  let completed = false;
  return () => {
    if (completed) return;
    completed = true;
    userActionRequestCount = Math.max(0, userActionRequestCount - 1);
  };
}

var activePreviewCard = {
  id: "",
  fileId: "",
  driveUrl: "",
  name: "",
  phone: "",
};
