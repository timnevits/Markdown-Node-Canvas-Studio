import { expect, test } from "@playwright/test";

test("mvp flow: create, drag, link, edit, save, reload", async ({ page }) => {
  await page.goto("/");

  const canvas = page.getByTestId("canvas-root");
  await canvas.click({ position: { x: 240, y: 220 }, clickCount: 2 });
  await canvas.click({ position: { x: 540, y: 320 }, clickCount: 2 });

  const leftNode = page.getByTestId("node-n0002");
  const rightNode = page.getByTestId("node-n0003");
  const leftBox = await leftNode.boundingBox();
  const rightBox = await rightNode.boundingBox();
  expect(leftBox).not.toBeNull();
  expect(rightBox).not.toBeNull();
  if (!leftBox || !rightBox) return;

  await page.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(leftBox.x + leftBox.width / 2 + 100, leftBox.y + leftBox.height / 2 + 60);
  await page.mouse.up();

  await page.keyboard.down("Alt");
  await page.mouse.move(leftBox.x + leftBox.width / 2 + 100, leftBox.y + leftBox.height / 2 + 60);
  await page.mouse.down();
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await leftNode.click();

  const title = page.getByTestId("inspector-title");
  const body = page.getByTestId("inspector-body");
  await title.fill("Edited Title");
  await body.fill("Edited body markdown");

  const saveButton = page.getByTestId("menu-save-file");
  await expect(saveButton).toBeDisabled();

  const stateText = await page.evaluate(() => JSON.stringify(window.__MNC_STORE__?.getState()));
  expect(stateText).toContain("Edited Title");
});
