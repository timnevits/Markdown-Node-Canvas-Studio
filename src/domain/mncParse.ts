import type { MncDocument, MncEdge, MncLegacyRule, MncNode, MncStyle } from "./types";

const INLINE_LINK = /\[[^\]]*\]\(mnc:([A-Za-z][A-Za-z0-9_-]{1,31})(?:\s+"([^"]+)")?\)/g;

export function parseMnc(text: string): MncDocument {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");

  const headerLine = lines.find((line) => line.startsWith("= canvas: "));
  if (!headerLine) {
    throw new Error("Missing canvas header");
  }

  const headerMatch = headerLine.match(/^= canvas: (.+) v(\d+)\.(\d+)$/);
  if (!headerMatch) {
    throw new Error("Invalid canvas header format");
  }

  const nodes: MncNode[] = [];
  const edges: MncEdge[] = [];
  const styles: MncStyle[] = [];
  const rules: MncLegacyRule[] = [];
  const documentState = {
    hideTagPreview: false,
    hideTextPreview: false,
    hideResizeCorner: false,
    showMultipleEmoji: false,
    showLineBreaksInTextPreview: false
  };

  let i = lines.indexOf(headerLine) + 1;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("== style: ")) {
      const name = line.slice("== style: ".length).trim();
      i += 1;
      const props: Record<string, string> = {};
      while (i < lines.length && !lines[i].startsWith("== ") && !lines[i].startsWith("- rule: ") && !lines[i].startsWith("- link: ")) {
        const propLine = lines[i];
        if (propLine.startsWith("- ")) {
          const withoutDash = propLine.slice(2);
          const idx = withoutDash.indexOf(":");
          if (idx !== -1) {
            const key = withoutDash.slice(0, idx).trim();
            const value = withoutDash.slice(idx + 1).trim();
            props[key] = value;
          }
        }
        i += 1;
      }
      styles.push({ name, props });
      continue;
    }

    if (line.startsWith("- rule: ")) {
      const match = line.slice(8).match(/^(#[A-Za-z0-9_-]+)\s*->\s*style\s+(.+)$/);
      if (match) {
        rules.push({ tag: match[1], style: match[2].trim() });
      }
      i += 1;
      continue;
    }

    if (line.startsWith("- doc: ")) {
      const props = parsePropsStrict(line.slice(7).trim());
      documentState.hideTagPreview = parseBooleanLike(props, "hideTagPreview", documentState.hideTagPreview);
      documentState.hideTextPreview = parseBooleanLike(props, "hideTextPreview", documentState.hideTextPreview);
      documentState.hideResizeCorner = parseBooleanLike(props, "hideResizeCorner", documentState.hideResizeCorner);
      documentState.showMultipleEmoji = parseBooleanLike(props, "showMultipleEmoji", documentState.showMultipleEmoji);
      documentState.showLineBreaksInTextPreview = parseBooleanLike(
        props,
        "showLineBreaksInTextPreview",
        documentState.showLineBreaksInTextPreview
      );
      i += 1;
      continue;
    }

    if (!line.startsWith("== ") || line.startsWith("== style:")) {
      i += 1;
      continue;
    }

    const nodeHeader = line.match(/^==\s+([A-Za-z][A-Za-z0-9_-]{1,31}):\s*(.*)$/);
    if (!nodeHeader) {
      i += 1;
      continue;
    }

    const id = nodeHeader[1];
    const rest = nodeHeader[2];
    let title = rest;
    let propText = "";
    const propStart = rest.lastIndexOf(" (");
    if (propStart !== -1 && rest.endsWith(")")) {
      title = rest.slice(0, propStart).trim();
      propText = rest.slice(propStart + 2, -1);
    }

    const props = parsePropsStrict(propText);
    const pos = (props.get("pos") ?? "80,80").split(",");
    const size = (props.get("size") ?? "220x120").split("x");

    i += 1;
    const bodyLines: string[] = [];
    while (i < lines.length) {
      if (lines[i].startsWith("== ")) break;
      bodyLines.push(lines[i]);
      i += 1;
    }

    const body = bodyLines.join("\n").trimEnd();
    nodes.push({
      id,
      title: title.trim(),
      body,
      x: Number.parseInt(pos[0] ?? "80", 10),
      y: Number.parseInt(pos[1] ?? "80", 10),
      width: Number.parseInt(size[0] ?? "220", 10),
      height: Number.parseInt(size[1] ?? "120", 10),
      magnet: props.has("magnet"),
      tags: (props.get("tags") ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    });

    INLINE_LINK.lastIndex = 0;
    for (const match of body.matchAll(INLINE_LINK)) {
      edges.push({
        source: id,
        target: match[1],
        directed: true,
        type: match[2]
      });
    }
  }

  return {
    title: headerMatch[1].trim(),
    versionMajor: Number.parseInt(headerMatch[2], 10),
    versionMinor: Number.parseInt(headerMatch[3], 10),
    nodes,
    edges,
    styles,
    rules,
    documentState,
    raw: normalized
  };
}

export function canonicalizeMnc(doc: MncDocument): string {
  const lines: string[] = [`= canvas: ${doc.title} v${doc.versionMajor}.${doc.versionMinor}`, ""];
  const docSettings = doc.documentState;
  const docTokens: string[] = [];
  if (docSettings?.hideTagPreview) docTokens.push("hideTagPreview=true");
  if (docSettings?.hideTextPreview) docTokens.push("hideTextPreview=true");
  if (docSettings?.hideResizeCorner) docTokens.push("hideResizeCorner=true");
  if (docSettings?.showMultipleEmoji) docTokens.push("showMultipleEmoji=true");
  if (docSettings?.showLineBreaksInTextPreview) docTokens.push("showLineBreaksInTextPreview=true");
  if (docTokens.length > 0) {
    lines.push(`- doc: ${docTokens.join(" ")}`);
    lines.push("");
  }
  const migratedStyles = migrateStyles(doc.styles ?? [], doc.rules ?? []);

  for (const [tag, props] of [...migratedStyles.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`== style: ${tag}`);
    for (const [key, value] of Object.entries(props).sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`- ${key}: ${value}`);
    }
    lines.push("");
  }

  const sortedNodes = [...doc.nodes].sort((a, b) => a.id.localeCompare(b.id));
  const titleToId = new Map(sortedNodes.map((node) => [node.title, node.id]));

  for (const node of sortedNodes) {
    const props: string[] = [
      `pos=${Math.round(node.x)},${Math.round(node.y)}`,
      `size=${Math.round(node.width)}x${Math.round(node.height)}`
    ];
    if (node.tags && node.tags.length > 0) {
      props.push(`tags=${node.tags.join(",")}`);
    }
    if (node.magnet) {
      props.push("magnet");
    }

    lines.push(`== ${node.id}: ${node.title} (${props.join(" ")})`);
    if (node.body.length > 0) {
      lines.push(rewriteAliasLinks(node.body.replace(/\r\n?/g, "\n"), titleToId));
    }
    lines.push("");
  }

  for (const edge of [...doc.edges].sort(compareEdge)) {
    const props = edge.type ? ` type=${edge.type}` : "";
    lines.push(`- link: ${edge.source} ${edge.directed ? "->" : "-"} ${edge.target}${props}`);
  }

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

function parseBooleanLike(props: Map<string, string>, key: string, fallback: boolean): boolean {
  if (!props.has(key)) return fallback;
  const value = (props.get(key) ?? "true").trim().toLowerCase();
  if (value === "" || value === "true" || value === "1" || value === "yes" || value === "on") return true;
  if (value === "false" || value === "0" || value === "no" || value === "off") return false;
  return fallback;
}

function compareEdge(a: MncEdge, b: MncEdge): number {
  if (a.source !== b.source) return a.source.localeCompare(b.source);
  if (a.target !== b.target) return a.target.localeCompare(b.target);
  return 0;
}

function rewriteAliasLinks(body: string, titleToId: Map<string, string>): string {
  const linkRe = /\[([^\]]*)\]\(([^)]*)\)/g;
  return body.replace(linkRe, (_full, text: string, targetExpr: string) => {
    const trimmed = targetExpr.trim();
    const match = trimmed.match(/^mnc:"((?:\\.|[^"])*)"(\s+"(?:\\.|[^"])*")?$/);
    if (!match) return `[${text}](${targetExpr})`;
    const aliasTitle = match[1].replace(/\\"/g, '"');
    const id = titleToId.get(aliasTitle);
    if (!id) return `[${text}](${targetExpr})`;
    const tail = match[2] ?? "";
    return `[${text}](mnc:${id}${tail})`;
  });
}

