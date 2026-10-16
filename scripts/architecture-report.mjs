#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "architecture-report");

/** @typedef {{ name: string, ok: boolean, detail: string, exitCode: number }} ToolResult */

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, shell?: boolean }} [opts]
 */
function run(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    cwd: opts.cwd ?? root,
    encoding: "utf8",
    shell: opts.shell ?? false,
    env: process.env,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

/**
 * @param {string} title
 * @param {string} body
 */
function section(title, body) {
  return `<section>\n  <h2>${title}</h2>\n  ${body}\n</section>`;
}

/**
 * @param {ToolResult[]} results
 * @param {{ cycles: number, orphans: number, knipIssues: number, clones: number, packagesMermaid: string, knipMd: boolean }} metrics
 */
function renderIndex(results, metrics) {
  const generatedAt = new Date().toISOString();
  const rows = results
    .map(
      (r) =>
        `<tr><td>${r.name}</td><td class="${r.ok ? "ok" : "warn"}">${r.ok ? "ok" : "findings"}</td><td>${escapeHtml(r.detail)}</td></tr>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Architecture report</title>
  <style>
    :root { color-scheme: light dark; --fg: CanvasText; --muted: color-mix(in oklab, CanvasText 55%, Canvas); --line: color-mix(in oklab, CanvasText 18%, Canvas); --ok: #1a7f37; --warn: #9a6700; }
    body { font: 16px/1.45 system-ui, sans-serif; margin: 0 auto; max-width: 56rem; padding: 2rem 1.25rem 4rem; color: var(--fg); }
    h1 { font-size: 1.75rem; margin: 0 0 0.25rem; }
    h2 { font-size: 1.15rem; margin: 2rem 0 0.75rem; }
    p, li { color: var(--muted); }
    .meta { font-size: 0.9rem; margin-bottom: 1.5rem; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.5rem 0.6rem; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .ok { color: var(--ok); font-weight: 600; }
    .warn { color: var(--warn); font-weight: 600; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.75rem; margin: 1rem 0 0; }
    .card { border: 1px solid var(--line); border-radius: 0.5rem; padding: 0.85rem 0.9rem; }
    .card strong { display: block; font-size: 1.5rem; color: var(--fg); }
    .card span { font-size: 0.85rem; color: var(--muted); }
    a { color: inherit; }
    pre.mermaid { overflow: auto; border: 1px solid var(--line); border-radius: 0.5rem; padding: 1rem; background: color-mix(in oklab, Canvas 92%, CanvasText 8%); color: var(--fg); font-size: 0.85rem; }
    ul.links { padding-left: 1.2rem; }
  </style>
  <script type="module">
    import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
    mermaid.initialize({ startOnLoad: true, theme: "neutral" });
  </script>
</head>
<body>
  <h1>Architecture report</h1>
  <p class="meta">Generated ${generatedAt}. Sources: dependency-cruiser, knip, jscpd.</p>

  ${section(
    "Snapshot",
    `<div class="cards">
      <div class="card"><strong>${metrics.cycles}</strong><span>circular chains</span></div>
      <div class="card"><strong>${metrics.orphans}</strong><span>orphan modules</span></div>
      <div class="card"><strong>${metrics.knipIssues}</strong><span>knip issues</span></div>
      <div class="card"><strong>${metrics.clones}</strong><span>clone groups</span></div>
    </div>`,
  )}

  ${section("Tool runs", `<table><thead><tr><th>Tool</th><th>Status</th><th>Detail</th></tr></thead><tbody>\n${rows}\n</tbody></table>`)}

  ${section(
    "Package map",
    metrics.packagesMermaid
      ? `<p>Collapsed import graph across packages (and e2e/scripts).</p><pre class="mermaid">${escapeHtml(metrics.packagesMermaid)}</pre>`
      : `<p>No Mermaid package map was produced.</p>`,
  )}

  ${section(
    "Details",
    `<ul class="links">
      <li><a href="./deps.html">dependency-cruiser graph</a> · <a href="./deps.txt">text report</a></li>
      <li><a href="./knip.json">knip JSON</a>${metrics.knipMd ? ' · <a href="./knip.md">knip markdown</a>' : ""}</li>
      <li><a href="./jscpd/html/index.html">jscpd HTML</a> · <a href="./jscpd/jscpd-report.json">jscpd JSON</a></li>
      <li><a href="./summary.json">summary.json</a></li>
    </ul>`,
  )}
</body>
</html>
`;
}

/** @param {string} value */
function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** @param {string} source */
function packageBucket(source) {
  const packageMatch = source.match(/^packages\/([^/]+)/);
  if (packageMatch) return packageMatch[1];
  if (source.startsWith("e2e/") || source === "e2e") return "e2e";
  if (source.startsWith("scripts/") || source === "scripts") return "scripts";
  return null;
}

/** @param {string} name */
function mermaidId(name) {
  return name.replaceAll(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function main() {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await mkdir(join(outDir, "jscpd"), { recursive: true });

  /** @type {ToolResult[]} */
  const results = [];

  const cruiseHtml = run("npx", [
    "dependency-cruiser",
    "packages",
    "e2e",
    "scripts",
    "--config",
    ".dependency-cruiser.cjs",
    "--output-type",
    "html",
    "--output-to",
    join(outDir, "deps.html"),
  ]);
  const cruiseText = run("npx", [
    "dependency-cruiser",
    "packages",
    "e2e",
    "scripts",
    "--config",
    ".dependency-cruiser.cjs",
    "--output-type",
    "err",
  ]);
  await writeFile(join(outDir, "deps.txt"), `${cruiseText.stdout}${cruiseText.stderr}`);
  const cruiseJson = run("npx", [
    "dependency-cruiser",
    "packages",
    "e2e",
    "scripts",
    "--config",
    ".dependency-cruiser.cjs",
    "--output-type",
    "json",
  ]);
  await writeFile(join(outDir, "deps.json"), cruiseJson.stdout || "{}");

  let cycles = 0;
  let orphans = 0;
  /** @type {string} */
  let packagesMermaid = "";
  try {
    const graph = JSON.parse(cruiseJson.stdout || "{}");
    const modules = Array.isArray(graph.modules) ? graph.modules : [];
    orphans = modules.filter((m) => isRecord(m) && m.orphan === true).length;
    /** @type {Set<string>} */
    const edges = new Set();
    /** @type {Set<string>} */
    const nodes = new Set();
    for (const mod of modules) {
      if (!isRecord(mod) || typeof mod.source !== "string") continue;
      const fromPkg = packageBucket(mod.source);
      if (!fromPkg) continue;
      nodes.add(fromPkg);
      if (!Array.isArray(mod.dependencies)) continue;
      for (const dep of mod.dependencies) {
        if (!isRecord(dep)) continue;
        if (dep.circular === true) cycles += 1;
        if (typeof dep.resolved !== "string") continue;
        const toPkg = packageBucket(dep.resolved);
        if (!toPkg || toPkg === fromPkg) continue;
        nodes.add(toPkg);
        edges.add(`${fromPkg}-->${toPkg}`);
      }
    }
    packagesMermaid = [
      "flowchart LR",
      ...[...nodes].sort().map((name) => `  ${mermaidId(name)}["${name}"]`),
      ...[...edges]
        .sort()
        .map((edge) => {
          const [from, to] = edge.split("-->");
          return `  ${mermaidId(from)} --> ${mermaidId(to)}`;
        }),
    ].join("\n");
    await writeFile(join(outDir, "packages.mmd"), `${packagesMermaid}\n`);
  } catch {
    // keep zeros / empty map
  }

  results.push({
    name: "dependency-cruiser",
    ok: cruiseHtml.status === 0 && cruiseText.status === 0,
    detail:
      cruiseHtml.error?.message ||
      `exit ${cruiseText.status}; see deps.html / deps.txt (${cycles} circular edges, ${orphans} orphans)`,
    exitCode: cruiseText.status,
  });

  const knipJsonPath = join(outDir, "knip.json");
  const knipMdPath = join(outDir, "knip.md");
  const knipJson = run("npx", ["knip", "--reporter", "json", "--no-exit-code"]);
  const knipMd = run("npx", ["knip", "--reporter", "markdown", "--no-exit-code"]);
  await writeFile(knipJsonPath, knipJson.stdout || "{}");
  await writeFile(knipMdPath, knipMd.stdout || "");

  let knipIssues = 0;
  try {
    const knip = JSON.parse(knipJson.stdout || "{}");
    const buckets = [
      "files",
      "dependencies",
      "devDependencies",
      "optionalPeerDependencies",
      "unlisted",
      "binaries",
      "unresolved",
      "exports",
      "types",
      "nsExports",
      "nsTypes",
      "duplicates",
      "enumMembers",
      "namespaceMembers",
      "classMembers",
    ];
    for (const key of buckets) {
      const value = knip[key];
      if (Array.isArray(value)) knipIssues += value.length;
    }
    if (Array.isArray(knip.issues)) {
      for (const issue of knip.issues) {
        if (!isRecord(issue)) continue;
        for (const key of buckets) {
          const value = issue[key];
          if (Array.isArray(value)) knipIssues += value.length;
        }
      }
    }
  } catch {
    // keep zero
  }

  results.push({
    name: "knip",
    ok: knipIssues === 0 && !knipJson.error,
    detail: knipJson.error?.message || `${knipIssues} issue(s); see knip.md`,
    exitCode: knipJson.status,
  });

  const jscpd = run("npx", [
    "jscpd",
    "packages",
    "--config",
    ".jscpd.json",
    "--output",
    join(outDir, "jscpd"),
  ]);
  let clones = 0;
  try {
    const jscpdReport = JSON.parse(await readFile(join(outDir, "jscpd", "jscpd-report.json"), "utf8"));
    const duplicates = jscpdReport?.duplicates;
    clones = Array.isArray(duplicates) ? duplicates.length : 0;
  } catch {
    // keep zero
  }

  results.push({
    name: "jscpd",
    ok: !jscpd.error && clones === 0,
    detail: jscpd.error?.message || `${clones} clone group(s); see jscpd/html/index.html`,
    exitCode: jscpd.status,
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    metrics: { cycles, orphans, knipIssues, clones },
    results,
  };
  await writeFile(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  await writeFile(
    join(outDir, "index.html"),
    renderIndex(results, {
      cycles,
      orphans,
      knipIssues,
      clones,
      packagesMermaid,
      knipMd: Boolean(knipMd.stdout?.trim()),
    }),
  );

  console.log(`Architecture report written to ${outDir}`);
  console.log(JSON.stringify(summary.metrics));
}

await main();
