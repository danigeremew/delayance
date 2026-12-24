# Commands the AI can use

Status: implemented on 2026-12-24 for [AI_ACTIONS_PLAN.md](AI_ACTIONS_PLAN.md). The list the app uses is
`packages/ai-core/src/office-commands.ts`.

Wordcraft has 638 commands in the revision we use. The AI gets **255**:

| Commands                                                    | Count | AI access |
| ----------------------------------------------------------- | ----- | --------- |
| Change the document and are listed below                    | 255   | Yes       |
| Duplicates, or need a mouse, keyboard or clipboard          | 116   | Left out  |
| Could read files, load outside content or bypass protection | 29    | Blocked   |
| Do not change the document (view, open, save, find, select) | 238   | Left out  |

Each listed command was run on a small document with the example shown, using Wordcraft's
command-line tool. All 255 were accepted and changed the saved DOCX. This does not prove that every
other setting works, or that every result looks right in Word.

The names and full settings of all 255 take about 34,000 characters, roughly 8,000 tokens per
request.

## Rules

1. Only commands on this list run. Commands added by a Wordcraft upgrade stay off until listed.
2. Settings named `path`, `import`, `original` or (except in charts) `data` are refused, because they
   bring in files.
3. Every action says where it applies, and we select that place before **each** command. Otherwise the
   next command may act in the wrong place: after `insert.header`, the cursor stays in the header.
4. Insert commands go to a position, never onto selected text. In a test, `references.toc` with
   everything selected replaced the whole document.
5. If the document is the same afterwards, the user is told. `para.set` with a misspelled setting reports
   success and does nothing.
6. On and off are always stated, as in `format.bold {"value": true}`. Without it, the command switches
   whatever is there.
7. Style, theme and table style names come from the document. `Grid Table 4` was refused; the real name is
   `Grid Table 4 – Blue`.

## The list

pt means points. Colours are written `RRGGBB`.

### Text (5)

| Command             | What it does  | Tested with                       |
| ------------------- | ------------- | --------------------------------- |
| `text.insert`       | Type Text     | `{"text": "New text"}`            |
| `text.newParagraph` | New Paragraph |                                   |
| `text.lineBreak`    | Line Break    |                                   |
| `text.delete`       | Delete        |                                   |
| `edit.replaceAll`   | Replace All   | `{"text": "costs", "with": "is"}` |

### Characters (23)

| Command                 | What it does             | Tested with                                                  |
| ----------------------- | ------------------------ | ------------------------------------------------------------ |
| `format.bold`           | Bold                     | `{"value": true}`                                            |
| `format.italic`         | Italic                   | `{"value": true}`                                            |
| `format.underline`      | Underline                | `{"value": true}`                                            |
| `format.strikethrough`  | Strikethrough            | `{"value": true}`                                            |
| `format.border`         | Character Border         | `{"value": true}`                                            |
| `format.font`           | Font                     | `{"name": "Georgia"}`                                        |
| `format.size`           | Font Size                | `{"size": 16}`                                               |
| `format.growFont`       | Increase Font Size       |                                                              |
| `format.shrinkFont`     | Decrease Font Size       |                                                              |
| `format.color`          | Font Color               | `{"color": "C00000"}`                                        |
| `format.underlineColor` | Underline Color          | `{"color": "C00000"}`                                        |
| `format.highlight`      | Text Highlight Color     | `{"color": "yellow"}`                                        |
| `format.shading`        | Character Shading        | `{"color": "FFF2CC"}`                                        |
| `format.changeCase`     | Change Case              | `{"mode": "upper"}`                                          |
| `format.clear`          | Clear All Formatting     |                                                              |
| `format.spacing`        | Character Spacing        | `{"points": 2}`                                              |
| `format.scale`          | Character Scale          | `{"percent": 150}`                                           |
| `format.position`       | Character Position       | `{"points": 3}`                                              |
| `format.charStyle`      | Apply Character Style    | `{"style": "Strong"}`                                        |
| `format.set`            | Set Character Formatting | `{"props": {"vertAlign": "superscript", "smallCaps": true}}` |
| `format.enclose`        | Enclose Characters       | `{"shape": "circle"}`                                        |
| `format.phonetic`       | Phonetic Guide           | `{"ruby": "pie-lot"}`                                        |
| `format.textEffects`    | Text Effects             | `{"style": "outlined"}`                                      |

