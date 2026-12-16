function openCardPreview(fileId, driveUrl, studentName, phone = "", id = "") {
  activePreviewCard = {
    id: String(id || ""),
    fileId: fileId,
    driveUrl: driveUrl,
    name: studentName,
    phone: phone || "",
  };
  document.getElementById("previewStudentName").innerText = studentName;
  document.getElementById("whatsAppQrPhone").value = phone || "";

  const fetchUrl = resolveHighQualityDriveImageUrl(driveUrl);

  document.getElementById("previewCardImg").src = fetchUrl;
  showView("cardPreviewView");
}

function resolveHighQualityDriveImageUrl(driveUrl) {
  if (!driveUrl) return driveUrl;
  const matchId =
    driveUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
    driveUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
    (driveUrl.match(/id=([a-zA-Z0-9_-]+)/) &&
      driveUrl.match(/id=([a-zA-Z0-9_-]+)/));
  if (matchId && matchId[1]) {
    return (
      "https://lh3.googleusercontent.com/d/" +
      matchId[1] +
      "?authuser=0&sz=w2000"
    );
  }
  return driveUrl;
}

function shareCurrentCardImage() {
  openCardWhatsApp();
}

function getPreviewCardImageBlob() {
  const image = document.getElementById("previewCardImg");
  if (!image.complete || !image.naturalWidth || !image.naturalHeight) {
    throw new Error(translations[currentLang].whatsAppImageShareFailed);
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(translations[currentLang].whatsAppImageShareFailed);
  context.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error(translations[currentLang].whatsAppImageShareFailed));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

function downloadPreviewCardImage(blob) {
  const name = String(activePreviewCard.name || "qr-card")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim() || "qr-card";
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `${name}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

async function openCardWhatsApp() {
  const prefix = localStorage.getItem("whatsapp_message_prefix") || "";
  const suffix = localStorage.getItem("whatsapp_message_suffix") || "";
  const firstName =
    String(activePreviewCard.name || "").trim().split(/\s+/)[0] || "";
  const text = `${prefix}${firstName}${suffix}`.trim();
  try {
    const blob = await getPreviewCardImageBlob();
    const fileName = String(activePreviewCard.name || "qr-card")
      .replace(/[\\/:*?"<>|]+/g, " ")
      .trim() || "qr-card";
    const file = new File([blob], `${fileName}.png`, { type: "image/png" });
    const shareData = { files: [file], text };
    if (
      !navigator.share ||
      (navigator.canShare && !navigator.canShare(shareData))
    ) {
      downloadPreviewCardImage(blob);
      showToast(translations[currentLang].whatsAppImageShareUnavailable, "info");
      return;
    }
    await navigator.share(shareData);
  } catch (error) {
    if (error.name === "AbortError") return;
    showToast(
      error.message || translations[currentLang].whatsAppImageShareFailed,
      "error",
    );
  }
}

function openCurrentCardDrive() {
  if (activePreviewCard.driveUrl) {
    window.open(activePreviewCard.driveUrl, "_blank");
  } else {
    showToast("⚠️ Link unavailable", "error");
  }
}

async function submitNewStudent() {
  var name = document.getElementById("newStudentName").value.trim();
  const phone = document.getElementById("newStudentPhone").value.trim();
  const birthdate = document.getElementById("newStudentBirthdate").value;
  const attendIfOpen = document.getElementById("attendNewStudent").checked;
  const whatsappOptIn = document.getElementById("newStudentWhatsAppOptIn").checked;
  const submitButton = document.getElementById("btnAddStudent");
  if (submitButton.disabled) return;
  if (!name) {
    showToast("Please enter servant name", "error");
    return;
  }
  if (phone && !/^[+0-9().\-\s]+$/.test(phone)) {
    showToast(translations[currentLang].phoneNumberInvalid, "error");
    return;
  }
  if (whatsappOptIn && !phone) {
    showToast(translations[currentLang].whatsAppOptInPhoneRequired, "error");
    document.getElementById("newStudentPhone").focus();
    return;
  }
  if (
    typeof isFirstRunTutorialActive === "function" &&
    isFirstRunTutorialActive()
  ) {
    document.getElementById("newStudentName").value = "";
    showToast(`${name} · ${translateText("tutorialNotSaved")}`, "info");
    return;
  }
  submitButton.disabled = true;
  submitButton.setAttribute("aria-busy", "true");
  const showQueuedResult = () => {
    const resultContainer = document.getElementById("addResult");
    resultContainer.replaceChildren();
    const status = document.createElement("p");
    status.className = "offline-add-queued-result";
    status.dataset.personName = name;
    status.dataset.attendIfOpen = String(attendIfOpen);
    status.textContent = [
      name,
      translations[currentLang].offlineAddQueued,
      attendIfOpen
        ? translations[currentLang].offlineAttendYes
        : translations[currentLang].offlineAttendNo,
    ].join(" · ");
    resultContainer.appendChild(status);
    document.getElementById("newStudentName").value = "";
    document.getElementById("newStudentPhone").value = "";
    document.getElementById("newStudentBirthdate").value = "";
    document.getElementById("newStudentWhatsAppOptIn").checked = false;
    showToast(translations[currentLang].offlineAddQueued, "info");
  };
  const showAddedResult = (result = null) => {
    const resultContainer = document.getElementById("addResult");
    resultContainer.replaceChildren();
    const status = document.createElement("p");
    status.style.color = result?.cardGenerationFailed ? "#d97706" : "#16a34a";
    status.style.fontWeight = "bold";
    status.dataset.message = result?.cardGenerationFailed
      ? "card generation failed"
      : "Servant created successfully!";
    status.textContent = translateText(status.dataset.message);
    resultContainer.appendChild(status);
    if (result?.cardGenerationFailed && result.id) {
      const retryButton = document.createElement("button");
      retryButton.type = "button";
      retryButton.className = "btn secondary card-generation-retry";
      retryButton.dataset.onlineOnly = "";
      retryButton.textContent = translations[currentLang].retryCardGeneration;
      retryButton.addEventListener("click", () =>
        retryServantCard(result.id, retryButton, status),
      );
      resultContainer.appendChild(retryButton);
    }
    if (result?.driveUrl) {
      const link = document.createElement("a");
      link.href = result.driveUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "btn";
      link.style.marginTop = "10px";
      link.innerHTML =
        '<i class="fa-solid fa-folder-open" aria-hidden="true"></i> ';
      link.dataset.message = "Open Card in Drive";
      link.append(document.createTextNode(translateText(link.dataset.message)));
      resultContainer.appendChild(link);
    }
    document.getElementById("newStudentName").value = "";
    document.getElementById("newStudentPhone").value = "";
    document.getElementById("newStudentBirthdate").value = "";
    document.getElementById("newStudentWhatsAppOptIn").checked = false;
  };
  try {
    if (!currentUser || (navigator.onLine && !googleIdToken))
      throw new Error("Offline actions require a signed-in account.");
    if (!navigator.onLine) {
      await queueOfflineEvent({
        type: "add_student",
        name: name,
        phone,
        birthdate,
        attendIfOpen: attendIfOpen,
        whatsappOptIn,
      });
      showQueuedResult();
      return;
    }

    const event = {
      type: "add_student",
      name,
      phone,
      birthdate,
      attendIfOpen,
      whatsappOptIn,
      eventId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    const resultContainer = document.getElementById("addResult");
    resultContainer.replaceChildren();
    const status = document.createElement("p");
    status.dataset.message = "savingServant";
    status.textContent = translations[currentLang].savingServant;
    resultContainer.appendChild(status);
    await enqueueOnlineEventForSync(event)
      .then((result) => {
        if (result && result.success === false) {
          const message =
            result.code === "DUPLICATE_NAME"
              ? `${translateText("duplicate attendee: ")}${result.name} (#${result.id})`
              : result.message || translations[currentLang].offlineSyncFailed;
          showToast(message, "error");
          if (currentActiveViewId === "addView") {
            const status = document.querySelector("#addResult p");
            if (status) {
              status.dataset.message = result.message || "Failed";
              status.textContent = message;
              status.style.color = "#ef4444";
            }
          }
          return;
        }
        if (result && result.success) {
          showToast(
            `${name} · ${translateText("Servant created successfully!")}`,
            "success",
          );
          if (typeof refreshAttendanceContext === "function")
            refreshAttendanceContext();
          if (currentActiveViewId === "addView") showAddedResult(result);
          if (result.cardGenerationFailed) {
            showToast(translateText("card generation failed"), "info");
          }
          if (result.whatsapp?.success) {
            showToast(translations[currentLang].whatsAppQrSent, "success");
          } else if (
            result.whatsapp?.skipped &&
            result.whatsapp.code === "WHATSAPP_OPT_IN_REQUIRED"
          ) {
            showToast(
              translations[currentLang].whatsAppQrConsentRequired,
              "info",
            );
          } else if (result.whatsapp) {
            showToast(
              result.whatsapp.message ||
                translations[currentLang].whatsAppQrNotSent,
              "error",
            );
          }
        } else if (!result) {
          const pendingStatus = document.querySelector("#addResult p");
          if (pendingStatus) {
            pendingStatus.dataset.message = "offlineAddQueued";
            pendingStatus.textContent = translations[currentLang].offlineAddQueued;
          }
          showToast(translations[currentLang].offlineAddQueued, "info");
        }
      })
      .catch((error) => {
        console.error(
          "Could not save the new student for background sync.",
          error,
        );
        const status = document.querySelector("#addResult p");
        if (status) {
          status.dataset.message = "offlineStorageError";
          status.textContent = translations[currentLang].offlineStorageError;
          status.style.color = "#ef4444";
        }
        showToast(translations[currentLang].offlineStorageError, "error");
      });
  } catch (e) {
    hideLoader();
    showToast(
      navigator.onLine
        ? "Server connection error"
        : translations[currentLang].offlineStorageError,
      "error",
    );
  } finally {
    submitButton.disabled = false;
    submitButton.removeAttribute("aria-busy");
  }
}

