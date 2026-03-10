use mnc_core::{
    canonicalize, derive_graph, parse_document, Document, EdgeOverride, Graph, Node, Rule, Style, Version,
};
use serde::Deserialize;
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn parse_and_canonicalize(input: &str) -> Result<(Document, Graph, String), String> {
    let doc = parse_document(input).map_err(|err| err.to_string())?;
    let graph = derive_graph(&doc).map_err(|err| err.to_string())?;
    let canonical = canonicalize(&doc);
    Ok((doc, graph, canonical))
}

pub fn read_mnc_file(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|err| err.to_string())
}

pub fn write_backup_copy(path: &Path) -> Result<(), String> {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Invalid backup file name".to_string())?;
    let backup_path = path.with_file_name(format!("{file_name}.bak"));
    fs::copy(path, &backup_path).map_err(|err| err.to_string())?;
    Ok(())
}

pub fn has_mncanvas_extension(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.ends_with(".mncanvas"))
        .unwrap_or(false)
}

pub fn has_legacy_mnc_md_extension(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.ends_with(".mnc.md"))
        .unwrap_or(false)
}

pub fn has_supported_mnc_extension(path: &Path) -> bool {
    has_mncanvas_extension(path) || has_legacy_mnc_md_extension(path)
}

pub fn ensure_mncanvas_extension(path: &Path) -> std::path::PathBuf {
    if has_mncanvas_extension(path) {
        return path.to_path_buf();
    }
    std::path::PathBuf::from(format!("{}.mncanvas", path.to_string_lossy()))
}