### Paragraphs and lists (29)

| Command                  | What it does                 | Tested with                                                                                       |
| ------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `para.align`             | Alignment                    | `{"value": "justify"}`                                                                            |
| `para.rtl`               | Right-to-Left Text Direction | `{"value": true}`                                                                                 |
| `para.indent`            | Increase Indent              |                                                                                                   |
| `para.outdent`           | Decrease Indent              |                                                                                                   |
| `para.indents`           | Indents                      | `{"left": 36, "firstLine": 18}`                                                                   |
| `para.lineSpacing`       | Line and Paragraph Spacing   | `{"value": 1.5}`                                                                                  |
| `para.spacing`           | Paragraph Spacing            | `{"before": 6, "after": 12}`                                                                      |
| `para.reset`             | Reset Paragraph Formatting   |                                                                                                   |
| `para.style`             | Apply Style                  | `{"style": "Heading2"}`                                                                           |
| `para.bullets`           | Bullets                      |                                                                                                   |
| `para.numbering`         | Numbering                    | `{"kind": "numbered"}`                                                                            |
| `para.multilevel`        | Multilevel List              | `{"kind": "legal"}`                                                                               |
| `para.listLevel`         | Change List Level            | `{"level": 1}`                                                                                    |
| `para.restartNumbering`  | Restart at 1                 |                                                                                                   |
| `para.shading`           | Shading                      | `{"color": "EEEEEE"}`                                                                             |
| `para.borders`           | Borders                      | `{"kind": "bottom", "width": 1}`                                                                  |
| `para.sort`              | Sort                         | `{"descending": false}`                                                                           |
| `para.keepNext`          | Keep with Next               | `{"value": true}`                                                                                 |
| `para.keepLines`         | Keep Lines Together          | `{"value": true}`                                                                                 |
| `para.pageBreakBefore`   | Page Break Before            | `{"value": true}`                                                                                 |
| `para.widowControl`      | Widow/Orphan Control         | `{"value": false}`                                                                                |
| `para.asianTypography`   | Asian Typography             | `{"kinsoku": false}`                                                                              |
| `para.tabs`              | Tabs                         | `{"set": [{"pos": 144, "align": "right", "leader": "dot"}]}`                                      |
| `para.set`               | Set Paragraph Formatting     | `{"props": {"align": "center", "spaceBefore": 12, "keepNext": true}}`                             |
| `list.define`            | Define New Multilevel List   | `{"levels": [{"format": "upperRoman", "text": "%1."}, {"format": "lowerLetter", "text": "%2)"}]}` |
| `list.multilevelPreset`  | Multilevel List Library      | `{"preset": "headings"}`                                                                          |
| `para.setNumberingValue` | Set Numbering Value          | `{"value": 5}`                                                                                    |
| `para.defineBullet`      | Define New Bullet            | `{"char": "★"}`                                                                                   |
| `para.defineNumber`      | Define New Number Format     | `{"format": "upperRoman", "text": "%1."}`                                                         |

### Styles and outline (12)

