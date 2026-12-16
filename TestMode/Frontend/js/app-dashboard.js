const DASHBOARD_TILE_IDS = [
  "tutorialScanAction",
  "tutorialSearchAction",
  "tutorialAddAction",
  "tutorialRosterAction",
  "currentAttendeesTile",
  "birthdaysAction",
  "individualSearchAction",
  "tutorialShareAction",
  "whatsAppInboxAction",
  "tutorialReportsAction",
  "analyticsDashboardAction",
  "tutorialFollowupAction",
  "tutorialSheetAction",
  "tutorialScheduleAction",
];
let currentDashboardPreferences = {
  layout: "two",
  order: DASHBOARD_TILE_IDS.slice(),
  hidden: [],
  size: "standard",
  showLabels: true,
  tileSizes: {},
};
let dashboardEditDraft = null;
let dashboardEditAccountEmail = "";
let dashboardPointerDrag = null;
let dashboardResize = null;
const DASHBOARD_AREAS = [
  "all",
  "attendance",
  "people",
  "reports",
  "communication",
  "administration",
];

function setDashboardArea(area) {
  const selectedArea = DASHBOARD_AREAS.includes(area) ? area : "all";
  const grid = document.querySelector("#dashboardView > .dashboard-actions-grid");
  if (!grid) return;
  grid.dataset.dashboardArea = selectedArea;
  document.querySelectorAll("#dashboardAreaNav [data-dashboard-area]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.dashboardArea === selectedArea),
    );
  });
}

let dashboardLongPressTimer = 0;
let dashboardLongPressPointer = null;
let dashboardSuppressClickForId = "";

function clearDashboardLongPress() {
  if (dashboardLongPressTimer) window.clearTimeout(dashboardLongPressTimer);
  dashboardLongPressTimer = 0;
  dashboardLongPressPointer = null;
}

function startDashboardLongPress(event) {
  if (event.pointerType === "mouse" || dashboardEditDraft) return;
  const tile = event.target.closest("#dashboardView .dashboard-actions-grid > .tile");
  if (
    !tile ||
    tile.disabled ||
    (typeof isFirstRunTutorialActive === "function" &&
      isFirstRunTutorialActive())
  ) return;
  clearDashboardLongPress();
  dashboardLongPressPointer = {
    id: event.pointerId,
    tileId: tile.id,
    x: event.clientX,
    y: event.clientY,
  };
  dashboardLongPressTimer = window.setTimeout(() => {
    const pointer = dashboardLongPressPointer;
    clearDashboardLongPress();
    if (!pointer) return;
    dashboardSuppressClickForId = pointer.tileId;
    window.setTimeout(() => {
      if (dashboardSuppressClickForId === pointer.tileId) {
        dashboardSuppressClickForId = "";
      }
    }, 1200);
    enterDashboardEditMode();
  }, 650);
}

function moveDashboardLongPress(event) {
  const pointer = dashboardLongPressPointer;
  if (!pointer || event.pointerId !== pointer.id) return;
  if (
    Math.abs(event.clientX - pointer.x) > 10 ||
    Math.abs(event.clientY - pointer.y) > 10
  ) clearDashboardLongPress();
}

function finishDashboardLongPress(event) {
  if (
    dashboardLongPressPointer &&
    event.pointerId === dashboardLongPressPointer.id
  ) clearDashboardLongPress();
}

function suppressLongPressClick(event) {
  if (!dashboardSuppressClickForId) return;
  const tile = event.target.closest(".tile");
  if (!tile || tile.id !== dashboardSuppressClickForId) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  dashboardSuppressClickForId = "";
}

function defaultDashboardPreferences() {
  return {
    layout: "two",
    order: DASHBOARD_TILE_IDS.slice(),
    hidden: [],
    size: "standard",
    showLabels: true,
    tileSizes: {},
  };
}

function dashboardPreferenceKey() {
  const email = String(currentUser?.email || "").trim().toLowerCase();
  return `app_dashboard_preferences_${encodeURIComponent(email || "anonymous")}`;
}

