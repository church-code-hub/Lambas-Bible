function setCameraStatus(translationKey) {
  const status = document.getElementById("cameraStatus");
  const statusText = translations[currentLang][translationKey];
  status.setAttribute("data-i18n", translationKey);
  status.textContent = statusText;
  const statusTextElement = document.getElementById("cameraStatusText");
  statusTextElement.setAttribute("data-i18n", translationKey);
  statusTextElement.textContent = statusText;
  const placeholder = document.getElementById("scanCameraPlaceholder");
  const isActive = translationKey === "cameraActive";
  placeholder.hidden = isActive;
  placeholder.dataset.state = isActive
    ? "active"
    : translationKey === "cameraStarting"
      ? "starting"
      : "error";
  document.getElementById("restartCameraPlaceholderButton").hidden =
    isActive || translationKey === "cameraStarting";
  const laptopState = document.getElementById("laptopScannerState");
  if (laptopState) {
    laptopState.setAttribute("data-i18n", isActive ? "laptopStatusReady" : translationKey);
    laptopState.textContent = translations[currentLang][isActive ? "laptopStatusReady" : translationKey] ||
      translations[currentLang][translationKey];
  }
  if (translationKey === "cameraStarting") {
    const capabilities = document.getElementById("laptopCameraCapabilities");
    if (capabilities) {
      capabilities.textContent = "";
      capabilities.hidden = true;
    }
    const zoomControl = document.getElementById("laptopZoomControl");
    if (zoomControl) zoomControl.hidden = true;
    laptopZoomDefault = null;
    const cameraSelect = document.getElementById("laptopCameraSelect");
    if (cameraSelect) cameraSelect.disabled = true;
  }
}

function loadQrLibrary() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (!qrLibraryPromise) {
    qrLibraryPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./vendor/html5-qrcode.min.js";
      script.async = true;
      script.onload = () => {
        if (window.Html5Qrcode) resolve();
        else reject(new Error("QR scanner library did not initialize."));
      };
      script.onerror = () =>
        reject(new Error("QR scanner library could not be loaded."));
      document.head.appendChild(script);
    }).catch((error) => {
      qrLibraryPromise = null;
      throw error;
    });
  }
  return qrLibraryPromise;
}

function preparePaymentScanAudio() {
  if (!isScanSoundEnabled) return null;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  try {
    if (!paymentScanAudioContext) paymentScanAudioContext = new AudioContext();
    if (paymentScanAudioContext.state === "suspended")
      paymentScanAudioContext.resume().catch(() => {});
    return paymentScanAudioContext;
  } catch (error) {
    return null;
  }
}

function playPaymentScanTone(result) {
  if (!isScanSoundEnabled) return;
  const audioContext = preparePaymentScanAudio();
  if (!audioContext) return;
  try {
    const now = audioContext.currentTime;
    const kind = typeof result === "boolean"
      ? result ? "success" : "error"
      : result?.kind || "error";
    const frequencies = ["success", "late", "out"].includes(kind)
      ? [660, 880]
      : ["warn", "closed", "queued"].includes(kind)
        ? [520, 390]
        : [300, 210, 150];
    frequencies.forEach((frequency, index) => {
      const start = now + index * 0.12;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.105);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.11);
    });
  } catch (error) {
    console.warn("Could not play the scan result tone.", error);
  }
}

function showPaymentScanFeedback(result, expectedGeneration) {
  if (
    currentActiveViewId !== "scanView" ||
    (expectedGeneration && expectedGeneration !== scanRequestGeneration)
  ) {
    return false;
  }
  window.clearTimeout(paymentFeedbackTimer);
  paymentFeedbackTimer = 0;
  const success = ["success", "late", "out"].includes(result?.kind);
  const queued = result?.kind === "queued";
  const warning = ["warn", "closed"].includes(result?.kind);
  const message = [
    result?.name || "",
    result?.title && result.title !== "attendanceScanProcessing"
      ? translateText(result.title)
      : "",
    result?.message ? translateText(result.message) : "",
    queued ? translateText("paymentScanPending") : "",
  ].filter(Boolean).join(" · ");
  const resultPanel = document.getElementById("paymentScanResult");
  if (!resultPanel) return false;
  const feedbackQrText = activeScannedQrText;
  if (feedbackQrText) rememberScannedQrForDebounce(feedbackQrText);
  hideScanProcessing();
  const laptopState = document.getElementById("laptopScannerState");
  if (laptopState) {
    const statusKey = queued
      ? "laptopStatusQueued"
      : success
        ? "laptopStatusSuccess"
        : "laptopStatusResult";
    laptopState.setAttribute("data-i18n", statusKey);
    laptopState.textContent = translations[currentLang][statusKey];
  }
  const icon = document.createElement("i");
  icon.className = `fa-solid ${
    success
      ? "fa-circle-check"
      : warning
        ? "fa-triangle-exclamation"
        : queued
          ? "fa-cloud-arrow-up"
          : "fa-circle-xmark"
  }`;
  resultPanel.classList.remove(
    "is-success",
    "is-warning",
    "is-queued",
    "is-error",
  );
  resultPanel.classList.add(
    success ? "is-success" : warning ? "is-warning" : queued ? "is-queued" : "is-error",
  );
  resultPanel.querySelector(".payment-scan-result-icon").replaceChildren(icon);
  resultPanel.querySelector(".payment-scan-result-message").textContent =
    translateText(message || "paymentScanFailed");
  resultPanel.closest(".camera-wrapper")?.classList.add("has-scan-result");
  resultPanel.hidden = false;
  playPaymentScanTone(result);
  paymentFeedbackTimer = window.setTimeout(() => {
    if (expectedGeneration && expectedGeneration !== scanRequestGeneration) return;
    resultPanel.hidden = true;
    resultPanel.classList.remove(
      "is-success",
      "is-warning",
      "is-queued",
      "is-error",
    );
    resultPanel.closest(".camera-wrapper")?.classList.remove("has-scan-result");
    paymentFeedbackTimer = 0;
    isProcessingScan = false;
    if (activeScannedQrText === feedbackQrText) activeScannedQrText = "";
    if (currentActiveViewId === "scanView") startLiveScanner();
  }, 2000);
  return true;
}

function clearScanFeedback() {
  scanRequestGeneration++;
  window.clearTimeout(paymentFeedbackTimer);
  paymentFeedbackTimer = 0;
  cancelScannedQrAbsenceTimer();
  lastDetectedQrText = "";
  activeScannedQrText = "";
  hideScanProcessing();
  const resultPanel = document.getElementById("paymentScanResult");
  if (resultPanel) {
    resultPanel.hidden = true;
    resultPanel.classList.remove(
      "is-success",
      "is-warning",
      "is-queued",
      "is-error",
    );
    resultPanel.closest(".camera-wrapper")?.classList.remove("has-scan-result");
  }
  isProcessingScan = false;
}

