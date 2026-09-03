import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("domain loads without HTTP, UI, or database I/O", async () => {
  await expect(import("./index.ts")).resolves.toBeTypeOf("object");
});

test("domain has no HTTP, UI, or database I/O", () => {
  const pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  expect(pkg.dependencies ?? {}).toEqual({});

  const httpUiOrDatabaseImport =
    /\bfrom\s+["'](?:node:(?:fs|http|https|net)|pg|postgres|react|react-dom|hono)["']/;
  for (const file of sourceFiles(join(packageRoot, "src"))) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(httpUiOrDatabaseImport);
  }
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
      files.push(path);
    }
  }
  return files;
}
