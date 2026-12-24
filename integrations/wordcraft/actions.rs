//! Runs a validated list of AI actions. Each one names a Wordcraft command and where it applies, in
//! terms of the saved document the AI read. The API decides which commands are allowed.
use serde::Deserialize;
use serde_json::{Value, json};
use wordcraft_doc::{
    Block, Path, Pos, StoryRef,
    para::{InlineObject, OBJ},
};
use wordcraft_engine::{Selection, Session};

use super::{apply_text, live_key, passage_key};

pub const MAX_ACTIONS: usize = 50;

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub command: String,
    #[serde(default)]
    pub params: Value,
    #[serde(rename = "where")]
    pub place: Place,
    #[serde(default)]
    pub at: At,
}

/// Where inserted content goes. `On` acts on the place itself.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum At {
    #[default]
    On,
    Before,
    After,
}

/// A paragraph by its text, since the reader that numbered it is not the editor.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ParagraphRef {
    text: String,
    occurrence: usize,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Place {
    Document,
    Selection,
    Paragraphs {
        from: ParagraphRef,
        to: ParagraphRef,
        #[serde(default)]
        words: Option<String>,
    },
    /// Counted from 1. `of` is how many the reader saw: a different count means a different document.
    Table {
        index: usize,
        of: usize,
        #[serde(default)]
        row: Option<usize>,
        #[serde(default)]
        column: Option<usize>,
    },
    Object {
        index: usize,
        of: usize,
    },
}

/// A place resolved to body blocks before anything moves.
#[derive(Clone, Debug)]
enum Spot {
    Document,
    Selection,
    Blocks { first: usize, last: usize, words: Option<String> },
    Table { block: usize, row: Option<usize>, column: Option<usize> },
    Object { path: Path, off: usize },
}

/// Commands that add a block of their own: they get an empty paragraph, never selected text.
const NEW_BLOCK: &[&str] = &[
    "insert.table",
    "insert.chart",
    "insert.smartArt",
    "insert.shape",
    "insert.textBox",
    "insert.icon",
    "insert.wordArt",
    "insert.equation",
    "insert.horizontalLine",
    "insert.spreadsheet",
    "insert.signatureLine",
    "table.quick",
    "references.toc",
    "references.index",
    "references.bibliography",
    "references.tableOfFigures",
    "references.tableOfAuthorities",
    "developer.richText",
    "developer.plainText",
    "developer.picture",
    "developer.buildingBlock",
    "developer.checkBox",
    "developer.comboBox",
    "developer.dropDown",
    "developer.datePicker",
    "developer.repeatingSection",
];
/// Commands that add something at a position in the text.
const AT_CARET: &[&str] = &[
    "references.footnote",
    "references.endnote",
    "references.citation",
    "insert.crossReference",
    "insert.docProperty",
    "insert.dateTime",
    "insert.pageNumber",
    "insert.blankPage",
    "insert.coverPage",
    "insert.header",
    "insert.footer",
    "insert.removeHeader",
    "insert.removeFooter",
    "layout.break",
    "layout.columns",
    "edit.replaceAll",
    "text.newParagraph",
    "text.lineBreak",
];

fn paragraph_len(s: &Session, path: &Path) -> usize {
    s.doc.para(StoryRef::Body, path).map_or(0, |p| p.text.len())
}

fn body(path: &Path, off: usize) -> Pos {
    Pos { story: StoryRef::Body, path: path.clone(), off }
}

fn select(s: &mut Session, anchor: Pos, focus: Pos) {
    s.close_typing();
    s.sel = Selection { anchor, focus };
}

/// The first and last paragraph of a body block, looking inside tables.
fn block_edges(s: &Session, block: usize) -> Option<(Path, Path)> {
    let mut paths = s.doc.para_paths(StoryRef::Body).into_iter().filter(|path| path.0.first().is_some_and(|b| *b as usize == block));
    let first = paths.next()?;
    let last = paths.last().unwrap_or_else(|| first.clone());
    Some((first, last))
}

