use ammonia::Builder;
use log::warn;
use pulldown_cmark::{html as cmark_html, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde::Serialize;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TocEntry {
    pub id: String,
    pub level: u8,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedDocument {
    pub title: String,
    pub author: Option<String>,
    pub language: Option<String>,
    pub html: String,
    pub custom_css: Option<String>,
    pub toc: Vec<TocEntry>,
}

#[derive(Debug, Default)]
struct Frontmatter {
    title: Option<String>,
    author: Option<String>,
    language: Option<String>,
}

/// Parses a UTF-8 `.pmd` or `.md` document into sanitized HTML, TOC entries,
/// metadata, and optional safe custom CSS.
///
/// If `.pmd` frontmatter, style blocks, or comment blocks are malformed,
/// logs a warning and falls back to rendering the raw Markdown body.
pub fn parse_document(raw: &str, fallback_title: &str) -> ParsedDocument {
    let content = raw.strip_prefix('\u{FEFF}').unwrap_or(raw);

    let (frontmatter, after_fm) = match extract_frontmatter(content) {
        Ok(res) => res,
        Err(reason) => {
            warn!("Malformed frontmatter, falling back to raw Markdown: {reason}");
            (Frontmatter::default(), content)
        }
    };

    let (body, custom_css) = match extract_pmd_sections(after_fm) {
        Ok(res) => res,
        Err(reason) => {
            warn!("Malformed .pmd section, falling back to raw Markdown: {reason}");
            (after_fm.to_string(), None)
        }
    };

    let (raw_html, toc, first_h1) = render_markdown_with_blocks(&body);
    let sanitized_html = sanitize_html(&raw_html);

    let title = frontmatter
        .title
        .filter(|s| !s.trim().is_empty())
        .or(first_h1)
        .unwrap_or_else(|| clean_fallback_title(fallback_title));

    ParsedDocument {
        title,
        author: frontmatter.author.filter(|s| !s.trim().is_empty()),
        language: frontmatter.language.filter(|s| !s.trim().is_empty()),
        html: sanitized_html,
        custom_css,
        toc,
    }
}

fn clean_fallback_title(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return "Untitled".to_string();
    }
    let stripped = trimmed
        .strip_suffix(".pmd")
        .or_else(|| trimmed.strip_suffix(".md"))
        .unwrap_or(trimmed);
    if stripped.trim().is_empty() {
        "Untitled".to_string()
    } else {
        stripped.trim().to_string()
    }
}

fn extract_frontmatter(input: &str) -> Result<(Frontmatter, &str), &'static str> {
    let trimmed_start = input.trim_start_matches([' ', '\t']);
    let Some(rest) = trimmed_start
        .strip_prefix("---\r\n")
        .or_else(|| trimmed_start.strip_prefix("---\n"))
    else {
        return Ok((Frontmatter::default(), input));
    };

    // Find closing `---` or `...` on its own line.
    let mut offset = 0usize;
    let mut fm_end = None;
    let mut body_start = None;

    for line in rest.split_inclusive('\n') {
        let line_no_nl = line.trim_end_matches(['\r', '\n']).trim();
        if line_no_nl == "---" || line_no_nl == "..." {
            fm_end = Some(offset);
            body_start = Some(offset + line.len());
            break;
        }
        offset += line.len();
    }

    let (Some(end_idx), Some(next_idx)) = (fm_end, body_start) else {
        return Err("unclosed frontmatter block");
    };

    let fm_text = &rest[..end_idx];
    let mut fm = Frontmatter::default();
    for raw_line in fm_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            return Err("invalid key-value line in frontmatter");
        };
        let key = k.trim().to_ascii_lowercase();
        let val = unquote(v.trim());
        match key.as_str() {
            "title" => fm.title = Some(val),
            "author" => fm.author = Some(val),
            "language" | "lang" => fm.language = Some(val),
            _ => {}
        }
    }

    Ok((fm, &rest[next_idx..]))
}

fn unquote(s: &str) -> String {
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s[1..s.len() - 1].to_string()
    } else {
        s.to_string()
    }
}