| Command                 | What it does                    | Tested with                                                     |
| ----------------------- | ------------------------------- | --------------------------------------------------------------- |
| `styles.create`         | Create a Style                  | `{"name": "Callout", "basedOn": "Normal"}`                      |
| `styles.modify`         | Modify Style                    | `{"style": "Heading1", "chr": {"font": "Georgia", "size": 20}}` |
| `styles.updateToMatch`  | Update Style to Match Selection | `{"style": "Heading1"}`                                         |
| `styles.delete`         | Delete Style                    | `{"style": "Callout"}`                                          |
| `styles.setVisibility`  | Show or Hide Style              | `{"style": "Heading3", "gallery": false}`                       |
| `styles.inspectorClear` | Clear Formatting Level          | `{"level": "paragraphFormatting"}`                              |
| `outline.promote`       | Promote                         |                                                                 |
| `outline.demote`        | Demote                          |                                                                 |
| `outline.level`         | Outline Level                   | `{"level": 2}`                                                  |
| `outline.moveUp`        | Move Up                         |                                                                 |
| `outline.moveDown`      | Move Down                       |                                                                 |
| `styles.rename`         | Rename Style                    | `{"style": "Callout", "name": "Notice"}`                        |

### Insert (26)

| Command                 | What it does      | Tested with                                                                                                                    |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `insert.blankPage`      | Blank Page        |                                                                                                                                |
| `insert.coverPage`      | Cover Page        | `{"title": "Project Orchid", "author": "Team"}`                                                                                |
| `insert.table`          | Table             | `{"rows": 3, "cols": 2}`                                                                                                       |
| `insert.icon`           | Icons             | `{"id": "star"}`                                                                                                               |
| `insert.shape`          | Shapes            | `{"kind": "rectangle", "width": 120, "height": 60}`                                                                            |
| `insert.textBox`        | Text Box          | `{"text": "Note"}`                                                                                                             |
| `insert.link`           | Link              | `{"url": "https://example.com"}`                                                                                               |
| `insert.removeLink`     | Remove Hyperlink  |                                                                                                                                |
| `insert.bookmark`       | Bookmark          | `{"name": "pilot"}`                                                                                                            |
| `insert.deleteBookmark` | Delete Bookmark   | `{"name": "pilot"}`                                                                                                            |
| `insert.header`         | Header            | `{"text": "Confidential"}`                                                                                                     |
| `insert.footer`         | Footer            | `{"text": "Draft"}`                                                                                                            |
| `insert.pageNumber`     | Page Number       | `{"position": "bottom", "align": "center"}`                                                                                    |
| `insert.removeHeader`   | Remove Header     |                                                                                                                                |
| `insert.removeFooter`   | Remove Footer     |                                                                                                                                |
| `insert.dateTime`       | Date & Time       | `{"update": false}`                                                                                                            |
| `insert.dropCap`        | Drop Cap          | `{"lines": 3}`                                                                                                                 |
| `insert.horizontalLine` | Horizontal Line   |                                                                                                                                |
| `insert.equation`       | Equation          | `{"latex": "\\frac{a}{b}", "edit": false}`                                                                                     |
| `insert.crossReference` | Cross-reference   | `{"to": "heading", "target": "Budget", "show": "text"}`                                                                        |
| `insert.smartArt`       | SmartArt          | `{"layout": "process", "items": ["Plan", "Build", "Test"]}`                                                                    |
| `insert.chart`          | Chart             | `{"type": "column", "data": {"categories": ["Q1", "Q2"], "series": [{"name": "Cost", "values": [10, 20]}]}, "title": "Costs"}` |
| `insert.wordArt`        | WordArt           | `{"text": "Welcome"}`                                                                                                          |
| `insert.docProperty`    | Document Property | `{"name": "Title"}`                                                                                                            |
| `insert.signatureLine`  | Signature Line    | `{"signer": "A. Person", "title": "Director"}`                                                                                 |
| `insert.spreadsheet`    | Spreadsheet Table | `{"csv": "Item,Cost\nA,1"}`                                                                                                    |

### Equations (5)

