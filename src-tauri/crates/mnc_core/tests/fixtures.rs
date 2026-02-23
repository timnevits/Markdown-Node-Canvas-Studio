use mnc_core::{canonicalize, derive_graph, parse_document};
use std::fs;
use std::path::PathBuf;

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/fixtures")
        .join(name)
}

fn load_fixture(name: &str) -> String {
    fs::read_to_string(fixture_path(name)).expect("read fixture")
}

const PASS_FIXTURES: &[&str] = &[
    "02_header_first_nonempty.mnc.md",
    "03_directive_precedence_in_node_body.mnc.md",
    "04_escaping_directives_everywhere.mnc.md",
    "05_properties_and_quotes.mnc.md",
    "06_inline_links_and_types.mnc.md",
    "07_link_overrides_merge.mnc.md",
    "08_structural_only_edges.mnc.md",
    "09_code_fence_inline_links.mnc.md",
    "10_canonicalization_smoke.mnc.md",
    "11_style_rules_resolution_smoke.mnc.md",
    "12_undirected_vs_directed.mnc.md",
    "13_code_fence_variants_and_info_string.mnc.md",
    "14_column0_whitespace_and_tabs.mnc.md",
    "15_crlf_normalization.mnc.md",
    "18_inline_link_edge_cases.mnc.md",
    "19_undirected_edge_normalization.mnc.md",
    "20_override_type_wins_over_inline_default.mnc.md",
    "21_tag_precedence_by_order.mnc.md",
    "22_undefined_tag_noop.mnc.md",
    "23_title_alias_unique_success.mnc.md",
    "24_title_alias_ambiguity_failure.mnc.md",
    "25_title_alias_missing_failure.mnc.md",
    "26_malformed_alias_failure.mnc.md",
    "27_alias_to_id_canonicalization.mnc.md",
    "28_mixed_legacy_new_migration.mnc.md",
];

const FAIL_FIXTURES: &[&str] = &[
    "01_header_required.mnc.md",
    "16_duplicate_nodeid_error.mnc.md",
    "17_malformed_props_tokenization.mnc.md",
];

const GRAPH_PASS_FIXTURES: &[&str] = &[
    "02_header_first_nonempty.mnc.md",
    "03_directive_precedence_in_node_body.mnc.md",
    "04_escaping_directives_everywhere.mnc.md",
    "05_properties_and_quotes.mnc.md",
    "06_inline_links_and_types.mnc.md",
    "07_link_overrides_merge.mnc.md",
    "08_structural_only_edges.mnc.md",
    "09_code_fence_inline_links.mnc.md",
    "10_canonicalization_smoke.mnc.md",
    "11_style_rules_resolution_smoke.mnc.md",
    "12_undirected_vs_directed.mnc.md",
    "13_code_fence_variants_and_info_string.mnc.md",
    "14_column0_whitespace_and_tabs.mnc.md",
    "15_crlf_normalization.mnc.md",
    "18_inline_link_edge_cases.mnc.md",
    "19_undirected_edge_normalization.mnc.md",
    "20_override_type_wins_over_inline_default.mnc.md",
    "21_tag_precedence_by_order.mnc.md",
    "22_undefined_tag_noop.mnc.md",
    "23_title_alias_unique_success.mnc.md",
    "27_alias_to_id_canonicalization.mnc.md",
    "28_mixed_legacy_new_migration.mnc.md",
];

const GRAPH_FAIL_FIXTURES: &[(&str, &str)] = &[
    ("24_title_alias_ambiguity_failure.mnc.md", "E_ALIAS_AMBIGUOUS"),
    ("25_title_alias_missing_failure.mnc.md", "E_ALIAS_UNRESOLVED"),
    ("26_malformed_alias_failure.mnc.md", "E_ALIAS_MALFORMED"),
];

#[test]
fn pass_fixtures_parse() {
    for fixture in PASS_FIXTURES {
        let input = load_fixture(fixture);
        let parsed = parse_document(&input);
        assert!(parsed.is_ok(), "expected parse success for {fixture}: {parsed:?}");
    }
}

#[test]
fn pass_fixtures_roundtrip_parse_equivalence() {
    for fixture in PASS_FIXTURES {
        let input = load_fixture(fixture);
        let original = parse_document(&input).expect("parse original fixture");
        let canonical_once = canonicalize(&original);
        let reparsed = parse_document(&canonical_once).expect("parse canonical fixture");
        let canonical_twice = canonicalize(&reparsed);
        assert_eq!(
            canonical_once, canonical_twice,
            "expected canonical idempotence after parse/canonical roundtrip for {fixture}"
        );
    }
}