/// Extracts `.pmd` embedded `<style>...</style>` or `:::style ... :::` blocks
/// and strips isolated `<!-- ... -->` or `:::comment ... :::` blocks outside
/// fenced code blocks.
fn extract_pmd_sections(input: &str) -> Result<(String, Option<String>), &'static str> {
    let mut body = String::with_capacity(input.len());
    let mut css_chunks: Vec<String> = Vec::new();

    let mut in_fence = false;
    let mut fence_char = '`';
    let mut fence_len = 0usize;

    let mut in_style_tag = false;
    let mut in_directive_style = false;
    let mut in_directive_comment = false;
    let mut in_html_comment = false;
    let mut current_css = String::new();

    for line in input.split_inclusive('\n') {
        let trimmed = line.trim();

        if !in_style_tag && !in_directive_style && !in_directive_comment && !in_html_comment {
            if let Some((fc, fl)) = parse_fence_open(trimmed) {
                if !in_fence {
                    in_fence = true;
                    fence_char = fc;
                    fence_len = fl;
                } else if fc == fence_char && fl >= fence_len && trimmed.chars().all(|c| c == fc) {
                    in_fence = false;
                }
                body.push_str(line);
                continue;
            }
        }

        if in_fence {
            body.push_str(line);
            continue;
        }

        if in_style_tag {
            if let Some(end_pos) = line.to_ascii_lowercase().find("</style>") {
                current_css.push_str(&line[..end_pos]);
                css_chunks.push(std::mem::take(&mut current_css));
                in_style_tag = false;
                let trailing = &line[end_pos + "</style>".len()..];
                if !trailing.trim().is_empty() {
                    body.push_str(trailing);
                }
            } else {
                current_css.push_str(line);
            }
            continue;
        }

        if in_directive_style {
            if trimmed == ":::" {
                css_chunks.push(std::mem::take(&mut current_css));
                in_directive_style = false;
            } else {
                current_css.push_str(line);
            }
            continue;
        }

        if in_directive_comment {
            if trimmed == ":::" {
                in_directive_comment = false;
            }
            continue;
        }

        if in_html_comment {
            if let Some(end_pos) = line.find("-->") {
                in_html_comment = false;
                let trailing = &line[end_pos + "-->".len()..];
                if !trailing.trim().is_empty() {
                    body.push_str(trailing);
                }
            }
            continue;
        }

        // Check for opening <style>
        let lower = line.to_ascii_lowercase();
        if let Some(start_pos) = lower.find("<style") {
            if let Some(gt_rel) = lower[start_pos..].find('>') {
                let after_open = &line[start_pos + gt_rel + 1..];
                let before_open = &line[..start_pos];
                if !before_open.trim().is_empty() {
                    body.push_str(before_open);
                    body.push('\n');
                }
                if let Some(end_rel) = after_open.to_ascii_lowercase().find("</style>") {
                    css_chunks.push(after_open[..end_rel].to_string());
                    let trailing = &after_open[end_rel + "</style>".len()..];
                    if !trailing.trim().is_empty() {
                        body.push_str(trailing);
                    }
                } else {
                    current_css.push_str(after_open);
                    in_style_tag = true;
                }
                continue;
            }
        }

        // Check for :::style or :::comment
        if trimmed == ":::style" {
            in_directive_style = true;
            continue;
        }
        if trimmed == ":::comment" {
            in_directive_comment = true;
            continue;
        }

        // Check for isolated HTML comment <!-- ... -->
        if trimmed.starts_with("<!--") {
            if let Some(end_pos) = line.find("-->") {
                let trailing = &line[end_pos + "-->".len()..];
                if !trailing.trim().is_empty() {
                    body.push_str(trailing);
                }
            } else {
                in_html_comment = true;
            }
            continue;
        }

        body.push_str(line);
    }

    if in_style_tag || in_directive_style {
        return Err("unclosed style block");
    }
    if in_directive_comment || in_html_comment {
        return Err("unclosed comment block");
    }

    let combined_css = css_chunks.join("\n");
    let sanitized_css = sanitize_css(&combined_css);

    Ok((body, sanitized_css))
}

fn parse_fence_open(trimmed: &str) -> Option<(char, usize)> {
    let first = trimmed.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed.chars().take_while(|&c| c == first).count();
    if count >= 3 {
        Some((first, count))
    } else {
        None
    }
}

