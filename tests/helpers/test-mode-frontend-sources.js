const fs = require("node:fs");
const path = require("node:path");

const frontendRoot = path.join(__dirname, "..", "..", "TestMode", "Frontend");
const viewScripts = [
  "app-views.js",
  "app-whatsapp-inbox-view.js",
  "app-notifications.js",
  "app-dashboard.js",
  "app-roster.js",
  "app-current-attendance.js",
  "app-attendance-reports-ui.js",
  "app-view-settings.js",
];
const i18nScripts = [
  "app-i18n-ar.js",
  "app-i18n-en.js",
  "app-i18n.js",
];

function readViewSource() {
  return viewScripts
    .map((script) =>
      fs.readFileSync(path.join(frontendRoot, "js", script), "utf8"),
    )
    .join("");
}

function readI18nSource() {
  return i18nScripts
    .map((script) =>
      fs.readFileSync(path.join(frontendRoot, "js", script), "utf8"),
    )
    .join("\n");
}

module.exports = { i18nScripts, readI18nSource, readViewSource, viewScripts };
