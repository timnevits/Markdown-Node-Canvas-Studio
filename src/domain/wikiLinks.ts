export interface WikiLinkToken {
  targetTitle: string;
  displayText: string;
  start: number;
  end: number;
  targetId: string | null;
  usedAlias: boolean;
}

export interface WikiLinkQuery {
  start: number;
  end: number;
  query: string;
}

const WIKI_LINK_RE = /\[\[([^\]\n]+)\]\]/g;

export function buildTitleToNodeIds(nodes: Array<{ id: string; title: string }>): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const node of nodes) {
    const current = map.get(node.title) ?? [];
    current.push(node.id);
    map.set(node.title, current);
  }
  return map;
}

export function extractWikiLinkTokens(text: string, titleToIds: Map<string, string[]>): WikiLinkToken[] {
  const tokens: WikiLinkToken[] = [];
  let inFence: "```" | "~~~" | null = null;
  let offset = 0;

  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const trimmed = line.trimStart();
    if (inFence) {
      if (trimmed.startsWith(inFence)) {
        inFence = null;
      }
      offset += line.length + 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      inFence = "```";
      offset += line.length + 1;
      continue;
    }
    if (trimmed.startsWith("~~~")) {
      inFence = "~~~";
      offset += line.length + 1;
      continue;
    }

    WIKI_LINK_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WIKI_LINK_RE.exec(line)) !== null) {
      const parsed = parseWikiLinkInner(match[1]);
      if (!parsed) continue;
      const ids = titleToIds.get(parsed.targetTitle) ?? [];
      tokens.push({
        targetTitle: parsed.targetTitle,
        displayText: parsed.displayText,
        start: offset + match.index,
        end: offset + match.index + match[0].length,
        targetId: ids.length === 1 ? ids[0] : null,
        usedAlias: parsed.usedAlias
      });
    }

    offset += line.length + 1;
  }

  return tokens;
}

export function findWikiLinkQuery(text: string, cursor: number): WikiLinkQuery | null {
  const clampedCursor = Math.max(0, Math.min(cursor, text.length));
  const beforeCursor = text.slice(0, clampedCursor);
  const start = beforeCursor.lastIndexOf("[[");
  if (start === -1) return null;
  const between = text.slice(start + 2, clampedCursor);
  if (between.includes("\n") || between.includes("]]") || between.includes("|")) return null;
  const priorClose = beforeCursor.lastIndexOf("]]");
  if (priorClose > start) return null;
  const trailing = text.slice(clampedCursor);
  const closingIndex = trailing.indexOf("]]");
  const end = closingIndex === -1 ? clampedCursor : clampedCursor + closingIndex + 2;
  return {
    start,
    end,
    query: between.trim()
  };
}

export function commitWikiLink(text: string, query: WikiLinkQuery, title: string, displayText?: string): { text: string; cursor: number } {
  const trimmedTitle = title.trim();
  const trimmedDisplay = displayText?.trim() ?? "";
  const replacement =
    trimmedDisplay.length > 0 && trimmedDisplay !== trimmedTitle ? `[[${trimmedTitle}|${trimmedDisplay}]]` : `[[${trimmedTitle}]]`;
  const nextText = `${text.slice(0, query.start)}${replacement}${text.slice(query.end)}`;
  return {
    text: nextText,
    cursor: query.start + replacement.length
  };
}

export function matchingNodeTitles(nodes: Array<{ id: string; title: string }>, query: string): Array<{ id: string; title: string }> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...nodes].sort((a, b) => a.title.localeCompare(b.title));
  }
  return [...nodes]
    .filter((node) => node.title.toLowerCase().includes(normalized))
    .sort((a, b) => a.title.localeCompare(b.title));
}

function parseWikiLinkInner(inner: string): { targetTitle: string; displayText: string; usedAlias: boolean } | null {
  const separator = inner.indexOf("|");
  const rawTarget = (separator === -1 ? inner : inner.slice(0, separator)).trim();
  if (!rawTarget) return null;
  const rawDisplay = separator === -1 ? "" : inner.slice(separator + 1).trim();
  return {
    targetTitle: rawTarget,
    displayText: rawDisplay.length > 0 ? rawDisplay : rawTarget,
    usedAlias: rawDisplay.length > 0
  };
}

export function rewriteWikiLinks(
  text: string,
  rewrite: (token: Pick<WikiLinkToken, "targetTitle" | "displayText" | "usedAlias">) => { targetTitle: string; displayText?: string } | null
): string {
  const titleToIds = new Map<string, string[]>();
  const tokens = extractWikiLinkTokens(text, titleToIds);
  if (tokens.length === 0) return text;

  let nextText = "";
  let cursor = 0;
  for (const token of tokens) {
    const replacement = rewrite(token);
    if (!replacement) continue;
    nextText += text.slice(cursor, token.start);
    const targetTitle = replacement.targetTitle.trim();
    const displayText = replacement.displayText?.trim() ?? "";
    nextText += displayText.length > 0 && displayText !== targetTitle ? `[[${targetTitle}|${displayText}]]` : `[[${targetTitle}]]`;
    cursor = token.end;
  }
  if (cursor === 0) return text;
  nextText += text.slice(cursor);
  return nextText;
}
