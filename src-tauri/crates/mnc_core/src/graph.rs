use crate::ast::{Document, Edge, EdgeKey, Graph};
use regex::Regex;
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum GraphError {
    #[error("invalid inline link in node {0}")]
    InvalidInlineLink(String),
    #[error("E_ALIAS_MALFORMED")]
    AliasMalformed,
    #[error("E_ALIAS_AMBIGUOUS")]
    AliasAmbiguous,
    #[error("E_ALIAS_UNRESOLVED")]
    AliasUnresolved,
    #[error("legacy rule references undefined style: {0}")]
    UndefinedLegacyStyle(String),
}

pub fn derive_graph(doc: &Document) -> Result<Graph, GraphError> {
    validate_legacy_rules(doc)?;

    let mut nodes = doc
        .nodes
        .iter()
        .map(|node| node.id.clone())
        .collect::<Vec<String>>();
    nodes.sort();

    let mut title_to_ids: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for node in &doc.nodes {
        title_to_ids
            .entry(node.title.clone())
            .or_default()
            .push(node.id.clone());
    }
    for ids in title_to_ids.values_mut() {
        ids.sort();
    }

    let mut edges: BTreeMap<EdgeKey, BTreeMap<String, String>> = BTreeMap::new();

    let mut nodes_for_scan = doc.nodes.clone();
    nodes_for_scan.sort_by(|a, b| a.id.cmp(&b.id));
    for node in &nodes_for_scan {
        for (target, edge_type) in extract_inline_links(&node.body, &title_to_ids)? {
            let key = EdgeKey {
                source: node.id.clone(),
                target,
                directed: true,
                id: None,
            };
            let entry = edges.entry(key).or_default();
            if let Some(value) = edge_type {
                entry.insert("type".to_string(), value);
            }
        }
    }

    for override_edge in &doc.edge_overrides {
        let mut props = BTreeMap::new();
        let mut edge_id: Option<String> = None;
        for (key, value) in &override_edge.props {
            if key == "id" {
                edge_id = value.clone();
            }
            if let Some(actual) = value {
                props.insert(key.clone(), actual.clone());
            }
        }

        let (source, target) = if override_edge.directed {
            (override_edge.source.clone(), override_edge.target.clone())
        } else {
            let mut ends = [override_edge.source.clone(), override_edge.target.clone()];
            ends.sort();
            (ends[0].clone(), ends[1].clone())
        };

        let key = EdgeKey {
            source,
            target,
            directed: override_edge.directed,
            id: edge_id,
        };

        let entry = edges.entry(key).or_default();
        for (prop_key, prop_value) in props {
            entry.insert(prop_key, prop_value);
        }
    }

    let mut edge_list = edges
        .into_iter()
        .map(|(key, props)| Edge { key, props })
        .collect::<Vec<Edge>>();

    edge_list.sort_by(|left, right| left.key.cmp(&right.key));

    Ok(Graph {
        nodes,
        edges: dedup_edges(edge_list),
    })
}

fn dedup_edges(edges: Vec<Edge>) -> Vec<Edge> {
    let mut seen: BTreeSet<EdgeKey> = BTreeSet::new();
    let mut output = Vec::new();
    for edge in edges {
        if seen.insert(edge.key.clone()) {
            output.push(edge);
        }
    }
    output
}

#[derive(Debug)]
enum LinkTarget {
    Id(String),
    Alias(String),
}

