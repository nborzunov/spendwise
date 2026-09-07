import { expect, test } from "@playwright/test";
import { addExpenseCategory, signIn } from "./helpers";

test.use({
  viewport: { width: 320, height: 568 },
  isMobile: true,
  hasTouch: true,
});

test("the Month ticket stays inside a phone screen with padding on both sides", async ({
  page,
  request,
}) => {
  await signIn(page, request, "phone-layout@example.com");
  await addExpenseCategory(page, "Restaurants and dining out", "1200");

  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const paper = document.querySelector(".thermal");
    if (!(paper instanceof HTMLElement)) {
      return null;
    }
    const style = getComputedStyle(paper);
    const box = paper.getBoundingClientRect();
    const dash = document.querySelector(".dash");
    const dashBox = dash?.getBoundingClientRect();
    const row = document.querySelector(".line.row");
    const rowBox = row?.getBoundingClientRect();
    return {
      inner: window.innerWidth,
      rootScroll: root.scrollWidth,
      padLeft: Number.parseFloat(style.paddingLeft),
      padRight: Number.parseFloat(style.paddingRight),
      paperLeft: box.left,
      paperRight: box.right,
      dashLeft: dashBox?.left ?? 0,
      dashRight: dashBox?.right ?? 0,
      dashScroll: dash instanceof HTMLElement ? dash.scrollWidth : 0,
      dashClient: dash instanceof HTMLElement ? dash.clientWidth : 0,
      rowRight: rowBox?.right ?? 0,
    };
  });

  expect(metrics).toBeTruthy();
  expect(metrics!.rootScroll).toBeLessThanOrEqual(metrics!.inner);
  expect(metrics!.paperRight).toBeLessThanOrEqual(metrics!.inner);
  expect(metrics!.padLeft).toBeGreaterThanOrEqual(16);
  expect(metrics!.padRight).toBeGreaterThanOrEqual(16);
  expect(metrics!.dashLeft).toBeGreaterThanOrEqual(metrics!.paperLeft + 16);
  expect(metrics!.dashRight).toBeLessThanOrEqual(metrics!.paperRight - 16);
  expect(metrics!.dashScroll).toBeLessThanOrEqual(metrics!.dashClient + 1);
  expect(metrics!.rowRight).toBeLessThanOrEqual(metrics!.paperRight - 16);
});
