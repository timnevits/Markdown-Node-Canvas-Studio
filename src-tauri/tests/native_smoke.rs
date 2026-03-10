use std::fs;
use std::path::PathBuf;

use mnc_studio_lib::backend_io::{
    canonicalize_projection, ensure_mncanvas_extension, has_mncanvas_extension, parse_and_canonicalize, read_mnc_file,
    write_mnc_file, ProjectionDocument, ProjectionDocumentSettings,
    ProjectionEdge, ProjectionNode,
};

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/fixtures")
        .join(name)
}

#[test]
fn parse_roundtrip_and_file_io_smoke() {
    let input = fs::read_to_string(fixture_path("10_canonicalization_smoke.mncanvas"))
        .expect("read canonicalization fixture");

    let (_, graph, canonical) = parse_and_canonicalize(&input).expect("parse and canonicalize");
    assert!(!graph.edges.is_empty(), "expected derived/explicit edges");

    let temp_dir = tempfile::tempdir().expect("tempdir");
    let path = temp_dir.path().join("roundtrip.mncanvas");

    write_mnc_file(&path, &canonical).expect("write canonical file");
    let reread = read_mnc_file(&path).expect("read canonical file");

    assert_eq!(canonical, reread);
}

#[test]
fn malformed_fixture_fails_parse() {
    let input = fs::read_to_string(fixture_path("17_malformed_props_tokenization.mncanvas"))
        .expect("read malformed fixture");
    let result = parse_and_canonicalize(&input);
    assert!(result.is_err(), "expected malformed fixture to fail");
}

#[test]
fn projection_canonicalization_smoke() {
    let input = ProjectionDocument {
        title: "Projection Smoke".to_string(),
        version_major: 0,
        version_minor: 3,
        settings: ProjectionDocumentSettings::default(),
        styles: vec![],
        rules: vec![],
        nodes: vec![
            ProjectionNode {
                id: "n0002".to_string(),
                title: "Right".to_string(),
                body: "Body right".to_string(),
                x: 420,
                y: 210,
                width: 220,
                height: 120,
                tags: vec![],
                base_style: None,
            },
            ProjectionNode {
                id: "n0001".to_string(),
                title: "Left".to_string(),
                body: "Body left".to_string(),
                x: 100,
                y: 210,
                width: 220,
                height: 120,
                tags: vec![],
                base_style: None,
            },
        ],
        edges: vec![ProjectionEdge {
            source: "n0001".to_string(),
            target: "n0002".to_string(),
            directed: true,
            edge_type: Some("default".to_string()),
        }],
    };

    let canonical = canonicalize_projection(input).expect("projection canonicalize");
    assert!(canonical.contains("= canvas: Projection Smoke v0.3"));
    assert!(canonical.contains("== n0001: Left (pos=100,210 size=220x120)"));
    assert!(canonical.contains("== n0002: Right (pos=420,210 size=220x120)"));
    assert!(canonical.contains("- link: n0001 -> n0002 type=default"));

    let (doc, graph, canonical_again) =
        parse_and_canonicalize(&canonical).expect("reparse canonical projection");
    assert_eq!(canonical, canonical_again, "canonical output must be idempotent");
    assert_eq!(doc.nodes.len(), 2);
    assert_eq!(graph.edges.len(), 1);
    assert_eq!(doc.nodes[0].id, "n0001");
    assert_eq!(doc.nodes[1].id, "n0002");
    assert_eq!(graph.edges[0].key.source, "n0001");
    assert_eq!(graph.edges[0].key.target, "n0002");
}

#[test]
fn extension_helpers_use_mncanvas_suffix() {
    assert!(has_mncanvas_extension(PathBuf::from("/tmp/a.mncanvas").as_path()));
    assert!(!has_mncanvas_extension(PathBuf::from("/tmp/a.md").as_path()));
    let normalized = ensure_mncanvas_extension(PathBuf::from("/tmp/new-note").as_path());
    assert_eq!(normalized.to_string_lossy(), "/tmp/new-note.mncanvas");
    let unchanged = ensure_mncanvas_extension(PathBuf::from("/tmp/new-note.mncanvas").as_path());
    assert_eq!(unchanged.to_string_lossy(), "/tmp/new-note.mncanvas");
}

#[test]
fn projection_document_settings_roundtrip() {
    let input = ProjectionDocument {
        title: "Projection Settings".to_string(),
        version_major: 0,
        version_minor: 3,
        settings: ProjectionDocumentSettings {
            hide_tag_preview: true,
            hide_text_preview: true,
            hide_resize_corner: false,
            show_multiple_emoji: true,
            show_line_breaks_in_text_preview: true,
            always_show_body_links: true,
        },
        styles: vec![],
        rules: vec![],
        nodes: vec![ProjectionNode {
            id: "n0001".to_string(),
            title: "Only".to_string(),
            body: String::new(),
            x: 80,
            y: 80,
            width: 220,
            height: 120,
            tags: vec![],
            base_style: None,
        }],
        edges: vec![],
    };

    let canonical = canonicalize_projection(input).expect("projection canonicalize");
    assert!(canonical.contains(
        "- doc: hideTagPreview=true hideTextPreview=true showMultipleEmoji=true showLineBreaksInTextPreview=true alwaysShowBodyLinks=true"
    ));
    let (doc, _graph, _canonical_again) = parse_and_canonicalize(&canonical).expect("reparse canonical settings");
    assert!(doc.settings.hide_tag_preview);
    assert!(doc.settings.hide_text_preview);
    assert!(!doc.settings.hide_resize_corner);
    assert!(doc.settings.show_multiple_emoji);
    assert!(doc.settings.show_line_breaks_in_text_preview);
    assert!(doc.settings.always_show_body_links);
}