#[test]
fn fail_fixtures_parse() {
    for fixture in FAIL_FIXTURES {
        let input = load_fixture(fixture);
        let parsed = parse_document(&input);
        assert!(parsed.is_err(), "expected parse failure for {fixture}");
    }
}

#[test]
fn graph_fixtures_validate_alias_rules() {
    for fixture in GRAPH_PASS_FIXTURES {
        let input = load_fixture(fixture);
        let parsed = parse_document(&input).expect("parse graph fixture");
        let graph = derive_graph(&parsed);
        assert!(graph.is_ok(), "expected graph success for {fixture}: {graph:?}");
    }

    for (fixture, expected_error) in GRAPH_FAIL_FIXTURES {
        let input = load_fixture(fixture);
        let parsed = parse_document(&input).expect("parse graph failure fixture");
        let graph = derive_graph(&parsed);
        let err = graph.expect_err("expected graph failure");
        assert_eq!(err.to_string(), *expected_error, "unexpected graph error for {fixture}");
    }
}

#[test]
fn canonicalization_is_deterministic() {
    let input = load_fixture("10_canonicalization_smoke.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let first = canonicalize(&doc);

    let reparsed = parse_document(&first).expect("parse canonicalized");
    let second = canonicalize(&reparsed);

    assert_eq!(first, second);
}

#[test]
fn canonicalization_orders_sections_and_props() {
    let input = load_fixture("10_canonicalization_smoke.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let canonical = canonicalize(&doc);

    let idx_node_a01 = canonical.find("== A01: First Node").expect("node a01");
    let idx_node_b02 = canonical.find("== B02: Second Node").expect("node b02");
    let idx_link_l1 = canonical
        .find("- link: A01 -> B02 id=L1")
        .expect("link l1");

    assert!(idx_node_a01 < idx_node_b02);
    assert!(idx_node_b02 < idx_link_l1);

    assert!(canonical.contains(
        "== B02: Second Node (pos=20,20 size=200x120 tags=#b,#a magnet layer=front seq=2 extra=ok)"
    ));
    assert!(canonical.contains(
        "- link: A01 -> B02 id=L2 type=Control route=orthogonal line=solid width=2 color=#88aaff arrow=end label=call"
    ));
    assert!(!canonical.contains("== style: Alpha"));
    assert!(!canonical.contains("== style: Zeta"));
    assert!(!canonical.contains(" style=Zeta"));
}

#[test]
fn canonicalization_rewrites_alias_targets_to_ids() {
    let input = load_fixture("27_alias_to_id_canonicalization.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let canonical = canonicalize(&doc);
    assert!(canonical.contains("[jump](mnc:T01 \"Choice\")"));
    assert!(!canonical.contains("mnc:\"Target Node\""));
}

#[test]
fn canonicalization_migrates_legacy_styles_to_unified_tags() {
    let input = load_fixture("28_mixed_legacy_new_migration.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let canonical = canonicalize(&doc);

    assert!(canonical.contains("== style: #service"));
    assert!(canonical.contains("- bg: #101010"));
    assert!(canonical.contains("- border: #00ff00"));
    assert!(canonical.contains("- text: #ffffff"));
    assert!(!canonical.contains("== style: LegacyPanel"));
    assert!(!canonical.contains("- rule: "));
}

#[test]
fn canonicalization_does_not_rewrite_aliases_inside_code_fences() {
    let input = "= canvas: Fence Alias v0.3\n\n== A01: Source\n```md\n[demo](mnc:\"Target\")\n```\nOutside [go](mnc:\"Target\")\n\n== T01: Target\n";
    let doc = parse_document(input).expect("parse fixture");
    let canonical = canonicalize(&doc);
    assert!(canonical.contains("```md\n[demo](mnc:\"Target\")\n```"));
    assert!(canonical.contains("Outside [go](mnc:T01)"));
}

#[test]
fn graph_derivation_respects_code_fences() {
    let input = load_fixture("09_code_fence_inline_links.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let graph = derive_graph(&doc).expect("derive graph");

    assert!(graph.edges.iter().any(|edge| edge.key.source == "A01" && edge.key.target == "A03"));
    assert!(!graph.edges.iter().any(|edge| edge.key.source == "A01" && edge.key.target == "A02"));
}

#[test]
fn override_type_wins_over_inline_default() {
    let input = load_fixture("20_override_type_wins_over_inline_default.mnc.md");
    let doc = parse_document(&input).expect("parse fixture");
    let graph = derive_graph(&doc).expect("derive graph");

    let edge = graph
        .edges
        .iter()
        .find(|edge| edge.key.source == "A01" && edge.key.target == "A02" && edge.key.id.as_deref() == Some("E1"))
        .expect("edge A01->A02 id=E1");

    assert_eq!(edge.props.get("type"), Some(&"Control".to_string()));
}
