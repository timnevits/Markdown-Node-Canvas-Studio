import type { MncDocument } from "./types";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "./defaultStyle";

export const sampleDoc: MncDocument = {
  title: "MNC Studio Scratch",
  versionMajor: 0,
  versionMinor: 3,
  raw: `= canvas: MNC Studio Scratch v0.3\n\n== n0001: Start (pos=80,80 size=220x120)\nHello from MNC Studio.`,
  styles: [{ name: DEFAULT_TAG_NAME, props: { ...DEFAULT_TAG_STYLE_PROPS } }],
  rules: [],
  nodes: [
    {
      id: "n0001",
      title: "Start",
      body: "Hello from MNC Studio.",
      x: 80,
      y: 80,
      width: 220,
      height: 120,
      tags: []
    }
  ],
  edges: []
};