| Command            | What it does      | Tested with         |
| ------------------ | ----------------- | ------------------- |
| `equation.convert` | Convert           | `{"to": "linear"}`  |
| `equation.display` | Change to Display | `{"value": false}`  |
| `equation.justify` | Justification     | `{"jc": "left"}`    |
| `equation.number`  | Equation Number   | `{"value": true}`   |
| `equation.set`     | Set Equation      | `{"linear": "x=1"}` |

### Page layout (16)

| Command                     | What it does               | Tested with                                                    |
| --------------------------- | -------------------------- | -------------------------------------------------------------- |
| `layout.margins`            | Margins                    | `{"preset": "narrow"}`                                         |
| `layout.orientation`        | Orientation                | `{"value": "landscape"}`                                       |
| `layout.size`               | Size                       | `{"name": "A4"}`                                               |
| `layout.columns`            | Columns                    | `{"count": 2, "apply": "document"}`                            |
| `layout.break`              | Breaks                     | `{"kind": "page"}`                                             |
| `layout.lineNumbers`        | Line Numbers               | `{"value": "continuous"}`                                      |
| `layout.hyphenation`        | Hyphenation                | `{"value": true}`                                              |
| `layout.pageSetup`          | Page Setup                 | `{"section": {"width": 500, "height": 700, "marginLeft": 40}}` |
| `layout.verticalAlign`      | Vertical Alignment         | `{"value": "center"}`                                          |
| `layout.sectionRtl`         | Right-to-Left Section      | `{"value": true}`                                              |
| `layout.textDirection`      | Text Direction             | `{"value": "down"}`                                            |
| `layout.differentFirstPage` | Different First Page       |                                                                |
| `layout.differentOddEven`   | Different Odd & Even Pages |                                                                |
| `layout.pageNumberFormat`   | Format Page Numbers        | `{"format": "lowerRoman", "start": 3}`                         |
| `layout.documentGrid`       | Document Grid              | `{"type": "lines", "linesPerPage": 30}`                        |
| `hf.position`               | Header/Footer Position     | `{"header": 24}`                                               |

### Tables (35)

| Command                   | What it does          | Tested with                                                        |
| ------------------------- | --------------------- | ------------------------------------------------------------------ |
| `table.insertRowAbove`    | Insert Above          |                                                                    |
| `table.insertRowBelow`    | Insert Below          |                                                                    |
| `table.insertColumnLeft`  | Insert Left           |                                                                    |
| `table.insertColumnRight` | Insert Right          |                                                                    |
| `table.deleteRow`         | Delete Rows           |                                                                    |
| `table.deleteColumn`      | Delete Columns        |                                                                    |
| `table.deleteTable`       | Delete Table          |                                                                    |
| `table.deleteCells`       | Delete Cells          |                                                                    |
| `table.merge`             | Merge Cells           |                                                                    |
| `table.split`             | Split Cells           | `{"columns": 2}`                                                   |
| `table.splitTable`        | Split Table           |                                                                    |
| `table.style`             | Table Styles          | `{"style": "Grid Table 4 – Blue"}`                                 |
| `table.look`              | Table Style Options   | `{"firstColumn": false, "totalRow": true}`                         |
| `table.shading`           | Shading               | `{"color": "D9EAD3"}`                                              |
| `table.borders`           | Borders               | `{"kind": "outside", "width": 2}`                                  |
| `table.cellAlign`         | Alignment             | `{"value": "bottomRight"}`                                         |
| `table.textDirection`     | Text Direction        | `{"value": "up"}`                                                  |
| `table.autofit`           | AutoFit               | `{"mode": "contents"}`                                             |
| `table.distributeColumns` | Distribute Columns    |                                                                    |
| `table.distributeRows`    | Distribute Rows       |                                                                    |
| `table.columnWidth`       | Table Column Width    | `{"width": 90}`                                                    |
| `table.rowHeight`         | Table Row Height      | `{"height": 30}`                                                   |
| `table.repeatHeader`      | Repeat Header Rows    |                                                                    |
| `table.altText`           | Alt Text              | `{"text": "Costs by item"}`                                        |
| `table.sort`              | Sort                  | `{"column": 0, "header": false}`                                   |
| `table.toText`            | Convert to Text       | `{"separator": "tab"}`                                             |
| `table.formula`           | Formula               | `{"formula": "=SUM(ABOVE)"}`                                       |
| `table.rtl`               | Right-to-Left Table   | `{"value": true}`                                                  |
| `table.properties`        | Properties            | `{"align": "center", "widthPct": 80}`                              |
| `table.fromText`          | Convert Text to Table | `{"separator": "other", "char": " "}`                              |
| `table.quick`             | Quick Tables          | `{"kind": "matrix"}`                                               |
| `table.newStyle`          | New Table Style       | `{"name": "House", "headerRow": {"fill": "1F4E79", "bold": true}}` |
| `table.modifyStyle`       | Modify Table Style    | `{"style": "House", "headerRow": {"fill": "C00000"}}`              |
| `table.deleteStyle`       | Delete Table Style    | `{"style": "House"}`                                               |
| `table.cellMargins`       | Cell Margins          | `{"left": 12, "right": 12}`                                        |

