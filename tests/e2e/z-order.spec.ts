import { expect, test } from "@playwright/test";

test("selecting a node brings it to front", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 280, y: 260 }, clickCount: 2 }); // n0002
  await canvas.click({ position: { x: 360, y: 300 }, clickCount: 2 }); // n0003 overlaps n0002

  // Click a non-overlapped part of n0002, then verify overlap topmost changes.
  await canvas.click({ position: { x: 230, y: 245 } });

  await expect
    .poll(async () => page.evaluate(() => window.__MNC_STORE__?.getState().selectedIds[0] ?? null))
    .toBe("n0002");

  const topNodeId = await page.evaluate(() => {
    const hit = document.elementFromPoint(330, 280) as HTMLElement | null;
    return hit?.closest("[data-node-id]")?.getAttribute("data-node-id") ?? null;
  });

  expect(topNodeId).toBe("n0002");
});
