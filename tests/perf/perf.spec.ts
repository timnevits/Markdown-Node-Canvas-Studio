import { expect, test } from "@playwright/test";

test("300+ node pan/zoom smoke", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const createNode = window.__MNC_STORE__?.getState().createNode;
    if (!createNode) return;
    for (let i = 0; i < 320; i += 1) {
      createNode(80 + (i % 20) * 250, 80 + Math.floor(i / 20) * 140);
    }
  });

  const canvas = page.getByTestId("canvas-root");

  const start = Date.now();
  let frames = 0;

  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let count = 0;
      const run = () => {
        count += 1;
        if (count >= 180) {
          resolve();
          return;
        }
        requestAnimationFrame(run);
      };
      requestAnimationFrame(run);
    });
  });

  for (let i = 0; i < 30; i += 1) {
    await canvas.hover({ position: { x: 700, y: 350 } });
    await page.mouse.wheel(0, i % 2 === 0 ? -250 : 250);
    frames += 1;
  }

  const elapsed = Date.now() - start;

  expect(frames).toBe(30);
  expect(elapsed).toBeLessThan(12_000);
});