fn find_paragraph(s: &Session, wanted: &ParagraphRef) -> Result<usize, String> {
    let key = passage_key(&wanted.text);
    s.doc
        .body
        .iter()
        .enumerate()
        .filter(|(_, block)| !key.is_empty() && block.as_para().is_some_and(|p| live_key(p) == key))
        .nth(wanted.occurrence.max(1) - 1)
        .map(|(index, _)| index)
        .ok_or_else(|| "A paragraph the AI chose is no longer there. Ask again".to_string())
}

fn is_object(object: &InlineObject) -> bool {
    matches!(object, InlineObject::Image { .. } | InlineObject::Graphic { .. } | InlineObject::Shape { .. } | InlineObject::Group { .. })
}

fn resolve(s: &Session, place: &Place) -> Result<Spot, String> {
    Ok(match place {
        Place::Document => Spot::Document,
        Place::Selection => Spot::Selection,
        Place::Paragraphs { from, to, words } => {
            let (first, last) = (find_paragraph(s, from)?, find_paragraph(s, to)?);
            if last < first {
                return Err("The paragraphs are in the wrong order".into());
            }
            Spot::Blocks { first, last, words: words.clone().filter(|w| !w.is_empty()) }
        }
        Place::Table { index, of, row, column } => {
            let tables: Vec<usize> = s.doc.body.iter().enumerate().filter(|(_, b)| b.as_para().is_none()).map(|(i, _)| i).collect();
            if tables.len() != *of {
                return Err("The tables in the document changed. Ask again".into());
            }
            let block = index.checked_sub(1).and_then(|i| tables.get(i)).copied().ok_or("There is no such table")?;
            Spot::Table { block, row: *row, column: *column }
        }
        Place::Object { index, of } => {
            let mut found = Vec::new();
            for path in s.doc.para_paths(StoryRef::Body) {
                let Some(p) = s.doc.para(StoryRef::Body, &path) else { continue };
                found.extend(p.text.match_indices(OBJ).filter(|(off, _)| p.object_at(*off).is_some_and(is_object)).map(|(off, _)| (path.clone(), off)));
            }
            if found.len() != *of {
                return Err("The pictures and shapes in the document changed. Ask again".into());
            }
            let (path, off) = index.checked_sub(1).and_then(|i| found.get(i)).cloned().ok_or("There is no such picture or shape")?;
            Spot::Object { path, off }
        }
    })
}

/// An empty paragraph beside `block`, with the caret in it.
fn open_paragraph(s: &mut Session, block: usize, before: bool) -> Result<(), String> {
    let run = |s: &mut Session, id: &str, v: Value| s.run(id, &v).map(|_| ()).map_err(|e| e.to_string());
    let is_table = s.doc.body.get(block).is_some_and(|b| b.as_para().is_none());
    if is_table {
        // A table is always followed by a paragraph; before one, use the paragraph above it.
        let beside = if before { block.checked_sub(1) } else { Some(block + 1) };
        return match beside.filter(|i| s.doc.body.get(*i).is_some_and(|b| b.as_para().is_some())) {
            Some(i) => open_paragraph(s, i, !before),
            None => Err("There is no room beside that table".into()),
        };
    }
    let path = Path(vec![block as u32]);
    let off = if before { 0 } else { paragraph_len(s, &path) };
    let caret = body(&path, off);
    select(s, caret.clone(), caret);
    run(s, "text.newParagraph", json!({}))?;
    let new = if before { block } else { block + 1 };
    let caret = Pos::body(new, 0);
    select(s, caret.clone(), caret);
    // New content does not take over a heading's look or a list's number.
    run(s, "para.style", json!({"style": "Normal"}))?;
    run(s, "para.reset", json!({}))
}

