export interface TagQuery {
  start: number;
  end: number;
  query: string;
}

interface ApplyTagCommitOptions {
  preserveTrailingSpace?: boolean;
}

export interface ApplyTagCommitResult {
  text: string;
  cursor: number;
}

export function findTagQuery(text: string, caret: number): TagQuery | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const prefix = text.slice(0, safeCaret);
  const hashPos = prefix.lastIndexOf("#");
  if (hashPos < 0) return null;

  if (hashPos > 0) {
    const before = prefix[hashPos - 1] ?? "";
    const isBoundary = /\s|[([{'"`.,;:!?]/.test(before);
    if (!isBoundary) return null;
  }

  const query = prefix.slice(hashPos + 1);
  if (/[^A-Za-z0-9_-]/.test(query)) return null;

  return {
    start: hashPos,
    end: safeCaret,
    query
  };
}

export function applyTagCommit(text: string, query: TagQuery, options?: ApplyTagCommitOptions): string {
  return applyTagCommitWithCursor(text, query, options).text;
}

export function applyTagCommitWithCursor(
  text: string,
  query: TagQuery,
  options?: ApplyTagCommitOptions
): ApplyTagCommitResult {
  const cursorMarker = "\uE000";
  if (options?.preserveTrailingSpace) {
    const leftRaw = text.slice(0, query.start);
    const rightRaw = text.slice(query.end);
    const left = leftRaw.replace(/[ \t]+$/g, "");
    const right = rightRaw.replace(/^[ \t]+/g, "");
    const hasTextOnLine = /\S/.test(left.slice(left.lastIndexOf("\n") + 1));
    const assembled = `${left}${hasTextOnLine ? " " : ""}${cursorMarker}${right}`;
    const cleaned = assembled.replace(/[ \t]+([.,;:!?])/g, "$1");
    const cursor = cleaned.indexOf(cursorMarker);
    return {
      text: cleaned.replace(cursorMarker, ""),
      cursor: cursor >= 0 ? cursor : left.length
    };
  }

  const assembled = `${text.slice(0, query.start)}${cursorMarker}${text.slice(query.end)}`;
  const cleaned = assembled
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/g, "");
  const cursor = cleaned.indexOf(cursorMarker);
  return {
    text: cleaned.replace(cursorMarker, ""),
    cursor: cursor >= 0 ? cursor : query.start
  };
}

export function matchingTags(allTags: string[], query: string): string[] {
  const q = query.toLowerCase();
  return allTags.filter((tag) => tag.toLowerCase().startsWith(`#${q}`));
}