function showScanProcessing(name = "") {
  const overlay = document.getElementById("scanProcessingOverlay");
  if (!overlay) return;
  const nameElement = document.getElementById("scanProcessingName");
  nameElement.textContent = name;
  overlay.hidden = false;
  const laptopState = document.getElementById("laptopScannerState");
  if (laptopState) {
    laptopState.setAttribute("data-i18n", "laptopStatusProcessing");
    laptopState.textContent = translations[currentLang].laptopStatusProcessing;
  }
}

function hideScanProcessing() {
  const overlay = document.getElementById("scanProcessingOverlay");
  if (overlay) overlay.hidden = true;
}

function setScanModePreference(mode) {
  if (isProcessingScan) return;
  isLaptopScanMode = mode === "laptop";
  localStorage.setItem("app_scan_mode", isLaptopScanMode ? "laptop" : "regular");
  const scanView = document.getElementById("scanView");
  if (scanView) scanView.classList.toggle("laptop-mode", isLaptopScanMode);
  const resultPanel = document.getElementById("paymentScanResult");
  if (resultPanel) {
    resultPanel.hidden = true;
    resultPanel.closest(".camera-wrapper")?.classList.remove("has-scan-result");
  }
  document.getElementById("regularScanModeOption")?.setAttribute(
    "aria-pressed",
    String(!isLaptopScanMode),
  );
  document.getElementById("laptopScanModeOption")?.setAttribute(
    "aria-pressed",
    String(isLaptopScanMode),
  );
  updateScanSoundButton();
  if (isLaptopScanMode && currentActiveViewId === "scanView") startLaptopKioskClock();
  else stopLaptopKioskClock();
  if (isLaptopScanMode) preparePaymentScanAudio();
  if (currentActiveViewId === "scanView") {
    stopLiveScanner(false).finally(() => startLiveScanner());
  }
}

function laptopScannerPreferenceKey(name) {
  const email = String(currentUser?.email || "").trim().toLowerCase();
  return `app_laptop_scanner_${encodeURIComponent(email || "anonymous")}_${name}`;
}

const LAPTOP_SCAN_RESOLUTIONS = [
  { value: "1920x1080", width: 1920, height: 1080 },
  { value: "1280x720", width: 1280, height: 720 },
  { value: "640x480", width: 640, height: 480 },
];

function laptopResolutionProfile(value) {
  return LAPTOP_SCAN_RESOLUTIONS.find((profile) => profile.value === value) ||
    LAPTOP_SCAN_RESOLUTIONS[0];
}

function buildLaptopVideoConstraints(profile) {
  return {
    ...(selectedLaptopCameraId
      ? { deviceId: { exact: selectedLaptopCameraId } }
      : { facingMode: { ideal: "environment" } }),
    width: { ideal: profile.width },
    height: { ideal: profile.height },
  };
}

function loadLaptopScannerPreferences() {
  try {
    selectedLaptopCameraId = currentUser?.email
      ? localStorage.getItem(laptopScannerPreferenceKey("camera")) || ""
      : "";
    const savedResolution = currentUser?.email
      ? localStorage.getItem(laptopScannerPreferenceKey("resolution"))
      : null;
    preferredLaptopResolution = LAPTOP_SCAN_RESOLUTIONS.some(
      (profile) => profile.value === savedResolution,
    )
      ? savedResolution
      : LAPTOP_SCAN_RESOLUTIONS[0].value;
    isScanSoundEnabled = currentUser?.email
      ? localStorage.getItem(laptopScannerPreferenceKey("sound")) !== "false"
      : true;
  } catch (error) {
    selectedLaptopCameraId = "";
    preferredLaptopResolution = LAPTOP_SCAN_RESOLUTIONS[0].value;
    isScanSoundEnabled = true;
  }
  const resolutionSelect = document.getElementById("laptopResolutionSelect");
  if (resolutionSelect) resolutionSelect.value = preferredLaptopResolution;
  updateScanSoundButton();
}

function setLaptopResolutionPreference(value) {
  if (!isLaptopScanMode || isProcessingScan) {
    const select = document.getElementById("laptopResolutionSelect");
    if (select) select.value = preferredLaptopResolution;
    return;
  }
  if (!LAPTOP_SCAN_RESOLUTIONS.some((profile) => profile.value === value)) return;
  preferredLaptopResolution = value;
  const select = document.getElementById("laptopResolutionSelect");
  if (select) select.value = value;
  try {
    if (currentUser?.email)
      localStorage.setItem(laptopScannerPreferenceKey("resolution"), value);
  } catch (error) {
    console.warn("Could not save laptop camera resolution preference.", error);
  }
  if (currentActiveViewId === "scanView") {
    stopLiveScanner(false).then(() => {
      if (currentActiveViewId === "scanView" && isLaptopScanMode)
        startLiveScanner();
    });
  }
}

function updateScanSoundButton() {
  const button = document.getElementById("laptopSoundToggle");
  if (!button) return;
  const key = isScanSoundEnabled ? "scanSoundOn" : "scanSoundOff";
  button.setAttribute("data-i18n", key);
  button.textContent = translations[currentLang][key];
  button.setAttribute("aria-pressed", String(isScanSoundEnabled));
}

function toggleScanSound() {
  isScanSoundEnabled = !isScanSoundEnabled;
  try {
    if (currentUser?.email)
      localStorage.setItem(laptopScannerPreferenceKey("sound"), String(isScanSoundEnabled));
  } catch (error) {
    console.warn("Could not save scanner sound preference.", error);
  }
  if (isScanSoundEnabled) preparePaymentScanAudio();
  updateScanSoundButton();
}

function updateLaptopClock() {
  const clock = document.getElementById("laptopClock");
  if (clock) clock.textContent = new Intl.DateTimeFormat(
    currentLang === "ar" ? "ar" : "en",
    { hour: "2-digit", minute: "2-digit", second: "2-digit" },
  ).format(new Date());
  const connectivity = document.getElementById("laptopConnectivity");
  if (connectivity) {
    const key = navigator.onLine ? "laptopOnline" : "laptopOffline";
    connectivity.setAttribute("data-i18n", key);
    connectivity.textContent = translations[currentLang][key];
  }
}

function startLaptopKioskClock() {
  updateLaptopClock();
  if (laptopScannerClockTimer) return;
  laptopScannerClockTimer = window.setInterval(updateLaptopClock, 1000);
  if (!laptopScannerOnlineHandler) {
    laptopScannerOnlineHandler = updateLaptopClock;
    window.addEventListener("online", laptopScannerOnlineHandler);
    window.addEventListener("offline", laptopScannerOnlineHandler);
    document.addEventListener("fullscreenchange", updateScannerFullscreenButton);
    document.addEventListener("keydown", handleScannerEscape);
  }
}

function stopLaptopKioskClock() {
  window.clearInterval(laptopScannerClockTimer);
  laptopScannerClockTimer = 0;
}

