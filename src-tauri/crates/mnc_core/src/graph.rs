use crate::ast::{Document, Edge, EdgeKey, Graph};
use regex::Regex;
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum GraphError {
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
        for target in extract_inline_links(&node.body, &title_to_ids) {
            let key = EdgeKey {
                source: node.id.clone(),
                target,
                directed: true,
                id: None,
            };
            edges.entry(key).or_default();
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

fn extract_inline_links(body: &str, title_to_ids: &BTreeMap<String, Vec<String>>) -> Vec<String> {
    let mut edges = Vec::new();
    let wiki_re = Regex::new(r#"\[\[([^\]\n]+)\]\]"#).expect("valid wiki regex");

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

        for cap in wiki_re.captures_iter(line) {
            let Some(inner) = cap.get(1).map(|value| value.as_str()) else {
                continue;
            };
            let Some(target_title) = parse_wiki_target_title(inner) else {
                continue;
            };
            let ids = title_to_ids.get(&target_title).cloned().unwrap_or_default();
            if ids.len() == 1 {
                edges.push(ids[0].clone());
            }
        }
    }

    edges
}

fn parse_wiki_target_title(inner: &str) -> Option<String> {
    let target = inner
        .split_once('|')
        .map(|(target, _)| target)
        .unwrap_or(inner)
        .trim();
    if target.is_empty() {
        return None;
    }
    Some(target.to_string())
}

fn validate_legacy_rules(doc: &Document) -> Result<(), GraphError> {
    let defined_styles = doc
        .styles
        .iter()
        .filter(|style| !style.name.starts_with('#'))
        .map(|style| style.name.as_str())
        .collect::<BTreeSet<&str>>();

    for rule in &doc.rules {
        if !defined_styles.contains(rule.style.as_str()) {
            return Err(GraphError::UndefinedLegacyStyle(rule.style.clone()));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wiki_links_with_display_text_resolve_to_targets() {
        let body = "Go to [[Target Node|the grove path]] then [[Missing Node]]";
        let mut title_to_ids = BTreeMap::new();
        title_to_ids.insert("Target Node".to_string(), vec!["T01".to_string()]);

        assert_eq!(extract_inline_links(body, &title_to_ids), vec!["T01".to_string()]);
    }

    #[test]
    fn code_fences_are_ignored_for_wiki_links() {
        let body = "Before [[Real Target]]\n```\n[[Fake Target]]\n```";
        let mut title_to_ids = BTreeMap::new();
        title_to_ids.insert("Real Target".to_string(), vec!["R01".to_string()]);
        title_to_ids.insert("Fake Target".to_string(), vec!["F01".to_string()]);

        assert_eq!(extract_inline_links(body, &title_to_ids), vec!["R01".to_string()]);
    }
}