### Review (11)

| Command                 | What it does       | Tested with                        |
| ----------------------- | ------------------ | ---------------------------------- |
| `review.newComment`     | New Comment        | `{"text": "Please check"}`         |
| `review.reply`          | Reply              | `{"id": 0, "text": "Done"}`        |
| `review.editComment`    | Edit Comment       | `{"id": 0, "text": "Check again"}` |
| `review.deleteComment`  | Delete             | `{"all": true}`                    |
| `review.resolveComment` | Resolve            | `{"id": 0, "value": true}`         |
| `review.trackChanges`   | Track Changes      | `{"value": true}`                  |
| `review.acceptAll`      | Accept All Changes |                                    |
| `review.rejectAll`      | Reject All Changes |                                    |
| `review.accept`         | Accept             |                                    |
| `review.reject`         | Reject             |                                    |
| `review.language`       | Language           | `{"lang": "fr-FR"}`                |

### Document details (1)

| Command           | What it does | Tested with                                        |
| ----------------- | ------------ | -------------------------------------------------- |
| `file.properties` | Properties   | `{"title": "Project Orchid", "keywords": "pilot"}` |

### Design (7)

| Command                   | What it does      | Tested with                                 |
| ------------------------- | ----------------- | ------------------------------------------- |
| `design.theme`            | Themes            | `{"name": "Studio"}`                        |
| `design.themeFonts`       | Fonts             | `{"heading": "Georgia", "body": "Calibri"}` |
| `design.styleSet`         | Style Set         | `{"name": "lines"}`                         |
| `design.paragraphSpacing` | Paragraph Spacing | `{"value": "relaxed"}`                      |
| `design.watermark`        | Watermark         | `{"text": "DRAFT"}`                         |
| `design.pageColor`        | Page Color        | `{"color": "FFF8E7"}`                       |
| `design.pageBorders`      | Page Borders      | `{"kind": "box", "width": 1}`               |

### References and fields (25)