function migrateStyles(styles: MncStyle[], rules: MncLegacyRule[]): Map<string, Record<string, string>> {
  const legacy = new Map<string, Record<string, string>>();
  const unified = new Map<string, Record<string, string>>();

  for (const style of styles) {
    const target = style.name.startsWith("#") ? unified : legacy;
    const merged = { ...(target.get(style.name) ?? {}) };
    Object.assign(merged, style.props);
    target.set(style.name, merged);
  }

  const migrated = new Map<string, Record<string, string>>();
  for (const rule of rules) {
    const legacyStyle = legacy.get(rule.style);
    if (!legacyStyle) continue;
    const merged = { ...(migrated.get(rule.tag) ?? {}) };
    Object.assign(merged, legacyStyle);
    migrated.set(rule.tag, merged);
  }

  for (const [tag, unifiedStyle] of unified.entries()) {
    const merged = { ...(migrated.get(tag) ?? {}) };
    Object.assign(merged, unifiedStyle);
    migrated.set(tag, merged);
  }

  return migrated;
}

function parsePropsStrict(propText: string): Map<string, string> {
  const map = new Map<string, string>();
  const trimmed = propText.trim();
  if (!trimmed) return map;

  const tokens = tokenizeProps(trimmed);
  for (const token of tokens) {
    const eqIndex = token.indexOf("=");
    if (eqIndex === -1) {
      map.set(token, "true");
      continue;
    }

    const key = token.slice(0, eqIndex).trim();
    const rawValue = token.slice(eqIndex + 1);
    if (!key) {
      throw new Error("Malformed properties");
    }

    map.set(key, unquoteValue(rawValue));
  }

  return map;
}

function tokenizeProps(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === "\\") {
      current += ch;
      escaped = true;
      continue;
    }

    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }

    if (!inQuotes && (ch === " " || ch === "\t")) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += ch;
  }

  if (inQuotes || escaped) {
    throw new Error("Malformed properties");
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

function unquoteValue(value: string): string {
  if (value.startsWith('"')) {
    if (!value.endsWith('"') || value.length < 2) {
      throw new Error("Malformed properties");
    }

    const inner = value.slice(1, -1);
    let out = "";
    let escaped = false;

    for (let i = 0; i < inner.length; i += 1) {
      const ch = inner[i];
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      out += ch;
    }

    if (escaped) {
      throw new Error("Malformed properties");
    }

    return out;
  }

  return value;
}
