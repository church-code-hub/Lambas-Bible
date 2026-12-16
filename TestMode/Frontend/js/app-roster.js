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

