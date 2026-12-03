const ANALYTICS_MAX_RANGE_DAYS = 366;
const ANALYTICS_DRILLDOWN_PAGE_SIZE = 25;
const ANALYTICS_DRILLDOWN_COLUMNS = {
  attendance: [
    ["date", "analyticsDrilldownColumnDate"],
    ["id", "analyticsDrilldownColumnId"],
    ["name", "analyticsDrilldownColumnName"],
    ["mark", "analyticsDrilldownColumnMark"],
    ["state", "analyticsDrilldownColumnState"],
  ],
  delays: [
    ["date", "analyticsDrilldownColumnDate"],
    ["name", "analyticsDrilldownColumnName"],
    ["delayMinutes", "analyticsDrilldownColumnDelay"],
    ["recordedBy", "analyticsDrilldownColumnRecordedBy"],
  ],
  checkins: [
    ["date", "analyticsDrilldownColumnDate"],
    ["name", "analyticsDrilldownColumnName"],
    ["checkInAt", "analyticsDrilldownColumnCheckin"],
    ["checkedInBy", "analyticsDrilldownColumnCheckedInBy"],
    ["checkOutAt", "analyticsDrilldownColumnCheckout"],
    ["checkedOutBy", "analyticsDrilldownColumnCheckedOutBy"],
    ["delay", "analyticsDrilldownColumnDelay"],
    ["status", "analyticsDrilldownColumnStatus"],
  ],
  newRegistrations: [
    ["date", "analyticsDrilldownColumnDate"],
    ["name", "analyticsDrilldownColumnName"],
    ["recordedBy", "analyticsDrilldownColumnRecordedBy"],
    ["timestamp", "analyticsDrilldownColumnTimestamp"],
  ],
  emergencyCheckouts: [
    ["date", "analyticsDrilldownColumnDate"],
    ["name", "analyticsDrilldownColumnName"],
    ["checkOutAt", "analyticsDrilldownColumnCheckout"],
    ["reason", "analyticsDrilldownColumnReason"],
    ["recordedBy", "analyticsDrilldownColumnRecordedBy"],
  ],
  attendanceAudit: [
    ["date", "analyticsDrilldownColumnDate"],
    ["name", "analyticsDrilldownColumnName"],
    ["actionBy", "analyticsDrilldownColumnRecordedBy"],
    ["action", "analyticsDrilldownColumnAction"],
    ["details", "analyticsDrilldownColumnDetails"],
  ],
  rosterAudit: [
    ["date", "analyticsDrilldownColumnDate"],
    ["id", "analyticsDrilldownColumnId"],
    ["previousName", "analyticsDrilldownColumnPreviousName"],
    ["newName", "analyticsDrilldownColumnNewName"],
    ["updatedBy", "analyticsDrilldownColumnRecordedBy"],
  ],
};

let analyticsSummary = null;
let analyticsComparison = null;
let analyticsComparisonError = false;
let analyticsRequestGeneration = 0;
let analyticsDrilldownGeneration = 0;
let analyticsDrilldownState = null;
let analyticsDrilldownReturnFocus = null;
let analyticsDrilldownOwnerRequired = false;

function openAnalyticsDashboard() {
  if (!currentUser) return;
  const alreadyOpen = currentActiveViewId === "analyticsDashboardView";
  showView("analyticsDashboardView");
  if (alreadyOpen) loadAnalyticsDashboard();
}

function analyticsLocalDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function analyticsDefaultRange() {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 12);
  start.setDate(start.getDate() - 29);
  return {
    fromDate: analyticsLocalDate(start),
    toDate: analyticsLocalDate(end),
  };
}

function analyticsDateRangeIsValid(fromDate, toDate) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDate || "") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(toDate || "")
  ) return false;
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return false;
  if (
    new Date(from).toISOString().slice(0, 10) !== fromDate ||
    new Date(to).toISOString().slice(0, 10) !== toDate
  ) return false;
  const days = Math.floor((to - from) / 86400000) + 1;
  return days <= ANALYTICS_MAX_RANGE_DAYS &&
    to <= Date.parse(`${analyticsLocalDate(new Date())}T00:00:00Z`);
}

