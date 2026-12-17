//! hypen-autocorrect: the offline layer. Always available, no API key,
//! runs on every keystroke pause. `hypen-ai`'s optional pass layers on
//! top of this using the same `TextIssue` type — the editor overlay
//! doesn't need to know which one found a given issue.

use hypen_core::{IssueKind, TextIssue};

pub struct AutocorrectEngine {
    dictionary: spellbook::Dictionary,
}

impl AutocorrectEngine {
    /// `.aff`/`.dic` are the standard Hunspell dictionary pair — ship the
    /// user's chosen language under app assets and load it once at startup.
    pub fn load(aff: &str, dic: &str) -> Result<Self, String> {
        let dictionary = spellbook::Dictionary::new(aff, dic).map_err(|e| e.to_string())?;
        Ok(Self { dictionary })
    }

    /// Flags words not in the dictionary. Character/place names the user
    /// has typed before should layer on top via a project "known words"
    /// list — not implemented yet, see hypen-core::Project.
    pub fn check_spelling(&self, text: &str) -> Vec<TextIssue> {
        let mut issues = Vec::new();
        // Reused across words rather than allocated per-call -- `suggest`
        // takes an out-param Vec (its real signature; an earlier version
        // of this code assumed it returned one, which doesn't compile).
        let mut suggestions: Vec<String> = Vec::with_capacity(5);
        let mut offset: u32 = 0;
        for word in text.split_whitespace() {
            let clean: String =
                word.chars().filter(|c| c.is_alphanumeric() || *c == '\'').collect();
            if !clean.is_empty() && !self.dictionary.check(&clean) {
                self.dictionary.suggest(&clean, &mut suggestions);
                issues.push(TextIssue {
                    kind: IssueKind::Spelling,
                    message: format!("'{clean}' not recognized"),
                    span: (offset, offset + word.len() as u32),
                    suggestion: suggestions.first().cloned(),
                });
            }
            offset += word.chars().count() as u32 + 1;
        }
        issues
    }
}

/// Smart quotes, em dashes, ellipses, collapsed double spaces — pure
/// string rewrite, no allocation-heavy regex, safe to run on every pause.
pub fn autoformat(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut quote_open = true;

    while let Some(c) = chars.next() {
        match c {
            '"' => {
                out.push(if quote_open { '\u{201C}' } else { '\u{201D}' });
                quote_open = !quote_open;
            }
            '\'' => out.push('\u{2019}'),
            '-' if chars.peek() == Some(&'-') => {
                chars.next();
                out.push('\u{2014}');
            }
            '.' if chars.peek() == Some(&'.') => {
                let mut dots = 1;
                while chars.peek() == Some(&'.') {
                    chars.next();
                    dots += 1;
                }
                if dots >= 3 {
                    out.push('\u{2026}');
                } else {
                    out.extend(std::iter::repeat('.').take(dots));
                }
            }
            ' ' if out.ends_with(' ') => {}
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::autoformat;

    #[test]
    fn smart_punctuation() {
        assert_eq!(autoformat("\"Hi\" -- she said..."), "\u{201C}Hi\u{201D} \u{2014} she said\u{2026}");
    }

    #[test]
    fn collapses_double_spaces() {
        assert_eq!(autoformat("a  b"), "a b");
    }
}