pub fn write_mnc_file(path: &Path, content: &str) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "Missing parent directory for save path".to_string())?;
    fs::create_dir_all(parent).map_err(|err| err.to_string())?;

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|err| err.to_string())?
        .as_nanos();
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Invalid save file name".to_string())?;
    let temp_path = parent.join(format!(".{}.{}.tmp", file_name, stamp));

    let mut temp_file = File::create(&temp_path).map_err(|err| err.to_string())?;
    temp_file
        .write_all(content.as_bytes())
        .and_then(|_| temp_file.flush())
        .and_then(|_| temp_file.sync_all())
        .map_err(|err| err.to_string())?;

    #[cfg(target_os = "windows")]
    if path.exists() {
        fs::remove_file(path).map_err(|err| err.to_string())?;
    }
    fs::rename(&temp_path, path).map_err(|err| err.to_string())?;

    if let Ok(parent_file) = File::open(parent) {
        let _ = parent_file.sync_all();
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct ProjectionDocument {
    pub title: String,
    pub version_major: u32,
    pub version_minor: u32,
    #[serde(default)]
    pub settings: ProjectionDocumentSettings,
    #[serde(default)]
    pub styles: Vec<ProjectionStyle>,
    #[serde(default)]
    pub rules: Vec<ProjectionRule>,
    pub nodes: Vec<ProjectionNode>,
    pub edges: Vec<ProjectionEdge>,
}

#[derive(Debug, Deserialize)]
pub struct ProjectionNode {
    pub id: String,
    pub title: String,
    pub body: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub base_style: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ProjectionEdge {
    pub source: String,
    pub target: String,
    pub directed: bool,
    pub edge_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ProjectionStyle {
    pub name: String,
    pub props: Vec<(String, String)>,
}

#[derive(Debug, Deserialize)]
pub struct ProjectionRule {
    pub tag: String,
    pub style: String,
}

#[derive(Debug, Deserialize, Default)]
pub struct ProjectionDocumentSettings {
    #[serde(default)]
    pub hide_tag_preview: bool,
    #[serde(default)]
    pub hide_text_preview: bool,
    #[serde(default)]
    pub hide_resize_corner: bool,
    #[serde(default)]
    pub show_multiple_emoji: bool,
    #[serde(default)]
    pub show_line_breaks_in_text_preview: bool,
    #[serde(default)]
    pub always_show_body_links: bool,
}

pub fn canonicalize_projection(input: ProjectionDocument) -> Result<String, String> {
    let nodes = input
        .nodes
        .into_iter()
        .map(|node| {
            let mut props = vec![
                ("pos".to_string(), Some(format!("{},{}", node.x, node.y))),
                (
                    "size".to_string(),
                    Some(format!("{}x{}", node.width, node.height)),
                ),
            ];
            if !node.tags.is_empty() {
                props.push(("tags".to_string(), Some(node.tags.join(","))));
            }
            if let Some(style) = node.base_style {
                if !style.trim().is_empty() {
                    props.push(("style".to_string(), Some(style)));
                }
            }
            Node {
                id: node.id,
                title: node.title,
                props,
                body: node.body,
            }
        })
        .collect::<Vec<Node>>();

    let edge_overrides = input
        .edges
        .into_iter()
        .map(|edge| {
            let mut props = Vec::new();
            if let Some(edge_type) = edge.edge_type {
                props.push(("type".to_string(), Some(edge_type)));
            }
            EdgeOverride {
                source: edge.source,
                target: edge.target,
                directed: edge.directed,
                props,
            }
        })
        .collect::<Vec<EdgeOverride>>();

    let doc = Document {
        header: mnc_core::CanvasHeader {
            title: input.title,
            version: Version {
                major: input.version_major,
                minor: input.version_minor,
            },
        },
        settings: mnc_core::DocumentSettings {
            hide_tag_preview: input.settings.hide_tag_preview,
            hide_text_preview: input.settings.hide_text_preview,
            hide_resize_corner: input.settings.hide_resize_corner,
            show_multiple_emoji: input.settings.show_multiple_emoji,
            show_line_breaks_in_text_preview: input.settings.show_line_breaks_in_text_preview,
            always_show_body_links: input.settings.always_show_body_links,
        },
        styles: input
            .styles
            .into_iter()
            .map(|style| Style {
                name: style.name,
                props: style.props,
            })
            .collect::<Vec<Style>>(),
        rules: input
            .rules
            .into_iter()
            .map(|rule| Rule {
                tag: rule.tag,
                style: rule.style,
            })
            .collect::<Vec<Rule>>(),
        nodes,
        edge_overrides,
    };

    derive_graph(&doc).map_err(|err| err.to_string())?;
    Ok(canonicalize(&doc))
}

#[cfg(test)]
mod tests {
    use super::{
        ensure_mncanvas_extension, has_legacy_mnc_md_extension, has_mncanvas_extension, has_supported_mnc_extension,
        write_backup_copy,
    };
    use std::fs;
    use std::path::Path;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn keeps_mncanvas_extension_when_present() {
        let input = Path::new("/tmp/example.mncanvas");
        let output = ensure_mncanvas_extension(input);
        assert_eq!(output.to_string_lossy(), "/tmp/example.mncanvas");
    }

    #[test]
    fn appends_mncanvas_extension_when_missing() {
        let input = Path::new("/tmp/example");
        let output = ensure_mncanvas_extension(input);
        assert_eq!(output.to_string_lossy(), "/tmp/example.mncanvas");
    }

    #[test]
    fn detects_only_mncanvas_files() {
        assert!(has_mncanvas_extension(Path::new("/tmp/a.mncanvas")));
        assert!(!has_mncanvas_extension(Path::new("/tmp/a.md")));
    }

    #[test]
    fn detects_legacy_and_current_openable_files() {
        assert!(has_supported_mnc_extension(Path::new("/tmp/a.mncanvas")));
        assert!(has_supported_mnc_extension(Path::new("/tmp/a.mnc.md")));
        assert!(has_legacy_mnc_md_extension(Path::new("/tmp/a.mnc.md")));
        assert!(!has_supported_mnc_extension(Path::new("/tmp/a.md")));
    }

    #[test]
    fn writes_sibling_bak_copy() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).expect("stamp").as_nanos();
        let dir = std::env::temp_dir().join(format!("mnc-backup-test-{stamp}"));
        fs::create_dir_all(&dir).expect("create temp dir");
        let source = dir.join("canvas.mncanvas");
        fs::write(&source, "= canvas: Backup v0.3\n").expect("write source");

        write_backup_copy(&source).expect("write backup");

        let backup = dir.join("canvas.mncanvas.bak");
        let content = fs::read_to_string(&backup).expect("read backup");
        assert_eq!(content, "= canvas: Backup v0.3\n");

        let _ = fs::remove_file(&backup);
        let _ = fs::remove_file(&source);
        let _ = fs::remove_dir(&dir);
    }
}
