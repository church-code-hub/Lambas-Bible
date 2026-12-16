const DASHBOARD_OVERVIEW_CACHE_TTL_MS = 60000;
let dashboardOverviewCache = null;
let dashboardOverviewRequest = null;
let dashboardOverviewGeneration = 0;

function dashboardOverviewLocalDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function dashboardOverviewMonthRange(date = new Date()) {
  return {
    fromDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`,
    toDate: dashboardOverviewLocalDate(date),
  };
}

function dashboardOverviewCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function dashboardOverviewRate(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function buildDashboardOverviewModel(rosterMetadata, analytics, today) {
  const validAnalytics =
    analytics?.success === true &&
    analytics.summary &&
    Array.isArray(analytics.series);
  const summary = validAnalytics ? analytics.summary : null;
  const series = validAnalytics ? analytics.series : [];
  const todayKey = today || dashboardOverviewLocalDate(new Date());
  const todaySession = series.find(
    (entry) => entry?.date === todayKey && entry.attendanceSession === true,
  );
  const availability = validAnalytics ? analytics.availability || {} : {};
  const activityDefinitions = [
    ["registrationCount", "registrations", "dashboardActivityRegistrations"],
    ["checkinCount", "checkins", "dashboardActivityCheckins"],
    ["checkoutCount", "checkins", "dashboardActivityCheckouts"],
    [
      "emergencyCheckoutCount",
      "emergencyCheckouts",
      "dashboardActivityEmergencyCheckouts",
    ],
  ];
  const activity = [];

  if (validAnalytics) {
    series.forEach((entry) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry?.date || "")) return;
      activityDefinitions.forEach(([field, source, labelKey]) => {
        const count = dashboardOverviewCount(entry[field]);
        if (availability[source] === true && count > 0) {
          activity.push({ date: entry.date, count, labelKey });
        }
      });
    });
  }

  activity.sort((left, right) => right.date.localeCompare(left.date));
  const trend = series
    .filter((entry) =>
      /^\d{4}-\d{2}-\d{2}$/.test(entry?.date || "") &&
      entry.attendanceSession === true &&
      dashboardOverviewRate(entry.attendanceRate) !== null)
    .slice(-7)
    .map((entry) => ({
      date: entry.date,
      rate: dashboardOverviewRate(entry.attendanceRate),
    }));

  return {
    studies: null,
    members:
      rosterMetadata &&
      typeof rosterMetadata.syncedAt === "string" &&
      Number.isFinite(Date.parse(rosterMetadata.syncedAt))
        ? dashboardOverviewCount(rosterMetadata.count)
        : null,
    presentToday: todaySession
      ? dashboardOverviewCount(todaySession.present)
      : null,
    sessions: summary
      ? dashboardOverviewCount(summary.sessionCount)
      : null,
    attendanceRate: summary
      ? dashboardOverviewRate(summary.attendanceRate)
      : null,
    trend,
    activity: activity.slice(0, 6),
  };
}

function dashboardOverviewNumber(value) {
  return new Intl.NumberFormat(currentLang === "ar" ? "ar" : "en").format(value);
}

function dashboardOverviewDateLabel(date) {
  const parsed = new Date(`${date}T12:00:00`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(currentLang === "ar" ? "ar" : "en", {
    day: "numeric",
    month: "short",
  }).format(parsed);
}

function setDashboardOverviewMetric(id, value, suffix = "") {
  const element = document.getElementById(id);
  if (!element) return;
  element.textContent =
    value === null
      ? translations[currentLang].analyticsUnavailable
      : `${dashboardOverviewNumber(value)}${suffix}`;
}

function renderDashboardOverview(model, errors = {}) {
  setDashboardOverviewMetric("dashboardMetricStudies", null);
  setDashboardOverviewMetric("dashboardMetricMembers", model.members);
  setDashboardOverviewMetric("dashboardMetricPresent", model.presentToday);
  setDashboardOverviewMetric("dashboardMetricSessions", model.sessions);
  setDashboardOverviewMetric(
    "dashboardMetricRate",
    model.attendanceRate,
    "%",
  );

  const trendList = document.getElementById("dashboardTrendList");
  const trendStatus = document.getElementById("dashboardTrendStatus");
  if (trendList && trendStatus) {
    trendList.replaceChildren();
    trendStatus.hidden = model.trend.length > 0;
    model.trend.forEach((entry) => {
      const row = document.createElement("div");
      row.className = "dashboard-trend-item";
      row.setAttribute("role", "listitem");

      const date = document.createElement("span");
      date.className = "dashboard-trend-date";
      date.textContent = dashboardOverviewDateLabel(entry.date);

      const meter = document.createElement("div");
      meter.className = "dashboard-trend-meter";
      meter.setAttribute("role", "meter");
      meter.setAttribute("aria-valuemin", "0");
      meter.setAttribute("aria-valuemax", "100");
      meter.setAttribute("aria-valuenow", String(entry.rate));
      meter.setAttribute(
        "aria-label",
        translations[currentLang].dashboardTrendRate
          .replace("{date}", date.textContent)
          .replace("{rate}", dashboardOverviewNumber(entry.rate)),
      );
      const fill = document.createElement("span");
      fill.style.inlineSize = `${entry.rate}%`;
      meter.appendChild(fill);

      const value = document.createElement("strong");
      value.textContent = `${dashboardOverviewNumber(entry.rate)}%`;
      row.append(date, meter, value);
      trendList.appendChild(row);
    });
  }

  const activityList = document.getElementById("dashboardActivityList");
  const activityEmpty = document.getElementById("dashboardActivityEmpty");
  if (activityList && activityEmpty) {
    activityList.replaceChildren();
    activityEmpty.hidden = model.activity.length > 0;
    model.activity.forEach((entry) => {
      const item = document.createElement("li");
      item.className = "dashboard-activity-item";

      const icon = document.createElement("span");
      icon.className = "dashboard-activity-icon";
      icon.setAttribute("aria-hidden", "true");
      const iconElement = document.createElement("i");
      iconElement.className = "fa-solid fa-circle-check";
      icon.appendChild(iconElement);

      const details = document.createElement("span");
      details.className = "dashboard-activity-details";
      const label = document.createElement("span");
      label.textContent = translations[currentLang][entry.labelKey]
        .replace("{count}", dashboardOverviewNumber(entry.count));
      const date = document.createElement("time");
      date.dateTime = entry.date;
      date.textContent = dashboardOverviewDateLabel(entry.date);
      details.append(label, date);
      item.append(icon, details);
      activityList.appendChild(item);
    });
  }

  const status = document.getElementById("dashboardMetricsStatus");
  if (!status) return;
  const hasAnalyticsError = Boolean(errors.analytics);
  const hasRosterError = Boolean(errors.roster);
  if (hasAnalyticsError && hasRosterError) {
    status.textContent = translations[currentLang].dashboardOverviewLoadError;
  } else if (hasAnalyticsError || hasRosterError) {
    status.textContent = translations[currentLang].dashboardOverviewPartialError;
  } else {
    status.textContent = translations[currentLang].dashboardOverviewUpdated;
  }
}

function clearDashboardOverviewDisplay() {
  const unavailable = {
    members: null,
    presentToday: null,
    sessions: null,
    attendanceRate: null,
    trend: [],
    activity: [],
  };
  renderDashboardOverview(unavailable);
}

function loadDashboardOverview(forceRefresh = false) {
  const accountEmail = String(currentUser?.email || "").trim().toLowerCase();
  if (!accountEmail) {
    dashboardOverviewGeneration++;
    dashboardOverviewCache = null;
    dashboardOverviewRequest = null;
    clearDashboardOverviewDisplay();
    return Promise.resolve();
  }

  if (
    dashboardOverviewRequest &&
    dashboardOverviewRequest.accountEmail === accountEmail
  ) {
    return dashboardOverviewRequest.promise;
  }
  if (
    !forceRefresh &&
    dashboardOverviewCache?.accountEmail === accountEmail &&
    dashboardOverviewCache.expiresAt > Date.now()
  ) {
    renderDashboardOverview(
      dashboardOverviewCache.model,
      dashboardOverviewCache.errors,
    );
    return Promise.resolve();
  }

  const generation = ++dashboardOverviewGeneration;
  const isNewAccount =
    dashboardOverviewCache?.accountEmail !== accountEmail;
  if (isNewAccount) clearDashboardOverviewDisplay();
  const status = document.getElementById("dashboardMetricsStatus");
  if (status) status.textContent = translations[currentLang].dashboardOverviewLoading;

  const range = dashboardOverviewMonthRange();
  const rosterRequest = getCachedRosterMetadata()
    .then((metadata) => ({ metadata, error: null }))
    .catch((error) => {
      console.warn("Could not read the Test Mode roster summary.", error);
      return { metadata: null, error };
    });
  const analyticsRequest = apiCall("get_test_analytics_summary", range)
    .then((result) => {
      if (
        !result ||
        result.success !== true ||
        !result.summary ||
        !Array.isArray(result.series)
      ) {
        throw new Error(
          result?.message || translations[currentLang].analyticsMalformedResponse,
        );
      }
      return { result, error: null };
    })
    .catch((error) => {
      console.warn("Could not load Test Mode dashboard analytics.", error);
      return { result: null, error };
    });

  const promise = Promise.all([rosterRequest, analyticsRequest])
    .then(([roster, analytics]) => {
      if (
        generation !== dashboardOverviewGeneration ||
        accountEmail !== String(currentUser?.email || "").trim().toLowerCase()
      ) return;
      const model = buildDashboardOverviewModel(
        roster.metadata,
        analytics.result,
      );
      const errors = {
        roster: roster.error,
        analytics: analytics.error,
      };
      dashboardOverviewCache = {
        accountEmail,
        model,
        errors,
        expiresAt: Date.now() + DASHBOARD_OVERVIEW_CACHE_TTL_MS,
      };
      renderDashboardOverview(model, errors);
    })
    .finally(() => {
      if (dashboardOverviewRequest?.promise === promise) {
        dashboardOverviewRequest = null;
      }
    });
  dashboardOverviewRequest = { accountEmail, promise };
  return promise;
}