function normalizeDashboardPreferences(value) {
  const defaults = defaultDashboardPreferences();
  const input = value && typeof value === "object" ? value : {};
  const tileSizes = {};
  if (input.tileSizes && typeof input.tileSizes === "object") {
    DASHBOARD_TILE_IDS.forEach((id) => {
      if (["compact", "standard", "wide", "tall"].includes(input.tileSizes[id])) {
        tileSizes[id] = input.tileSizes[id];
      }
    });
  }
  const order = Array.isArray(input.order)
    ? input.order.filter((id, index, list) =>
        DASHBOARD_TILE_IDS.includes(id) && list.indexOf(id) === index)
    : [];
  DASHBOARD_TILE_IDS.forEach((id) => {
    if (!order.includes(id)) order.push(id);
  });
  const hidden = Array.isArray(input.hidden)
    ? input.hidden.filter((id, index, list) =>
        DASHBOARD_TILE_IDS.includes(id) && list.indexOf(id) === index)
    : [];
  return {
    layout: ["one", "two", "three"].includes(input.layout)
      ? input.layout
      : defaults.layout,
    order,
    hidden,
    size: ["compact", "standard", "wide"].includes(input.size)
      ? input.size
      : defaults.size,
    showLabels: input.showLabels !== false,
    tileSizes,
  };
}

function loadDashboardPreferencesForAccount() {
  if (dashboardEditDraft) cancelDashboardEdit();
  if (!currentUser?.email) {
    currentDashboardPreferences = defaultDashboardPreferences();
    applyDashboardPreferences();
    return;
  }
  const accountKey = dashboardPreferenceKey();
  let saved;
  try {
    saved = localStorage.getItem(accountKey);
  } catch (error) {
    currentDashboardPreferences = defaultDashboardPreferences();
    console.warn("Could not read dashboard preferences.", error);
    applyDashboardPreferences();
    return;
  }
  if (saved !== null) {
    try {
      currentDashboardPreferences = normalizeDashboardPreferences(JSON.parse(saved));
    } catch (error) {
      currentDashboardPreferences = defaultDashboardPreferences();
      console.warn("Could not parse account dashboard preferences.", error);
    }
    // The former preference was shared by accounts on this device. Once this
    // account has its own value, do not let that legacy value leak to another.
    try {
      localStorage.removeItem("app_dashboard_layout");
    } catch (error) {
      console.warn("Could not remove the legacy dashboard preference.", error);
    }
  } else {
    currentDashboardPreferences = defaultDashboardPreferences();
    let legacyLayout = null;
    try {
      legacyLayout = localStorage.getItem("app_dashboard_layout");
    } catch (error) {
      console.warn("Could not read the legacy dashboard preference.", error);
    }
    if (["one", "two", "three"].includes(legacyLayout)) {
      currentDashboardPreferences.layout = legacyLayout;
      try {
        localStorage.setItem(accountKey, JSON.stringify(currentDashboardPreferences));
        localStorage.removeItem("app_dashboard_layout");
      } catch (error) {
        console.warn("Could not migrate the legacy dashboard preference.", error);
      }
    }
  }
  applyDashboardPreferences();
}

if (typeof document !== "undefined") {
  const dashboardShortcutGrid = document.querySelector(
    "#dashboardView > .dashboard-actions-grid",
  );
  dashboardShortcutGrid?.addEventListener("pointerdown", startDashboardLongPress);
  document.addEventListener("pointermove", moveDashboardLongPress);
  document.addEventListener("pointerup", finishDashboardLongPress);
  document.addEventListener("pointercancel", finishDashboardLongPress);
  document.addEventListener("click", suppressLongPressClick, true);
}

function saveDashboardPreferences(preferences) {
  currentDashboardPreferences = normalizeDashboardPreferences(preferences);
  if (currentUser?.email) {
    try {
      localStorage.setItem(
        dashboardPreferenceKey(),
        JSON.stringify(currentDashboardPreferences),
      );
    } catch (error) {
      console.warn("Could not save dashboard preferences.", error);
    }
  }
  applyDashboardPreferences();
}