function updateScannerFullscreenButton() {
  const button = document.getElementById("laptopFullscreenToggle");
  if (!button) return;
  const fullscreen = document.fullscreenElement === document.getElementById("scanView");
  const key = fullscreen ? "exitFullscreen" : "enterFullscreen";
  button.setAttribute("data-i18n", key);
  button.textContent = translations[currentLang][key];
  button.setAttribute("aria-pressed", String(fullscreen));
}

function handleScannerEscape(event) {
  if (event.key === "Escape" && document.fullscreenElement) {
    // Let the browser complete its standard fullscreen exit, then sync the control.
    window.setTimeout(updateScannerFullscreenButton, 0);
  }
}

async function toggleScannerFullscreen() {
  const scanView = document.getElementById("scanView");
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (scanView?.requestFullscreen) {
      await scanView.requestFullscreen();
    } else {
      showToast(translations[currentLang].fullscreenUnavailable, "error");
    }
  } catch (error) {
    showToast(translations[currentLang].fullscreenUnavailable, "error");
  }
  updateScannerFullscreenButton();
}

function loadWhatsAppMessageTemplate() {
  document.getElementById("whatsAppMessagePrefix").value =
    localStorage.getItem("whatsapp_message_prefix") || "";
  document.getElementById("whatsAppMessageSuffix").value =
    localStorage.getItem("whatsapp_message_suffix") || "";
}

function saveWhatsAppMessageTemplate() {
  localStorage.setItem(
    "whatsapp_message_prefix",
    document.getElementById("whatsAppMessagePrefix").value,
  );
  localStorage.setItem(
    "whatsapp_message_suffix",
    document.getElementById("whatsAppMessageSuffix").value,
  );
  showToast(translations[currentLang].whatsAppTemplateSaved, "success");
}

async function loadWhatsAppAutomationStatus() {
  const status = document.getElementById("whatsAppAutomationStatus");
  if (!status || !currentUser || !testModePasswordUnlocked) return;
  status.textContent = translations[currentLang].whatsAppAutomationStatusPending;
  try {
    const result = await apiCall("get_whatsapp_automation_status");
    if (!result || !result.success) return;
    status.textContent = result.configured
      ? translations[currentLang].whatsAppAutomationConfiguredDisabled
      : translations[currentLang].whatsAppAutomationStatusPending;
  } catch (error) {
    status.textContent = translations[currentLang].whatsAppAutomationStatusPending;
  }
}

function startLiveScanner() {
  if (isScannerRunning) return Promise.resolve();
  if (isScannerStarting) return scannerStartPromise || Promise.resolve();
  if (currentActiveViewId !== "scanView" || isProcessingScan) return Promise.resolve();
  if (isLaptopScanMode) startLaptopKioskClock();
  if (!currentAttendanceContext && currentUser) refreshAttendanceContext();
  const generation = ++scannerStartGeneration;
  isScannerStarting = true;
  setCameraStatus("cameraStarting");
  const operation = (async () => {
    try {
      await loadQrLibrary();
      if (generation !== scannerStartGeneration || currentActiveViewId !== "scanView") return;
      if (!html5QrCode) html5QrCode = new Html5Qrcode("qr-reader");
      const config = {
        fps: isLaptopScanMode ? 15 : 10,
        disableFlip: isLaptopScanMode,
      };
      if (!isLaptopScanMode) config.qrbox = { width: 220, height: 220 };
      if (isLaptopScanMode) {
        let cameraStarted = false;
        const preferredIndex = LAPTOP_SCAN_RESOLUTIONS.findIndex(
          (profile) => profile.value === preferredLaptopResolution,
        );
        const fallbackProfiles = LAPTOP_SCAN_RESOLUTIONS.slice(
          Math.max(0, preferredIndex),
        );
        const initialCamera = selectedLaptopCameraId || { facingMode: "environment" };
        for (const profile of fallbackProfiles) {
          const resolutionConfig = {
            ...config,
            videoConstraints: buildLaptopVideoConstraints(profile),
          };
          try {
            await html5QrCode.start(
              initialCamera,
              resolutionConfig,
              onScanSuccess,
              onScanError,
            );
            cameraStarted = true;
            break;
          } catch (resolutionError) {
            if (generation !== scannerStartGeneration ||
                currentActiveViewId !== "scanView") return;
            if (
              resolutionError?.name === "NotAllowedError" ||
              /permission denied|not allowed/i.test(
                String(resolutionError?.message || resolutionError),
              )
            ) {
              throw resolutionError;
            }
          }
        }
        if (!cameraStarted) {
          if (selectedLaptopCameraId) {
            selectedLaptopCameraId = "";
            try {
              if (currentUser?.email)
                localStorage.removeItem(laptopScannerPreferenceKey("camera"));
            } catch (error) {}
          }
          try {
            await html5QrCode.start(
              { facingMode: "environment" },
              config,
              onScanSuccess,
              onScanError,
            );
          } catch (environmentFallbackError) {
            if (generation !== scannerStartGeneration ||
                currentActiveViewId !== "scanView") return;
            await html5QrCode.start(
              { facingMode: "user" },
              config,
              onScanSuccess,
              onScanError,
            );
          }
        }
      } else {
        try {
          await html5QrCode.start(
            { facingMode: "environment" },
            config,
            onScanSuccess,
            onScanError,
          );
        } catch (environmentCameraError) {
          if (generation !== scannerStartGeneration ||
              currentActiveViewId !== "scanView") return;
          await html5QrCode.start(
            { facingMode: "user" },
            config,
            onScanSuccess,
            onScanError,
          );
        }
      }

      isScannerRunning = true;
      if (generation !== scannerStartGeneration || currentActiveViewId !== "scanView") {
        await stopRunningScanner();
        return;
      }
      setCameraStatus("cameraActive");
      if (isLaptopScanMode)
        inspectLaptopCamera().catch((error) =>
          console.warn("Could not inspect laptop camera capabilities.", error),
        );
    } catch (err) {
      isScannerRunning = false;
      if (generation !== scannerStartGeneration || currentActiveViewId !== "scanView") return;
      const permissionDenied = err?.name === "NotAllowedError" ||
        /permission denied|not allowed/i.test(String(err?.message || ""));
      setCameraStatus(
        permissionDenied
          ? "cameraPermissionDenied"
          : window.Html5Qrcode
            ? "cameraUnavailable"
            : "cameraError",
      );
    } finally {
      isScannerStarting = false;
      if (scannerStartPromise === operation) scannerStartPromise = null;
      if (
        generation !== scannerStartGeneration &&
        currentActiveViewId === "scanView" &&
        !isProcessingScan
      ) {
        window.setTimeout(startLiveScanner, 0);
      }
    }
  })();
  scannerStartPromise = operation;
  return operation;
}

