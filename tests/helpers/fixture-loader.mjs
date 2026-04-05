import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TESTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function getFixturePath(...segments) {
  return path.join(TESTS_DIR, "fixtures", ...segments);
}

export async function loadFixture(...segments) {
  return fs.readFile(getFixturePath(...segments), "utf8");
}
