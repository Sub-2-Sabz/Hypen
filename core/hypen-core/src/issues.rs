//! One issue type shared by the offline autocorrect engine and the AI
//! pass, so the editor overlay renders both through a single code path.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IssueKind {
    Spelling,
    Grammar,
    PlotHole,
    Style,
}

#[derive(Clone, Debug)]
pub struct TextIssue {
    pub kind: IssueKind,
    pub message: String,
    pub span: (u32, u32),
    pub suggestion: Option<String>,
}
