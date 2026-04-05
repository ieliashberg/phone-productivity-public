import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

const requiredScripts = [
  "relay:discord",
  "relay:tail",
  "ios:list-devices",
  "ios:install-device"
];

const shellScripts = [
  "scripts/tail-discord-relay-log.sh",
  "scripts/list-ios-devices.sh",
  "scripts/install-ios-device.sh",
  "scripts/open-device-url.sh"
];

test("package.json exposes the Discord relay and device workflow commands", async () => {
  const packageJSON = JSON.parse(await fs.readFile("package.json", "utf8"));

  for (const scriptName of requiredScripts) {
    assert.equal(typeof packageJSON.scripts?.[scriptName], "string");
    assert.notEqual(packageJSON.scripts[scriptName].trim(), "");
  }
});

test("workflow shell scripts are syntactically valid", () => {
  for (const scriptPath of shellScripts) {
    const result = spawnSync("sh", ["-n", path.resolve(scriptPath)], {
      cwd: process.cwd(),
      encoding: "utf8"
    });

    assert.equal(result.status, 0, `${scriptPath} failed shell syntax check: ${result.stderr}`);
  }
});
