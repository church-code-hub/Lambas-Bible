const fs = require("node:fs");
const path = require("node:path");

const backendRoot = path.join(__dirname, "..", "..", "TestMode", "Backend");
const backendModules = [
  "TestAnalytics.gs",
  "TestModeSessions.gs",
  "WhatsApp.gs",
  "PushNotificationsAndSync.gs",
  "AdminSettings.gs",
  "AttendanceAndReports.gs",
  "RosterManagement.gs",
];
const protectedCardSection = "function saveStudentAndGenerateCard_(name, adminEmail, options = {}) {";

function readTestModeBackendSource() {
  const core = fs.readFileSync(path.join(backendRoot, "Code.js"), "utf8");
  const protectedSectionIndex = core.indexOf(protectedCardSection);
  if (protectedSectionIndex < 0) {
    throw new Error("The protected Test Mode card section is missing from Code.js.");
  }
  const modules = backendModules.map((file) =>
    fs.readFileSync(path.join(backendRoot, file), "utf8"),
  );
  return (
    core.slice(0, protectedSectionIndex) +
    modules.join("") +
    core.slice(protectedSectionIndex)
  );
}

module.exports = { backendModules, readTestModeBackendSource };
