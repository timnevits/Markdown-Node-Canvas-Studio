import { expect, test } from "@playwright/test";

async function chooseStyleTag(page: import("@playwright/test").Page, tag: string): Promise<void> {
  await page.getByTestId("style-tag-trigger").click();
  const input = page.getByTestId("style-tag-input");
  await input.fill(tag.replace(/^#/, ""));
  await input.press("Enter");
  await expect(page.getByTestId("style-tag-trigger")).toContainText("Select or Create Tag");
  await expect(page.getByTestId("style-rename-input")).toHaveValue(tag.replace(/^#/, ""));
}

test("style inspector edits tag style and live-updates node appearance", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#x");

  await page.getByTestId("style-prop-border").fill("#ff0000");
  await page.getByTestId("style-prop-bg").fill("#ffeeee");
  await page.locator("#tag-corner-radius").selectOption("12");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      nodes: state.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#x"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const visual = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    if (!node) return null;
    const style = getComputedStyle(node);
    const state = window.__MNC_STORE__?.getState();
    return {
      borderColor: style.borderColor,
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
      styleCount: state?.doc.styles?.length ?? 0
    };
  });

  expect(visual).not.toBeNull();
  if (!visual) return;
  expect(visual.styleCount).toBeGreaterThan(0);
  expect(visual.borderColor).toContain("255, 0, 0");
  expect(visual.backgroundColor).toContain("255, 238, 238");
  expect(visual.borderRadius).toBe("12px");
});

test("default tag style applies when node has no explicit tags", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#default");
  await page.getByTestId("style-prop-border").fill("#00aa00");
  await page.getByTestId("style-prop-bg").fill("#eeffee");

  const visual = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    if (!node) return null;
    const style = getComputedStyle(node);
    return {
      borderColor: style.borderColor,
      backgroundColor: style.backgroundColor
    };
  });

  expect(visual).not.toBeNull();
  if (!visual) return;
  expect(visual.borderColor).toContain("0, 170, 0");
  expect(visual.backgroundColor).toContain("238, 255, 238");
});

test("renaming a tag style updates selector and applies when used in node text", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("inspector-mode-style").click();

  await chooseStyleTag(page, "#tag1");
  await page.getByTestId("style-rename-input").fill("#lime");
  await page.getByTestId("style-rename-input").blur();
  await chooseStyleTag(page, "#lime");
  await page.getByTestId("style-prop-border").fill("#88ff00");

  await page.getByTestId("inspector-mode-node").click();
  await page.getByTestId("node-n0001").click();
  await page.getByTestId("inspector-title").click();
  await page.keyboard.press("Meta+a");
  await page.keyboard.type("Start #lime ");
  await page.getByTestId("canvas-root").click({ position: { x: 24, y: 24 } });

  const visual = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    if (!node) return null;
    const style = getComputedStyle(node);
    return {
      borderColor: style.borderColor
    };
  });

  expect(visual).not.toBeNull();
  if (!visual) return;
  expect(visual.borderColor).toContain("136, 255, 0");
});

test("typing hashtag text does not apply style until it is committed as a tag chip", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#tag1");
  await page.getByTestId("style-rename-input").fill("#lime");
  await page.getByTestId("style-rename-input").blur();
  await chooseStyleTag(page, "#lime");
  await page.getByTestId("style-prop-bg").fill("#ddff88");

  await page.getByTestId("inspector-mode-node").click();
  await page.getByTestId("node-n0001").click();
  const title = page.getByTestId("inspector-title");
  await title.fill("Start #lime");

  let bg = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    return node ? getComputedStyle(node).backgroundColor : null;
  });
  expect(bg).not.toContain("221, 255, 136");

  await title.press(" ");
  await page.getByTestId("canvas-root").click({ position: { x: 24, y: 24 } });

  bg = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    return node ? getComputedStyle(node).backgroundColor : null;
  });
  expect(bg).toContain("221, 255, 136");
});

test("leftmost node tag has precedence for overlapping style properties", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const styles = [...(store.doc.styles ?? [])];
    styles.push({ name: "#a", props: { border: "#ff0000" } });
    styles.push({ name: "#b", props: { border: "#00ff00" } });
    const nextDoc = {
      ...store.doc,
      styles,
      nodes: store.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              tags: ["#a", "#b"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const visual = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    if (!node) return null;
    return getComputedStyle(node).borderColor;
  });

  expect(visual).toContain("255, 0, 0");
});

test("tag color and border support transparent (none)", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#default");
  await page.getByRole("button", { name: "none" }).first().click();
  await page.getByRole("button", { name: "none" }).nth(1).click();

  const visual = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="node-n0001"]') as HTMLElement | null;
    if (!node) return null;
    const style = getComputedStyle(node);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor
    };
  });

  expect(visual).not.toBeNull();
  if (!visual) return;
  expect(visual.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(visual.borderColor).toBe("rgba(0, 0, 0, 0)");
});
