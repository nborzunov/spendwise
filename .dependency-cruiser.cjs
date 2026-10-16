/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "warn",
      comment: "Circular dependencies make the graph harder to change.",
      from: {},
      to: {
        circular: true,
        // Domain Books aggregates entity types; those modules import Books for mutators.
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "Orphans are candidates for dead code (tests and entrypoints excluded).",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)index\\.ts$",
          "(^|/)main\\.ts$",
          "(^|/)server\\.ts$",
          "\\.test\\.ts$",
          "\\.spec\\.ts$",
          "(^|/)vite\\.config\\.ts$",
          "(^|/)vitest\\.config\\.ts$",
          "(^|/)vitest\\.setup\\.ts$",
          "(^|/)svelte\\.config\\.js$",
          "(^|/)e2e/",
          "\\.spec\\.ts$",
        ],
      },
      to: {},
    },
    {
      name: "clients-not-into-api-internals",
      severity: "error",
      comment: "Web should talk to the API over HTTP, not import api source.",
      from: { path: "^packages/web/" },
      to: { path: "^packages/api/" },
    },
    {
      name: "domain-not-into-clients",
      severity: "error",
      comment: "Domain stays free of web/api/bot adapters.",
      from: { path: "^packages/domain/" },
      to: { path: "^packages/(api|web|telegram-bot)/" },
    },
  ],
  options: {
    doNotFollow: {
      path: ["node_modules", "jsr:", "npm:", "https?://"],
    },
    tsConfig: {
      fileName: "tsconfig.architecture.json",
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: [".ts", ".js", ".svelte", ".mjs", ".cjs"],
    },
    includeOnly: {
      path: "^(packages|e2e|scripts)/",
    },
    exclude: {
      path: [
        "node_modules",
        "dist",
        "dev-dist",
        "architecture-report",
        "(^|/)vite\\.config\\.ts$",
        "(^|/)vitest\\.config\\.ts$",
        "(^|/)vitest\\.setup\\.ts$",
        "(^|/)svelte\\.config\\.js$",
        "\\.test\\.ts$",
        "\\.spec\\.ts$",
        "^e2e/",
      ],
    },
    reporterOptions: {
      dot: {
        collapsePattern: "^packages/[^/]+|^e2e|^scripts",
        theme: {
          graph: { rankdir: "LR", splines: "true", overlap: "false" },
        },
      },
      archi: {
        collapsePattern: "^packages/[^/]+|^e2e|^scripts",
      },
      text: {
        highlightFocused: true,
      },
    },
  },
};
