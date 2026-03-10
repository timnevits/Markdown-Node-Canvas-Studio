use crate::ast::{CanvasHeader, Document, DocumentSettings, EdgeOverride, Node, Rule, Style, Version};
use regex::Regex;
use std::collections::HashSet;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ParseError {
    #[error("missing canvas header")]
    MissingCanvasHeader,
    #[error("invalid canvas header format")]
    InvalidCanvasHeader,
    #[error("duplicate node id: {0}")]
    DuplicateNodeId(String),
    #[error("invalid node header: {0}")]
    InvalidNodeHeader(String),
    #[error("invalid style header: {0}")]
    InvalidStyleHeader(String),
    #[error("invalid rule line: {0}")]
    InvalidRule(String),
    #[error("invalid link line: {0}")]
    InvalidLink(String),
    #[error("malformed properties: {0}")]
    MalformedProps(String),
    #[error("invalid document directive: {0}")]
    InvalidDocumentDirective(String),
}

pub fn parse_document(input: &str) -> Result<Document, ParseError> {
    let normalized = input.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.lines().collect();

    let mut cursor = 0usize;
    while cursor < lines.len() && (lines[cursor].trim().is_empty() || lines[cursor].starts_with("#")) {
        cursor += 1;
    }

    if cursor >= lines.len() {
        return Err(ParseError::MissingCanvasHeader);
    }

    let header = parse_canvas_header(lines[cursor])?;
    cursor += 1;

    let mut styles = Vec::new();
    let mut rules = Vec::new();
    let mut nodes = Vec::new();
    let mut edge_overrides = Vec::new();
    let mut settings = DocumentSettings::default();
    let mut seen_node_ids: HashSet<String> = HashSet::new();

    while cursor < lines.len() {
        let line = lines[cursor];

        if line.trim().is_empty() || line.starts_with('#') {
            cursor += 1;
            continue;
        }

        if is_escaped(line) {
            cursor += 1;
            continue;
        }

        if let Some(name) = line.strip_prefix("== style: ") {
            let style_name = name.trim().to_string();
            if style_name.is_empty() {
                return Err(ParseError::InvalidStyleHeader(line.to_string()));
            }
            cursor += 1;
            let mut props = Vec::new();
            while cursor < lines.len() {
                let prop_line = lines[cursor];
                if !is_escaped(prop_line)
                    && (prop_line.starts_with("== ")
                        || prop_line.starts_with("= ")
                        || prop_line.starts_with("- rule: ")
                        || prop_line.starts_with("- link: "))
                {
                    break;
                }
                if let Some(rest) = prop_line.strip_prefix("- ") {
                    if let Some((key, value)) = rest.split_once(':') {
                        props.push((key.trim().to_string(), value.trim().to_string()));
                    }
                }
                cursor += 1;
            }
            styles.push(Style {
                name: style_name,
                props,
            });
            continue;
        }

        if let Some(rule_line) = line.strip_prefix("- rule: ") {
            let (tag, style) = parse_rule_line(rule_line)?;
            rules.push(Rule { tag, style });
            cursor += 1;
            continue;
        }

        if let Some(doc_line) = line.strip_prefix("- doc: ") {
            apply_document_settings(doc_line, &mut settings)?;
            cursor += 1;
            continue;
        }

        if let Some(link_line) = line.strip_prefix("- link: ") {
            let edge = parse_link_line(link_line)?;
            edge_overrides.push(edge);
            cursor += 1;
            continue;
        }

        if line.starts_with("== ") {
            let (id, title, props) = parse_node_header(line)?;
            if !seen_node_ids.insert(id.clone()) {
                return Err(ParseError::DuplicateNodeId(id));
            }
            cursor += 1;
            let body_start = cursor;
            while cursor < lines.len() {
                let candidate = lines[cursor];
                if !is_escaped(candidate) && candidate.starts_with("== ") {
                    break;
                }
                cursor += 1;
            }

            let body = if body_start < cursor {
                lines[body_start..cursor].join("\n")
            } else {
                String::new()
            };

            let mut node = Node {
                id,
                title,
                props,
                body,
            };

            if cursor >= lines.len() {
                extract_trailing_link_overrides(&mut node, &mut edge_overrides)?;
            }

            nodes.push(node);
            continue;
        }

        cursor += 1;
    }

    Ok(Document {
        header,
        settings,
        styles,
        rules,
        nodes,
        edge_overrides,
    })
}