async function sendCurrentQrCardWhatsApp() {
  const phone = document.getElementById("whatsAppQrPhone").value.trim();
  if (!activePreviewCard.id) {
    showToast(translations[currentLang].whatsAppQrFailed, "error");
    return;
  }
  if (!phone) {
    showToast(translations[currentLang].phoneNumberMissing, "error");
    document.getElementById("whatsAppQrPhone").focus();
    return;
  }
  const button = document.querySelector(
    "#cardPreviewView button[onclick='sendCurrentQrCardWhatsApp()']",
  );
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    const result = await apiCall("send_whatsapp_qr", {
      id: activePreviewCard.id,
      phone,
    });
    if (!result?.success) {
      throw new Error(
        result?.message || translations[currentLang].whatsAppQrFailed,
      );
    }
    activePreviewCard.phone = phone;
    showToast(translations[currentLang].whatsAppQrSent, "success");
  } catch (error) {
    showToast(error.message || translations[currentLang].whatsAppQrFailed, "error");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

async function sendQrCardsToAllServants() {
  if (
    !confirm(translations[currentLang].confirmSendQrToAll)
  ) return;
  const button = document.querySelector(
    "#cardShareView button[onclick='sendQrCardsToAllServants()']",
  );
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  let offset = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  try {
    do {
      const result = await apiCall("send_whatsapp_qr_all", { offset });
      if (!result?.success) {
        throw new Error(
          result?.message || translations[currentLang].whatsAppQrFailed,
        );
      }
      sent += Number(result.sent) || 0;
      failed += Number(result.failed) || 0;
      skipped += Number(result.skipped) || 0;
      offset = Number(result.nextOffset) || 0;
      if (result.complete) break;
    } while (true);
    showToast(
      translations[currentLang].whatsAppBulkResult
        .replace("{sent}", String(sent))
        .replace("{failed}", String(failed))
        .replace("{skipped}", String(skipped)),
      failed ? "info" : "success",
      9000,
    );
  } catch (error) {
    showToast(error.message || translations[currentLang].whatsAppQrFailed, "error");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function runTutorialAddDemo() {
  if (
    typeof isFirstRunTutorialActive !== "function" ||
    !isFirstRunTutorialActive()
  )
    return;
  showTutorialSearchPreview("newStudentName", "addResult");
  showToast(
    [
      translateText("tutorialSampleName"),
      translateText("tutorialNotSaved"),
    ].join(" · "),
    "info",
  );
  nextFirstRunTutorialStep();
}

async function retryServantCard(id, button, status) {
  button.disabled = true;
  showLoader("Generating the servant card...");
  try {
    const result = await apiCall("generate_student_card", { id: id });
    if (!result || !result.success || !result.driveUrl) {
      throw new Error(
        result && result.message
          ? result.message
          : translations[currentLang].cardGenerationFailed,
      );
    }
    status.textContent = translateText("Servant created successfully!");
    status.dataset.message = "Servant created successfully!";
    const link = document.createElement("a");
    link.href = result.driveUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "btn";
    link.style.marginTop = "10px";
    link.innerHTML =
      '<i class="fa-solid fa-folder-open" aria-hidden="true"></i> ';
    link.dataset.message = "Open Card in Drive";
    link.append(document.createTextNode(translateText(link.dataset.message)));
    button.replaceWith(link);
    showToast(translations[currentLang].cardGenerationComplete, "success");
  } catch (error) {
    button.disabled = false;
    showToast(
      error.message || translations[currentLang].cardGenerationFailed,
      "error",
    );
  } finally {
    hideLoader();
  }
}

async function unlockAdminSettings() {
  var pw = document.getElementById("adminGatePassword").value.trim();
  if (!pw) {
    showToast("Please enter password", "error");
    return;
  }
  showLoader("Verifying...");
  try {
    const res = await apiCall("verify_settings_password", {
      password: pw,
    });
    hideLoader();
    if (!res || res.success === false) {
      throw new Error(res?.message || translations[currentLang].offlineSyncFailed);
    }
    if (res && res.valid) {
      verifiedPassword = pw;
      document.getElementById("adminGatePassword").value = "";
      resetPasswordVisibility("adminGatePassword");
      document.getElementById("adminSettingsLock").style.display = "none";
      document.getElementById("adminSettingsForm").style.display = "block";
      document.getElementById("cfgAdminName").value = currentUser.name || "";
      document.getElementById("cfgNewPassword").value = "";
      document.getElementById("newAdminEmail").value = "";
      document.getElementById("newAdminNameInput").value = "";
      captureAdminSettingsSnapshot();
      loadAdminsData();
    } else {
      showToast("❌ Incorrect password", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Verification error", "error");
  }
}

async function loadAdminsData() {
  try {
    const applyResult = (res) => {
      if (!res || !res.success || !Array.isArray(res.admins)) {
        throw new Error(
          res?.message || translations[currentLang].offlineSyncFailed,
        );
      }
      const container = document.getElementById("adminsListContainer");
      container.replaceChildren();
      res.admins.forEach((admin) => {
        const div = document.createElement("div");
        div.className = "admin-item";
        const details = document.createElement("div");
        const adminName = document.createElement("strong");
        adminName.textContent = admin.name;
        const email = document.createElement("span");
        email.style.cssText = "font-size:11px;color:var(--text-sub);";
        email.textContent = admin.email;
        details.append(adminName, document.createElement("br"), email);
        div.appendChild(details);
        if (!admin.isOwner) {
          const delBtn = document.createElement("button");
          delBtn.className = "admin-del-btn";
          delBtn.dataset.onlineOnly = "";
          delBtn.dataset.i18nKey = "Delete";
          delBtn.innerText = translateText("Delete");
          delBtn.onclick = () => deleteAdmin(admin.email);
          div.appendChild(delBtn);
        } else {
          const tag = document.createElement("span");
          tag.style.cssText =
            "font-size:11px; color:var(--accent-gold); font-weight:bold;";
          tag.className = "admin-owner-tag";
          tag.dataset.i18nKey = "Owner";
          tag.innerText = translateText("Owner");
          div.appendChild(tag);
        }
        container.appendChild(div);
      });
      updateOnlineOnlyControls();
    };
    const res = await apiCall("get_admins", {}, applyResult);
    applyResult(res);
  } catch (e) {
    showToast(e.message || translations[currentLang].offlineSyncFailed, "error");
  }
}

async function updateMyName() {
  var newName = document.getElementById("cfgAdminName").value.trim();
  if (!newName) {
    showToast("Please enter name", "error");
    return;
  }
  showLoader("Updating...");
  try {
    const res = await apiCall("update_admin_profile", {
      email: currentUser.email,
      name: newName,
      password: verifiedPassword,
    });
    hideLoader();
    if (res && res.success) {
      currentUser.name = newName;
      localStorage.setItem("app_user", JSON.stringify(currentUser));
      document.getElementById("uName").innerText = newName;
      updateAdminSettingsSnapshotField("name", newName);
      showToast(res.message, "success");
      if (!hasUnsavedSettingsChanges("adminSettingsView")) {
        showView("dashboardView");
      }
    } else {
      showToast(res.message || "Update failed", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Connection error", "error");
  }
}

async function addNewAdmin() {
  var email = document.getElementById("newAdminEmail").value.trim();
  var name = document.getElementById("newAdminNameInput").value.trim();
  if (!email) {
    showToast("Please enter email", "error");
    return;
  }
  showLoader("Adding...");
  try {
    const res = await apiCall("add_admin", {
      email: email,
      name: name,
      password: verifiedPassword,
    });
    hideLoader();
    if (res && res.success) {
      showToast(res.message, "success");
      document.getElementById("newAdminEmail").value = "";
      document.getElementById("newAdminNameInput").value = "";
      loadAdminsData();
    } else {
      showToast(res.message || "Failed", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Error", "error");
  }
}

async function deleteAdmin(email) {
  if (!confirm(translateText("Are you sure you want to delete this admin?")))
    return;
  showLoader("Deleting...");
  try {
    const res = await apiCall("delete_admin", {
      email: email,
      password: verifiedPassword,
    });
    hideLoader();
    if (res && res.success) {
      showToast(res.message, "success");
      loadAdminsData();
    } else {
      showToast(res.message || "Failed", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Error", "error");
  }
}

async function saveAdminSettings() {
  var newPw = document.getElementById("cfgNewPassword").value.trim();
  if (!newPw) {
    showToast("⚠️ No new password entered", "info");
    return;
  }
  if (!/^\d{8,}$/.test(newPw)) {
    showToast(translations[currentLang].passwordDigitsMinimum, "error");
    document.getElementById("cfgNewPassword").focus();
    return;
  }
  showLoader("Saving...");
  try {
    const currentSet = await apiCall("get_settings");
    if (currentSet && currentSet.success) {
      var s = currentSet.settings;
      const res = await apiCall("save_settings", {
        password: verifiedPassword,
        startTime: s.startTime,
        endTime: s.endTime,
        acceptedDelay: s.acceptedDelay,
        newPassword: newPw,
        allowedDays: s.allowedDays,
      });
      hideLoader();
      if (res && res.success) {
        showToast("✅ Password changed successfully", "success");
        verifiedPassword = newPw;
        document.getElementById("cfgNewPassword").value = "";
        resetPasswordVisibility("cfgNewPassword");
        updateAdminSettingsSnapshotField("password", "");
        if (!hasUnsavedSettingsChanges("adminSettingsView")) {
          showView("dashboardView");
        }
      } else {
        showToast(res.message || "Failed", "error");
      }
    } else {
      throw new Error(
        currentSet?.message || translations[currentLang].offlineSyncFailed,
      );
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Error", "error");
  }
}

async function unlockScheduleSettings() {
  var pw = document.getElementById("scheduleGatePassword").value.trim();
  if (!pw) {
    showToast("Please enter password", "error");
    return;
  }
  showLoader("Verifying...");
  try {
    const res = await apiCall("verify_settings_password", {
      password: pw,
    });
    hideLoader();
    if (!res || res.success === false) {
      throw new Error(res?.message || translations[currentLang].offlineSyncFailed);
    }
    if (res && res.valid) {
      verifiedPassword = pw;
      document.getElementById("scheduleGatePassword").value = "";
      resetPasswordVisibility("scheduleGatePassword");
      document.getElementById("scheduleSettingsLock").style.display = "none";
      document.getElementById("scheduleSettingsForm").style.display = "block";
      loadScheduleSettingsData();
    } else {
      showToast("❌ Incorrect password", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Verification error", "error");
  }
}

async function loadScheduleSettingsData() {
  try {
    const applySettings = (res) => {
      if (!res || !res.success || !res.settings) {
        throw new Error(
          res?.message || translations[currentLang].offlineSyncFailed,
        );
      }
      if (
        scheduleSettingsSnapshot !== null &&
        getScheduleSettingsValues() !== scheduleSettingsSnapshot
      )
        return;
      var s = res.settings;
      document.getElementById("cfgStartTime").value = s.startTime;
      document.getElementById("cfgEndTime").value = s.endTime;
      document.getElementById("cfgAcceptedDelay").value = s.acceptedDelay;
      var days = s.allowedDays || [0, 1, 2, 3, 4, 5, 6];
      for (let d = 0; d <= 6; d++) {
        document.getElementById("day" + d).checked = days.includes(d);
      }
      captureScheduleSettingsSnapshot();
    };
    const res = await apiCall("get_settings", {}, applySettings);
    applySettings(res);
  } catch (e) {
    showToast(e.message || translations[currentLang].offlineSyncFailed, "error");
  }
}

async function saveScheduleSettings() {
  var allowedDays = [];
  for (let d = 0; d <= 6; d++) {
    if (document.getElementById("day" + d).checked) allowedDays.push(d);
  }
  showLoader("Saving schedule...");
  try {
    const res = await apiCall("save_settings", {
      password: verifiedPassword,
      startTime: document.getElementById("cfgStartTime").value,
      endTime: document.getElementById("cfgEndTime").value,
      acceptedDelay: document.getElementById("cfgAcceptedDelay").value,
      newPassword: "",
      allowedDays: allowedDays,
    });
    hideLoader();
    if (res && res.success) {
      showToast(res.message, "success");
      captureScheduleSettingsSnapshot();
      showView("dashboardView");
    } else {
      showToast(res.message || "Failed", "error");
    }
  } catch (e) {
    hideLoader();
    showToast(e.message || "Error", "error");
  }
}

function getScheduleSettingsValues() {
  const days = [];
  for (let day = 0; day <= 6; day++) {
    if (document.getElementById("day" + day).checked) days.push(day);
  }
  return JSON.stringify({
    startTime: document.getElementById("cfgStartTime").value,
    endTime: document.getElementById("cfgEndTime").value,
    acceptedDelay: document.getElementById("cfgAcceptedDelay").value,
    allowedDays: days,
  });
}

function captureScheduleSettingsSnapshot() {
  scheduleSettingsSnapshot = getScheduleSettingsValues();
}

function getAdminSettingsValues() {
  return {
    name: document.getElementById("cfgAdminName").value,
    password: document.getElementById("cfgNewPassword").value,
    newAdminEmail: document.getElementById("newAdminEmail").value,
    newAdminName: document.getElementById("newAdminNameInput").value,
  };
}

function captureAdminSettingsSnapshot() {
  adminSettingsSnapshot = JSON.stringify(getAdminSettingsValues());
}

function updateAdminSettingsSnapshotField(field, value) {
  if (adminSettingsSnapshot === null) return;
  const snapshot = JSON.parse(adminSettingsSnapshot);
  snapshot[field] = value;
  adminSettingsSnapshot = JSON.stringify(snapshot);
}

function hasUnsavedSettingsChanges(viewId) {
  if (viewId === "scheduleSettingsView") {
    return (
      scheduleSettingsSnapshot !== null &&
      getScheduleSettingsValues() !== scheduleSettingsSnapshot
    );
  }
  if (viewId === "adminSettingsView") {
    return (
      adminSettingsSnapshot !== null &&
      JSON.stringify(getAdminSettingsValues()) !== adminSettingsSnapshot
    );
  }
  return false;
}

function discardSettingsChanges(viewId) {
  if (viewId === "adminSettingsView") {
    document.getElementById("cfgAdminName").value = currentUser.name || "";
    document.getElementById("cfgNewPassword").value = "";
    document.getElementById("newAdminEmail").value = "";
    document.getElementById("newAdminNameInput").value = "";
    resetPasswordVisibility("cfgNewPassword");
    adminSettingsSnapshot = null;
  } else if (viewId === "scheduleSettingsView") {
    scheduleSettingsSnapshot = null;
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  });
}