| Command                         | What it does                | Tested with                                                                                        |
| ------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| `references.toc`                | Table of Contents           | `{"levels": 2}`                                                                                    |
| `references.updateToc`          | Update Table                |                                                                                                    |
| `references.removeToc`          | Remove Table of Contents    |                                                                                                    |
| `references.addText`            | Add Text                    | `{"level": 2}`                                                                                     |
| `references.footnote`           | Insert Footnote             | `{"text": "See annex"}`                                                                            |
| `references.endnote`            | Insert Endnote              | `{"text": "See annex"}`                                                                            |
| `references.convertNotes`       | Convert Notes               | `{"to": "endnote"}`                                                                                |
| `references.caption`            | Insert Caption              | `{"label": "Table", "text": "Costs"}`                                                              |
| `references.updateFields`       | Update Field                | `{"all": true}`                                                                                    |
| `fields.unlink`                 | Unlink Fields               |                                                                                                    |
| `fields.lock`                   | Lock Fields                 |                                                                                                    |
| `fields.unlock`                 | Unlock Fields               |                                                                                                    |
| `references.sources`            | Manage Sources              | `{"add": {"tag": "Doe26", "type": "Book", "title": "Pilots", "author": "Doe", "year": "2026"}}`    |
| `references.citation`           | Insert Citation             | `{"source": {"tag": "Doe26", "type": "Book", "title": "Pilots", "author": "Doe", "year": "2026"}}` |
| `references.citationStyle`      | Style                       | `{"style": "MLA"}`                                                                                 |
| `references.bibliography`       | Bibliography                | `{"title": "References"}`                                                                          |
| `references.tableOfFigures`     | Insert Table of Figures     | `{"label": "Table"}`                                                                               |
| `references.updateFigures`      | Update Table                |                                                                                                    |
| `references.markCitation`       | Mark Citation               | `{"entry": "Doe v. Roe"}`                                                                          |
| `references.tableOfAuthorities` | Insert Table of Authorities |                                                                                                    |
| `references.updateAuthorities`  | Update Table                |                                                                                                    |
| `references.noteOptions`        | Footnote and Endnote        | `{"kind": "footnote", "numFmt": "lowerRoman"}`                                                     |
| `references.markEntry`          | Mark Entry                  | `{"entry": "pilot"}`                                                                               |
| `references.index`              | Insert Index                | `{"columns": 2}`                                                                                   |
| `references.updateIndex`        | Update Index                |                                                                                                    |

### Pictures and objects (30)

| Command                    | What it does      | Tested with                          |
| -------------------------- | ----------------- | ------------------------------------ |
| `picture.size`             | Size              | `{"width": 200}`                     |
| `picture.crop`             | Crop              | `{"left": 0.1}`                      |
| `picture.altText`          | Alt Text          | `{"text": "Red square"}`             |
| `object.altText`           | Alt Text          | `{"text": "Red square"}`             |
| `picture.corrections`      | Corrections       | `{"brightness": 20}`                 |
| `picture.color`            | Color             | `{"mode": "grayscale"}`              |
| `picture.iconColor`        | Icon Color        | `{"color": "C00000"}`                |
| `picture.effects`          | Artistic Effects  | `{"effect": "invert"}`               |
| `picture.transparency`     | Transparency      | `{"percent": 40}`                    |
| `picture.removeBackground` | Remove Background |                                      |
| `picture.compress`         | Compress Pictures | `{"maxPixels": 20}`                  |
| `picture.reset`            | Reset Picture     |                                      |
| `picture.style`            | Picture Styles    | `{"style": "rounded"}`               |
| `picture.border`           | Picture Border    | `{"color": "000000", "width": 2}`    |
| `arrange.rotate`           | Rotate            | `{"direction": "right"}`             |
| `arrange.rotation`         | Rotation          | `{"degrees": 15}`                    |
| `arrange.wrap`             | Wrap Text         | `{"wrap": "square"}`                 |
| `arrange.wrapText`         | Wrap Text Sides   | `{"side": "left"}`                   |
| `arrange.moveWithText`     | Move with Text    | `{"value": false}`                   |
| `arrange.position`         | Position          | `{"preset": "topRight"}`             |
| `arrange.bringForward`     | Bring Forward     |                                      |
| `arrange.sendBackward`     | Send Backward     |                                      |
| `arrange.align`            | Align             | `{"value": "right"}`                 |
| `arrange.bounds`           | Move or Resize    | `{"width": 150, "x": 100, "y": 100}` |
| `shape.outline`            | Shape Outline     | `{"color": "000000", "width": 2}`    |
| `shape.effects`            | Shape Effects     | `{"shadow": "offsetBottom"}`         |
| `shape.change`             | Change Shape      | `{"kind": "ellipse"}`                |
| `shape.textDirection`      | Text Direction    | `{"dir": "vert"}`                    |
| `shape.alignText`          | Align Text        | `{"anchor": "ctr"}`                  |
| `shape.fill`               | Shape Fill        | `{"color": "70AD47"}`                |