function stopLiveScanner(restart = true) {
  scannerStartGeneration++;
  const pendingStart = scannerStartPromise;
  return Promise.resolve(pendingStart)
    .catch(() => {})
    .then(() => stopRunningScanner())
    .finally(() => {
      if (restart && currentActiveViewId === "scanView" && !isProcessingScan) {
        window.setTimeout(startLiveScanner, 150);
      }
    });
}

function stopRunningScanner() {
  if (scannerStopPromise) return scannerStopPromise;
  if (!html5QrCode || !isScannerRunning) return Promise.resolve();
  let stopping;
  try {
    stopping = html5QrCode.stop();
  } catch (error) {
    isScannerRunning = false;
    return Promise.resolve();
  }
  const operation = Promise.resolve(stopping)
    .catch(() => {})
    .finally(() => {
      isScannerRunning = false;
      if (scannerStopPromise === operation) scannerStopPromise = null;
    });
  scannerStopPromise = operation;
  return operation;
}

async function inspectLaptopCamera() {
  const capabilitiesElement = document.getElementById("laptopCameraCapabilities");
  const cameraSelect = document.getElementById("laptopCameraSelect");
  const zoomControl = document.getElementById("laptopZoomControl");
  if (!isLaptopScanMode || !html5QrCode || !isScannerRunning) return;
  let capabilities = {};
  let settings = {};
  try {
    if (typeof html5QrCode.getRunningTrackCapabilities === "function")
      capabilities = html5QrCode.getRunningTrackCapabilities() || {};
    if (typeof html5QrCode.getRunningTrackSettings === "function")
      settings = html5QrCode.getRunningTrackSettings() || {};
  } catch (error) {
    if (capabilitiesElement) {
      capabilitiesElement.textContent = translations[currentLang].cameraCapabilitiesUnavailable;
      capabilitiesElement.hidden = false;
    }
    return;
  }

  const information = [];
  if (settings.width && settings.height) {
    information.push(`${translations[currentLang].cameraResolution}: ${settings.width}×${settings.height}`);
  }
  if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes("continuous")) {
    information.push(translations[currentLang].cameraContinuousFocus);
    try {
      await html5QrCode.applyVideoConstraints({ advanced: [{ focusMode: "continuous" }] });
    } catch (error) {
      // Camera capabilities can be advertised but still reject a runtime focus request.
    }
  }
  const zoom = capabilities.zoom;
  if (zoom && Number.isFinite(zoom.min) && Number.isFinite(zoom.max) && zoom.max > zoom.min) {
    const input = document.getElementById("laptopZoom");
    const reportedDefault = Number.isFinite(zoom.default)
      ? zoom.default
      : Number.isFinite(settings.zoom)
        ? settings.zoom
        : zoom.min;
    laptopZoomDefault = Math.min(zoom.max, Math.max(zoom.min, reportedDefault));
    const currentZoom = Number.isFinite(settings.zoom)
      ? Math.min(zoom.max, Math.max(zoom.min, settings.zoom))
      : laptopZoomDefault;
    input.min = String(zoom.min);
    input.max = String(zoom.max);
    input.step = String(Math.max(0.1, (zoom.max - zoom.min) / 40));
    input.value = String(currentZoom);
    zoomControl.hidden = false;
    updateLaptopZoomOutput(input.value);
    information.push(translations[currentLang].cameraZoomAvailable);
  } else {
    laptopZoomDefault = null;
    zoomControl.hidden = true;
  }
  if (capabilitiesElement) {
    capabilitiesElement.textContent = information.join(" · ") ||
      translations[currentLang].cameraNoExtraCapabilities;
    capabilitiesElement.hidden = false;
  }

  if (!cameraSelect) return;
  try {
    if (typeof Html5Qrcode.getCameras !== "function") return;
    const cameras = await Html5Qrcode.getCameras();
    if (!Array.isArray(cameras) || cameras.length === 0) return;
    const currentDeviceId = settings.deviceId || selectedLaptopCameraId;
    cameraSelect.replaceChildren();
    cameras.forEach((camera, index) => {
      const option = document.createElement("option");
      option.value = camera.id;
      option.textContent = camera.label || `${translations[currentLang].cameraSelection} ${index + 1}`;
      cameraSelect.appendChild(option);
    });
    cameraSelect.disabled = false;
    if (currentDeviceId && cameras.some((camera) => camera.id === currentDeviceId))
      cameraSelect.value = currentDeviceId;
    else if (settings.deviceId)
      cameraSelect.value = settings.deviceId;
  } catch (error) {
    cameraSelect.disabled = true;
  }
}

function updateLaptopZoomOutput(value) {
  const output = document.getElementById("laptopZoomValue");
  if (output) output.value = `${Number(value).toFixed(1)}×`;
}

function resetLaptopZoom() {
  const input = document.getElementById("laptopZoom");
  if (!input || !Number.isFinite(laptopZoomDefault)) return;
  input.value = String(laptopZoomDefault);
  applyLaptopZoom(input.value);
}

async function applyLaptopZoom(value) {
  const input = document.getElementById("laptopZoom");
  if (!input || input.closest("[hidden]") || !html5QrCode ||
      typeof html5QrCode.getRunningTrackCapabilities !== "function") return;
  let capabilities;
  try {
    capabilities = html5QrCode.getRunningTrackCapabilities() || {};
  } catch (error) {
    return;
  }
  const zoom = capabilities.zoom;
  const desiredZoom = Number(value);
  if (
    !zoom ||
    !Number.isFinite(zoom.min) ||
    !Number.isFinite(zoom.max) ||
    !Number.isFinite(desiredZoom)
  ) return;
  const safeZoom = Math.min(zoom.max, Math.max(zoom.min, desiredZoom));
  input.value = String(safeZoom);
  updateLaptopZoomOutput(safeZoom);
  try {
    if (typeof html5QrCode.applyVideoConstraints !== "function")
      throw new Error("Runtime camera constraints are unavailable.");
    await html5QrCode.applyVideoConstraints({ advanced: [{ zoom: safeZoom }] });
  } catch (error) {
    const zoomControl = document.getElementById("laptopZoomControl");
    if (zoomControl) zoomControl.hidden = true;
    console.warn("The camera rejected its reported zoom capability.", error);
  }
}

function selectLaptopCamera(deviceId) {
  if (!deviceId || !isLaptopScanMode) return;
  selectedLaptopCameraId = deviceId;
  try {
    if (currentUser?.email)
      localStorage.setItem(laptopScannerPreferenceKey("camera"), deviceId);
  } catch (error) {
    console.warn("Could not save camera selection.", error);
  }
  stopLiveScanner(false).then(() => {
    if (currentActiveViewId === "scanView") startLiveScanner();
  });
}

function restartScanner() {
  isProcessingScan = false;
  stopLiveScanner().then(() => {
    setTimeout(startLiveScanner, 200);
  });
}

const SCAN_QR_DEBOUNCE_MS = 4000;
const SCAN_QR_DEBOUNCE_MAX_ENTRIES = 40;
const SCAN_QR_ABSENCE_MS = 1500;

