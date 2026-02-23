export const NEW_NODE_MIN_WIDTH = 120;
export const NEW_NODE_MIN_HEIGHT = 54;
const MAX_NODE_WIDTH = 480;
const H_PADDING = 20;
const V_PADDING = 16;
const BOTTOM_LANE_HEIGHT = 24;
const BASE_FONT_SIZE = 14;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrappedLineCount(text: string, charsPerLine: number): number {
  if (!text) return 1;

  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;

  let lines = 1;
  let current = 0;

  for (const word of words) {
    const chunks = Math.max(1, Math.ceil(word.length / charsPerLine));
    for (let i = 0; i < chunks; i++) {
      const chunkLen = Math.min(charsPerLine, word.length - i * charsPerLine);
      if (current === 0) {
        current = chunkLen;
      } else if (current + 1 + chunkLen <= charsPerLine) {
        current += 1 + chunkLen;
      } else {
        lines += 1;
        current = chunkLen;
      }
    }
  }

  return lines;
}

function wrappedLineCountWithBreaks(text: string, charsPerLine: number): number {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let total = 0;
  for (const line of lines) {
    const normalized = line.trim();
    if (!normalized) {
      total += 1;
      continue;
    }
    total += wrappedLineCount(normalized, charsPerLine);
  }
  return Math.max(1, total);
}

export function estimateTitleLineCount(title: string, width: number, fontSize = BASE_FONT_SIZE): number {
  return estimateTitleLineCountForFont(title, width, fontSize);
}

export function minimumNodeHeightForBottomLane(title: string, width: number, fontSize = BASE_FONT_SIZE): number {
  const titleLines = estimateTitleLineCountForFont(title, width, fontSize);
  return Math.max(NEW_NODE_MIN_HEIGHT, V_PADDING + titleLines * lineHeightForFont(fontSize) + BOTTOM_LANE_HEIGHT);
}

export function sizeNodeForTitle(title: string, fontSize = BASE_FONT_SIZE): { width: number; height: number } {
  const text = title.trim();
  if (!text) {
    return { width: NEW_NODE_MIN_WIDTH, height: NEW_NODE_MIN_HEIGHT };
  }

  const charWidth = characterWidthForFont(fontSize);
  const lineHeight = lineHeightForFont(fontSize);
  const singleLineWidth = H_PADDING * 2 + text.length * charWidth;
  const width = clamp(singleLineWidth, NEW_NODE_MIN_WIDTH, MAX_NODE_WIDTH);
  const charsPerLine = Math.max(4, Math.floor((width - H_PADDING * 2) / charWidth));
  const lines = wrappedLineCountWithBreaks(text, charsPerLine);
  const height = Math.max(NEW_NODE_MIN_HEIGHT, V_PADDING * 2 + lines * lineHeight);

  return {
    width: Math.round(width),
    height: Math.round(height)
  };
}

function characterWidthForFont(fontSize: number): number {
  return Math.max(5.5, fontSize * 0.54);
}

function lineHeightForFont(fontSize: number): number {
  return Math.max(18, Math.round(fontSize * 1.56));
}

function estimateTitleLineCountForFont(title: string, width: number, fontSize: number): number {
  const charsPerLine = Math.max(4, Math.floor((Math.max(NEW_NODE_MIN_WIDTH, width) - H_PADDING * 2) / characterWidthForFont(fontSize)));
  return wrappedLineCountWithBreaks(title, charsPerLine);
}