### Charts, SmartArt and WordArt (16)

| Command               | What it does      | Tested with                                                                                |
| --------------------- | ----------------- | ------------------------------------------------------------------------------------------ |
| `smartArt.items`      | Edit Items        | `{"items": ["A", "B"]}`                                                                    |
| `smartArt.addShape`   | Add Shape         | `{"text": "Four"}`                                                                         |
| `smartArt.promote`    | Promote           | `{"index": 1}`                                                                             |
| `smartArt.demote`     | Demote            | `{"index": 1}`                                                                             |
| `smartArt.layout`     | Change Layout     | `{"layout": "cycle"}`                                                                      |
| `smartArt.colors`     | Change Colors     | `{"variant": "colorful"}`                                                                  |
| `smartArt.reset`      | Reset Graphic     |                                                                                            |
| `chart.type`          | Change Chart Type | `{"type": "pie"}`                                                                          |
| `chart.editData`      | Edit Data         | `{"data": {"categories": ["Q1", "Q2"], "series": [{"name": "Cost", "values": [10, 20]}]}}` |
| `chart.title`         | Chart Title       | `{"text": "Costs"}`                                                                        |
| `chart.legend`        | Legend            | `{"pos": "top"}`                                                                           |
| `chart.dataLabels`    | Data Labels       | `{"on": true}`                                                                             |
| `wordArt.style`       | WordArt Styles    | `{"style": "gradient"}`                                                                    |
| `wordArt.textFill`    | Text Fill         | `{"fill": "C00000"}`                                                                       |
| `wordArt.textOutline` | Text Outline      | `{"color": "000000", "width": 1}`                                                          |
| `wordArt.transform`   | Transform         | `{"preset": "textArchUp"}`                                                                 |

### Form fields (14)

| Command                      | What it does                           | Tested with                                 |
| ---------------------------- | -------------------------------------- | ------------------------------------------- |
| `developer.richText`         | Rich Text Content Control              | `{"title": "Field"}`                        |
| `developer.plainText`        | Plain Text Content Control             | `{"title": "Field"}`                        |
| `developer.picture`          | Picture Content Control                | `{"title": "Field"}`                        |
| `developer.buildingBlock`    | Building Block Gallery Content Control | `{"title": "Field"}`                        |
| `developer.checkBox`         | Check Box Content Control              | `{"title": "Field"}`                        |
| `developer.comboBox`         | Combo Box Content Control              | `{"title": "Pick", "items": ["Yes", "No"]}` |
| `developer.dropDown`         | Drop-Down List Content Control         | `{"title": "Pick", "items": ["Yes", "No"]}` |
| `developer.datePicker`       | Date Picker Content Control            | `{"title": "Field"}`                        |
| `developer.repeatingSection` | Repeating Section Content Control      | `{"title": "Field"}`                        |
| `developer.properties`       | Properties                             | `{"control": "Ok", "title": "Agreed"}`      |
| `developer.toggleCheckBox`   | Toggle Check Box                       | `{"control": "Ok", "value": true}`          |
| `developer.chooseItem`       | Choose List Item                       | `{"control": "Pick", "text": "No"}`         |
| `developer.setDate`          | Set Date                               | `{"control": "When", "date": "2026-12-24"}` |
| `developer.removeControl`    | Remove Content Control                 | `{"control": "Ok"}`                         |

## Not given to the AI

### Blocked for safety

