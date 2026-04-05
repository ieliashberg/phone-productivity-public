import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const manifestPath = new URL("../../PhoneProductivity/PhoneProductivity Extension/Resources/manifest.json", import.meta.url);

test("extension manifest keeps the required site and Discord permissions", async () => {
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));

  assert.deepEqual(manifest.content_scripts[0].matches, [
    "*://youtube.com/*",
    "*://www.youtube.com/*",
    "*://m.youtube.com/*",
    "*://instagram.com/*",
    "*://www.instagram.com/*"
  ]);
  assert.deepEqual(manifest.content_scripts[0].js, [
    "daily-tracking.js",
    "content.js"
  ]);
  assert.equal(manifest.content_scripts[0].run_at, "document_start");
  assert.equal(manifest.permissions.includes("storage"), true);
  assert.equal(manifest.permissions.includes("nativeMessaging"), true);
  assert.equal(manifest.host_permissions.includes("https://discord.com/*"), true);
  assert.equal(manifest.host_permissions.includes("*://instagram.com/*"), true);
  assert.equal(manifest.host_permissions.includes("*://www.instagram.com/*"), true);
  assert.deepEqual(manifest.background.scripts, ["background.js"]);
  assert.equal(manifest.background.persistent, false);
  assert.equal("service_worker" in manifest.background, false);
});
