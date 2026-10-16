#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "architecture-report");

/**
 * @typedef {{
 *   name: string,
 *   ok: boolean,
 *   detail: string,
 *   exitCode: number,
 *   href: string,
 *   embed: string,
 * }} ToolResult
 */

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string }} [opts]
 */
function run(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    cwd: opts.cwd ?? root,
    encoding: "utf8",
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
 * @param {{ cycles: number, orphans: number, knipIssues: number, clones: number, moduleMermaid: string }} metrics
 */
function renderIndex(results, metrics) {
  const generatedAt = new Date().toISOString();
  const nested = results
    .map((r) => {
      const status = r.ok ? "ok" : "findings";
      return `<details class="tool" ${r.ok ? "" : "open"}>
  <summary>
    <span class="tool-name"><a href="${escapeHtml(r.href)}">${escapeHtml(r.name)}</a></span>
    <span class="${r.ok ? "ok" : "warn"}">${status}</span>
    <span class="tool-detail">${escapeHtml(r.detail)}</span>
  </summary>
  <div class="embed">
    <p class="embed-bar"><a href="${escapeHtml(r.href)}" target="_blank" rel="noreferrer">Open full report ↗</a></p>
    <iframe src="${escapeHtml(r.embed)}" title="${escapeHtml(r.name)} report" loading="lazy"></iframe>
  </div>
</details>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Architecture report</title>
  <style>
    :root { color-scheme: light dark; --fg: CanvasText; --muted: color-mix(in oklab, CanvasText 55%, Canvas); --line: color-mix(in oklab, CanvasText 18%, Canvas); --ok: #1a7f37; --warn: #9a6700; --panel: color-mix(in oklab, Canvas 92%, CanvasText 8%); }
    body { font: 16px/1.45 system-ui, sans-serif; margin: 0 auto; max-width: 72rem; padding: 2rem 1.25rem 4rem; color: var(--fg); }
    h1 { font-size: 1.75rem; margin: 0 0 0.25rem; }
    h2 { font-size: 1.15rem; margin: 2rem 0 0.75rem; }
    p { color: var(--muted); }
    .meta { font-size: 0.9rem; margin-bottom: 1.5rem; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.75rem; margin: 1rem 0 0; }
    .card { border: 1px solid var(--line); border-radius: 0.5rem; padding: 0.85rem 0.9rem; }
    .card strong { display: block; font-size: 1.5rem; color: var(--fg); }
    .card span { font-size: 0.85rem; color: var(--muted); }
    a { color: inherit; }
    .ok { color: var(--ok); font-weight: 600; }
    .warn { color: var(--warn); font-weight: 600; }
    details.tool { border: 1px solid var(--line); border-radius: 0.5rem; margin: 0.65rem 0; overflow: hidden; background: var(--panel); }
    details.tool > summary { cursor: pointer; list-style: none; display: grid; grid-template-columns: minmax(8rem, 12rem) 5.5rem 1fr; gap: 0.75rem; align-items: baseline; padding: 0.85rem 1rem; }
    details.tool > summary::-webkit-details-marker { display: none; }
    details.tool > summary .tool-name { font-weight: 600; }
    details.tool > summary .tool-detail { color: var(--muted); font-size: 0.92rem; }
    .embed { border-top: 1px solid var(--line); background: Canvas; }
    .embed-bar { margin: 0; padding: 0.55rem 1rem; font-size: 0.9rem; border-bottom: 1px solid var(--line); }
    .embed iframe { display: block; width: 100%; height: min(70vh, 48rem); border: 0; background: Canvas; }
    .map-wrap { overflow: auto; border: 1px solid var(--line); border-radius: 0.5rem; padding: 1rem; background: var(--panel); }
    .map-wrap .mermaid { min-width: 64rem; }
  </style>
  <script type="module">
    import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
    mermaid.initialize({
      startOnLoad: true,
      theme: "neutral",
      flowchart: { curve: "basis", nodeSpacing: 28, rankSpacing: 48, padding: 12 },
    });
  </script>
</head>
<body>
  <h1>Architecture report</h1>
  <p class="meta">Generated ${generatedAt}. Sources: dependency-cruiser, knip, jscpd.</p>

  ${section(
    "Snapshot",
    `<div class="cards">
      <div class="card"><strong>${metrics.cycles}</strong><span>circular edges</span></div>
      <div class="card"><strong>${metrics.orphans}</strong><span>orphan modules</span></div>
      <div class="card"><strong>${metrics.knipIssues}</strong><span>knip issues</span></div>
      <div class="card"><strong>${metrics.clones}</strong><span>clone groups</span></div>
    </div>`,
  )}

  ${section(
    "Tool runs",
    `<p>Expand a tool to read its report here, or open the full page.</p>\n${nested}`,
  )}

  ${section(
    "Module map",
    metrics.moduleMermaid
      ? `<p>Import graph by module, grouped by package (tests omitted). Scroll sideways if needed.</p>
    <div class="map-wrap"><pre class="mermaid">${escapeHtml(metrics.moduleMermaid)}</pre></div>
    <p><a href="./modules.mmd">modules.mmd</a> · <a href="./deps.html">interactive dependency-cruiser graph</a></p>`
      : `<p>No module map was produced. See <a href="./deps.html">deps.html</a>.</p>`,
  )}
</body>
</html>
`;
}

/** @param {string} markdown */
function markdownToHtmlPage(markdown) {
  const body = escapeHtml(markdown)
    .replaceAll(/^### (.+)$/gm, "<h3>$1</h3>")
    .replaceAll(/^## (.+)$/gm, "<h2>$1</h2>")
    .replaceAll(/^# (.+)$/gm, "<h1>$1</h1>")
    .replaceAll(
      /^\|(.+)\|$/gm,
      (row) =>
        `<tr>${row
          .slice(1, -1)
          .split("|")
          .map((cell) => `<td>${cell.trim()}</td>`)
          .join("")}</tr>`,
    )
    .replaceAll(/(?:<tr>.*?<\/tr>\n?)+/gs, (table) => {
      const rows = table.trim().split("\n");
      if (rows.length < 2) return table;
      const head = rows[0].replaceAll("<td>", "<th>").replaceAll("</td>", "</th>");
      const bodyRows = rows.slice(2).join("\n");
      return `<table>${head}${bodyRows}</table>`;
    });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>knip report</title>
  <style>
    :root { color-scheme: light dark; }
    body { font: 15px/1.45 system-ui, sans-serif; margin: 1.25rem; }
    h1, h2, h3 { line-height: 1.2; }
    table { border-collapse: collapse; width: 100%; margin: 0.75rem 0 1.5rem; }
    th, td { border: 1px solid color-mix(in oklab, CanvasText 18%, Canvas); padding: 0.4rem 0.55rem; text-align: left; vertical-align: top; }
    th { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.03em; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  </style>
</head>
<body>
${body}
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
function packageOf(source) {
  const packageMatch = source.match(/^packages\/([^/]+)/);
  if (packageMatch) return packageMatch[1];
  if (source.startsWith("e2e/") || source === "e2e") return "e2e";
  if (source.startsWith("scripts/") || source === "scripts") return "scripts";
  return null;
}

/** @param {string} source */
function moduleLabel(source) {
  const cleaned = source
    .replace(/^packages\//, "")
    .replace(/\.svelte$/, "")
    .replace(/\.tsx?$/, "")
    .replace(/\.mjs$/, "")
    .replace(/\.cjs$/, "")
    .replace(/\.js$/, "");
  const pkg = packageOf(source);
  if (!pkg) return cleaned;
  const rest = cleaned.slice(pkg.length + 1).replace(/^src\//, "");
  return rest || pkg;
}

/** @param {string} source */
function isMapNoise(source) {
  return (
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(source) ||
    /\/vitest\.setup\./.test(source) ||
    /\/vite\.config\./.test(source) ||
    /\/vitest\.config\./.test(source) ||
    /\/svelte\.config\./.test(source) ||
    source.startsWith("node_modules/") ||
    source.startsWith("jsr:") ||
    source.startsWith("npm:")
  );
}

/** @param {string} name */
function mermaidId(name) {
  return `n_${name.replaceAll(/[^a-zA-Z0-9]/g, "_")}`;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {Array<Record<string, unknown>>} modules
 */
function buildPackageMermaid(modules) {
  /** @type {Set<string>} */
  const nodes = new Set();
  /** @type {Set<string>} */
  const edges = new Set();

  for (const mod of modules) {
    if (typeof mod.source !== "string" || isMapNoise(mod.source)) continue;
    const fromPkg = packageOf(mod.source);
    if (!fromPkg) continue;
    nodes.add(fromPkg);
    if (!Array.isArray(mod.dependencies)) continue;
    for (const dep of mod.dependencies) {
      if (!isRecord(dep) || typeof dep.resolved !== "string" || isMapNoise(dep.resolved)) continue;
      const toPkg = packageOf(dep.resolved);
      if (!toPkg || toPkg === fromPkg) continue;
      nodes.add(toPkg);
      edges.add(`${fromPkg}-->${toPkg}`);
    }
  }

  return [
    "flowchart LR",
    ...[...nodes].sort().map((name) => `  ${mermaidId(name)}["${name}"]`),
    ...[...edges]
      .sort()
      .map((edge) => {
        const [from, to] = edge.split("-->");
        return `  ${mermaidId(from)} --> ${mermaidId(to)}`;
      }),
  ].join("\n");
}

const PR_COMMENT_CHAR_LIMIT = 60_000;

/**
 * @param {unknown} duplicates
 */
function formatCloneFindings(duplicates) {
  if (!Array.isArray(duplicates) || duplicates.length === 0) {
    return "_No clone groups._\n";
  }

  const rows = duplicates.map((dup, index) => {
    if (!isRecord(dup)) return `${index + 1}. (unparsed clone)`;
    const first = isRecord(dup.firstFile) ? dup.firstFile : {};
    const second = isRecord(dup.secondFile) ? dup.secondFile : {};
    const firstName = typeof first.name === "string" ? first.name : "?";
    const secondName = typeof second.name === "string" ? second.name : "?";
    const firstStart = isRecord(first.startLoc) ? first.startLoc.line : first.start;
    const firstEnd = isRecord(first.endLoc) ? first.endLoc.line : first.end;
    const secondStart = isRecord(second.startLoc) ? second.startLoc.line : second.start;
    const secondEnd = isRecord(second.endLoc) ? second.endLoc.line : second.end;
    const lines = typeof dup.lines === "number" ? dup.lines : "?";
    const fragment =
      typeof dup.fragment === "string"
        ? dup.fragment.split("\n").slice(0, 4).join("\n")
        : "";
    return `${index + 1}. **${lines} lines** — \`${firstName}:${firstStart}-${firstEnd}\` ↔ \`${secondName}:${secondStart}-${secondEnd}\`
\`\`\`ts
${fragment}
\`\`\``;
  });

  return `${rows.join("\n\n")}\n`;
}

/** @param {string} depsText */
function cleanDepsText(depsText) {
  return depsText
    .split("\n")
    .filter((line) => !line.includes("npm warn "))
    .join("\n")
    .trim();
}

/**
 * @param {ToolResult[]} results
 * @param {{
 *   cycles: number,
 *   orphans: number,
 *   knipIssues: number,
 *   clones: number,
 *   packageMermaid: string,
 *   runUrl: string,
 *   knipMarkdown: string,
 *   depsText: string,
 *   cloneFindings: string,
 * }} metrics
 */
function renderPrComment(results, metrics) {
  const toolRows = results
    .map((r) => `| ${r.name} | ${r.ok ? "ok" : "findings"} | ${r.detail} |`)
    .join("\n");
  const runLine = metrics.runUrl
    ? `Optional HTML dashboard (nested views): download the **architecture-report** artifact from [this CI run](${metrics.runUrl}) and open \`index.html\`.`
    : "Optional HTML dashboard: run `npm run architecture-report` and open `architecture-report/index.html`.";
  const knipBody = metrics.knipMarkdown.trim() || "_No knip findings._";
  const depsBody = cleanDepsText(metrics.depsText) || "_No dependency-cruiser findings._";

  let body = `<!-- architecture-report-sticky -->
## Architecture report (actionable)

This comment is the full machine-readable finding list for an AI agent or human fixer.
Work top to bottom. Prefer the smallest safe change. Do not change product behavior unless a finding requires it.
Re-run \`npm run architecture-report\` after fixes and clear each section that goes to zero.

### Fix order

1. **dependency-cruiser** — break circular imports; delete or wire orphans
2. **knip** — remove unused exports/types, or use them; do not leave dead public surface
3. **jscpd** — extract shared helpers, or leave a short comment only if the clone is intentional and tiny

| Metric | Count |
| --- | ---: |
| Circular edges | ${metrics.cycles} |
| Orphan modules | ${metrics.orphans} |
| Knip issues | ${metrics.knipIssues} |
| Clone groups | ${metrics.clones} |

| Tool | Status | Detail |
| --- | --- | --- |
${toolRows}

### Package map

\`\`\`mermaid
${metrics.packageMermaid}
\`\`\`

### dependency-cruiser findings

\`\`\`text
${depsBody}
\`\`\`

### knip findings

${knipBody}

### jscpd findings

${metrics.cloneFindings}

${runLine}
`;

  if (body.length > PR_COMMENT_CHAR_LIMIT) {
    body = `${body.slice(0, PR_COMMENT_CHAR_LIMIT)}

…truncated for GitHub comment size. Open the CI artifact \`architecture-report/\` for the remainder.
`;
  }

  return body;
}

/**
 * @param {Array<Record<string, unknown>>} modules
 */
function buildModuleMermaid(modules) {
  /** @type {Map<string, Set<string>>} */
  const byPackage = new Map();
  /** @type {Set<string>} */
  const edges = new Set();
  /** @type {Set<string>} */
  const nodes = new Set();

  for (const mod of modules) {
    if (typeof mod.source !== "string" || isMapNoise(mod.source)) continue;
    const fromPkg = packageOf(mod.source);
    if (!fromPkg) continue;
    nodes.add(mod.source);
    if (!byPackage.has(fromPkg)) byPackage.set(fromPkg, new Set());
    byPackage.get(fromPkg)?.add(mod.source);

    if (!Array.isArray(mod.dependencies)) continue;
    for (const dep of mod.dependencies) {
      if (!isRecord(dep) || typeof dep.resolved !== "string") continue;
      if (isMapNoise(dep.resolved)) continue;
      const toPkg = packageOf(dep.resolved);
      if (!toPkg) continue;
      nodes.add(dep.resolved);
      if (!byPackage.has(toPkg)) byPackage.set(toPkg, new Set());
      byPackage.get(toPkg)?.add(dep.resolved);
      edges.add(`${mod.source}\0${dep.resolved}`);
    }
  }

  const lines = ["flowchart TB"];
  for (const pkg of [...byPackage.keys()].sort()) {
    const subgraphId = mermaidId(`pkg_${pkg}`);
    lines.push(`  subgraph ${subgraphId}["${pkg}"]`);
    lines.push("    direction TB");
    for (const source of [...(byPackage.get(pkg) ?? [])].sort()) {
      if (!nodes.has(source)) continue;
      lines.push(`    ${mermaidId(source)}["${moduleLabel(source)}"]`);
    }
    lines.push("  end");
  }

  for (const edge of [...edges].sort()) {
    const [from, to] = edge.split("\0");
    if (!nodes.has(from) || !nodes.has(to)) continue;
    lines.push(`  ${mermaidId(from)} --> ${mermaidId(to)}`);
  }

  return lines.join("\n");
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
  let moduleMermaid = "";
  /** @type {string} */
  let packageMermaid = "";
  try {
    const graph = JSON.parse(cruiseJson.stdout || "{}");
    const modules = Array.isArray(graph.modules)
      ? graph.modules.filter((m) => isRecord(m))
      : [];
    orphans = modules.filter((m) => m.orphan === true).length;
    for (const mod of modules) {
      if (!Array.isArray(mod.dependencies)) continue;
      for (const dep of mod.dependencies) {
        if (isRecord(dep) && dep.circular === true) cycles += 1;
      }
    }
    const typedModules = /** @type {Array<Record<string, unknown>>} */ (modules);
    moduleMermaid = buildModuleMermaid(typedModules);
    packageMermaid = buildPackageMermaid(typedModules);
    await writeFile(join(outDir, "modules.mmd"), `${moduleMermaid}\n`);
    await writeFile(join(outDir, "packages.mmd"), `${packageMermaid}\n`);
  } catch {
    // keep zeros / empty map
  }

  results.push({
    name: "dependency-cruiser",
    ok: cruiseHtml.status === 0 && cruiseText.status === 0,
    detail: cruiseHtml.error?.message || `${cycles} circular edges, ${orphans} orphans`,
    exitCode: cruiseText.status,
    href: "./deps.html",
    embed: "./deps.html",
  });

  const knipJson = run("npx", ["knip", "--reporter", "json", "--no-exit-code"]);
  const knipMd = run("npx", ["knip", "--reporter", "markdown", "--no-exit-code"]);
  await writeFile(join(outDir, "knip.json"), knipJson.stdout || "{}");
  await writeFile(join(outDir, "knip.md"), knipMd.stdout || "");
  await writeFile(join(outDir, "knip.html"), markdownToHtmlPage(knipMd.stdout || "# Knip\n\nNo output.\n"));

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
    detail: knipJson.error?.message || `${knipIssues} issue(s)`,
    exitCode: knipJson.status,
    href: "./knip.html",
    embed: "./knip.html",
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
  /** @type {string} */
  let cloneFindings = "_No clone groups._\n";
  try {
    const jscpdReport = JSON.parse(await readFile(join(outDir, "jscpd", "jscpd-report.json"), "utf8"));
    const duplicates = jscpdReport?.duplicates;
    clones = Array.isArray(duplicates) ? duplicates.length : 0;
    cloneFindings = formatCloneFindings(duplicates);
  } catch {
    // keep zero
  }

  results.push({
    name: "jscpd",
    ok: !jscpd.error && clones === 0,
    detail: jscpd.error?.message || `${clones} clone group(s)`,
    exitCode: jscpd.status,
    href: "./jscpd/html/index.html",
    embed: "./jscpd/html/index.html",
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    metrics: { cycles, orphans, knipIssues, clones },
    results: results.map(({ name, ok, detail, exitCode, href }) => ({
      name,
      ok,
      detail,
      exitCode,
      href,
    })),
  };
  const runUrl = process.env.ARCHITECTURE_RUN_URL ?? "";
  const depsText = `${cruiseText.stdout}${cruiseText.stderr}`;
  const prComment = renderPrComment(results, {
    cycles,
    orphans,
    knipIssues,
    clones,
    packageMermaid,
    runUrl,
    knipMarkdown: knipMd.stdout || "",
    depsText,
    cloneFindings,
  });

  await writeFile(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  await writeFile(join(outDir, "pr-comment.md"), prComment);
  await writeFile(
    join(outDir, "index.html"),
    renderIndex(results, {
      cycles,
      orphans,
      knipIssues,
      clones,
      moduleMermaid,
    }),
  );

  console.log(`Architecture report written to ${outDir}`);
  console.log(JSON.stringify(summary.metrics));
}

await main();