fn apply_document_settings(line: &str, settings: &mut DocumentSettings) -> Result<(), ParseError> {
    let props = parse_props(line)?;
    if props.is_empty() {
        return Err(ParseError::InvalidDocumentDirective(line.to_string()));
    }

    for (key, value) in props {
        let parsed = parse_bool_value(value.as_deref());
        let Some(next) = parsed else {
            return Err(ParseError::InvalidDocumentDirective(line.to_string()));
        };
        match key.as_str() {
            "hideTagPreview" => settings.hide_tag_preview = next,
            "hideTextPreview" => settings.hide_text_preview = next,
            "hideResizeCorner" => settings.hide_resize_corner = next,
            "showMultipleEmoji" => settings.show_multiple_emoji = next,
            "showLineBreaksInTextPreview" => settings.show_line_breaks_in_text_preview = next,
            "alwaysShowBodyLinks" => settings.always_show_body_links = next,
            _ => return Err(ParseError::InvalidDocumentDirective(line.to_string())),
        }
    }
    Ok(())
}

fn parse_bool_value(value: Option<&str>) -> Option<bool> {
    let normalized = value.unwrap_or("true").trim().to_ascii_lowercase();
    match normalized.as_str() {
        "" | "true" | "1" | "yes" | "on" => Some(true),
        "false" | "0" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn parse_canvas_header(line: &str) -> Result<CanvasHeader, ParseError> {
    let regex = Regex::new(r"^= canvas: (.+) v(\d+)\.(\d+)$").expect("valid regex");
    let captures = regex
        .captures(line)
        .ok_or(ParseError::InvalidCanvasHeader)?;

    let title = captures
        .get(1)
        .map(|value| value.as_str().trim().to_string())
        .ok_or(ParseError::InvalidCanvasHeader)?;
    let major = captures
        .get(2)
        .and_then(|value| value.as_str().parse::<u32>().ok())
        .ok_or(ParseError::InvalidCanvasHeader)?;
    let minor = captures
        .get(3)
        .and_then(|value| value.as_str().parse::<u32>().ok())
        .ok_or(ParseError::InvalidCanvasHeader)?;

    Ok(CanvasHeader {
        title,
        version: Version { major, minor },
    })
}

fn parse_node_header(line: &str) -> Result<(String, String, Vec<(String, Option<String>)>), ParseError> {
    let rest = line
        .strip_prefix("== ")
        .ok_or_else(|| ParseError::InvalidNodeHeader(line.to_string()))?;
    let (id_part, remainder) = rest
        .split_once(':')
        .ok_or_else(|| ParseError::InvalidNodeHeader(line.to_string()))?;

    let id = id_part.trim().to_string();
    if id.is_empty() {
        return Err(ParseError::InvalidNodeHeader(line.to_string()));
    }

    let (title, props) = if let Some(prop_start) = remainder.rfind(" (") {
        if remainder.ends_with(')') {
            let title = remainder[..prop_start].trim().to_string();
            let prop_str = &remainder[prop_start + 2..remainder.len() - 1];
            let props = parse_props(prop_str)?;
            (title, props)
        } else {
            return Err(ParseError::MalformedProps(remainder.trim().to_string()));
        }
    } else {
        (remainder.trim().to_string(), Vec::new())
    };

    Ok((id, title, props))
}

fn parse_rule_line(line: &str) -> Result<(String, String), ParseError> {
    let (tag, style_part) = line
        .split_once(" -> style ")
        .ok_or_else(|| ParseError::InvalidRule(line.to_string()))?;

    let tag = tag.trim().to_string();
    let style = style_part.trim().to_string();
    if !tag.starts_with('#') || style.is_empty() {
        return Err(ParseError::InvalidRule(line.to_string()));
    }

    Ok((tag, style))
}

fn parse_link_line(line: &str) -> Result<EdgeOverride, ParseError> {
    let mut tokens = split_prop_tokens(line)?;
    if tokens.len() < 3 {
        return Err(ParseError::InvalidLink(line.to_string()));
    }

    let source = tokens.remove(0);
    let middle = tokens.remove(0);
    let target = tokens.remove(0);
    let directed = match middle.as_str() {
        "->" => true,
        "-" => false,
        _ => return Err(ParseError::InvalidLink(line.to_string())),
    };

    let props = parse_prop_tokens(tokens)?;

    Ok(EdgeOverride {
        source,
        target,
        directed,
        props,
    })
}

pub fn parse_props(value: &str) -> Result<Vec<(String, Option<String>)>, ParseError> {
    let tokens = split_prop_tokens(value)?;
    parse_prop_tokens(tokens)
}

fn parse_prop_tokens(tokens: Vec<String>) -> Result<Vec<(String, Option<String>)>, ParseError> {
    let mut props = Vec::new();
    for token in tokens {
        if let Some((key, value)) = token.split_once('=') {
            props.push((key.to_string(), Some(unquote(value)?)));
        } else {
            props.push((token, None));
        }
    }
    Ok(props)
}

fn split_prop_tokens(value: &str) -> Result<Vec<String>, ParseError> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut chars = value.chars().peekable();
    let mut in_quotes = false;

    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                in_quotes = !in_quotes;
                current.push(ch);
            }
            '\\' => {
                current.push(ch);
                if let Some(next) = chars.next() {
                    current.push(next);
                }
            }
            ' ' | '\t' if !in_quotes => {
                if !current.is_empty() {
                    tokens.push(current.clone());
                    current.clear();
                }
            }
            ')' if !in_quotes => {
                return Err(ParseError::MalformedProps(value.to_string()));
            }
            _ => current.push(ch),
        }
    }

    if in_quotes {
        return Err(ParseError::MalformedProps(value.to_string()));
    }

    if !current.is_empty() {
        tokens.push(current);
    }

    Ok(tokens)
}