function cancelScannedQrAbsenceTimer() {
  if (scanQrAbsenceTimer) window.clearTimeout(scanQrAbsenceTimer);
  scanQrAbsenceTimer = 0;
}

function clearScannedQrDebounceEntry(qrText) {
  const entry = scanQrDebounceEntries.get(qrText);
  if (!entry) return;
  window.clearTimeout(entry.timerId);
  scanQrDebounceEntries.delete(qrText);
}

function isScannedQrWithinDebounce(qrText) {
  const key = String(qrText ?? "");
  if (!key) return false;
  const entry = scanQrDebounceEntries.get(key);
  if (!entry) return false;
  if (entry.expiresAt > Date.now()) return true;
  clearScannedQrDebounceEntry(key);
  return false;
}

function rememberScannedQrForDebounce(qrText) {
  const key = String(qrText ?? "");
  if (!key) return;
  clearScannedQrDebounceEntry(key);
  if (scanQrDebounceEntries.size >= SCAN_QR_DEBOUNCE_MAX_ENTRIES) {
    const oldestKey = scanQrDebounceEntries.keys().next().value;
    if (oldestKey !== undefined) clearScannedQrDebounceEntry(oldestKey);
  }
  const expiresAt = Date.now() + SCAN_QR_DEBOUNCE_MS;
  const timerId = window.setTimeout(() => {
    const entry = scanQrDebounceEntries.get(key);
    if (entry?.expiresAt === expiresAt) scanQrDebounceEntries.delete(key);
  }, SCAN_QR_DEBOUNCE_MS);
  scanQrDebounceEntries.set(key, { expiresAt, timerId });
}

function onScanSuccess(text) {
  const detectedQrText = String(text ?? "");
  cancelScannedQrAbsenceTimer();
  lastDetectedQrText = detectedQrText;
  const isDebounced = isScannedQrWithinDebounce(detectedQrText);
  if (isDebounced) rememberScannedQrForDebounce(detectedQrText);
  if (isProcessingScan || isDebounced) return;
  activeScannedQrText = detectedQrText;
  rememberScannedQrForDebounce(activeScannedQrText);
  isProcessingScan = true;
  const requestGeneration = ++scanRequestGeneration;
  preparePaymentScanAudio();
  document.getElementById("paymentScanResult").hidden = true;
  document.getElementById("paymentScanResult").closest(".camera-wrapper")
    ?.classList.remove("has-scan-result");
  showScanProcessing();
  const eventContext = {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    scanGeneration: requestGeneration,
  };
  stopLiveScanner(false)
    .then(() => processScannedText(text, eventContext))
    .catch((error) => {
      console.error("Could not process the scanned QR code.", error);
      if (requestGeneration !== scanRequestGeneration) return;
      if (!showPaymentScanFeedback({
        kind: "error",
        title: "paymentScanFailed",
        message: "paymentScanFailed",
      }, requestGeneration)) {
        hideScanProcessing();
        showToast(translations[currentLang].paymentScanFailed, "error");
      }
    })
    .finally(() => {
      if (requestGeneration !== scanRequestGeneration) return;
      if (!paymentFeedbackTimer) {
        hideScanProcessing();
        isProcessingScan = false;
        rememberScannedQrForDebounce(activeScannedQrText);
        activeScannedQrText = "";
        if (currentActiveViewId === "scanView") startLiveScanner();
      }
    });
}
function onScanError(err) {
  if (
    isProcessingScan ||
    currentActiveViewId !== "scanView" ||
    !isScannerRunning ||
    !lastDetectedQrText ||
    scanQrAbsenceTimer
  ) return;

  const absentQrText = lastDetectedQrText;
  scanQrAbsenceTimer = window.setTimeout(() => {
    scanQrAbsenceTimer = 0;
    if (
      isProcessingScan ||
      currentActiveViewId !== "scanView" ||
      !isScannerRunning ||
      lastDetectedQrText !== absentQrText
    ) return;
    clearScannedQrDebounceEntry(absentQrText);
    lastDetectedQrText = "";
  }, SCAN_QR_ABSENCE_MS);
}

function runTutorialScanDemo() {
  if (
    typeof isFirstRunTutorialActive !== "function" ||
    !isFirstRunTutorialActive()
  )
    return;
  showToast(
    [
      translateText("tutorialSampleName"),
      translateText("tutorialNotSaved"),
    ].join(" · "),
    "info",
  );
  nextFirstRunTutorialStep();
}

function attendanceFeedback(
  event,
  fromNameSearch,
  offline = false,
  response = null,
) {
  const result = offline
    ? {
        kind: "queued",
        title: "offlineQueuedTitle",
        name: event.personName || "",
        message: "offlineScanQueued",
      }
    : response || {
        kind: "queued",
        title: "attendanceScanProcessing",
        name: event.personName || "",
      };
  const toast = showToast(
    offline
      ? translations[currentLang].offlineScanQueued
      : [
          result.name,
          translateText(result.title),
          translateText(result.message),
        ]
          .filter(Boolean)
          .join(" · "),
    offline ||
      result.kind === "queued" ||
      result.kind === "warn" ||
      result.kind === "closed"
      ? "info"
      : result.kind === "error"
        ? "error"
        : "success",
  );
  return toast;
}

function showAttendanceResult(result, fromNameSearch) {
  const message = [
    result?.name,
    result?.title ? translateText(result.title) : "",
    result?.message ? translateText(result.message) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  showToast(
    message || translations[currentLang].offlineSyncFailed,
    result?.success === false || result?.kind === "error" ? "error" : "info",
  );
}

function updateAttendanceToast(toast, result, event, fallbackMessage, type) {
  const message = result
    ? [
        result.name || event.personName,
        result.title ? translateText(result.title) : "",
        result.message ? translateText(result.message) : "",
      ]
        .filter(Boolean)
        .join(" · ") || fallbackMessage
    : fallbackMessage;
  if (!toast?.isConnected) return showToast(message, type);
  toast.dataset.message = message;
  toast.textContent = translateText(message);
  toast.classList.remove("success", "info", "error");
  toast.classList.add(type);
  return toast;
}

function applyAttendanceContext(context) {
  if (
    !context ||
    context.success !== true ||
    !context.settings ||
    !Array.isArray(context.attendance) ||
    !context.spreadsheetTimeZone ||
    !context.scriptTimeZone
  )
    return false;
  currentAttendanceContext = {
    ...context,
    email: String(currentUser?.email || "")
      .toLowerCase()
      .trim(),
    loadedAt: Date.now(),
  };
  persistAttendanceContextCache(currentAttendanceContext);
  return true;
}

function persistAttendanceContextCache(context) {
  if (
    typeof saveCachedApiResponse !== "function" ||
    typeof createApiCacheKey !== "function" ||
    !currentUser
  )
    return;
  saveCachedApiResponse(
    createApiCacheKey("get_attendance_context", {}),
    context,
  ).catch((error) => {
    console.error("Could not save the attendance context cache.", error);
  });
}

async function refreshAttendanceContext(force = false) {
  if (!currentUser) return null;
  if (
    !force &&
    currentAttendanceContext &&
    currentAttendanceContext.email ===
      String(currentUser.email).toLowerCase().trim() &&
    Date.now() - currentAttendanceContext.loadedAt < 30_000
  )
    return currentAttendanceContext;
  if (attendanceContextRefreshPromise) return attendanceContextRefreshPromise;
  attendanceContextRefreshPromise = (async () => {
    try {
      const result = await apiCall(
        "get_attendance_context",
        {},
        (freshResult) => {
          applyAttendanceContext(freshResult);
        },
      );
      applyAttendanceContext(result);
      return currentAttendanceContext;
    } catch (error) {
      console.warn("Could not refresh local attendance context.", error);
      if (currentActiveViewId === "scanView" && navigator.onLine)
        showToast(
          translations[currentLang].attendanceContextRefreshFailed,
          "info",
        );
      return currentAttendanceContext;
    } finally {
      attendanceContextRefreshPromise = null;
    }
  })();
  return attendanceContextRefreshPromise;
}

function zonedAttendanceParts(timestamp, timeZone) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(new Date(timestamp))
      .map((part) => [part.type, part.value]),
  );
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dateKey: `${values.year}-${values.month}-${values.day}`,
    day: weekdays[values.weekday],
    minute: Number(values.hour) * 60 + Number(values.minute),
    hour: Number(values.hour),
    minuteOfHour: Number(values.minute),
  };
}