fn table_place(s: &mut Session, command: &str, block: usize, row: Option<usize>, column: Option<usize>) -> Result<(), String> {
    let Some(Block::Table(table)) = s.doc.body.get(block).map(|b| &**b) else { return Err("There is no such table".into()) };
    let rows = table.rows.len();
    let adds = command.starts_with("table.insert");
    let row_index = match row {
        Some(r) => r.checked_sub(1).filter(|r| *r < rows).ok_or("The table has no such row")?,
        // "Add a row" without saying where means at the end.
        None if adds && column.is_none() => rows.saturating_sub(1),
        None => 0,
    };
    let cells = table.rows.get(row_index).map_or(0, |r| r.cells.len());
    let cell_index = match column {
        Some(c) => c.checked_sub(1).filter(|c| *c < cells).ok_or("The table has no such column")?,
        None if adds => cells.saturating_sub(1),
        None => 0,
    };
    let last = table.rows.get(row_index).and_then(|r| r.cells.get(cell_index)).map_or(0, |c| c.blocks.len().saturating_sub(1));
    let start = Path(vec![block as u32, row_index as u32, cell_index as u32, 0]);
    let end = Path(vec![block as u32, row_index as u32, cell_index as u32, last as u32]);
    let caret = body(&start, 0);
    select(s, caret.clone(), caret);
    if matches!(command, "table.deleteRow") && row.is_none() || matches!(command, "table.deleteColumn") && column.is_none() {
        return Err("Say which row or column to delete".into());
    }
    if adds || matches!(command, "table.deleteTable" | "table.formula" | "table.split" | "table.splitTable" | "table.deleteRow" | "table.deleteColumn") {
        return Ok(());
    }
    let whole = match (row, column) {
        (Some(_), Some(_)) => {
            let focus = body(&end, paragraph_len(s, &end));
            select(s, body(&start, 0), focus);
            return Ok(());
        }
        (Some(_), None) => "table.selectRow",
        (None, Some(_)) => "table.selectColumn",
        (None, None) => "table.selectTable",
    };
    s.run(whole, &json!({})).map(|_| ()).map_err(|e| e.to_string())
}

/// Puts the selection where the command should act. Returns whether the place itself is replaced.
fn go(s: &mut Session, action: &Action, spot: &Spot, user: &Selection) -> Result<(), String> {
    let command = action.command.as_str();
    let block = NEW_BLOCK.contains(&command) || (command == "text.insert" && action.at != At::On);
    let last_block = s.doc.body.len().saturating_sub(1);
    if block {
        // A contents list belongs at the front; other additions go after the place named.
        let before = action.at == At::Before || (command == "references.toc" && action.at == At::On && !matches!(spot, Spot::Selection));
        let near = match spot {
            Spot::Document => {
                if before {
                    0
                } else {
                    last_block
                }
            }
            Spot::Selection => {
                let (start, end) = user.ordered();
                (if before { start } else { end }).path.0.first().copied().unwrap_or(0) as usize
            }
            Spot::Blocks { first, last, .. } => {
                if before {
                    *first
                } else {
                    *last
                }
            }
            Spot::Table { block, row: Some(_), column: Some(_) } if command == "text.insert" => {
                return Err(format!("Replace the text of table {block} cells instead of inserting beside them"));
            }
            Spot::Table { block, .. } => *block,
            Spot::Object { path, .. } => path.0.first().copied().unwrap_or(0) as usize,
        };
        return open_paragraph(s, near.min(last_block), before);
    }
    match spot {
        Spot::Document => {
            s.run("select.all", &json!({})).map_err(|e| e.to_string())?;
        }
        Spot::Selection => select(s, user.anchor.clone(), user.focus.clone()),
        Spot::Blocks { first, last, words } => {
            let (Some((start, _)), Some((_, end))) = (block_edges(s, *first), block_edges(s, *last)) else {
                return Err("A paragraph the AI chose was already removed".into());
            };
            match words {
                None => {
                    let focus = body(&end, paragraph_len(s, &end));
                    select(s, body(&start, 0), focus);
                }
                Some(words) => {
                    let found = (*first..=*last).find_map(|block| {
                        let path = Path(vec![block as u32]);
                        let off = s.doc.para(StoryRef::Body, &path)?.text.find(words.as_str())?;
                        Some((path, off))
                    });
                    let (path, off) = found.ok_or_else(|| format!("\"{words}\" is not in that paragraph"))?;
                    select(s, body(&path, off), body(&path, off + words.len()));
                }
            }
        }
        Spot::Table { block, row, column } => table_place(s, command, *block, *row, *column)?,
        Spot::Object { path, off } => select(s, body(path, *off), body(path, *off + OBJ.len_utf8())),
    }
    if AT_CARET.contains(&command) {
        // These would otherwise replace what is selected.
        let (start, end) = s.sel.ordered();
        let whole = matches!(spot, Spot::Document) && !matches!(command, "insert.blankPage" | "layout.break" | "text.newParagraph");
        let caret = if action.at == At::Before || whole { start } else { end };
        select(s, caret.clone(), caret);
    }
    Ok(())
}

