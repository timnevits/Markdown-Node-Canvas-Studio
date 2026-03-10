use crate::ast::{Document, EdgeOverride, Node};
use std::collections::BTreeMap;

const NODE_PROP_ORDER: &[&str] = &["pos", "size", "tags", "layer", "seq"];
const LINK_PROP_ORDER: &[&str] = &[
    "id", "type", "route", "line", "width", "color", "arrow", "label", "style",
];

pub fn canonicalize(doc: &Document) -> String {
    let mut sections: Vec<String> = Vec::new();

    sections.push(format!(
        "= canvas: {} v{}.{}",
        doc.header.title, doc.header.version.major, doc.header.version.minor
    ));

    let mut setting_tokens: Vec<&str> = Vec::new();
    if doc.settings.hide_tag_preview {
        setting_tokens.push("hideTagPreview=true");
    }
    if doc.settings.hide_text_preview {
        setting_tokens.push("hideTextPreview=true");
    }
    if doc.settings.hide_resize_corner {
        setting_tokens.push("hideResizeCorner=true");
    }
    if doc.settings.show_multiple_emoji {
        setting_tokens.push("showMultipleEmoji=true");
    }
    if doc.settings.show_line_breaks_in_text_preview {
        setting_tokens.push("showLineBreaksInTextPreview=true");
    }
    if doc.settings.always_show_body_links {
        setting_tokens.push("alwaysShowBodyLinks=true");
    }
    if !setting_tokens.is_empty() {
        sections.push(format!("- doc: {}", setting_tokens.join(" ")));
    }

    let unified_styles = migrate_styles(doc);
    for (tag, props_map) in unified_styles {
        let mut block = vec![format!("== style: {}", tag)];
        for (key, value) in props_map {
            block.push(format!("- {}: {}", key, value));
        }
        sections.push(block.join("\n"));
    }

    let mut nodes = doc.nodes.clone();
    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    for node in nodes {
        sections.push(render_node(&node));
    }

    let mut links = doc.edge_overrides.clone();
    links.sort_by(|a, b| {
        let mut aid = String::new();
        let mut bid = String::new();
        for (key, value) in &a.props {
            if key == "id" {
                aid = value.clone().unwrap_or_default();
            }
        }
        for (key, value) in &b.props {
            if key == "id" {
                bid = value.clone().unwrap_or_default();
            }
        }
        (a.source.as_str(), a.target.as_str(), aid).cmp(&(b.source.as_str(), b.target.as_str(), bid))
    });

    if !links.is_empty() {
        let mut link_block = Vec::new();
        for link in links {
            link_block.push(render_link(&link));
        }
        sections.push(link_block.join("\n"));
    }

    format!("{}\n", sections.join("\n\n"))
}

fn migrate_styles(doc: &Document) -> BTreeMap<String, BTreeMap<String, String>> {
    let mut legacy_styles: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    let mut canonical_tag_styles: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();

    for style in &doc.styles {
        if style.name.starts_with('#') {
            let entry = canonical_tag_styles.entry(style.name.clone()).or_default();
            for (key, value) in &style.props {
                entry.insert(key.clone(), value.clone());
            }
        } else {
            let entry = legacy_styles.entry(style.name.clone()).or_default();
            for (key, value) in &style.props {
                entry.insert(key.clone(), value.clone());
            }
        }
    }

    let mut migrated: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    for rule in &doc.rules {
        if let Some(legacy_props) = legacy_styles.get(&rule.style) {
            let entry = migrated.entry(rule.tag.clone()).or_default();
            for (key, value) in legacy_props {
                entry.insert(key.clone(), value.clone());
            }
        }
    }

    for (tag, canonical_props) in canonical_tag_styles {
        let entry = migrated.entry(tag).or_default();
        for (key, value) in canonical_props {
            entry.insert(key, value);
        }
    }

    migrated
}

fn render_node(node: &Node) -> String {
    let filtered_props = node
        .props
        .iter()
        .filter(|(key, _)| key != "style" && key != "magnet")
        .cloned()
        .collect::<Vec<(String, Option<String>)>>();

    let props = order_props(&filtered_props, NODE_PROP_ORDER);
    let mut lines = Vec::new();
    if props.is_empty() {
        lines.push(format!("== {}: {}", node.id, node.title));
    } else {
        lines.push(format!("== {}: {} ({})", node.id, node.title, props));
    }

    let normalized_body = node.body.replace("\r\n", "\n").replace('\r', "\n");
    let body = normalized_body.trim_end_matches('\n');
    if !body.is_empty() {
        lines.push(body.to_string());
    }

    lines.join("\n")
}

fn render_link(link: &EdgeOverride) -> String {
    let symbol = if link.directed { "->" } else { "-" };
    let props = order_props(&link.props, LINK_PROP_ORDER);
    if props.is_empty() {
        format!("- link: {} {} {}", link.source, symbol, link.target)
    } else {
        format!("- link: {} {} {} {}", link.source, symbol, link.target, props)
    }
}

fn order_props(props: &[(String, Option<String>)], preferred: &[&str]) -> String {
    let mut preferred_map: BTreeMap<&str, Option<String>> = BTreeMap::new();
    let mut other_map: BTreeMap<String, Option<String>> = BTreeMap::new();

    for (key, value) in props {
        if preferred.contains(&key.as_str()) {
            preferred_map.insert(key.as_str(), value.clone());
        } else {
            other_map.insert(key.clone(), value.clone());
        }
    }

    let mut ordered = Vec::new();
    for key in preferred {
        if let Some(value) = preferred_map.get(key) {
            ordered.push(render_prop(key, value.clone()));
        }
    }

    for (key, value) in other_map {
        ordered.push(render_prop(&key, value));
    }

    ordered.join(" ")
}

fn render_prop(key: &str, value: Option<String>) -> String {
    if let Some(value) = value {
        let escaped = value.replace('"', "\\\"");
        if value.contains(' ') {
            format!("{}=\"{}\"", key, escaped)
        } else {
            format!("{}={}", key, escaped)
        }
    } else {
        key.to_string()
    }
}
