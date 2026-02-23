import { expect, test } from "@playwright/test";

test("dragging a node does not leave browser text selection behind", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 300, y: 260 }, clickCount: 2 });
  await page.keyboard.press("Escape");
  await canvas.click({ position: { x: 20, y: 20 } });

  const node = page.getByTestId("node-n0002");
  const box = await node.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 40);
  await page.mouse.move(box.x + 700, box.y + 40);
  await page.mouse.up();

  const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? "");
  expect(selectedText).toBe("");
});
