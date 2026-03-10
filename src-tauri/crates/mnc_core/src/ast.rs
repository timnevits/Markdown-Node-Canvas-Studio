use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Version {
    pub major: u32,
    pub minor: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CanvasHeader {
    pub title: String,
    pub version: Version,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Default)]
pub struct DocumentSettings {
    pub hide_tag_preview: bool,
    pub hide_text_preview: bool,
    pub hide_resize_corner: bool,
    pub show_multiple_emoji: bool,
    pub show_line_breaks_in_text_preview: bool,
    pub always_show_body_links: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Style {
    pub name: String,
    pub props: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Rule {
    pub tag: String,
    pub style: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Node {
    pub id: String,
    pub title: String,
    pub props: Vec<(String, Option<String>)>,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EdgeOverride {
    pub source: String,
    pub target: String,
    pub directed: bool,
    pub props: Vec<(String, Option<String>)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Document {
    pub header: CanvasHeader,
    pub settings: DocumentSettings,
    pub styles: Vec<Style>,
    pub rules: Vec<Rule>,
    pub nodes: Vec<Node>,
    pub edge_overrides: Vec<EdgeOverride>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct EdgeKey {
    pub source: String,
    pub target: String,
    pub directed: bool,
    pub id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Edge {
    pub key: EdgeKey,
    pub props: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Graph {
    pub nodes: Vec<String>,
    pub edges: Vec<Edge>,
}