fn extract_inline_links(
    body: &str,
    title_to_ids: &BTreeMap<String, Vec<String>>,
) -> Result<Vec<(String, Option<String>)>, GraphError> {
    let mut edges = Vec::new();
    let link_re = Regex::new(r#"\[[^\]]*\]\(([^)]*)\)"#).expect("valid regex");

    let mut in_fence: Option<&str> = None;

    for line in body.lines() {
        let trimmed = line.trim_start();

        if let Some(fence) = in_fence {
            if trimmed.starts_with(fence) {
                in_fence = None;
            }
            continue;
        }

        if trimmed.starts_with("```") {
            in_fence = Some("```");
            continue;
        }
        if trimmed.starts_with("~~~") {
            in_fence = Some("~~~");
            continue;
        }

        for cap in link_re.captures_iter(line) {
            let raw_target = cap
                .get(1)
                .map(|value| value.as_str())
                .ok_or_else(|| GraphError::InvalidInlineLink(line.to_string()))?;
            if !raw_target.starts_with("mnc:") {
                continue;
            }

            let (target, edge_type) = parse_mnc_target(raw_target)?;
            let resolved = match target {
                LinkTarget::Id(id) => id,
                LinkTarget::Alias(title) => {
                    let ids = title_to_ids.get(&title).cloned().unwrap_or_default();
                    if ids.is_empty() {
                        return Err(GraphError::AliasUnresolved);
                    }
                    if ids.len() > 1 {
                        return Err(GraphError::AliasAmbiguous);
                    }
                    ids[0].clone()
                }
            };
            edges.push((resolved, edge_type));
        }

        if line.contains("mnc:\"") && !line.contains(')') {
            return Err(GraphError::AliasMalformed);
        }
    }

    Ok(edges)
}

fn parse_mnc_target(raw: &str) -> Result<(LinkTarget, Option<String>), GraphError> {
    let rest = raw
        .strip_prefix("mnc:")
        .ok_or_else(|| GraphError::InvalidInlineLink(raw.to_string()))?
        .trim();

    if let Some(alias_rest) = rest.strip_prefix('"') {
        let (title, tail) = parse_quoted(alias_rest).ok_or(GraphError::AliasMalformed)?;
        let tail = tail.trim();
        if tail.is_empty() {
            return Ok((LinkTarget::Alias(title), None));
        }
        if let Some(title_attr_rest) = tail.strip_prefix('"') {
            let (edge_type, remaining) =
                parse_quoted(title_attr_rest).ok_or(GraphError::AliasMalformed)?;
            if !remaining.trim().is_empty() {
                return Err(GraphError::AliasMalformed);
            }
            return Ok((LinkTarget::Alias(title), Some(edge_type)));
        }
        return Err(GraphError::AliasMalformed);
    }

    let mut parts = rest.splitn(2, char::is_whitespace);
    let id = parts.next().unwrap_or_default().trim();
    if !is_valid_node_id(id) {
        return Err(GraphError::InvalidInlineLink(raw.to_string()));
    }

    let tail = parts.next().unwrap_or_default().trim();
    if tail.is_empty() {
        return Ok((LinkTarget::Id(id.to_string()), None));
    }
    if let Some(title_attr_rest) = tail.strip_prefix('"') {
        let (edge_type, remaining) = parse_quoted(title_attr_rest).ok_or(GraphError::InvalidInlineLink(raw.to_string()))?;
        if !remaining.trim().is_empty() {
            return Err(GraphError::InvalidInlineLink(raw.to_string()));
        }
        return Ok((LinkTarget::Id(id.to_string()), Some(edge_type)));
    }
    Err(GraphError::InvalidInlineLink(raw.to_string()))
}

fn parse_quoted(mut text: &str) -> Option<(String, &str)> {
    let mut out = String::new();
    let mut escaped = false;
    let mut bytes_consumed = 0usize;

    for ch in text.chars() {
        bytes_consumed += ch.len_utf8();
        if escaped {
            out.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' {
            escaped = true;
            continue;
        }
        if ch == '"' {
            text = &text[bytes_consumed..];
            return Some((out, text));
        }
        out.push(ch);
    }
    None
}

fn is_valid_node_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphabetic() {
        return false;
    }
    if id.len() < 2 || id.len() > 32 {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn validate_legacy_rules(doc: &Document) -> Result<(), GraphError> {
    let legacy_style_names = doc
        .styles
        .iter()
        .filter(|style| !style.name.starts_with('#'))
        .map(|style| style.name.as_str())
        .collect::<BTreeSet<&str>>();

    for rule in &doc.rules {
        if !legacy_style_names.contains(rule.style.as_str()) {
            return Err(GraphError::UndefinedLegacyStyle(rule.style.clone()));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::extract_inline_links;
    use std::collections::BTreeMap;

    #[test]
    fn ignores_links_in_code_fences() {
        let body = "[A](mnc:A01 \"One\")\n```\n[B](mnc:B01 \"Two\")\n```\n[C](mnc:C01)";
        let edges = extract_inline_links(body, &BTreeMap::new()).expect("extract inline links");
        assert_eq!(edges.len(), 2);
        assert_eq!(edges[0].0, "A01");
        assert_eq!(edges[1].0, "C01");
    }
}