function previousAttendanceDate(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return [
    previous.getUTCFullYear(),
    String(previous.getUTCMonth() + 1).padStart(2, "0"),
    String(previous.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function attendanceOccurrence(timestamp, context) {
  const parts = zonedAttendanceParts(timestamp, context.spreadsheetTimeZone);
  const settings = context.settings;
  const [startHour, startMinute] = settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = settings.endTime.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end <= start) end += 24 * 60;
  const allowedDays = Array.isArray(settings.allowedDays)
    ? settings.allowedDays
    : [];
  const candidates = [
    { dateKey: parts.dateKey, day: parts.day, minute: parts.minute },
    {
      dateKey: previousAttendanceDate(parts.dateKey),
      day: (parts.day + 6) % 7,
      minute: parts.minute + 24 * 60,
    },
  ];
  const occurrence = candidates.find(
    (candidate) =>
      allowedDays.includes(candidate.day) &&
      candidate.minute >= start &&
      candidate.minute <= end + 60,
  );
  return occurrence ? { ...occurrence, start, end } : null;
}

function formatAttendanceDuration(minutes) {
  if (minutes < 60) return `${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0
    ? `${hours} ساعة`
    : `${hours} ساعة و${remainder} دقيقة`;
}

function predictAttendanceResult(
  id,
  event,
  cachedPerson = null,
  contextOverride = null,
) {
  const context = contextOverride || currentAttendanceContext;
  if (!context || !context.settings) return null;
  const attendancePerson = context.attendance.find(
    (person) =>
      String(person.id) === String(id) ||
      String(person.qrId) === String(id) ||
      (cachedPerson && String(person.id) === String(cachedPerson.id)),
  );
  if (!attendancePerson && !cachedPerson && !event.personName) return null;
  const rosterPerson = cachedPerson || attendancePerson;
  const cachedName = rosterPerson ? rosterPerson.name : "";
  const personName = event.personName || cachedName;
  const timestamp = Date.parse(event.timestamp);
  if (!Number.isFinite(timestamp)) return null;
  const occurrence = attendanceOccurrence(timestamp, context);
  const localDate = zonedAttendanceParts(
    timestamp,
    context.spreadsheetTimeZone,
  ).dateKey;
  const sessionDate = occurrence ? occurrence.dateKey : localDate;
  const existing =
    sessionDate === context.sessionDate
      ? context.attendance.find(
          (person) =>
            String(person.id) === String(id) ||
            String(person.qrId) === String(id) ||
            (rosterPerson && String(person.id) === String(rosterPerson.id)),
        )
      : null;
  if (existing) {
    if (existing.checkedOut) {
      return {
        kind: "warn",
        title: "مسجّل حضور وانصراف!",
        name: personName,
        message: "تم رصد حضور وانصراف مسبقاً اليوم.",
      };
    }
    if (
      occurrence &&
      occurrence.minute >= occurrence.end - 30 &&
      occurrence.minute <= occurrence.end + 60
    ) {
      const checkoutTime = new Intl.DateTimeFormat("en-US", {
        timeZone: context.scriptTimeZone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(timestamp));
      existing.checkedOut = true;
      existing.checkoutTime = timestamp;
      if (!contextOverride) persistAttendanceContextCache(context);
      return {
        kind: "out",
        title: "تم تسجيل الانصراف!",
        name: personName,
        message: `وقت الانصراف: ${checkoutTime}`,
      };
    }
    return {
      kind: "warn",
      title: "مسجّل حضور بالفعل!",
      name: personName,
      message: "تم تسجيل الحضور اليوم.",
    };
  }
  if (!occurrence || occurrence.minute > occurrence.end) {
    return {
      kind: "closed",
      title: "النظام مغلق الآن!",
      name: "",
      message: "يستقبل التسجيل في المواعيد الرسمية فقط.",
    };
  }
  const scriptTime = zonedAttendanceParts(timestamp, context.scriptTimeZone);
  const checkinMinute = scriptTime.hour * 60 + scriptTime.minuteOfHour;
  const [startHour, startMinute] = context.settings.startTime
    .split(":")
    .map(Number);
  const deadline =
    startHour * 60 +
    startMinute +
    (Number(context.settings.acceptedDelay) || 0);
  const delay = Math.max(0, Math.ceil((checkinMinute - deadline) / 1));
  const result =
    delay > 0
      ? {
          kind: "late",
          title: "تم الحضور - متأخر",
          name: personName,
          message: `مقدار التأخير: ${formatAttendanceDuration(delay)}`,
        }
      : {
          kind: "success",
          title: "تم تسجيل الحضور بنجاح!",
          name: personName,
          message: "🎯 في الموعد المحدد",
        };
  context.attendance.push({
    id: rosterPerson ? rosterPerson.id : String(id),
    qrId: rosterPerson ? rosterPerson.qrId : String(id),
    name: personName,
    checkinTime: timestamp,
    checkoutTime: null,
    checkedOut: false,
  });
  if (!contextOverride) persistAttendanceContextCache(context);
  return result;
}

async function processAttendanceId(
  rawId,
  fromNameSearch = false,
  personName = "",
  eventContext = {},
) {
  if (!currentUser || (navigator.onLine && !googleIdToken)) {
    const result = {
      kind: "error",
      title: "Sign-in required",
      message: "offlineNeedsLogin",
    };
    if (!showPaymentScanFeedback(result, eventContext.scanGeneration))
      showAttendanceResult(result, fromNameSearch);
    return;
  }
  const id = String(rawId);
  const event = {
    eventId: eventContext.eventId || crypto.randomUUID(),
    timestamp: eventContext.timestamp || new Date().toISOString(),
    personName,
    scanGeneration: eventContext.scanGeneration,
  };
  if (
    typeof isFirstRunTutorialActive === "function" &&
    isFirstRunTutorialActive()
  ) {
    let cachedPerson = null;
    try {
      const roster = await getCachedRoster();
      cachedPerson =
        roster.find(
          (person) =>
            String(person.id).trim() === id ||
            String(person.qrId || "").trim() === id,
        ) || null;
      if (cachedPerson && !event.personName)
        event.personName = cachedPerson.name;
    } catch (error) {
      console.warn(
        "Could not read the saved attendee name for the tutorial demo.",
        error,
      );
    }
    const simulatedContext = currentAttendanceContext
      ? {
          ...currentAttendanceContext,
          settings: { ...currentAttendanceContext.settings },
          attendance: currentAttendanceContext.attendance.map((person) => ({
            ...person,
          })),
        }
      : null;
    const result = simulatedContext
      ? predictAttendanceResult(id, event, cachedPerson, simulatedContext)
      : null;
    showToast(
      [
        event.personName || result?.name || "",
        result?.title ? translateText(result.title) : "",
        result?.message ? translateText(result.message) : "",
        translateText("tutorialNotSaved"),
      ]
        .filter(Boolean)
        .join(" · "),
      "info",
    );
    if (tutorialHighlightedTarget?.id === "tutorialScanDemoButton") {
      nextFirstRunTutorialStep();
    }
    return;
  }
  if (navigator.onLine) {
    let cachedPerson = null;
    try {
      const roster = await getCachedRoster();
      cachedPerson =
        roster.find(
          (person) =>
            String(person.id).trim() === id ||
            String(person.qrId || "").trim() === id,
        ) || null;
      if (cachedPerson && !event.personName)
        event.personName = cachedPerson.name;
      if (!fromNameSearch && currentActiveViewId === "scanView")
        showScanProcessing(event.personName);
    } catch (error) {
      console.warn("Could not read the saved attendee name.", error);
    }
    currentAttendanceEventId = event.eventId;
    const toast = isLaptopScanMode &&
        !fromNameSearch &&
        currentActiveViewId === "scanView"
      ? null
      : showToast(
          [event.personName, translations[currentLang].attendanceScanProcessing]
            .filter(Boolean)
            .join(" · "),
          "info",
        );
    try {
      const result = await apiCall("scan", { id });
      if (!result || typeof result !== "object") {
        throw new Error("The attendance service returned an invalid response.");
      }
      const attendanceResult =
        result.success === false && !result.kind
          ? { ...result, kind: "error" }
          : result;
      const type =
        attendanceResult.success === false || attendanceResult.kind === "error"
          ? "error"
          : attendanceResult.kind === "warn" ||
              attendanceResult.kind === "closed"
            ? "info"
            : "success";
      const scanFeedbackShown = showPaymentScanFeedback(
        attendanceResult,
        event.scanGeneration,
      );
      if (!scanFeedbackShown) {
        updateAttendanceToast(
          toast,
          attendanceResult,
          event,
          translations[currentLang].offlineSyncFailed,
          type,
        );
      }
      if (currentAttendanceEventId === event.eventId) {
        refreshAttendanceContext(true);
      }
    } catch (error) {
      console.error("Could not submit attendance scan.", error);
      if (currentAttendanceEventId === event.eventId)
        refreshAttendanceContext(true);
      if (!showPaymentScanFeedback({
          kind: "error",
          title: "Connection error.",
          message: "Connection error.",
          name: event.personName,
        }, event.scanGeneration)) {
          playPaymentScanTone({ kind: "error" });
        updateAttendanceToast(toast, null, event, "Connection error.", "error");
      }
    }
    return;
  }
  let offlinePersonName = personName || event.personName;
  if (!offlinePersonName) {
    try {
      const roster = await getCachedRoster();
      const cachedPerson = roster.find(
        (person) =>
          String(person.id).trim() === id ||
          String(person.qrId || "").trim() === id,
      );
      if (cachedPerson) offlinePersonName = cachedPerson.name;
      if (!fromNameSearch && currentActiveViewId === "scanView")
        showScanProcessing(offlinePersonName);
    } catch (error) {
      console.warn("Could not read the saved attendee name for offline scan.", error);
    }
  }
  try {
    const queuedEvent = await queueOfflineEvent({
      type: "scan",
      qrText: id,
      personName: offlinePersonName,
      eventId: event.eventId,
      timestamp: event.timestamp,
    });
    currentAttendanceEventId = queuedEvent.eventId;
      if (!showPaymentScanFeedback({
          kind: "queued",
          title: "attendanceScanProcessing",
          name: queuedEvent.personName,
        }, event.scanGeneration)) {
        attendanceFeedback(queuedEvent, fromNameSearch, true);
      }
  } catch (error) {
    const result = {
      kind: "error",
      title: "Error",
      message: "offlineStorageError",
    };
    if (!showPaymentScanFeedback(result, event.scanGeneration))
      showAttendanceResult(result, fromNameSearch);
  }
}

async function processScannedText(text, eventContext = {}) {
  var id = extractId(text);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
    if (showPaymentScanFeedback(
      { kind: "error", title: "paymentScanFailed" },
      eventContext.scanGeneration,
    ))
      return;
    playPaymentScanTone({ kind: "error" });
    showToast(
      [
        translateText("Invalid Code"),
        translateText("Make sure to scan a valid card"),
      ].join(" · "),
      "error",
    );
    return;
  }
  if (!currentUser || (navigator.onLine && !googleIdToken)) {
    if (!showPaymentScanFeedback({
      kind: "error",
      title: "Sign-in required",
      message: "offlineNeedsLogin",
    }, eventContext.scanGeneration)) showToast(translateText("offlineNeedsLogin"), "error");
    return;
  }
  await processAttendanceId(id, false, "", eventContext);
}

async function processDirectAttendance(
  rawId,
  fromNameSearch = false,
  personName = "",
) {
  return processAttendanceId(rawId, fromNameSearch, personName, {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  });
}

function renderNameSearchResults(result, isOffline) {
  const results = document.getElementById("searchResults");
  results.replaceChildren();
  if (!result || result.status === "no_match" || result.status === "error") {
    const empty = document.createElement("div");
    empty.className = "search-empty";
    empty.textContent = translateText("noSearchMatches");
    results.appendChild(empty);
    return;
  }
  if (isOffline) {
    const note = document.createElement("div");
    note.className = "search-suggestions-heading";
    note.dataset.translationKey = "offlineSearchResults";
    note.textContent = translateText("offlineSearchResults");
    results.appendChild(note);
  }
  if (result.status === "exact_match") {
    processDirectAttendance(result.id, true, result.name || "");
    return;
  }
  if (result.status === "suggestions" && Array.isArray(result.matches)) {
    const heading = document.createElement("div");
    heading.className = "search-suggestions-heading";
    heading.dataset.translationKey = "searchSuggestions";
    heading.textContent = "💡 " + translateText("searchSuggestions");
    results.appendChild(heading);
    result.matches.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "suggestion-btn";
      const icon = document.createElement("i");
      icon.className = "fa-solid fa-user";
      const label = document.createElement("span");
      label.textContent = item.name;
      button.append(icon, label);
      button.onclick = () => processDirectAttendance(item.id, true, item.name);
      results.appendChild(button);
    });
  }
}

async function executeSearch() {
  var name = document.getElementById("searchNameInput").value.trim();
  var resDiv = document.getElementById("searchResults");
  if (!name) {
    showToast("⚠️ Please enter a name", "error");
    return;
  }
  if (isNameSearchRunning) return;
  isNameSearchRunning = true;
  const searchButton = document.getElementById("btnSearch");
  searchButton.disabled = true;
  let finishOfflineSearch = null;
  try {
    if (!navigator.onLine) {
      finishOfflineSearch = beginUserActionRequest();
      showSearchLoader(resDiv);
      const roster = await getCachedRoster();
      if (!roster.length) {
        resDiv.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "search-empty";
        empty.textContent = translateText("offlineSearchNoCache");
        resDiv.appendChild(empty);
        return;
      }
      renderNameSearchResults(searchCachedRoster(roster, name), true);
    } else {
      showSearchLoader(resDiv);
      const response = await apiCall(
        "search",
        { name: name },
        (freshResponse) => {
          if (
            currentActiveViewId === "searchView" &&
            document.getElementById("searchNameInput").value.trim() === name &&
            freshResponse &&
            freshResponse.success !== false
          ) {
            renderNameSearchResults(freshResponse, false);
          }
        },
      );
      if (response && response.success === false) {
        resDiv.replaceChildren();
        showToast(response.message || "Error", "error");
        return;
      }
      renderNameSearchResults(response, false);
    }
  } catch (err) {
    if (navigator.onLine) {
      try {
        const roster = await getCachedRoster();
        if (roster.length) {
          renderNameSearchResults(searchCachedRoster(roster, name), true);
          return;
        }
      } catch (cacheError) {
        showToast(translations[currentLang].offlineSearchCacheFailed, "info");
      }
    }
    resDiv.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "search-empty";
    empty.textContent = navigator.onLine
      ? "❌ Error during search"
      : translateText("offlineSearchNoCache");
    resDiv.appendChild(empty);
    if (navigator.onLine) showToast("❌ Error during search", "error");
  } finally {
    isNameSearchRunning = false;
    searchButton.disabled = false;
    if (finishOfflineSearch) finishOfflineSearch();
    if (currentActiveViewId === "searchView") {
      addSearchAgainButton(resDiv, document.getElementById("searchNameInput"));
    }
  }
}

function runTutorialSearchDemo() {
  if (
    typeof isFirstRunTutorialActive !== "function" ||
    !isFirstRunTutorialActive()
  )
    return;
  showTutorialSearchPreview("searchNameInput", "searchResults");
  showToast(
    [
      translateText("tutorialSampleName"),
      translateText("tutorialNotSaved"),
    ].join(" · "),
    "info",
  );
  nextFirstRunTutorialStep();
}

function renderCardShareResults(res, resDiv) {
  if (res && res.success === false) {
    resDiv.replaceChildren();
    showToast(res.message || "Error", "error");
    return;
  }
  resDiv.replaceChildren();
  if (res && res.status === "success" && Array.isArray(res.matches)) {
    res.matches.forEach((item) => {
      const cardBox = document.createElement("button");
      cardBox.type = "button";
      cardBox.className = "card-result";
      cardBox.dataset.onlineOnly = "";
      cardBox.style.cssText =
        "background:var(--chip-bg); backdrop-filter:blur(15px); border:1.5px solid var(--card-border); padding:14px; border-radius:16px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition: all 0.2s;";

      const statusText = item.isNew
        ? translations[currentLang].notShared
        : translations[currentLang].alreadyShared;
      const statusColor = item.isNew ? "#f59e0b" : "#16a34a";

      const nameLabel = document.createElement("div");
      nameLabel.className = "card-result-name";
      nameLabel.textContent = "👤 " + item.name;
      const statusLabel = document.createElement("div");
      statusLabel.className = "card-result-status";
      statusLabel.dataset.i18nKey = item.isNew ? "notShared" : "alreadyShared";
      statusLabel.style.color = statusColor;
      statusLabel.textContent = statusText;
      cardBox.append(nameLabel, statusLabel);
      cardBox.onclick = () =>
        openCardPreview(
          item.fileId,
          item.driveUrl,
          item.name,
          item.phone,
          item.id,
        );
      resDiv.appendChild(cardBox);
    });
    updateOnlineOnlyControls();
  } else {
    const empty = document.createElement("div");
    empty.className = "search-empty";
    empty.dataset.i18nKey = "noCardsFound";
    empty.textContent = "❌ " + translateText("No cards found");
    resDiv.appendChild(empty);
  }
}

// Card Share Search with Visible Tech Loader -> Clicking opens Preview View
async function executeCardSearch() {
  var name = document.getElementById("shareNameInput").value.trim();
  var resDiv = document.getElementById("shareResults");
  if (!name) {
    showToast("⚠️ Please enter a servant name", "error");
    return;
  }
  if (!navigator.onLine) {
    showToast(translateText("searchRequiresInternet"), "info");
    return;
  }

  if (isCardSearchRunning) return;
  isCardSearchRunning = true;
  const searchButton = document.querySelector("#cardShareView .btn");
  searchButton.disabled = true;
  searchButton.dataset.busy = "true";
  showSearchLoader(resDiv);
  try {
    const payload = {
      name: name,
      filter: document.getElementById("cardShareFilter").value,
    };
    const res = await apiCall("search_card_share", payload, (freshResponse) => {
      if (
        currentActiveViewId === "cardShareView" &&
        document.getElementById("shareNameInput").value.trim() ===
          payload.name &&
        document.getElementById("cardShareFilter").value === payload.filter
      )
        renderCardShareResults(freshResponse, resDiv);
    });
    renderCardShareResults(res, resDiv);
  } catch (e) {
    resDiv.innerHTML = "";
    showToast("❌ Search error", "error");
  } finally {
    isCardSearchRunning = false;
    delete searchButton.dataset.busy;
    searchButton.disabled = !navigator.onLine;
    if (currentActiveViewId === "cardShareView") {
      addSearchAgainButton(resDiv, document.getElementById("shareNameInput"));
    }
  }
}