function analyticsPreviousRange(fromDate, toDate) {
  const from = new Date(`${fromDate}T12:00:00`);
  const length = Math.round((Date.parse(`${toDate}T00:00:00Z`) -
    Date.parse(`${fromDate}T00:00:00Z`)) / 86400000) + 1;
  const previousTo = new Date(from);
  previousTo.setDate(previousTo.getDate() - 1);
  const previousFrom = new Date(previousTo);
  previousFrom.setDate(previousFrom.getDate() - length + 1);
  return {
    fromDate: analyticsLocalDate(previousFrom),
    toDate: analyticsLocalDate(previousTo),
  };
}

function analyticsText(key) {
  return translations[currentLang][key] || key;
}

function analyticsSetStatus(message, isError = false) {
  const status = document.getElementById("analyticsStatus");
  if (!status) return;
  status.textContent = message || "";
  status.classList.toggle("is-error", isError);
}

async function loadAnalyticsDashboard() {
  const fromInput = document.getElementById("analyticsFromDate");
  const toInput = document.getElementById("analyticsToDate");
  if (!fromInput || !toInput) return;
  if (!fromInput.value || !toInput.value) {
    const defaults = analyticsDefaultRange();
    fromInput.value = defaults.fromDate;
    toInput.value = defaults.toDate;
  }
  const range = { fromDate: fromInput.value, toDate: toInput.value };
  if (!analyticsDateRangeIsValid(range.fromDate, range.toDate)) {
    analyticsSetStatus(analyticsText("analyticsDateRangeInvalid"), true);
    return;
  }

  const generation = ++analyticsRequestGeneration;
  const charts = document.getElementById("analyticsCharts");
  const kpis = document.getElementById("analyticsKpis");
  if (charts) charts.setAttribute("aria-busy", "true");
  if (kpis) kpis.replaceChildren();
  if (charts) charts.replaceChildren();
  analyticsSetStatus(analyticsText("analyticsLoading"));
  analyticsSummary = null;
  analyticsComparison = null;
  analyticsComparisonError = false;

  try {
    const summary = await apiCall("get_test_analytics_summary", range);
    if (!summary || summary.success !== true) {
      throw new Error(summary && summary.message
        ? summary.message
        : analyticsText("analyticsLoadError"));
    }
    if (!summary.summary || !Array.isArray(summary.series) ||
        !summary.availability) {
      throw new Error(analyticsText("analyticsMalformedResponse"));
    }
    let comparison = null;
    let comparisonError = false;
    if (document.getElementById("analyticsComparePrevious")?.checked) {
      const previousRange = analyticsPreviousRange(range.fromDate, range.toDate);
      try {
        comparison = await apiCall("get_test_analytics_summary", previousRange);
        if (!comparison || comparison.success !== true) comparisonError = true;
      } catch (error) {
        comparisonError = true;
      }
    }
    if (
      generation !== analyticsRequestGeneration ||
      currentActiveViewId !== "analyticsDashboardView"
    ) return;
    analyticsSummary = summary;
    analyticsComparison = comparison;
    analyticsComparisonError = comparisonError;
    renderAnalyticsDashboard();
    analyticsSetStatus(
      comparisonError
        ? analyticsText("analyticsComparisonUnavailable")
        : summary.series.length
          ? ""
          : analyticsText("analyticsNoData"),
    );
  } catch (error) {
    if (generation !== analyticsRequestGeneration) return;
    analyticsSetStatus(
      error && error.message
        ? error.message
        : analyticsText("analyticsLoadError"),
      true,
    );
  } finally {
    if (generation === analyticsRequestGeneration && charts) {
      charts.removeAttribute("aria-busy");
    }
  }
}

function applyAnalyticsFilters(event) {
  event?.preventDefault();
  loadAnalyticsDashboard();
}

function analyticsFormatNumber(value, maximumFractionDigits = 0) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return analyticsText("analyticsUnavailable");
  }
  return new Intl.NumberFormat(currentLang === "ar" ? "ar" : "en", {
    maximumFractionDigits,
  }).format(value);
}

