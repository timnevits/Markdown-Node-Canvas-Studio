use mnc_core::{parse_document, ParseError};
use proptest::prelude::*;

proptest! {
    #[test]
    fn malformed_quotes_fail_deterministically(noise in "[a-zA-Z0-9_ ]{0,20}") {
        let input = format!(
            "= canvas: PBT v0.2\n\n== A01: Node (style=\"{noise})\nBody\n"
        );
        let parsed = parse_document(&input);
        prop_assert!(parsed.is_err());
    }

    #[test]
    fn random_but_valid_minimal_headers_parse(title in "[A-Za-z0-9 ]{1,20}") {
        let input = format!(
            "= canvas: {title} v0.2\n\n== A01: Node\nBody\n"
        );
        let parsed = parse_document(&input);
        prop_assert!(parsed.is_ok());
    }

    #[test]
    fn malformed_link_operator_fails_deterministically(op in "[=:+*]{1,3}") {
        let input = format!(
            "= canvas: PBT v0.2\n\n== A01: Node\nBody\n\n- link: A01 {op} A02"
        );
        let parsed = parse_document(&input);
        prop_assert!(matches!(parsed, Err(ParseError::InvalidLink(_))));
    }
}
