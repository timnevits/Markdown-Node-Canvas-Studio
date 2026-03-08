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

test("style inspector title and text font colors apply to node previews", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#paint");
  await page.getByTestId("style-prop-title-color").fill("#1122cc");
  await page.getByTestId("style-prop-text-color").fill("#cc3311");

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const nextDoc = {
      ...state.doc,
      nodes: state.doc.nodes.map((node) =>
        node.id === "n0001"
          ? {
              ...node,
              body: "Body preview",
              width: 240,
              height: 140,
              tags: ["#paint"]
            }
          : node
      )
    };
    window.__MNC_STORE__?.setState({ doc: nextDoc });
  });

  const visual = await page.evaluate(() => {
    const title = document.querySelector('[data-testid="node-n0001"] .canvas-node-title') as HTMLElement | null;
    const body = document.querySelector('[data-testid="node-body-n0001"]') as HTMLElement | null;
    return {
      titleColor: title ? getComputedStyle(title).color : null,
      bodyColor: body ? getComputedStyle(body).color : null
    };
  });

  expect(visual.titleColor).toContain("17, 34, 204");
  expect(visual.bodyColor).toContain("204, 51, 17");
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

test("default sentinel does not block later tag textFont overrides", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const styleNames = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extraStyles = [
      styleNames.has("#alpha") ? null : { name: "#alpha", props: { textFont: "default" } },
      styleNames.has("#beta") ? null : { name: "#beta", props: { textFont: "Monaco" } }
    ].filter(Boolean);
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        styles: [...(store.doc.styles ?? []), ...extraStyles],
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                body: "Body preview",
                width: 220,
                height: 120,
                tags: ["#alpha", "#beta"]
              }
            : node
        )
      }
    });
  });

  const fontFamily = await page.getByTestId("node-body-n0001").evaluate((element) => window.getComputedStyle(element).fontFamily);
  expect(fontFamily.toLowerCase()).toContain("monaco");
});

test("document emoji toggle controls node title emoji count and style preview chips show emoji", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const styleNames = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extraStyles = [
      styleNames.has("#alpha") ? null : { name: "#alpha", props: { sticker: "📌" } },
      styleNames.has("#beta") ? null : { name: "#beta", props: { sticker: "✅" } }
    ].filter(Boolean);
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        styles: [...(store.doc.styles ?? []), ...extraStyles],
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                title: "Emoji node",
                width: 300,
                height: 140,
                tags: ["#alpha", "#beta"]
              }
            : node
        )
      }
    });
  });

  await page.getByRole("tab", { name: "Document" }).click();
  await page.getByTestId("doc-style-tag-previews").check();

  let titleText = await page.getByTestId("node-n0001").locator(".canvas-node-title").textContent();
  expect(titleText).toContain("📌 Emoji node");
  expect(titleText).not.toContain("✅");

  const firstChipText = await page.getByTestId("tag-chip-n0001-0").textContent();
  const secondChipText = await page.getByTestId("tag-chip-n0001-1").textContent();
  expect(firstChipText).toContain("📌 #alpha");
  expect(secondChipText).toContain("✅ #beta");

  await page.getByTestId("doc-show-multiple-emoji").check();
  titleText = await page.getByTestId("node-n0001").locator(".canvas-node-title").textContent();
  expect(titleText).toContain("📌 ✅ Emoji node");
});

test("emoji field is picker-only and clear removes the explicit emoji", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#emoji");
  await expect(page.getByTestId("style-prop-emoji")).toHaveJSProperty("readOnly", true);

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    const styles = (state.doc.styles ?? []).map((style) =>
      style.name === "#emoji" ? { ...style, props: { ...style.props, sticker: "📌" } } : style
    );
    window.__MNC_STORE__?.setState({
      doc: {
        ...state.doc,
        styles
      }
    });
  });

  await page.evaluate(() => {
    const state = window.__MNC_STORE__?.getState();
    if (!state) return;
    window.__MNC_STORE__?.setState({
      doc: {
        ...state.doc,
        nodes: state.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                title: "Pinned",
                tags: ["#emoji"]
              }
            : node
        )
      }
    });
  });

  await expect(page.getByTestId("node-n0001").locator(".canvas-node-title")).toContainText("📌 Pinned");
  await page.getByRole("button", { name: "clear" }).click();
  await expect(page.getByTestId("style-prop-emoji")).toHaveValue("");
  await expect(page.getByTestId("node-n0001").locator(".canvas-node-title")).toHaveText("Pinned");
});

test("emoji field click opens the emoji-mart popover", async ({ page }) => {
  await page.goto("/");

  await page.getByTestId("inspector-mode-style").click();
  await chooseStyleTag(page, "#emoji");
  await page.getByTestId("style-prop-emoji").click();
  await expect(page.getByTestId("style-prop-emoji-popover")).toBeVisible();
  await expect(page.locator('[data-testid="style-prop-emoji-popover"] em-emoji-picker')).toHaveCount(1);
  const popoverBackground = await page
    .getByTestId("style-prop-emoji-popover")
    .evaluate((element) => window.getComputedStyle(element).backgroundColor);
  const popoverOpacity = await page
    .getByTestId("style-prop-emoji-popover")
    .evaluate((element) => window.getComputedStyle(element).opacity);
  expect(popoverBackground).not.toBe("rgba(0, 0, 0, 0)");
  expect(popoverOpacity).toBe("1");
});

test("style preview chip keeps its own explicit title font even when another tag wins on the node", async ({ page }) => {
  await page.goto("/");

  await page.evaluate(() => {
    const store = window.__MNC_STORE__?.getState();
    if (!store) return;
    const styleNames = new Set((store.doc.styles ?? []).map((style) => style.name));
    const extraStyles = [
      styleNames.has("#cat") ? null : { name: "#cat", props: { titleFont: "Georgia", bg: "#f5e6c8" } },
      styleNames.has("#mono") ? null : { name: "#mono", props: { titleFont: "Monaco", bg: "#d9f99d" } }
    ].filter(Boolean);
    window.__MNC_STORE__?.setState({
      doc: {
        ...store.doc,
        documentState: {
          ...(store.doc.documentState ?? {}),
          styleTagPreviews: true
        },
        styles: [...(store.doc.styles ?? []), ...extraStyles],
        nodes: store.doc.nodes.map((node) =>
          node.id === "n0001"
            ? {
                ...node,
                tags: ["#mono", "#cat"]
              }
            : node
        )
      }
    });
  });

  await page.getByTestId("node-n0001").dblclick();
  await expect(page.getByTestId("node-body-popover-n0001")).toBeVisible();
  const fontFamily = await page.evaluate(() => {
    const chips = [...document.querySelectorAll<HTMLElement>('[data-testid="node-tag-popover-assigned-n0001"] .node-tag-popover-chip')];
    const catChip = chips.find((chip) => chip.textContent?.includes("#cat"));
    return catChip ? window.getComputedStyle(catChip).fontFamily : null;
  });
  expect(fontFamily).not.toBeNull();
  if (!fontFamily) return;
  expect(fontFamily.toLowerCase()).toContain("georgia");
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