- **Read files or templates:** `insert.textFromFile`, `insert.object`, `insert.picture`, `picture.change`, `tools.attachTemplate`, `tools.detachTemplate`, `tools.linkStyles`, `tools.updateStyles`, `styles.copyFrom`, `review.compare`, `review.combine`
- **Change protection or strip document data:** `file.protect`, `review.restrict`, `file.privacyOptions`, `file.inspect`
- **Field codes can load outside content:** `insert.field`, `fields.setCode`, `fields.toggleCode`
- **Mail merge reads and writes files:** `mailings.insertField`, `mailings.addressBlock`, `mailings.greetingLine`, `mailings.rules`, `mailings.preview`, `mailings.next`, `mailings.previous`, `mailings.findRecipient`, `mailings.finish`, `mailings.envelopes`, `mailings.labels`

Pictures can be edited but not inserted yet, because the AI has no picture to give. Uploading one could
add that later.

### Left out: duplicates, or not usable this way

- **Use the user's clipboard, or act on one search match:** `edit.cut`, `edit.spike`, `edit.insertSpike`, `edit.paste`, `edit.pasteText`, `edit.pasteMerge`, `edit.pasteClipboardItem`, `edit.pasteAllClipboard`, `edit.replace`, `edit.pasteFormat`, `edit.pasteSpecial`
- **Mouse drags, or need several objects or positions picked by hand:** `table.draw`, `table.eraser`, `table.resizeDrag`, `table.insertAt`, `table.moveDrag`, `table.fitColumn`, `table.borderPainter`, `arrange.copyTo`, `arrange.nudge`, `arrange.group`, `arrange.ungroup`, `shape.link`, `shape.breakLink`, `shape.connect`, `insert.canvas`, `draw.lassoMove`, `draw.lassoDelete`, `draw.lassoColor`, `draw.stroke`, `draw.erase`, `draw.convertInk`, `canvas.fit`, `canvas.expand`, `canvas.scale`, `canvas.member`
- **Typing keys, or depend on the cursor or saved snippets:** `text.tab`, `text.backTab`, `text.insertTab`, `text.backspace`, `text.deleteWordBack`, `text.deleteWordForward`, `text.nbsp`, `text.nbHyphen`, `text.optionalHyphen`, `text.toggleUnicode`, `text.typeCode`, `text.emDash`, `text.copyright`, `text.registered`, `text.trademark`, `text.ellipsis`, `equation.type`, `equation.insertStructure`, `equation.insertSymbol`, `equation.backspace`, `equation.delete`, `equation.enter`, `equation.structure`, `insert.createHeader`, `insert.createFooter`, `insert.removeEmptyHeaders`, `review.applySuggestion`, `insert.symbol`, `document.setText`, `insert.quickParts`, `insert.autoText`, `layout.linkToPrevious`
- **Same or nearly the same as a listed command:** `text.pageBreak`, `text.columnBreak`, `insert.pageBreak`, `format.doubleUnderline`, `format.wordUnderline`, `format.doubleStrikethrough`, `format.subscript`, `format.superscript`, `format.allCaps`, `format.smallCaps`, `format.hidden`, `format.outline`, `format.shadow`, `format.emboss`, `format.engrave`, `format.growFont1`, `format.shrinkFont1`, `para.alignLeft`, `para.alignCenter`, `para.alignRight`, `para.justify`, `para.distribute`, `para.ltr`, `para.single`, `para.double`, `para.oneAndHalf`, `para.normal`, `para.heading1`, `para.heading2`, `para.heading3`, `para.addSpaceBefore`, `para.removeSpaceAfter`, `para.outlineLevel`, `para.promote`, `para.demote`, `para.hangingIndent`, `para.removeHanging`, `para.moveUp`, `para.moveDown`, `outline.promoteToHeading1`, `outline.demoteToBody`, `insert.dateField`, `insert.timeField`, `insert.pageField`, `format.resetChar`, `design.themeColors`, `design.effects`, `styles.addToGallery`
