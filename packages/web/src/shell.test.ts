import { preview, build } from "vite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("opening the web app shows a shell", async () => {
  await withPreview(async (base) => {
    const html = await (await fetch(base)).text();
    expect(html).toContain("Personal finance tracker");
  });
});

test("the shell offers email one-time code sign-in", async () => {
  await withPreview(async (base) => {
    const html = await (await fetch(base)).text();
    expect(html).toMatch(/type=["']email["']/);
    expect(html).toMatch(/one-time code/i);
    expect(html).not.toMatch(/type=["']password["']/i);
    expect(html).not.toMatch(/google/i);
    expect(html).not.toMatch(/wizard/i);
    expect(html).not.toMatch(/link telegram/i);
    const telegramScript = html.indexOf("https://telegram.org/js/telegram-web-app.js");
    const appScript = html.search(/<script type=["']module["']/);
    expect(telegramScript).toBeGreaterThan(-1);
    expect(appScript).toBeGreaterThan(telegramScript);
    const body = html.slice(html.search(/<body/i));
    expect(body).not.toMatch(/telegram/i);
  });
});

test("the app meets PWA install criteria", async () => {
  await withPreview(async (base) => {
    const html = await (await fetch(base)).text();
    expect(html).toMatch(/rel=["']manifest["']/);
    expect(html).toMatch(/rel=["']apple-touch-icon["']/);
    expect(html).toMatch(/rel=["']icon["']/);

    const appleIcon = await fetch(new URL("/apple-touch-icon.png", base));
    expect(appleIcon.ok).toBe(true);
    expect(appleIcon.headers.get("content-type")).toMatch(/image\/png/);

    const favicon = await fetch(new URL("/favicon.ico", base));
    expect(favicon.ok).toBe(true);

    const manifestResponse = await fetch(new URL("/manifest.webmanifest", base));
    expect(manifestResponse.ok).toBe(true);
    const manifest = (await manifestResponse.json()) as {
      name?: string;
      short_name?: string;
      start_url?: string;
      display?: string;
      prefer_related_applications?: boolean;
      icons?: { src: string; sizes: string; type?: string }[];
    };
    expect(manifest.name || manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBeTruthy();
    expect(["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"]).toContain(
      manifest.display,
    );
    expect(manifest.prefer_related_applications ?? false).toBe(false);

    const icons = manifest.icons ?? [];
    expect(icons.some((icon) => icon.sizes.split(" ").includes("192x192"))).toBe(true);
    expect(icons.some((icon) => icon.sizes.split(" ").includes("512x512"))).toBe(true);

    const sw = await fetch(new URL("/sw.js", base));
    expect(sw.ok).toBe(true);
    expect(await sw.text()).toContain("precacheAndRoute");

    for (const icon of icons) {
      const wanted = icon.sizes.split(" ").find((size) => size === "192x192" || size === "512x512");
      if (!wanted) {
        continue;
      }
      const response = await fetch(new URL(icon.src, base));
      expect(response.ok, icon.src).toBe(true);
      expect(response.headers.get("content-type")).toMatch(/image\/png/);
      const size = pngSize(new Uint8Array(await response.arrayBuffer()));
      const [width, height] = wanted.split("x").map(Number);
      expect(size).toEqual({ width, height });
    }
  });
});

async function withPreview(run: (base: string) => Promise<void>): Promise<void> {
  await build({ root: packageRoot, logLevel: "error" });
  const server = await preview({
    root: packageRoot,
    logLevel: "error",
    preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  });
  try {
    await run(server.resolvedUrls?.local[0] ?? "http://127.0.0.1:4173/");
  } finally {
    await server.close();
  }
}

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