function applyDashboardPreferences() {
  const dashboard = document.getElementById("dashboardView");
  if (!dashboard) return;
  const preferences = currentDashboardPreferences;
  dashboard.dataset.layout = preferences.layout;
  dashboard.querySelectorAll("[data-dashboard-layout]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardLayout === preferences.layout));
  });
  dashboard.dataset.tileSize = preferences.size;
  dashboard.classList.toggle("dashboard-labels-hidden", !preferences.showLabels);
  const primaryGrid = dashboard.querySelector(":scope > .dashboard-actions-grid");
  if (!primaryGrid) return;
  const tileById = new Map(
    DASHBOARD_TILE_IDS.map((id) => [id, document.getElementById(id)]),
  );
  const allGrid = [];
  const visibleTiles = preferences.order
    .map((id) => tileById.get(id))
    .filter(Boolean);
  visibleTiles.forEach((tile) => {
    tile.hidden = preferences.hidden.includes(tile.id);
    allGrid.push(tile);
  });
  allGrid.forEach((tile) => {
    const id = tile.id;
    tile.classList.remove("dashboard-tile-compact", "dashboard-tile-standard", "dashboard-tile-wide", "dashboard-tile-tall");
    const size = preferences.tileSizes[id] || "standard";
    tile.classList.add(`dashboard-tile-${size}`);
    primaryGrid.appendChild(tile);
  });
  const labelToggle = document.getElementById("dashboardLabelsToggle");
  if (labelToggle) labelToggle.checked = preferences.showLabels;
  document.querySelectorAll("[data-dashboard-size]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardSize === preferences.size));
  });
}

function setDashboardLayout(layout) {
  const availableLayouts = ["one", "two", "three"];
  const selectedLayout = availableLayouts.includes(layout) ? layout : "two";
  const dashboard = document.getElementById("dashboardView");
  if (!dashboard) return;
  dashboard.dataset.layout = selectedLayout;
  dashboard.querySelectorAll("[data-dashboard-layout]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.dashboardLayout === selectedLayout),
    );
  });
  if (dashboardEditDraft) {
    dashboardEditDraft.layout = selectedLayout;
  } else {
    saveDashboardPreferences({
      ...(currentDashboardPreferences || defaultDashboardPreferences()),
      layout: selectedLayout,
    });
  }
}