/// Sanitizes embedded `.pmd` CSS to a safe subset, stripping imports,
/// expressions, scripts, HTML tags, and external URLs.
fn sanitize_css(raw_css: &str) -> Option<String> {
    let trimmed = raw_css.trim();
    if trimmed.is_empty() {
        return None;
    }

    let lower = trimmed.to_ascii_lowercase();
    let forbidden = [
        "<script",
        "</style",
        "@import",
        "expression(",
        "javascript:",
        "vbscript:",
        "-moz-binding",
        "behavior:",
    ];

    let mut kept_lines = Vec::new();
    for line in trimmed.lines() {
        let line_lower = line.to_ascii_lowercase();
        if forbidden.iter().any(|pat| line_lower.contains(pat)) {
            continue;
        }
        if line_lower.contains("url(") && !line_lower.contains("url(data:image/") && !line_lower.contains("url(\"data:image/") && !line_lower.contains("url('data:image/") {
            continue;
        }
        if line.contains('<') || line.contains('>') {
            continue;
        }
        kept_lines.push(line);
    }

    let _ = lower;
    let out = kept_lines.join("\n").trim().to_string();
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn heading_level_to_u8(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn is_tracked_top_level_tag(tag: &Tag<'_>) -> bool {
    matches!(
        tag,
        Tag::Paragraph
            | Tag::Heading { .. }
            | Tag::BlockQuote(_)
            | Tag::CodeBlock(_)
            | Tag::List(_)
            | Tag::Table(_)
            | Tag::FootnoteDefinition(_)
    )
}

fn render_markdown_with_blocks(markdown: &str) -> (String, Vec<TocEntry>, Option<String>) {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS;

    let parser = Parser::new_ext(markdown, options);

    let mut html_out = String::new();
    let mut toc = Vec::new();
    let mut first_h1: Option<String> = None;

    let mut block_idx: usize = 0;
    let mut depth: usize = 0;
    let mut current_block_events: Vec<Event<'_>> = Vec::new();
    let mut in_tracked_block = false;
    let mut active_heading_level: Option<u8> = None;
    let mut active_heading_text = String::new();

    for event in parser {
        match &event {
            Event::Start(tag) => {
                if depth == 0 && is_tracked_top_level_tag(tag) {
                    in_tracked_block = true;
                    if let Tag::Heading { level, .. } = tag {
                        active_heading_level = Some(heading_level_to_u8(*level));
                        active_heading_text.clear();
                    }
                    current_block_events.push(event);
                } else if in_tracked_block {
                    current_block_events.push(event);
                } else {
                    cmark_html::push_html(&mut html_out, std::iter::once(event));
                }
                depth += 1;
            }
            Event::End(TagEnd::Heading(_))
            | Event::End(_) => {
                depth = depth.saturating_sub(1);
                if in_tracked_block {
                    current_block_events.push(event);
                    if depth == 0 {
                        let block_id = format!("b-{block_idx}");
                        block_idx += 1;

                        let mut block_html = String::new();
                        cmark_html::push_html(&mut block_html, current_block_events.drain(..));
                        let tagged_html = inject_block_id(&block_html, &block_id);
                        html_out.push_str(&tagged_html);

                        if let Some(level) = active_heading_level.take() {
                            let heading_title = active_heading_text.trim().to_string();
                            if level == 1 && first_h1.is_none() && !heading_title.is_empty() {
                                first_h1 = Some(heading_title.clone());
                            }
                            if (1..=4).contains(&level) && !heading_title.is_empty() {
                                toc.push(TocEntry {
                                    id: block_id,
                                    level,
                                    title: heading_title,
                                });
                            }
                            active_heading_text.clear();
                        }

                        in_tracked_block = false;
                    }
                } else {
                    cmark_html::push_html(&mut html_out, std::iter::once(event));
                }
            }
            Event::Text(text) | Event::Code(text) => {
                if active_heading_level.is_some() {
                    active_heading_text.push_str(text);
                }
                if in_tracked_block {
                    current_block_events.push(event);
                } else {
                    cmark_html::push_html(&mut html_out, std::iter::once(event));
                }
            }
            Event::SoftBreak | Event::HardBreak => {
                if active_heading_level.is_some() {
                    active_heading_text.push(' ');
                }
                if in_tracked_block {
                    current_block_events.push(event);
                } else {
                    cmark_html::push_html(&mut html_out, std::iter::once(event));
                }
            }
            _ => {
                if in_tracked_block {
                    current_block_events.push(event);
                } else {
                    cmark_html::push_html(&mut html_out, std::iter::once(event));
                }
            }
        }
    }

    (html_out, toc, first_h1)
}

fn inject_block_id(block_html: &str, block_id: &str) -> String {
    let Some(lt_pos) = block_html.find('<') else {
        return block_html.to_string();
    };
    let rest = &block_html[lt_pos + 1..];
    let tag_end_rel = rest
        .find(|c: char| c.is_whitespace() || c == '>' || c == '/')
        .unwrap_or(rest.len());
    let insert_pos = lt_pos + 1 + tag_end_rel;

    let mut out = String::with_capacity(block_html.len() + block_id.len() + 18);
    out.push_str(&block_html[..insert_pos]);
    out.push_str(&format!(" data-block-id=\"{block_id}\""));
    out.push_str(&block_html[insert_pos..]);
    out
}

fn sanitize_html(raw_html: &str) -> String {
    let mut builder = Builder::default();

    builder.add_generic_attributes(["data-block-id"]);
    builder.add_url_schemes(["data"]);
    builder.add_tags(["input", "figure", "figcaption", "section"]);

    let mut tag_attrs: HashMap<&str, HashSet<&str>> = HashMap::new();
    tag_attrs.insert("code", HashSet::from(["class"]));
    tag_attrs.insert("div", HashSet::from(["class", "id"]));
    tag_attrs.insert("span", HashSet::from(["class"]));
    tag_attrs.insert("sup", HashSet::from(["class"]));
    tag_attrs.insert("a", HashSet::from(["href", "title", "class"]));
    tag_attrs.insert("input", HashSet::from(["type", "checked", "disabled"]));
    tag_attrs.insert("th", HashSet::from(["style", "align"]));
    tag_attrs.insert("td", HashSet::from(["style", "align"]));

    for (tag, attrs) in tag_attrs {
        builder.add_tag_attributes(tag, attrs);
    }

    builder.attribute_filter(|element, attribute, value| {
        if element == "img" && attribute == "src" {
            let lower = value.trim().to_ascii_lowercase();
            if lower.starts_with("data:") && !lower.starts_with("data:image/") {
                return None;
            }
        }
        if attribute == "href" {
            let lower = value.trim().to_ascii_lowercase();
            if lower.starts_with("data:") {
                return None;
            }
        }
        Some(Cow::Borrowed(value))
    });

    builder.clean(raw_html).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_frontmatter_and_toc_and_block_ids() {
        let md = r#"---
title: "The Paper Notebook"
author: Ada Lovelace
language: en
---

# Chapter One

First paragraph with **bold** text.

## Section 1.1

> A thoughtful quote.

- Item A
- Item B
"#;

        let doc = parse_document(md, "fallback.pmd");
        assert_eq!(doc.title, "The Paper Notebook");
        assert_eq!(doc.author.as_deref(), Some("Ada Lovelace"));
        assert_eq!(doc.language.as_deref(), Some("en"));
        assert_eq!(
            doc.toc,
            vec![
                TocEntry {
                    id: "b-0".to_string(),
                    level: 1,
                    title: "Chapter One".to_string()
                },
                TocEntry {
                    id: "b-2".to_string(),
                    level: 2,
                    title: "Section 1.1".to_string()
                }
            ]
        );
        assert!(doc.html.contains("<h1 data-block-id=\"b-0\">Chapter One</h1>"));
        assert!(doc.html.contains("<p data-block-id=\"b-1\">First paragraph"));
        assert!(doc.html.contains("<h2 data-block-id=\"b-2\">Section 1.1</h2>"));
        assert!(doc.html.contains("<blockquote data-block-id=\"b-3\">"));
        assert!(doc.html.contains("<ul data-block-id=\"b-4\">"));
    }

    #[test]
    fn preserves_base64_images_and_strips_xss() {
        let md = r#"# Images & Security

![pixel](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=)

<script>alert('xss')</script>

<p onclick="evil()">Safe text</p>

[bad](javascript:alert(1))
"#;

        let doc = parse_document(md, "security.md");
        assert!(doc.html.contains("data:image/png;base64,iVBORw0KGgo"));
        assert!(!doc.html.contains("<script>"));
        assert!(!doc.html.contains("alert('xss')"));
        assert!(!doc.html.contains("onclick"));
        assert!(!doc.html.contains("javascript:"));
    }

    #[test]
    fn extracts_safe_pmd_css_and_strips_unsafe_css() {
        let pmd = r#"---
title: Styled Book
---

<style>
p { letter-spacing: 0.01em; }
@import url("https://evil.example/a.css");
body { background: url(https://evil.example/track.png); }
</style>

<!-- Isolated comment block -->

Hello world.
"#;

        let doc = parse_document(pmd, "styled.pmd");
        let css = doc.custom_css.expect("custom_css should be present");
        assert!(css.contains("letter-spacing: 0.01em;"));
        assert!(!css.contains("@import"));
        assert!(!css.contains("evil.example"));
        assert!(!doc.html.contains("Isolated comment"));
        assert!(doc.html.contains("Hello world."));
    }

    #[test]
    fn falls_back_to_raw_markdown_on_malformed_pmd() {
        let malformed = "---\ntitle: Unclosed\n\n# Still Readable\n\nBody paragraph.";
        let doc = parse_document(malformed, "broken.pmd");
        assert_eq!(doc.title, "Still Readable");
        assert!(doc.html.contains("Body paragraph."));
    }

    #[test]
    fn falls_back_to_filename_when_no_title_or_h1() {
        let md = "Just a plain paragraph without headings.";
        let doc = parse_document(md, "notes-2026.md");
        assert_eq!(doc.title, "notes-2026");
        assert!(doc.toc.is_empty());
    }
}
