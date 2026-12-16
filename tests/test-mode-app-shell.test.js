const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const frontendRoot = path.join(__dirname, "..", "TestMode", "Frontend");

test("Test Mode app shell provides responsive authenticated navigation", () => {
  const html = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
  const views = fs.readFileSync(
    path.join(frontendRoot, "js", "app-views.js"),
    "utf8",
  );
  const layout = fs.readFileSync(
    path.join(frontendRoot, "css", "06-app-layout.css"),
    "utf8",
  );

  assert.match(html, /<aside id="appSidebar" class="app-sidebar" hidden>/);
  assert.match(html, /<nav[\s\S]*?id="appPrimaryNavigation"[\s\S]*?aria-label=/);
  for (const id of [
    "homeBtn",
    "scanViewNav",
    "rosterViewNav",
    "currentAttendeesViewNav",
    "whatsAppViewNav",
    "attendanceReportViewNav",
    "analyticsDashboardViewNav",
    "appSettingsViewNav",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(views, /Boolean\(currentUser\)[\s\S]*?viewId !== "testModePasswordView"/);
  assert.match(
    views,
    /id === "loginView"\s*\|\|\s*id === "testModePasswordView"\s*\|\|\s*id === "whatsAppView"[\s\S]*?\?\s*"grid"\s*:\s*"flex"/,
  );
  assert.match(views, /toolbarMenuButton\.hidden = !appNavigationVisible/);
  assert.match(views, /if \(toolbarMenu && !appNavigationVisible\)/);
  assert.match(views, /button\.setAttribute\("aria-current", "page"\)/);
  assert.match(layout, /@media \(max-width: 760px\)[\s\S]*?grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
});
