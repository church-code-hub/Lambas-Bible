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