/// Where each block of `before` is in `after`; `None` once it is gone.
fn moved(before: &[std::sync::Arc<Block>], after: &[std::sync::Arc<Block>]) -> impl Fn(usize) -> Option<usize> {
    let same = |a: &std::sync::Arc<Block>, b: &std::sync::Arc<Block>| std::sync::Arc::ptr_eq(a, b) || a == b;
    let head = before.iter().zip(after).take_while(|(a, b)| same(a, b)).count();
    let room = before.len().min(after.len()) - head;
    let tail = before.iter().rev().zip(after.iter().rev()).take(room).take_while(|(a, b)| same(a, b)).count();
    let (old, new) = (before.len(), after.len());
    move |index| {
        if index < head {
            Some(index)
        } else if index >= old - tail {
            Some(index + new - old)
        } else if old == new {
            Some(index)
        } else {
            // Inside the changed stretch: keep its first and last blocks where they were.
            let stretch = new - tail - head;
            if stretch == 0 {
                None
            } else if index == old - tail - 1 && index != head {
                Some(new - tail - 1)
            } else {
                Some((index - head).min(stretch - 1) + head)
            }
        }
    }
}

fn shift(spot: &mut Option<Spot>, to: &impl Fn(usize) -> Option<usize>) {
    let next = match spot.take() {
        Some(Spot::Blocks { first, last, words }) => to(first).zip(to(last)).map(|(first, last)| Spot::Blocks { first, last: last.max(first), words }),
        Some(Spot::Table { block, row, column }) => to(block).map(|block| Spot::Table { block, row, column }),
        Some(Spot::Object { mut path, off }) => path.0.first().copied().and_then(|b| to(b as usize)).map(|b| {
            path.0[0] = b as u32;
            Spot::Object { path, off }
        }),
        other => other,
    };
    *spot = next;
}

