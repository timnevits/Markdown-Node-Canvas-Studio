export type NodeId = string;

export interface MncStyle {
  name: string;
  props: Record<string, string>;
}

export interface MncLegacyRule {
  tag: string;
  style: string;
}

export interface MncNode {
  id: NodeId;
  title: string;
  body: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tags?: string[];
}

export interface MncEdge {
  source: NodeId;
  target: NodeId;
  directed: boolean;
  type?: string;
}

export interface MncDocumentState {
  hideTagPreview?: boolean;
  hideTextPreview?: boolean;
  hideResizeCorner?: boolean;
  styleTagPreviews?: boolean;
  showMultipleEmoji?: boolean;
  showLineBreaksInTextPreview?: boolean;
  alwaysShowBodyLinks?: boolean;
}

export interface MncDocument {
  title: string;
  versionMajor: number;
  versionMinor: number;
  nodes: MncNode[];
  edges: MncEdge[];
  styles?: MncStyle[];
  rules?: MncLegacyRule[];
  documentState?: MncDocumentState;
  raw: string;
}

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export interface Selection {
  nodeIds: NodeId[];
}
