export interface ChipTheme {
  bg: string;
  border: string;
  text: string;
  selectedBg: string;
  selectedBorder: string;
  selectedText: string;
}

export function chipThemeForNodeFill(fillColor: string | undefined): ChipTheme {
  const rgb = parseHexColor(fillColor) ?? { r: 248, g: 250, b: 252 };
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const luminance = relativeLuminance(rgb.r, rgb.g, rgb.b);
  const grayscale = luminance < 0.12 || luminance > 0.92 || hsl.s < 0.12;

  if (grayscale) {
    if (luminance > 0.58) {
      return {
        bg: "#e5e5e5",
        border: "#a3a3a3",
        text: "#404040",
        selectedBg: "#d4d4d4",
        selectedBorder: "#737373",
        selectedText: "#171717"
      };
    }
    return {
      bg: "#404040",
      border: "#a3a3a3",
      text: "#f9fafb",
      selectedBg: "#525252",
      selectedBorder: "#d4d4d4",
      selectedText: "#ffffff"
    };
  }

  const hue = Math.round(hsl.h);
  if (luminance > 0.62) {
    return {
      bg: hslToHex(hue, 0.56, 0.84),
      border: hslToHex(hue, 0.62, 0.46),
      text: hslToHex(hue, 0.48, 0.22),
      selectedBg: hslToHex(hue, 0.62, 0.76),
      selectedBorder: hslToHex(hue, 0.68, 0.38),
      selectedText: hslToHex(hue, 0.52, 0.16)
    };
  }
  if (luminance < 0.34) {
    return {
      bg: hslToHex(hue, 0.5, 0.34),
      border: hslToHex(hue, 0.58, 0.64),
      text: "#f8fafc",
      selectedBg: hslToHex(hue, 0.58, 0.44),
      selectedBorder: hslToHex(hue, 0.68, 0.74),
      selectedText: "#ffffff"
    };
  }
  return {
    bg: hslToHex(hue, 0.52, 0.74),
    border: hslToHex(hue, 0.62, 0.44),
    text: hslToHex(hue, 0.5, 0.2),
    selectedBg: hslToHex(hue, 0.6, 0.64),
    selectedBorder: hslToHex(hue, 0.68, 0.36),
    selectedText: hslToHex(hue, 0.56, 0.14)
  };
}

function parseHexColor(input: string | undefined): { r: number; g: number; b: number } | null {
  if (!input) return null;
  if (input === "transparent") return null;
  const hex = input.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16)
  };
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l };

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp >= 0 && hp < 1) {
    r1 = c;
    g1 = x;
  } else if (hp < 2) {
    r1 = x;
    g1 = c;
  } else if (hp < 3) {
    g1 = c;
    b1 = x;
  } else if (hp < 4) {
    g1 = x;
    b1 = c;
  } else if (hp < 5) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }
  const m = l - c / 2;
  const r = Math.round((r1 + m) * 255);
  const g = Math.round((g1 + m) * 255);
  const b = Math.round((b1 + m) * 255);
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0");
}

function relativeLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
