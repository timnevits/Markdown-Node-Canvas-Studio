import { canonicalizeMnc, parseMnc } from "../../src/domain/mncParse";

window.__TAURI_INTERNALS__ = {
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case "parse_mnc": {
        const input = String(args?.input ?? "");
        const parsed = parseMnc(input);
        const canonical = canonicalizeMnc(parsed);
        return {
          canonical,
          document: {
            header: {
              title: parsed.title,
              version: { major: parsed.versionMajor, minor: parsed.versionMinor }
            },
            styles: (parsed.styles ?? []).map((style) => ({
              name: style.name,
              props: Object.entries(style.props)
            })),
            rules: parsed.rules ?? [],
            nodes: parsed.nodes.map((node) => ({
              id: node.id,
              title: node.title,
              props: ([
                ["pos", `${Math.round(node.x)},${Math.round(node.y)}`],
                ["size", `${Math.round(node.width)}x${Math.round(node.height)}`]
              ] as Array<[string, string | null]>)
                .concat(node.magnet ? [["magnet", null]] : [])
                .concat(node.tags && node.tags.length ? [["tags", node.tags.join(",")]] : []),
              body: node.body
            }))
          },
          graph: {
            edges: parsed.edges.map((edge) => ({
              key: {
                source: edge.source,
                target: edge.target,
                directed: edge.directed,
                id: null
              },
              props: edge.type ? { type: edge.type } : {}
            }))
          }
        };
      }
      case "open_mnc_file":
        return null;
      case "choose_save_mnc_file":
        return null;
      case "save_mnc_file":
      case "save_as_mnc_file":
        return null;
      case "canonicalize_projection_mnc": {
        const input = args?.input as
          | {
              title: string;
              version_major: number;
              version_minor: number;
              styles: Array<{ name: string; props: Array<[string, string]> }>;
              rules: Array<{ tag: string; style: string }>;
              nodes: Array<{
                id: string;
                title: string;
                body: string;
                x: number;
                y: number;
                width: number;
                height: number;
                magnet: boolean;
                tags: string[];
              }>;
              edges: Array<{
                source: string;
                target: string;
                directed: boolean;
                edge_type: string | null;
              }>;
            }
          | undefined;

        const parsed = {
          title: input?.title ?? "Untitled",
          versionMajor: input?.version_major ?? 0,
          versionMinor: input?.version_minor ?? 2,
          styles: (input?.styles ?? []).map((style) => ({
            name: style.name,
            props: Object.fromEntries(style.props)
          })),
          rules: input?.rules ?? [],
            nodes: (input?.nodes ?? []).map((node) => ({
              id: node.id,
              title: node.title,
            body: node.body,
            x: node.x,
              y: node.y,
              width: node.width,
              height: node.height,
              magnet: node.magnet,
              tags: node.tags
            })),
          edges: (input?.edges ?? []).map((edge) => ({
            source: edge.source,
            target: edge.target,
            directed: edge.directed,
            type: edge.edge_type ?? undefined
          })),
          raw: ""
        };
        return canonicalizeMnc(parsed);
      }
      default:
        throw new Error(`Unsupported command in unit test shim: ${cmd}`);
    }
  }
};
