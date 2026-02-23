use std::fs;
use std::path::PathBuf;

use mnc_studio_lib::backend_io::{
    canonicalize_projection, ensure_mnc_md_extension, has_mnc_md_extension, parse_and_canonicalize, read_mnc_file,
    write_mnc_file, ProjectionDocument,
    ProjectionEdge, ProjectionNode,
};

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/fixtures")
        .join(name)
}

#[test]
fn parse_roundtrip_and_file_io_smoke() {
    let input = fs::read_to_string(fixture_path("10_canonicalization_smoke.mnc.md"))
        .expect("read canonicalization fixture");

    let (_, graph, canonical) = parse_and_canonicalize(&input).expect("parse and canonicalize");
    assert!(!graph.edges.is_empty(), "expected derived/explicit edges");

    let temp_dir = tempfile::tempdir().expect("tempdir");
    let path = temp_dir.path().join("roundtrip.mnc.md");

    write_mnc_file(&path, &canonical).expect("write canonical file");
    let reread = read_mnc_file(&path).expect("read canonical file");

    assert_eq!(canonical, reread);
}

#[test]
fn malformed_fixture_fails_parse() {
    let input = fs::read_to_string(fixture_path("17_malformed_props_tokenization.mnc.md"))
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
                magnet: false,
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
                magnet: false,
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
fn extension_helpers_use_mnc_md_suffix() {
    assert!(has_mnc_md_extension(PathBuf::from("/tmp/a.mnc.md").as_path()));
    assert!(!has_mnc_md_extension(PathBuf::from("/tmp/a.md").as_path()));
    let normalized = ensure_mnc_md_extension(PathBuf::from("/tmp/new-note").as_path());
    assert_eq!(normalized.to_string_lossy(), "/tmp/new-note.mnc.md");
    let unchanged = ensure_mnc_md_extension(PathBuf::from("/tmp/new-note.mnc.md").as_path());
    assert_eq!(unchanged.to_string_lossy(), "/tmp/new-note.mnc.md");
}
