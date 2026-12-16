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