/// What a run did: for each action, whether the document changed.
pub fn run(s: &mut Session, actions: &[Action]) -> Result<Vec<bool>, Vec<String>> {
    if actions.is_empty() || actions.len() > MAX_ACTIONS {
        return Err(vec!["Invalid number of actions".into()]);
    }
    let mut errors = Vec::new();
    let mut spots: Vec<Option<Spot>> = Vec::new();
    for (index, action) in actions.iter().enumerate() {
        match resolve(s, &action.place) {
            Ok(spot) => spots.push(Some(spot)),
            Err(error) => errors.push(format!("Action {} ({}): {error}", index + 1, action.command)),
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    let mark = s.undo_mark();
    let mut user = s.sel.clone();
    let mut changed = Vec::new();
    for (index, action) in actions.iter().enumerate() {
        let before = s.doc.clone();
        let result = match spots.get(index).cloned().flatten() {
            None => Err("An earlier action already removed that part".to_string()),
            Some(spot) => go(s, action, &spot, &user).and_then(|()| {
                if action.command == "text.insert" {
                    let text = action.params.get("text").and_then(Value::as_str).unwrap_or("");
                    if text.trim().is_empty() {
                        return Err("`text` is empty".into());
                    }
                    apply_text(s, text).map(|_| ())
                } else {
                    let params = if action.params.is_null() { json!({}) } else { action.params.clone() };
                    s.run(&action.command, &params).map(|_| ()).map_err(|e| e.to_string())
                }
            }),
        };
        if let Err(error) = result {
            errors.push(format!("Action {} ({}): {error}", index + 1, action.command));
        }
        changed.push(s.doc != before);
        let to = moved(&before.body, &s.doc.body);
        for spot in spots.iter_mut().skip(index + 1) {
            shift(spot, &to);
        }
        if matches!(action.place, Place::Selection) && s.sel.focus.story == StoryRef::Body {
            user = s.sel.clone();
        } else {
            for pos in [&mut user.anchor, &mut user.focus] {
                if let Some(first) = pos.path.0.first_mut() {
                    *first = to(*first as usize).unwrap_or(0) as u32;
                }
            }
        }
    }
    // A command that asks a question would open its dialog over the preview.
    s.ui_requests.clear();
    s.close_typing();
    if s.undo_mark() > mark {
        s.merge_undo_since(mark);
    }
    if errors.is_empty() { Ok(changed) } else { Err(errors) }
}

/// The stretch of `after` that differs from `before`, to highlight and scroll to.
pub fn changed_range(before: &wordcraft_doc::Document, s: &Session) -> (Pos, Pos) {
    let (old, new) = (&before.body, &s.doc.body);
    let head = old.iter().zip(new.iter()).take_while(|(a, b)| a == b).count();
    let room = old.len().min(new.len()) - head;
    let tail = old.iter().rev().zip(new.iter().rev()).take(room).take_while(|(a, b)| a == b).count();
    let first = head.min(new.len().saturating_sub(1));
    let start = block_edges(s, first).map_or(Pos::body(0, 0), |(path, _)| body(&path, 0));
    if head + tail >= new.len() {
        return (start.clone(), start);
    }
    let end = block_edges(s, new.len() - tail - 1).map_or(start.clone(), |(_, path)| {
        let len = paragraph_len(s, &path);
        body(&path, len)
    });
    (start, end)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(lines: &[&str]) -> Session {
        let mut s = Session::new(wordcraft_doc::Document::from_text(&lines.join("\n")));
        s.sel = Selection::caret(Pos::body(0, 0));
        s
    }
    fn act(s: &mut Session, list: Value) -> Result<Vec<bool>, Vec<String>> {
        run(s, &serde_json::from_value::<Vec<Action>>(list).unwrap())
    }
    fn texts(s: &Session) -> Vec<String> {
        s.doc.body.iter().map(|b| b.as_para().map_or("[table]".into(), |p| p.text.clone())).collect()
    }
    fn at(text: &str) -> Value {
        json!({"kind": "paragraphs", "from": {"text": text, "occurrence": 1}, "to": {"text": text, "occurrence": 1}})
    }
    const REPORT: &[&str] = &["Title", "First line", "Same", "Same", "Last line"];

    #[test]
    fn whole_document_actions_are_one_undo_step() {
        let mut s = session(REPORT);
        let before = s.doc.clone();
        let changed = act(
            &mut s,
            json!([
                {"command": "para.align", "params": {"value": "justify"}, "where": {"kind": "document"}},
                {"command": "para.style", "params": {"style": "Heading1"}, "where": at("Title")},
                {"command": "layout.margins", "params": {"preset": "narrow"}, "where": {"kind": "document"}}
            ]),
        );
        assert_eq!(changed, Ok(vec![true, true, true]));
        assert!(s.doc.body.iter().all(|b| b.as_para().unwrap().props.align == Some(wordcraft_doc::Align::Justify)));
        assert!(s.undo());
        assert_eq!(s.doc, before);
        assert!(!s.can_undo());
    }

    #[test]
    fn everything_can_be_removed() {
        let mut s = session(REPORT);
        act(&mut s, json!([{"command": "text.delete", "where": {"kind": "document"}}])).unwrap();
        assert_eq!(texts(&s), [""]);
    }

    #[test]
    fn later_actions_follow_paragraphs_that_moved() {
        let mut s = session(REPORT);
        act(
            &mut s,
            json!([
                {"command": "text.insert", "params": {"text": "One\nTwo"}, "where": at("Title"), "at": "after"},
                {"command": "text.delete", "where": at("First line")},
                {"command": "text.insert", "params": {"text": "Changed"}, "where": {"kind": "paragraphs", "from": {"text": "Same", "occurrence": 2}, "to": {"text": "Same", "occurrence": 2}}},
                {"command": "format.bold", "params": {"value": true}, "where": {"kind": "paragraphs", "from": {"text": "Last line", "occurrence": 1}, "to": {"text": "Last line", "occurrence": 1}, "words": "line"}}
            ]),
        )
        .unwrap();
        let after = texts(&s);
        assert_eq!(after.iter().filter(|t| !t.is_empty()).collect::<Vec<_>>(), ["Title", "One", "Two", "Same", "Changed", "Last line"]);
        let last = s.doc.body.last().unwrap().as_para().unwrap();
        assert!(last.run_ranges().into_iter().any(|(r, p)| p.bold == Some(true) && &last.text[r.clone()] == "line"));
    }

    #[test]
    fn inserting_blocks_never_replaces_text() {
        let mut s = session(REPORT);
        for (command, params) in [("references.toc", json!({})), ("insert.table", json!({"rows": 2, "cols": 2})), ("insert.horizontalLine", json!({}))] {
            for place in [json!({"kind": "document"}), at("Same"), json!({"kind": "selection"})] {
                act(&mut s, json!([{"command": command, "params": params, "where": place}])).unwrap();
            }
        }
        let after = texts(&s);
        for line in REPORT {
            assert!(after.iter().any(|t| t == line), "{line} in {after:?}");
        }
    }

    #[test]
    fn tables_take_rows_columns_and_cell_text() {
        let mut s = session(REPORT);
        act(&mut s, json!([{"command": "insert.table", "params": {"rows": 2, "cols": 2}, "where": at("Title")}])).unwrap();
        let table = |row: Value, column: Value| json!({"kind": "table", "index": 1, "of": 1, "row": row, "column": column});
        act(
            &mut s,
            json!([
                {"command": "text.insert", "params": {"text": "Head"}, "where": table(json!(1), json!(1))},
                {"command": "table.insertRowBelow", "where": table(Value::Null, Value::Null)},
                {"command": "table.insertColumnRight", "where": table(Value::Null, json!(1))},
                {"command": "text.insert", "params": {"text": "New head"}, "where": table(json!(1), json!(1))},
                {"command": "format.bold", "params": {"value": true}, "where": table(json!(1), Value::Null)},
                {"command": "table.shading", "params": {"color": "D9EAD3"}, "where": table(Value::Null, Value::Null)}
            ]),
        )
        .unwrap();
        let t = s.doc.body.iter().find_map(|b| if let Block::Table(t) = &**b { Some(t) } else { None }).unwrap();
        assert_eq!((t.rows.len(), t.cols()), (3, 3));
        assert_eq!(t.rows[0].cells[0].blocks[0].as_para().unwrap().text, "New head");
        assert!(t.rows.iter().flat_map(|r| &r.cells).all(|c| c.props.shading.is_some()));
        act(&mut s, json!([{"command": "table.deleteRow", "where": table(json!(1), Value::Null)}])).unwrap();
        assert!(act(&mut s, json!([{"command": "table.deleteRow", "where": table(Value::Null, Value::Null)}])).is_err());
        act(&mut s, json!([{"command": "table.deleteTable", "where": table(Value::Null, Value::Null)}])).unwrap();
        assert!(!texts(&s).contains(&"[table]".to_string()));
    }

    #[test]
    fn mistakes_are_reported_and_misspelled_settings_change_nothing() {
        let mut s = session(REPORT);
        let errors = act(
            &mut s,
            json!([
                {"command": "para.align", "params": {"value": "justfy"}, "where": {"kind": "document"}},
                {"command": "para.madeUp", "where": {"kind": "document"}}
            ]),
        )
        .unwrap_err();
        assert_eq!(errors.len(), 2);
        assert!(errors[0].contains("justfy"));
        assert_eq!(act(&mut s, json!([{"command": "para.set", "params": {"props": {"alignment": "justify"}}, "where": {"kind": "document"}}])), Ok(vec![false]));
        assert!(act(&mut s, json!([{"command": "text.delete", "where": at("Not there")}])).is_err());
    }

    #[test]
    fn the_selection_survives_earlier_actions() {
        let mut s = session(REPORT);
        s.sel = Selection { anchor: Pos::body(4, 0), focus: Pos::body(4, 4) };
        act(
            &mut s,
            json!([
                {"command": "text.delete", "where": at("First line")},
                {"command": "format.italic", "params": {"value": true}, "where": {"kind": "selection"}}
            ]),
        )
        .unwrap();
        let last = s.doc.body.last().unwrap().as_para().unwrap();
        assert!(last.run_ranges().into_iter().any(|(r, p)| p.italic == Some(true) && &last.text[r.clone()] == "Last"));
    }
}
