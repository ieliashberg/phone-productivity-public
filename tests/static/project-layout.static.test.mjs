import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const sourceOfTruthPath = new URL("../../PhoneProductivity/PhoneProductivity Extension/Resources/content.js", import.meta.url);
const legacyContentPath = new URL("../../web-extension/content.js", import.meta.url);

test("extension resources keep a single content-script source of truth", async () => {
  const [sourceOfTruth, legacyContent] = await Promise.all([
    fs.readFile(sourceOfTruthPath, "utf8"),
    fs.readFile(legacyContentPath, "utf8")
  ]);

  assert.match(sourceOfTruth, /window\.__YT_EXT_DEBUG__/);
  assert.match(sourceOfTruth, /__YT_EXT_ENABLE_DEBUG__/);
  assert.doesNotMatch(sourceOfTruth, /const DEBUG = true;/);
  assert.match(legacyContent, /single source of truth/i);
});