function enterDashboardEditMode() {
  if (dashboardEditDraft) return;
  dashboardEditDraft = normalizeDashboardPreferences(currentDashboardPreferences);
  dashboardEditAccountEmail = String(currentUser?.email || "").trim().toLowerCase();
  const dashboard = document.getElementById("dashboardView");
  const editor = document.getElementById("dashboardEditor");
  const list = document.getElementById("dashboardEditorList");
  if (!dashboard || !editor || !list) {
    dashboardEditDraft = null;
    return;
  }
  document.getElementById("dashboardEditButton").hidden = true;
  document.getElementById("dashboardAreaNav").hidden = true;
  dashboard.querySelectorAll(".dashboard-layout-switcher").forEach((control) => {
    control.hidden = true;
  });
  editor.hidden = false;
  dashboardPointerDrag = null;
  dashboardEditDraft.order.forEach((id) => {
    const tile = document.getElementById(id);
    if (!tile) return;
    const item = document.createElement("div");
    item.className = "dashboard-editor-item";
    item.dataset.tileId = id;
    const reorder = document.createElement("div");
    reorder.className = "dashboard-editor-reorder";
    const drag = document.createElement("button");
    drag.type = "button";
    drag.className = "dashboard-editor-drag";
    drag.setAttribute("data-i18n-aria-label", "dashboardDragShortcut");
    drag.setAttribute("aria-label", translations[currentLang].dashboardDragShortcut);
    const dragIcon = document.createElement("i");
    dragIcon.className = "fa-solid fa-grip-lines";
    dragIcon.setAttribute("aria-hidden", "true");
    drag.appendChild(dragIcon);
    drag.addEventListener("pointerdown", (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      dashboardPointerDrag = { id, pointerId: event.pointerId };
      item.classList.add("is-dragging");
    });
    const up = document.createElement("button");
    up.type = "button";
    up.className = "dashboard-editor-move";
    up.setAttribute("data-i18n-aria-label", "dashboardMoveUp");
    up.setAttribute("aria-label", translations[currentLang].dashboardMoveUp);
    up.textContent = "↑";
    up.onclick = () => moveDashboardShortcut(id, -1);
    const down = document.createElement("button");
    down.type = "button";
    down.className = "dashboard-editor-move";
    down.setAttribute("data-i18n-aria-label", "dashboardMoveDown");
    down.setAttribute("aria-label", translations[currentLang].dashboardMoveDown);
    down.textContent = "↓";
    down.onclick = () => moveDashboardShortcut(id, 1);
    reorder.append(drag, up, down);
    const visibility = document.createElement("button");
    visibility.type = "button";
    visibility.className = "dashboard-editor-visibility btn secondary";
    visibility.onclick = () => toggleDashboardShortcutVisibility(id);
    const resizeEast = document.createElement("button");
    resizeEast.type = "button";
    resizeEast.className = "dashboard-resize-handle dashboard-resize-east";
    resizeEast.setAttribute("data-i18n-aria-label", "dashboardResizeWidth");
    resizeEast.setAttribute("aria-label", translations[currentLang].dashboardResizeWidth);
    resizeEast.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "east"),
    );
    resizeEast.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "east"),
    );
    const resizeSouth = document.createElement("button");
    resizeSouth.type = "button";
    resizeSouth.className = "dashboard-resize-handle dashboard-resize-south";
    resizeSouth.setAttribute("data-i18n-aria-label", "dashboardResizeHeight");
    resizeSouth.setAttribute("aria-label", translations[currentLang].dashboardResizeHeight);
    resizeSouth.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "south"),
    );
    resizeSouth.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "south"),
    );
    const resizeCorner = document.createElement("button");
    resizeCorner.type = "button";
    resizeCorner.className = "dashboard-resize-handle dashboard-resize-corner";
    resizeCorner.setAttribute("data-i18n-aria-label", "dashboardResizeShortcut");
    resizeCorner.setAttribute("aria-label", translations[currentLang].dashboardResizeShortcut);
    resizeCorner.addEventListener("pointerdown", (event) =>
      startDashboardResize(event, id, "corner"),
    );
    resizeCorner.addEventListener("keydown", (event) =>
      resizeDashboardWithKeyboard(event, id, "corner"),
    );
    item.append(
      reorder,
      tile,
      visibility,
      resizeEast,
      resizeSouth,
      resizeCorner,
    );
    list.appendChild(item);
    tile.hidden = false;
    item.dataset.originalDisabled = String(tile.disabled);
    tile.disabled = true;
  });
  document.addEventListener("pointermove", moveDashboardPointer, { passive: false });
  document.addEventListener("pointerup", endDashboardPointer);
  document.addEventListener("pointercancel", endDashboardPointer);
  applyDashboardEditorDraft();
}

function moveDashboardPointer(event) {
  if (!dashboardPointerDrag || event.pointerId !== dashboardPointerDrag.pointerId) return;
  const list = document.getElementById("dashboardEditorList");
  const dragged = list?.querySelector(`[data-tile-id="${dashboardPointerDrag.id}"]`);
  const target = document.elementFromPoint(event.clientX, event.clientY)
    ?.closest(".dashboard-editor-item");
  if (!list || !dragged || !target || target === dragged || !list.contains(target)) return;
  event.preventDefault();
  const rect = target.getBoundingClientRect();
  const insertAfter = event.clientY > rect.top + rect.height / 2;
  list.insertBefore(dragged, insertAfter ? target.nextSibling : target);
  dashboardEditDraft.order = [...list.querySelectorAll(".dashboard-editor-item")]
    .map((item) => item.dataset.tileId);
}

function endDashboardPointer(event) {
  if (!dashboardPointerDrag || event.pointerId !== dashboardPointerDrag.pointerId) return;
  document.querySelector(".dashboard-editor-item.is-dragging")?.classList.remove("is-dragging");
  dashboardPointerDrag = null;
}

function updateDashboardShortcutVisibilityControl(item, id) {
  const isHidden = dashboardEditDraft.hidden.includes(id);
  const key = isHidden ? "dashboardShowShortcut" : "dashboardHideShortcut";
  const visibility = item.querySelector(".dashboard-editor-visibility");
  item.classList.toggle("is-hidden-shortcut", isHidden);
  if (!visibility) return;
  visibility.setAttribute("data-i18n", key);
  visibility.setAttribute("data-i18n-aria-label", key);
  visibility.setAttribute("aria-label", translations[currentLang][key]);
  visibility.textContent = translations[currentLang][key];
}

