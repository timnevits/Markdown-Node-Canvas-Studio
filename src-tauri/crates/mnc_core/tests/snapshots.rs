use mnc_core::{canonicalize, parse_document};
use pretty_assertions::assert_eq;

#[test]
fn canonical_snapshot_smoke() {
    let input = "= canvas: Snap v0.2\n\n== B02: Node B (seq=2 pos=20,20 size=200x120)\nBody\n\n== A01: Node A (pos=10,10 size=100x60 seq=1)\nBody\n";
    let doc = parse_document(input).expect("parse doc");
    let actual = canonicalize(&doc);
    let expected =
        "= canvas: Snap v0.2\n\n== A01: Node A (pos=10,10 size=100x60 seq=1)\nBody\n\n== B02: Node B (pos=20,20 size=200x120 seq=2)\nBody\n";
    assert_eq!(actual, expected);
}
