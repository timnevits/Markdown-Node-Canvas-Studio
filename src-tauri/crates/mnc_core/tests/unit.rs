use mnc_core::{derive_graph, parse_document, ParseError};

#[test]
fn directives_require_column_zero() {
    let input = "= canvas: Column Zero v0.2\n\n == style: NotStyle\n\n== A01: Real\nbody";
    let doc = parse_document(input).expect("parse doc");
    assert!(doc.styles.is_empty());
    assert_eq!(doc.nodes.len(), 1);
}

#[test]
fn escaped_directive_not_recognized() {
    let input = "= canvas: Escaped v0.2\n\\== A99: Not Node\n\n== A01: Node\nbody";
    let doc = parse_document(input).expect("parse doc");
    assert_eq!(doc.nodes.len(), 1);
    assert_eq!(doc.nodes[0].id, "A01");
}

#[test]
fn wiki_links_with_display_text_derive_single_edge() {
    let input = "= canvas: Inline v0.2\n\n== A01: One\n[[Two|Old]] and [[Two|New]]\n\n== A02: Two\n";
    let doc = parse_document(input).expect("parse doc");
    let graph = derive_graph(&doc).expect("derive graph");
    let count = graph
        .edges
        .iter()
        .filter(|edge| edge.key.source == "A01" && edge.key.target == "A02")
        .count();
    assert_eq!(count, 1);
}

#[test]
fn malformed_props_returns_malformed_props_error() {
    let input = "= canvas: Errors v0.2\n\n== A01: Broken (style=\"Dark tags=#x)\nBody";
    let parsed = parse_document(input);
    assert!(matches!(parsed, Err(ParseError::MalformedProps(_))));
}

#[test]
fn malformed_link_directive_returns_invalid_link_error() {
    let input = "= canvas: Errors v0.2\n\n== A01: One\nBody\n\n- link: A01 => A02";
    let parsed = parse_document(input);
    assert!(matches!(parsed, Err(ParseError::InvalidLink(_))));
}