function toggleDashboardShortcutVisibility(id) {
  if (!dashboardEditDraft || !DASHBOARD_TILE_IDS.includes(id)) return;
  const hidden = new Set(dashboardEditDraft.hidden);
  if (hidden.has(id)) hidden.delete(id);
  else hidden.add(id);
  dashboardEditDraft.hidden = DASHBOARD_TILE_IDS.filter((tileId) =>
    hidden.has(tileId));
  const item = document
    .getElementById("dashboardEditorList")
    ?.querySelector(`[data-tile-id="${id}"]`);
  if (item) updateDashboardShortcutVisibilityControl(item, id);
}

function resizeDashboardWithKeyboard(event, id, axis) {
  const horizontalSize = {
    ArrowLeft: "compact",
    ArrowRight: "wide",
  };
  const verticalSize = {
    ArrowUp: "standard",
    ArrowDown: "tall",
  };
  const size = axis === "east"
    ? horizontalSize[event.key]
    : axis === "south"
      ? verticalSize[event.key]
      : horizontalSize[event.key] || verticalSize[event.key];
  if (!size) return;
  event.preventDefault();
  setDashboardTileSize(id, size);
}

function setDashboardTileSize(id, size) {
  if (!dashboardEditDraft || !["compact", "standard", "wide", "tall"].includes(size)) return;
  dashboardEditDraft.tileSizes[id] = size;
  const tile = document.getElementById(id);
  if (!tile) return;
  tile.classList.remove(
    "dashboard-tile-compact",
    "dashboard-tile-standard",
    "dashboard-tile-wide",
    "dashboard-tile-tall",
  );
  tile.classList.add(`dashboard-tile-${size}`);
}

function startDashboardResize(event, id, axis) {
  if (event.button !== undefined && event.button !== 0) return;
  event.preventDefault();
  const tile = document.getElementById(id);
  if (!tile) return;
  dashboardResize = {
    id,
    axis,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    tile,
  };
  tile.classList.add("is-resizing");
  document.addEventListener("pointermove", moveDashboardResize, { passive: false });
  document.addEventListener("pointerup", endDashboardResize);
  document.addEventListener("pointercancel", endDashboardResize);
}

function moveDashboardResize(event) {
  if (
    !dashboardResize ||
    event.pointerId !== dashboardResize.pointerId
  ) return;
  event.preventDefault();
  const deltaX = event.clientX - dashboardResize.startX;
  const deltaY = event.clientY - dashboardResize.startY;
  const size = dashboardEditDraft.tileSizes[dashboardResize.id] || "standard";
  let nextSize = size;
  if (dashboardResize.axis === "east" || dashboardResize.axis === "corner") {
    if (deltaX > 60) nextSize = "wide";
    else if (deltaX < -60) nextSize = "compact";
  }
  if (dashboardResize.axis === "south" || dashboardResize.axis === "corner") {
    if (deltaY > 40) nextSize = "tall";
    else if (deltaY < -40) nextSize = "standard";
  }
  if (nextSize !== size) {
    setDashboardTileSize(dashboardResize.id, nextSize);
  }
}

function endDashboardResize(event) {
  if (!dashboardResize || event.pointerId !== dashboardResize.pointerId) return;
  dashboardResize.tile.classList.remove("is-resizing");
  document.removeEventListener("pointermove", moveDashboardResize);
  document.removeEventListener("pointerup", endDashboardResize);
  document.removeEventListener("pointercancel", endDashboardResize);
  dashboardResize = null;
}

function moveDashboardShortcut(id, offset) {
  if (!dashboardEditDraft) return;
  const list = document.getElementById("dashboardEditorList");
  const item = list?.querySelector(`[data-tile-id="${id}"]`);
  const sibling = item?.[offset < 0 ? "previousElementSibling" : "nextElementSibling"];
  if (!item || !sibling) return;
  list.insertBefore(item, offset < 0 ? sibling : sibling.nextSibling);
  dashboardEditDraft.order = [...list.querySelectorAll(".dashboard-editor-item")]
    .map((entry) => entry.dataset.tileId);
}