function analyticsFormatDate(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return String(dateKey || "");
  return new Intl.DateTimeFormat(currentLang === "ar" ? "ar" : "en", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function analyticsAppendKpi(container, labelKey, value, suffix = "") {
  const card = document.createElement("article");
  card.className = "analytics-kpi-card";
  const label = document.createElement("span");
  label.className = "analytics-kpi-label";
  label.textContent = analyticsText(labelKey);
  const metric = document.createElement("strong");
  metric.className = "analytics-kpi-value";
  metric.textContent = value === null || value === undefined
    ? analyticsText("analyticsUnavailable")
    : `${analyticsFormatNumber(value, suffix ? 1 : 0)}${suffix}`;
  card.append(label, metric);
  container.appendChild(card);
}

function analyticsRenderKpis(summary) {
  const container = document.getElementById("analyticsKpis");
  if (!container) return;
  container.replaceChildren();
  const values = summary.summary || {};
  const availability = summary.availability || {};
  const metrics = [
    ["analyticsAttendanceRate", values.attendanceRate, "%"],
    ["analyticsSessions", values.sessionCount],
    ["analyticsEligibleObservations", values.eligibleObservations],
    ["analyticsPresent", values.present],
    ["analyticsAbsent", values.absent],
    ["analyticsLate", values.late],
    ["analyticsDelayMinutes", values.totalDelayMinutes],
    ["analyticsCheckins", values.checkinCount],
    ["analyticsRegistrations", availability.registrations ? values.registrationCount : null],
    ["analyticsCheckouts", availability.checkins ? values.checkoutCount : null],
    ["analyticsEmergencyCheckouts", availability.emergencyCheckouts ? values.emergencyCheckoutCount : null],
    ["analyticsAdminActivity", availability.adminActivity ? values.adminActivityCount : null],
  ];
  metrics.forEach(([label, value, suffix]) =>
    analyticsAppendKpi(container, label, value, suffix || ""),
  );
  if (analyticsComparison && analyticsComparison.summary) {
    const previousRate = analyticsComparison.summary.attendanceRate;
    const currentRate = values.attendanceRate;
    if (
      typeof previousRate === "number" &&
      typeof currentRate === "number"
    ) {
      const comparison = document.createElement("p");
      comparison.className = "analytics-comparison-note";
      const difference = Math.round((currentRate - previousRate) * 10) / 10;
      comparison.textContent =
        `${analyticsText("analyticsAttendanceRate")}: ` +
        `${difference > 0 ? "+" : ""}${analyticsFormatNumber(difference, 1)}% ` +
        analyticsText("analyticsComparedWithPrevious");
      container.appendChild(comparison);
    }
  }
}

function analyticsCreateEmptyNote(messageKey) {
  const note = document.createElement("p");
  note.className = "report-note analytics-empty-note";
  note.textContent = analyticsText(messageKey);
  return note;
}

function analyticsAppendChart({
  container,
  titleKey,
  metric,
  drilldownKind,
  maximum,
  series,
}) {
  const section = document.createElement("section");
  section.className = "analytics-chart-card";
  const heading = document.createElement("h3");
  heading.textContent = analyticsText(titleKey);
  section.appendChild(heading);
  const points = series.filter((point) =>
    typeof point[metric] === "number" && Number.isFinite(point[metric])
  );
  if (!points.length) {
    section.appendChild(analyticsCreateEmptyNote("analyticsNoData"));
    container.appendChild(section);
    return;
  }
  const maxValue = maximum || Math.max(...points.map((point) => point[metric]), 1);
  const bars = document.createElement("div");
  bars.className = "analytics-chart-bars";
  points.forEach((point) => {
    const value = point[metric];
    const bar = document.createElement("button");
    bar.type = "button";
    bar.className = "analytics-chart-bar";
    bar.setAttribute(
      "aria-label",
      `${analyticsFormatDate(point.date)}: ${analyticsFormatNumber(value, 1)}`,
    );
    bar.title = `${analyticsFormatDate(point.date)}: ${analyticsFormatNumber(value, 1)}`;
    const number = document.createElement("span");
    number.className = "analytics-chart-value";
    number.textContent = analyticsFormatNumber(value, 1);
    const track = document.createElement("span");
    track.className = "analytics-chart-track";
    const fill = document.createElement("span");
    fill.className = "analytics-chart-fill";
    const height = Math.max(3, Math.min(100, (value / maxValue) * 100));
    fill.style.height = `${height}%`;
    track.appendChild(fill);
    const label = document.createElement("span");
    label.className = "analytics-chart-date";
    label.textContent = analyticsFormatDate(point.date);
    bar.append(number, track, label);
    bar.addEventListener("click", () =>
      openAnalyticsDrilldown(drilldownKind, point.date, bar),
    );
    bars.appendChild(bar);
  });
  section.appendChild(bars);
  container.appendChild(section);
}

function analyticsAppendCheckinChart(container, series) {
  const section = document.createElement("section");
  section.className = "analytics-chart-card";
  const heading = document.createElement("h3");
  heading.textContent = analyticsText("analyticsCheckinTrend");
  section.appendChild(heading);
  const points = series.filter((point) =>
    typeof point.checkinCount === "number" &&
    typeof point.checkoutCount === "number"
  );
  if (!points.length) {
    section.appendChild(analyticsCreateEmptyNote("analyticsNoData"));
    container.appendChild(section);
    return;
  }
  const maxValue = Math.max(
    1,
    ...points.map((point) =>
      Math.max(point.checkinCount || 0, point.checkoutCount || 0),
    ),
  );
  const bars = document.createElement("div");
  bars.className = "analytics-chart-bars analytics-chart-bars-paired";
  points.forEach((point) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "analytics-chart-bar";
    button.setAttribute(
      "aria-label",
      `${analyticsFormatDate(point.date)}: ` +
        `${analyticsText("analyticsCheckins")} ${analyticsFormatNumber(point.checkinCount)}, ` +
        `${analyticsText("analyticsCheckouts")} ${analyticsFormatNumber(point.checkoutCount)}`,
    );
    const values = document.createElement("span");
    values.className = "analytics-chart-value";
    values.textContent =
      `${analyticsFormatNumber(point.checkinCount)} / ${analyticsFormatNumber(point.checkoutCount)}`;
    const track = document.createElement("span");
    track.className = "analytics-chart-track analytics-chart-pair";
    [["checkinCount", "checkin"], ["checkoutCount", "checkout"]].forEach(
      ([key, type]) => {
        const fill = document.createElement("span");
        fill.className = `analytics-chart-fill analytics-chart-fill-${type}`;
        const value = typeof point[key] === "number" ? point[key] : 0;
        fill.style.height = `${Math.max(3, Math.min(100, (value / maxValue) * 100))}%`;
        track.appendChild(fill);
      },
    );
    const label = document.createElement("span");
    label.className = "analytics-chart-date";
    label.textContent = analyticsFormatDate(point.date);
    button.append(values, track, label);
    button.addEventListener("click", () =>
      openAnalyticsDrilldown("checkins", point.date, button),
    );
    bars.appendChild(button);
  });
  section.appendChild(bars);
  const legend = document.createElement("p");
  legend.className = "analytics-chart-legend";
  legend.textContent =
    `${analyticsText("analyticsCheckins")} / ${analyticsText("analyticsCheckouts")}`;
  section.appendChild(legend);
  container.appendChild(section);
}

function analyticsAppendAdminActivityTable(container, activity) {
  const section = document.createElement("section");
  section.className = "analytics-chart-card analytics-admin-activity";
  const heading = document.createElement("h3");
  heading.textContent = analyticsText("analyticsAdminActivity");
  section.appendChild(heading);
  const note = document.createElement("p");
  note.className = "report-note";
  note.textContent = analyticsText("analyticsAdminActivityNote");
  section.appendChild(note);
  if (!activity || activity.complete !== true) {
    section.appendChild(analyticsCreateEmptyNote("analyticsUnavailable"));
    container.appendChild(section);
    return;
  }
  const columns = [
    ["displayName", "analyticsAdminName"],
    ["registrations", "analyticsAdminRegistrations"],
    ["checkins", "analyticsCheckins"],
    ["checkouts", "analyticsCheckouts"],
    ["emergencyCheckouts", "analyticsEmergencyCheckouts"],
    ["attendanceAuditActions", "analyticsAdminAttendanceActions"],
    ["rosterChanges", "analyticsAdminRosterChanges"],
    ["total", "analyticsAdminActivityTotal"],
  ];
  const entries = Array.isArray(activity.byDisplayName)
    ? activity.byDisplayName.slice()
    : [];
  if (activity.unattributed) {
    entries.push({
      ...activity.unattributed,
      displayName: analyticsText("analyticsUnattributed"),
    });
  }
  if (!entries.length) {
    section.appendChild(analyticsCreateEmptyNote("analyticsNoData"));
    container.appendChild(section);
    return;
  }
  const wrap = document.createElement("div");
  wrap.className = "analytics-table-wrap";
  const table = document.createElement("table");
  table.className = "analytics-data-table";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  columns.forEach(([, labelKey]) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = analyticsText(labelKey);
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  const tbody = document.createElement("tbody");
  entries.forEach((entry) => {
    const row = document.createElement("tr");
    columns.forEach(([key]) => {
      const cell = document.createElement("td");
      cell.textContent = key === "displayName"
        ? String(entry[key] || "")
        : analyticsFormatNumber(entry[key]);
      row.appendChild(cell);
    });
    tbody.appendChild(row);
  });
  table.append(thead, tbody);
  wrap.appendChild(table);
  section.appendChild(wrap);
  container.appendChild(section);
}

function renderAnalyticsDashboard() {
  if (!analyticsSummary) return;
  const charts = document.getElementById("analyticsCharts");
  if (!charts) return;
  analyticsRenderKpis(analyticsSummary);
  charts.replaceChildren();
  const series = Array.isArray(analyticsSummary.series)
    ? analyticsSummary.series
    : [];
  const availability = analyticsSummary.availability || {};
  if (availability.attendance && availability.checkins) {
    analyticsAppendChart({
      container: charts,
      titleKey: "analyticsAttendanceTrend",
      metric: "attendanceRate",
      drilldownKind: "attendance",
      maximum: 100,
      series,
    });
  }
  if (availability.delayDetails) {
    analyticsAppendChart({
      container: charts,
      titleKey: "analyticsDelaysTrend",
      metric: "totalDelayMinutes",
      drilldownKind: "delays",
      series,
    });
  }
  if (availability.registrations) {
    analyticsAppendChart({
      container: charts,
      titleKey: "analyticsRegistrationsTrend",
      metric: "registrationCount",
      drilldownKind: "newRegistrations",
      series,
    });
  }
  if (availability.checkins) analyticsAppendCheckinChart(charts, series);
  if (availability.emergencyCheckouts) {
    analyticsAppendChart({
      container: charts,
      titleKey: "analyticsEmergencyCheckouts",
      metric: "emergencyCheckoutCount",
      drilldownKind: "emergencyCheckouts",
      series,
    });
  }
  if (availability.adminActivity) {
    analyticsAppendChart({
      container: charts,
      titleKey: "analyticsAdminActivity",
      metric: "adminActivityCount",
      drilldownKind: "attendanceAudit",
      series,
    });
    analyticsAppendAdminActivityTable(charts, analyticsSummary.summary.adminActivity);
  }
  const exportDetails = document.getElementById("analyticsExportDetailsButton");
  if (exportDetails) {
    exportDetails.disabled = !analyticsDrilldownState?.rows?.length;
  }
  const exportSeries = document.getElementById("analyticsExportSeriesButton");
  if (exportSeries) exportSeries.disabled = !series.length;
}

function analyticsColumnKeyForValue(key, value) {
  if (key === "state") {
    const stateKeys = {
      onTime: "analyticsStateOnTime",
      late: "analyticsStateLate",
      absent: "analyticsStateAbsent",
    };
    return analyticsText(stateKeys[value] || "analyticsUnavailable");
  }
  return value === null || value === undefined ? "" : String(value);
}

async function openAnalyticsDrilldown(kind, date, trigger) {
  analyticsDrilldownReturnFocus = trigger || document.activeElement;
  analyticsDrilldownOwnerRequired = false;
  analyticsDrilldownState = {
    kind,
    date,
    key: "",
    page: 1,
    pageSize: ANALYTICS_DRILLDOWN_PAGE_SIZE,
    totalPages: 0,
    rows: [],
    available: null,
    total: 0,
  };
  const panel = document.getElementById("analyticsDrilldownPanel");
  const dateLabel = document.getElementById("analyticsDrilldownDate");
  if (panel) panel.hidden = false;
  document.getElementById("analyticsDrilldownTitle")?.focus();
  if (dateLabel) dateLabel.textContent = analyticsFormatDate(date);
  const query = document.getElementById("analyticsDrilldownQuery");
  if (query) query.value = "";
  await loadAnalyticsDrilldown();
}

async function loadAnalyticsDrilldown() {
  if (!analyticsDrilldownState) return;
  const state = analyticsDrilldownState;
  const generation = ++analyticsDrilldownGeneration;
  const status = document.getElementById("analyticsDrilldownStatus");
  const tableContainer = document.getElementById("analyticsDrilldownTable");
  analyticsDrilldownOwnerRequired = false;
  if (status) {
    status.textContent = analyticsText("analyticsLoading");
    status.classList.remove("is-error");
  }
  if (tableContainer) tableContainer.replaceChildren();
  try {
    const request = {
      kind: state.kind,
      date: state.date,
      page: state.page,
      pageSize: state.pageSize,
    };
    if (state.key) request.key = state.key;
    const result = await apiCall("get_test_analytics_drilldown", request);
    if (!result || result.success !== true) {
      if (result && result.code === "OWNER_REQUIRED") {
        analyticsDrilldownOwnerRequired = true;
        throw new Error(analyticsText("analyticsOwnerRequired"));
      }
      throw new Error(result && result.message
        ? result.message
        : analyticsText("analyticsLoadError"));
    }
    if (generation !== analyticsDrilldownGeneration) return;
    if (!result.available) {
      state.rows = [];
      state.totalPages = 0;
      state.available = false;
      state.total = 0;
      renderAnalyticsDrilldown(state);
      if (status) status.textContent = analyticsText("analyticsNoData");
      return;
    }
    state.rows = Array.isArray(result.rows) ? result.rows : [];
    state.page = result.page;
    state.pageSize = result.pageSize;
    state.totalPages = result.totalPages;
    state.available = true;
    state.total = result.total;
    renderAnalyticsDrilldown(state);
    if (status) {
      status.textContent = result.total
        ? ""
        : analyticsText("analyticsEmptyDetails");
    }
  } catch (error) {
    if (generation !== analyticsDrilldownGeneration) return;
    if (status) {
      status.textContent = error && error.message
        ? error.message
        : analyticsText("analyticsLoadError");
      status.classList.add("is-error");
    }
    if (tableContainer) tableContainer.replaceChildren();
  }
}

function renderAnalyticsDrilldown(state) {
  const container = document.getElementById("analyticsDrilldownTable");
  if (!container) return;
  container.replaceChildren();
  if (!state.rows.length) {
    container.appendChild(analyticsCreateEmptyNote("analyticsEmptyDetails"));
  } else {
    const table = document.createElement("table");
    table.className = "analytics-data-table";
    const columns = ANALYTICS_DRILLDOWN_COLUMNS[state.kind] || [];
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    columns.forEach(([, labelKey]) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = analyticsText(labelKey);
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    const tbody = document.createElement("tbody");
    state.rows.forEach((row) => {
      const tr = document.createElement("tr");
      columns.forEach(([key]) => {
        const td = document.createElement("td");
        td.textContent = analyticsColumnKeyForValue(key, row[key]);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.append(thead, tbody);
    container.appendChild(table);
  }
  const previous = document.getElementById("analyticsPreviousPage");
  const next = document.getElementById("analyticsNextPage");
  const pageStatus = document.getElementById("analyticsPageStatus");
  const exportDetails = document.getElementById("analyticsExportDetailsButton");
  if (previous) previous.disabled = state.page <= 1;
  if (next) next.disabled = !state.totalPages || state.page >= state.totalPages;
  if (pageStatus) {
    const pageCount = Math.max(1, state.totalPages);
    pageStatus.textContent = analyticsText("analyticsPageOf")
      .replace("{page}", analyticsFormatNumber(state.page))
      .replace("{pages}", analyticsFormatNumber(pageCount));
  }
  if (exportDetails) exportDetails.disabled = !state.rows.length;
}

function applyAnalyticsDrilldownFilter(event) {
  event?.preventDefault();
  if (!analyticsDrilldownState) return;
  analyticsDrilldownState.key =
    document.getElementById("analyticsDrilldownQuery")?.value.trim() || "";
  analyticsDrilldownState.page = 1;
  loadAnalyticsDrilldown();
}

function changeAnalyticsDrilldownPage(amount) {
  if (!analyticsDrilldownState) return;
  const nextPage = analyticsDrilldownState.page + amount;
  if (nextPage < 1 ||
      (analyticsDrilldownState.totalPages &&
        nextPage > analyticsDrilldownState.totalPages)) return;
  analyticsDrilldownState.page = nextPage;
  loadAnalyticsDrilldown();
}

function closeAnalyticsDrilldown() {
  analyticsDrilldownGeneration++;
  analyticsDrilldownState = null;
  const panel = document.getElementById("analyticsDrilldownPanel");
  if (panel) panel.hidden = true;
  if (analyticsDrilldownReturnFocus?.isConnected) {
    analyticsDrilldownReturnFocus.focus();
  }
  analyticsDrilldownReturnFocus = null;
}

function analyticsCsvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadAnalyticsCsv(filename, rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  const content = "\uFEFF" + rows
    .map((row) => row.map(analyticsCsvCell).join(","))
    .join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportAnalyticsSeries() {
  if (!analyticsSummary || !Array.isArray(analyticsSummary.series)) return;
  const columns = [
    ["date", "analyticsDrilldownColumnDate"],
    ["eligibleCount", "analyticsEligibleObservations"],
    ["present", "analyticsPresent"],
    ["absent", "analyticsAbsent"],
    ["onTime", "analyticsStateOnTime"],
    ["late", "analyticsLate"],
    ["attendanceRate", "analyticsAttendanceRate"],
    ["lateRate", "analyticsLateRate"],
    ["checkinCount", "analyticsCheckins"],
    ["checkoutCount", "analyticsCheckouts"],
    ["totalDelayMinutes", "analyticsDelayMinutes"],
    ["registrationCount", "analyticsRegistrations"],
    ["emergencyCheckoutCount", "analyticsEmergencyCheckouts"],
    ["adminActivityCount", "analyticsAdminActivity"],
  ];
  const rows = [
    columns.map(([, labelKey]) => analyticsText(labelKey)),
    ...analyticsSummary.series.map((point) =>
      columns.map(([key]) => point[key] ?? ""),
    ),
  ];
  downloadAnalyticsCsv(
    `analytics-${analyticsSummary.fromDate}-${analyticsSummary.toDate}.csv`,
    rows,
  );
}

function exportAnalyticsDetails() {
  if (!analyticsDrilldownState || !analyticsDrilldownState.rows.length) return;
  const columns = ANALYTICS_DRILLDOWN_COLUMNS[analyticsDrilldownState.kind] || [];
  const rows = [
    columns.map(([, labelKey]) => analyticsText(labelKey)),
    ...analyticsDrilldownState.rows.map((row) =>
      columns.map(([key]) => analyticsColumnKeyForValue(key, row[key])),
    ),
  ];
  downloadAnalyticsCsv(
    `analytics-${analyticsDrilldownState.kind}-${analyticsDrilldownState.date}-page-${analyticsDrilldownState.page}.csv`,
    rows,
  );
}

function rerenderAnalyticsDashboard() {
  if (analyticsSummary) {
    renderAnalyticsDashboard();
    analyticsSetStatus(
      analyticsComparisonError
        ? analyticsText("analyticsComparisonUnavailable")
        : analyticsSummary.series.length
          ? ""
          : analyticsText("analyticsNoData"),
    );
  }
  if (analyticsDrilldownState) {
    renderAnalyticsDrilldown(analyticsDrilldownState);
    const status = document.getElementById("analyticsDrilldownStatus");
    if (status) {
      status.classList.toggle("is-error", analyticsDrilldownOwnerRequired);
      status.textContent = analyticsDrilldownOwnerRequired
        ? analyticsText("analyticsOwnerRequired")
        : analyticsDrilldownState.available === false
          ? analyticsText("analyticsNoData")
          : analyticsDrilldownState.total === 0
            ? analyticsText("analyticsEmptyDetails")
            : "";
    }
  }
}
