import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { appVersion, formatReleaseDate, releases } from "./release";

test("the website version is the newest changelog entry", () => {
  const pkg = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../package.json"), "utf8"),
  ) as { version: string };
  expect(appVersion).toBe(pkg.version);
  expect(releases[0]?.version).toBe(appVersion);
  expect(releases[0]?.changes.length).toBeGreaterThan(0);
  expect(releases[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("formats a release date without shifting the calendar day", () => {
  expect(formatReleaseDate("2026-09-27")).toBe("Sep 27, 2026");
});