function setDashboardDraftSize(size) {
  if (!dashboardEditDraft || !["compact", "standard", "wide"].includes(size)) return;
  dashboardEditDraft.size = size;
  document.getElementById("dashboardView").dataset.tileSize = size;
  document.querySelectorAll("[data-dashboard-size]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dashboardSize === size));
  });
}

function setDashboardDraftLabels(visible) {
  if (!dashboardEditDraft) return;
  dashboardEditDraft.showLabels = Boolean(visible);
  document.getElementById("dashboardView")
    .classList.toggle("dashboard-labels-hidden", !dashboardEditDraft.showLabels);
}

function applyDashboardEditorDraft() {
  if (!dashboardEditDraft) return;
  const dashboard = document.getElementById("dashboardView");
  dashboard.dataset.tileSize = dashboardEditDraft.size;
  dashboard.classList.toggle("dashboard-labels-hidden", !dashboardEditDraft.showLabels);
  document.querySelectorAll("#dashboardEditorList .dashboard-editor-item").forEach((item) => {
    updateDashboardShortcutVisibilityControl(item, item.dataset.tileId);
    const tile = item.querySelector(".tile");
    if (!tile) return;
    tile.classList.remove("dashboard-tile-compact", "dashboard-tile-standard", "dashboard-tile-wide", "dashboard-tile-tall");
    const size = dashboardEditDraft.tileSizes[item.dataset.tileId] || "standard";
    tile.classList.add(`dashboard-tile-${size}`);
  });
}

function finishDashboardEdit() {
  const dashboard = document.getElementById("dashboardView");
  const editor = document.getElementById("dashboardEditor");
  const list = document.getElementById("dashboardEditorList");
  list?.querySelectorAll(".dashboard-editor-item").forEach((item) => {
    const tile = item.querySelector(".tile");
    if (tile) {
      tile.disabled = item.dataset.originalDisabled === "true";
      dashboard?.querySelector(":scope > .dashboard-actions-grid")?.appendChild(tile);
    }
  });
  list?.replaceChildren();
  document.removeEventListener("pointermove", moveDashboardPointer);
  document.removeEventListener("pointerup", endDashboardPointer);
  document.removeEventListener("pointercancel", endDashboardPointer);
  dashboardPointerDrag = null;
  document.removeEventListener("pointermove", moveDashboardResize);
  document.removeEventListener("pointerup", endDashboardResize);
  document.removeEventListener("pointercancel", endDashboardResize);
  dashboardResize = null;
  if (editor) editor.hidden = true;
  if (dashboard) {
    document.getElementById("dashboardEditButton").hidden = false;
    document.getElementById("dashboardAreaNav").hidden = false;
  }
  dashboardEditDraft = null;
  dashboardEditAccountEmail = "";
  applyDashboardPreferences();
}

function saveDashboardEdit() {
  if (!dashboardEditDraft) return;
  const activeEmail = String(currentUser?.email || "").trim().toLowerCase();
  if (!activeEmail || activeEmail !== dashboardEditAccountEmail) {
    finishDashboardEdit();
    return;
  }
  dashboardEditDraft.order = [...document.querySelectorAll("#dashboardEditorList .dashboard-editor-item")]
    .map((item) => item.dataset.tileId);
  currentDashboardPreferences = normalizeDashboardPreferences(dashboardEditDraft);
  if (currentUser?.email) {
    try {
      localStorage.setItem(dashboardPreferenceKey(), JSON.stringify(currentDashboardPreferences));
    } catch (error) {
      console.warn("Could not save dashboard preferences.", error);
    }
  }
  finishDashboardEdit();
}

function cancelDashboardEdit() {
  if (!dashboardEditDraft) return;
  finishDashboardEdit();
}

function resetDashboardDraft() {
  if (!dashboardEditDraft ||
      !window.confirm(translations[currentLang].confirmDashboardReset)) return;
  dashboardEditDraft = defaultDashboardPreferences();
  setDashboardLayout(dashboardEditDraft.layout);
  const list = document.getElementById("dashboardEditorList");
  dashboardEditDraft.order.forEach((id) => {
    const item = list.querySelector(`[data-tile-id="${id}"]`);
    if (item) list.appendChild(item);
  });
  applyDashboardEditorDraft();
}