fn unquote(value: &str) -> Result<String, ParseError> {
    if value.starts_with('"') {
        if !value.ends_with('"') || value.len() < 2 {
            return Err(ParseError::MalformedProps(value.to_string()));
        }

        let raw = &value[1..value.len() - 1];
        let mut out = String::new();
        let mut escaped = false;
        for ch in raw.chars() {
            if escaped {
                match ch {
                    '"' | '\\' => out.push(ch),
                    _ => {
                        out.push('\\');
                        out.push(ch);
                    }
                }
                escaped = false;
                continue;
            }
            if ch == '\\' {
                escaped = true;
                continue;
            }
            out.push(ch);
        }
        if escaped {
            return Err(ParseError::MalformedProps(value.to_string()));
        }
        Ok(out)
    } else {
        Ok(value.to_string())
    }
}

fn is_escaped(line: &str) -> bool {
    line.starts_with("\\=") || line.starts_with("\\-")
}

fn extract_trailing_link_overrides(
    node: &mut Node,
    edge_overrides: &mut Vec<EdgeOverride>,
) -> Result<(), ParseError> {
    let body_lines: Vec<&str> = node.body.lines().collect();
    if body_lines.is_empty() {
        return Ok(());
    }

    let mut tail_end = body_lines.len();
    while tail_end > 0 && body_lines[tail_end - 1].trim().is_empty() {
        tail_end -= 1;
    }
    if tail_end == 0 {
        return Ok(());
    }

    let mut tail_start = tail_end;
    let mut saw_link = false;
    while tail_start > 0 {
        let line = body_lines[tail_start - 1];
        if line.trim().is_empty() {
            tail_start -= 1;
            continue;
        }
        if !is_escaped(line) && line.starts_with("- link: ") {
            saw_link = true;
            tail_start -= 1;
            continue;
        }
        break;
    }

    if !saw_link {
        return Ok(());
    }

    for line in &body_lines[tail_start..tail_end] {
        if line.trim().is_empty() {
            continue;
        }
        if let Some(link_line) = line.strip_prefix("- link: ") {
            edge_overrides.push(parse_link_line(link_line)?);
        }
    }

    node.body = body_lines[..tail_start].join("\n");
    Ok(())
}
