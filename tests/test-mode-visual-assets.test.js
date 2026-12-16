const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const frontendRoot = path.join(__dirname, "..", "TestMode", "Frontend");
const assetNames = [
  "dashboard-welcome-strip.webp",
  "login-background-desktop.webp",
  "login-background-mobile.webp",
];

test("Test Mode visual assets are integrated and included in the offline shell", () => {
  const styles = fs.readFileSync(
    path.join(frontendRoot, "css", "styles.css"),
    "utf8",
  );
  const visualStyles = fs.readFileSync(
    path.join(frontendRoot, "css", "12-visual-assets.css"),
    "utf8",
  );
  const serviceWorker = fs.readFileSync(
    path.join(frontendRoot, "sw.js"),
    "utf8",
  );

  const reportsImport = styles.indexOf('@import url("./11-reports.css");');
  const visualAssetsImport = styles.indexOf('@import url("./12-visual-assets.css");');
  assert.ok(reportsImport >= 0);
  assert.ok(visualAssetsImport > reportsImport);
  assert.match(visualStyles, /login-background-desktop\.webp/);
  assert.match(visualStyles, /login-background-mobile\.webp/);
  assert.match(visualStyles, /dashboard-welcome-strip\.webp/);
  assert.match(serviceWorker, /lambas-test-mode-shell-v30/);
  assert.match(
    visualStyles,
    /@media \(max-width: 760px\)[\s\S]*login-background-mobile\.webp/,
  );
  assert.ok(serviceWorker.includes('"./css/12-visual-assets.css"'));

  for (const assetName of assetNames) {
    const assetPath = path.join(frontendRoot, "Assets", "images", assetName);
    const asset = fs.readFileSync(assetPath);
    assert.equal(asset.toString("ascii", 0, 4), "RIFF", `${assetName} should be RIFF`);
    assert.equal(asset.toString("ascii", 8, 12), "WEBP", `${assetName} should be WebP`);
    assert.ok(serviceWorker.includes(`"./Assets/images/${assetName}"`));
  }
});
