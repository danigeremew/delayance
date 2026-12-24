/**
 * The Wordcraft commands the AI may use, with the settings Wordcraft documents for them. Reasons for
 * what is left out are in docs/AI_COMMANDS.md. A Wordcraft upgrade does not add commands here.
 */
export const OFFICE_COMMANDS: Readonly<Record<string, readonly [label: string, params: string]>> = {
  'text.insert': ['Insert text', '{"text": string}'],
  'text.newParagraph': ['New Paragraph', ''],
  'text.lineBreak': ['Line Break', ''],
  'text.delete': ['Delete', ''],
  'edit.replaceAll': [
    'Replace everywhere',
    '{"text": string, "with": string (^p ^t ^& ^c …; \\\\1 with wildcards), "matchCase"?: bool, "wholeWord"?: bool, "wildcards"?: bool}',
  ],
  'format.bold': ['Bold', '{"value"?: bool}'],
  'format.italic': ['Italic', '{"value"?: bool}'],
  'format.underline': [
    'Underline',
    '{"value"?: bool, "style"?: "single|double|thick|dotted|dash|dotDash|dotDotDash|wave|words"}',
  ],
  'format.strikethrough': ['Strikethrough', '{"value"?: bool}'],
  'format.border': ['Character Border', '{"value"?: bool}'],
  'format.font': ['Font', '{"name"?: string, "eastAsia"?: string}'],
  'format.size': ['Font Size', '{"size": number}'],
  'format.growFont': ['Increase Font Size', ''],
  'format.shrinkFont': ['Decrease Font Size', ''],
  'format.color': ['Font Color', '{"color": "RRGGBB" | "auto"}'],
  'format.underlineColor': [
    'Underline Color',
    '{"color": "RRGGBB" | "auto"} (the underline\'s own colour; "auto" follows the text colour)',
  ],
  'format.highlight': [
    'Text Highlight Color',
    '{"color": "yellow|brightGreen|turquoise|pink|blue|red|darkBlue|teal|green|violet|darkRed|darkYellow|gray50|gray25|black|none"}',
  ],
  'format.shading': ['Character Shading', '{"color": "RRGGBB" | null}'],
  'format.changeCase': ['Change Case', '{"mode"?: "sentence|lower|upper|title|toggle"}'],
  'format.clear': ['Clear All Formatting', ''],
  'format.spacing': ['Character Spacing', '{"points": number}'],
  'format.scale': ['Character Scale', '{"percent": number}'],
  'format.position': ['Character Position', '{"points": number}'],
  'format.charStyle': ['Apply Character Style', '{"style": string}'],
  'format.set': ['Set Character Formatting', '{"props": CharProps}'],
  'format.enclose': [
    'Enclose Characters',
    '{"shape": "circle|square|triangle|diamond" | null, "style"?: "shrink|enlarge", "text"?: string}',
  ],
  'format.phonetic': [
    'Phonetic Guide',
    '{"ruby"?: string | null, "align"?: "center|distributeLetter|distributeSpace|left|right|rightVertical", "size"?: number, "offset"?: number}',
  ],
  'para.align': [
    'Alignment',
    '{"value": "left|center|right|justify|distribute (as seen on the page) | start|end (reading direction)"}',
  ],
  'para.rtl': ['Right-to-Left Text Direction', '{"value"?: bool (false = left to right)}'],
  'para.indent': ['Increase Indent', ''],
  'para.outdent': ['Decrease Indent', ''],
  'para.indents': ['Indents', '{"left"?: pt, "right"?: pt, "firstLine"?: pt (negative = hanging)}'],
  'para.lineSpacing': [
    'Line and Paragraph Spacing',
    '{"value": number (multiple) } | {"atLeast": pt} | {"exactly": pt}',
  ],
  'para.spacing': [
    'Paragraph Spacing',
    '{"before"?: pt, "after"?: pt, "beforeAuto"?: bool, "afterAuto"?: bool (automatic, HTML-style spacing: 14 pt)}',
  ],
  'para.reset': ['Reset Paragraph Formatting', ''],
  'para.style': ['Apply Style', '{"style": string (name or id)}'],
  'para.bullets': ['Bullets', '{"kind"?: "bullet" | single char, "off"?: bool}'],
  'para.numbering': [
    'Numbering',
    '{"kind"?: "numbered|numberedParen|upperLetter|lowerLetter|lowerRoman|outline", "off"?: bool}',
  ],
  'para.multilevel': ['Multilevel List', '{"kind"?: "legal|outline"}'],
  'para.listLevel': ['Change List Level', '{"level": 0-8}'],
  'para.restartNumbering': ['Restart at 1', ''],
  'para.shading': ['Paragraph shading', '{"color": "RRGGBB" | null}'],
  'para.borders': [
    'Paragraph borders',
    '{"kind": "bottom|top|left|right|none|all|outside|inside|horizontalLine", "width"?: pt, "color"?: "RRGGBB", "style"?: "single|double|dotted|dashed|thick|triple|dotDash|wave", "sides"?: Sides} where Sides = {"top"|"left"|"bottom"|"right"|"between": {"style"?, "width"?: pt, "color"?: "RRGGBB"} | null}: exactly these sides (others off), instead of `kind`',
  ],
  'para.sort': ['Sort', '{"descending"?: bool}'],
  'para.keepNext': ['Keep with Next', '{"value"?: bool}'],
  'para.keepLines': ['Keep Lines Together', '{"value"?: bool}'],
  'para.pageBreakBefore': ['Page Break Before', '{"value"?: bool}'],
  'para.widowControl': ['Widow/Orphan Control', '{"value"?: bool}'],
  'para.asianTypography': [
    'Asian Typography',
    '{"kinsoku"?: bool (East Asian line-breaking rules), "wordWrap"?: bool (false: Latin words may break at any character), "overflowPunct"?: bool (hanging punctuation), "topLinePunct"?: bool (compress punctuation at the start of a line), "autoSpaceDE"?: bool (space between Asian and Latin text), "autoSpaceDN"?: bool (space between Asian text and numbers)} — flags left out stay as they are; returns the flags at the caret',
  ],
  'para.tabs': [
    'Tabs',
    '{"tabs"?: [TabStop] (replace the direct stops), "set"?: [TabStop], "clear"?: [pt], "clearAll"?: bool, "default"?: pt} where TabStop = {"pos": pt, "align"?: "left|center|right|decimal|bar", "leader"?: "none|dot|hyphen|underscore|middleDot"}',
  ],
  'para.set': [
    'Set Paragraph Formatting',
    '{"props": ParaProps, "onPage"?: {"align"?: "left|center|right|justify|distribute", "left"?: pt, "right"?: pt} (alignment and indents as seen on the page: each paragraph\'s own direction, after `props`, says which edge is its start)}',
  ],
  'styles.create': [
    'Create a Style',
    '{"name": string, "basedOn"?: string, "fromSelection"?: bool}',
  ],
  'styles.modify': [
    'Modify Style',
    '{"style": string, "chr"?: CharProps, "para"?: ParaProps, "name"?: string, "next"?: string}',
  ],
  'styles.updateToMatch': ['Update Style to Match Selection', '{"style"?: string}'],
  'styles.delete': ['Delete Style', '{"style": string (name or id; custom styles only)}'],
  'styles.setVisibility': [
    'Show or Hide Style',
    '{"style": string, "gallery"?: bool (Styles gallery, w:qFormat), "hidden"?: bool (hidden from style lists, w:semiHidden)}',
  ],
  'list.define': [
    'Define New Multilevel List',
    '{"levels": [{"format"?: "decimal|lowerLetter|upperLetter|lowerRoman|upperRoman|decimalZero|ordinal|bullet|none", "text"?: "%1.%2." (%n = level n\'s number; the bullet character for bullet), "start"?: n, "restartAfter"?: 0-8 (0 = never; omit = the level above), "style"?: paragraph style linked to the level | null, "align"?: "left|center|right", "alignedAt"?: pt, "indentAt"?: pt, "follow"?: "tab|space|nothing", "tabAt"?: pt | null, "font"?: string | null, "bold"?: bool, "italic"?: bool, "color"?: "RRGGBB" | null, "legal"?: bool}, …] (index = level, up to 9; fields left out keep the base list\'s), "num"?: list id to change in place (default: a new list), "apply"?: bool (default true: number the selected paragraphs), "name"?: string}',
  ],
  'list.multilevelPreset': [
    'Multilevel List Library',
    '{"preset": "headings" (1 / 1.1 / 1.1.1) | "article" (Article I. / Section 1.01 / (a)) | "outlineHeadings" (I. / A. / 1.) | "chapter" (Chapter 1, lower levels unnumbered)} — a new list whose nine levels are linked to Heading 1–9: every paragraph in those styles is numbered, selected paragraphs already in a Heading style keep it, and any other selected paragraph becomes Heading 1 (the first level)',
  ],
  'styles.inspectorClear': [
    'Clear Formatting Level',
    '{"level": "paragraphStyle|paragraphFormatting|characterStyle|characterFormatting"}',
  ],
  'outline.promote': ['Promote', ''],
  'outline.demote': ['Demote', ''],
  'outline.level': ['Outline Level', '{"level": 1-9 | "body"}'],
  'outline.moveUp': ['Move Up', ''],
  'outline.moveDown': ['Move Down', ''],
  'insert.blankPage': ['Blank Page', ''],
  'insert.coverPage': ['Cover Page', '{"title"?: string, "subtitle"?: string, "author"?: string}'],
  'insert.table': ['Insert table', '{"rows": n, "cols": n, "style"?: string}'],
  'insert.icon': [
    'Icon',
    '{"id"?: string (omit to list the library), "color"?: "RRGGBB", "size"?: pt, "query"?: string, "category"?: string}',
  ],
  'insert.shape': [
    'Shape',
    '{"kind": "rectangle|roundedRectangle|ellipse|triangle|diamond|line|arrow|star|heart|straightConnector|elbowConnector|curvedConnector", "width"?: pt, "height"?: pt, "fill"?: "RRGGBB", "stroke"?: "RRGGBB", "arrow"?: "none"|"start"|"end"|"both" (lines and connectors; glue a connector\'s ends with shape.connect)}',
  ],
  'insert.textBox': ['Text Box', '{"text"?: string, "width"?: pt, "height"?: pt}'],
  'insert.link': [
    'Link',
    '{"url": string} | {"bookmark": name} | {"heading": block} | {"top": true}, "text"?: string (Place in This Document: a bookmark, a heading or the top of the document)',
  ],
  'insert.removeLink': ['Remove Hyperlink', ''],
  'insert.bookmark': ['Bookmark', '{"name": string}'],
  'insert.deleteBookmark': ['Delete Bookmark', '{"name": string}'],
  'insert.header': ['Header', '{"text"?: string, "preset"?: "blank|blankThree|title"}'],
  'insert.footer': ['Footer', '{"text"?: string, "preset"?: "blank|blankThree|pageNumber"}'],
  'insert.pageNumber': [
    'Page Number',
    '{"position"?: "top|bottom|current", "align"?: "left|center|right", "format"?: "x of y"}',
  ],
  'insert.removeHeader': ['Remove Header', ''],
  'insert.removeFooter': ['Remove Footer', ''],
  'insert.dateTime': ['Date & Time', '{"format"?: "M/d/yyyy", "update"?: bool}'],
  'insert.dropCap': [
    'Drop Cap',
    '{"position"?: "none"|"dropped"|"margin" (default dropped), "lines"?: 1..10 (default 3; 0 = none), "distance"?: pt from the text (0..1584, default 0), "font"?: family (omit for the text\'s font)}',
  ],
  'insert.horizontalLine': ['Horizontal Line', ''],
  'insert.equation': [
    'Equation',
    '{"linear"?: string, "latex"?: string, "builtin"?: "pythagoras|area|quadratic|binomial|expansion|euler|derivative|taylor|gaussian|fourier|trig1|trig2|normal|bayes", "display"?: bool, "edit"?: bool (default true)}',
  ],
  'equation.convert': ['Convert', '{"to": "professional|linear", "all"?: bool}'],
  'equation.display': ['Change to Display', '{"value"?: bool}'],
  'equation.justify': ['Justification', '{"jc": "centerGroup|center|left|right"}'],
  'equation.number': ['Equation Number', '{"value"?: bool}'],
  'equation.set': ['Set Equation', '{"linear"?: string, "latex"?: string}'],
  'layout.margins': [
    'Margins',
    '{"preset"?: "normal|narrow|moderate|wide|mirrored|office2003", "top"?: pt, "bottom"?: pt, "left"?: pt, "right"?: pt, "gutter"?: pt, "mirror"?: bool}',
  ],
  'layout.orientation': ['Orientation', '{"value": "portrait|landscape"}'],
  'layout.size': [
    'Page size',
    '{"name"?: "Letter|Legal|A4|…", "width"?: pt, "height"?: pt} (each side clamped to 7.2–1584 pt, 0.1–22 in; the section keeps its orientation)',
  ],
  'layout.columns': [
    'Columns',
    '{"count": 1-12, "space"?: pt, "separator"?: bool, "preset"?: "left|right", "widths"?: [[width pt, space after pt], …] (unequal columns; sets the count), "apply"?: "section|document|forward|selection"} (default: selection when text is selected in the main text — section breaks around it — else section)',
  ],
  'layout.break': [
    'Breaks',
    '{"kind": "page|column|textWrapping|nextPage|continuous|evenPage|oddPage"}',
  ],
  'layout.lineNumbers': [
    'Line Numbers',
    '{"value"?: "none|continuous|restartPage|restartSection", "start"?: 1-32767, "countBy"?: 1-100, "distance"?: pt (0 = auto)}',
  ],
  'layout.hyphenation': [
    'Hyphenation',
    '{"value"?: bool (automatic; toggles when nothing is given), "zone"?: pt, "caps"?: bool (hyphenate words in capitals), "limit"?: n (consecutive hyphens, 0 = no limit)}',
  ],
  'layout.pageSetup': [
    'Page Setup',
    '{"section"?: SectionProps} (replaces the whole section, headers and footers included; checked like Size, Margins, Columns, Line Numbers, Footnotes and Page Borders: non-finite numbers and margins that leave no room for text are refused; page sides 7.2–1584 pt, 1–12 columns with 0–300 pt gaps, header/footer/gutter 0–1584 pt, page border width 0.25–6 pt and distance 0–31 pt, note start 1–32767, line numbers start 1–32767, countBy 1–100, distance 0–1584 pt are clamped)',
  ],
  'layout.verticalAlign': [
    'Vertical Alignment',
    '{"value": "top|center|justify|bottom"} (also both|justified; anything else is top). Justified shares each page\'s spare room between its paragraphs and tables',
  ],
  'layout.sectionRtl': [
    'Right-to-Left Section',
    '{"value"?: bool} (true: the section\'s columns run right to left; without a value it toggles)',
  ],
  'layout.textDirection': [
    'Text Direction',
    '{"value"?: "horizontal|down|up"} (also lrTb|tbRl|btLr; down: rotate all text 90°, lines top to bottom stacking right to left; up: 270°; default: the next after the current). In a table cell it turns the selected cells, in a text box the box; anywhere else the section(s) of the selection',
  ],
  'layout.differentFirstPage': ['Different First Page', ''],
  'layout.differentOddEven': ['Different Odd & Even Pages', ''],
  'layout.pageNumberFormat': [
    'Format Page Numbers',
    '{"format"?: "decimal|lowerRoman|upperRoman|lowerLetter|upperLetter", "start"?: n | null} ("start" left out: the numbering keeps its start; null: the pages number on from the section before; a number: numbering starts there)',
  ],
  'layout.documentGrid': [
    'Document Grid',
    '{"type"?: "none|lines|linesAndChars|snapToChars", "linesPerPage"?: n (sets the line pitch from the text height), "charsPerLine"?: n (sets the character pitch from the text width), "linePitch"?: pt, "charSpace"?: n (4096ths of a point added to the default font size: the character pitch)} — left out stays as it is; returns the grid with its lines per page and characters per line',
  ],
  'table.insertRowAbove': ['Insert Above', ''],
  'table.insertRowBelow': ['Insert Below', ''],
  'table.insertColumnLeft': ['Insert Left', ''],
  'table.insertColumnRight': ['Insert Right', ''],
  'table.deleteRow': ['Delete Rows', ''],
  'table.deleteColumn': ['Delete Columns', ''],
  'table.deleteTable': ['Delete Table', ''],
  'table.deleteCells': ['Delete Cells', ''],
  'table.merge': ['Merge Cells', ''],
  'table.split': [
    'Split Cells',
    '{"columns"?: n (2), "rows"?: n (1), "mergeFirst"?: bool (true: several selected cells are merged first)}',
  ],
  'table.splitTable': ['Split Table', ''],
  'table.style': ['Table style', '{"style": string}'],
  'table.look': [
    'Table Style Options',
    '{"headerRow"?: bool, "totalRow"?: bool, "bandedRows"?: bool, "firstColumn"?: bool, "lastColumn"?: bool, "bandedColumns"?: bool}',
  ],
  'table.shading': ['Table shading', '{"color": "RRGGBB" | null}'],
  'table.borders': [
    'Table borders',
    '{"kind": "all|outside|inside|none|top|bottom|left|right", "width"?: pt, "color"?: "RRGGBB"}',
  ],
  'table.cellAlign': ['Cell alignment', '{"value": "topLeft|topCenter|…|bottomRight"}'],
  'table.textDirection': [
    'Text Direction',
    '{"value"?: "horizontal|down|up"} (default: the next direction after the caret cell\'s, like Word\'s button)',
  ],
  'table.autofit': ['AutoFit', '{"mode": "contents|window|fixed"}'],
  'table.distributeColumns': ['Distribute Columns', ''],
  'table.distributeRows': ['Distribute Rows', ''],
  'table.columnWidth': [
    'Table Column Width',
    '{"width": pt} (every column the selection covers, the caret cell\'s without one; the table\'s preferred width is cleared so the columns get exactly this)',
  ],
  'table.rowHeight': [
    'Table Row Height',
    '{"height": pt, "rule"?: "atLeast|exact"} (every row the selection covers, the caret\'s without one)',
  ],
  'table.repeatHeader': ['Repeat Header Rows', ''],
  'table.altText': ['Alt Text', '{"text"?: string, "title"?: string} (empty clears)'],
  'table.sort': ['Sort', '{"column"?: n, "descending"?: bool, "header"?: bool}'],
  'table.toText': ['Convert to Text', '{"separator"?: "tab|comma|paragraph"}'],
  'table.formula': ['Formula', '{"formula"?: "=SUM(ABOVE)"}'],
  'table.rtl': [
    'Right-to-Left Table',
    '{"value"?: bool} (true: the first column stands at the right; without a value it toggles)',
  ],
  'table.properties': [
    'Properties',
    '{"align"?: "left|center|right", "rtl"?: bool, "width"?: pt|null, "widthPct"?: percent, "indent"?: pt, "rowHeight"?: pt|null, "rowHeightRule"?: "atLeast|exact", "allowBreak"?: bool, "headerRow"?: bool, "columnWidth"?: pt, "cellWidth"?: pt|null, "valign"?: "top|center|bottom"} (row, column and cell settings apply to the caret\'s; without settings it returns the current ones)',
  ],
  'table.fromText': [
    'Convert Text to Table',
    '{"separator"?: "tab|comma|paragraph|other", "char"?: string (with other), "columns"?: n, "autofit"?: "initial|fixed|contents|window", "width"?: pt (initial column width, 0 = Auto, at most 1584)}',
  ],
  'table.quick': ['Quick Tables', '{"kind"?: "calendar|tabular|matrix"}'],
  'table.newStyle': [
    'New Table Style',
    '{"name": string, "basedOn"?: string, "<part>"?: Part for each part name (wholeTable, headerRow|firstRow, lastRow|totalRow, firstColumn|firstCol, lastColumn|lastCol, bandedRows|band1Horz, band2Horz, bandedColumns|band1Vert, band2Vert, nwCell, neCell, swCell, seCell), "part"?: part name (the Part fields then sit at the top level), "parts"?: [Part & {"part": name}], "bandSize"?: n (rows per band), "para"?: ParaProps, "apply"?: bool} where Part = {"fill"?: "RRGGBB" | null, "font"?: string | null (null or "": inherited), "size"?: pt, "bold"?: bool, "italic"?: bool, "underline"?: bool | "single" | "double" | "thick" | "words" | "dotted" | "dash" | "wave" | "none", "color"?: "RRGGBB" | null, "align"?: "left" | "center" | "right" | "justify" | null, "vAlign"?: "top" | "center" | "bottom" | null, "cellAlign"?: "topLeft" | "topCenter" | "topRight" | "centerLeft" | "center" | "centerRight" | "bottomLeft" | "bottomCenter" | "bottomRight" | null (both alignments), "borders"?: bool | null (true: single lines on every edge, false: none, null: inherit) | Edges | [Edges], "borderColor"?: "RRGGBB", "borderWidth"?: pt} and Edges = {"edges"?: "all" | "none" | "outside" | "inside" | "top" | "bottom" | "left" | "right" | "insideH" | "insideV" (default all), "style"?: "single" | "double" | "dotted" | "dashed" | "dotDash" | "thick" | "triple" | "wave" | "none", "width"?: pt, "color"?: "RRGGBB" | null}',
  ],
  'table.modifyStyle': [
    'Modify Table Style',
    '{"style"?: string (default: the current table\'s), "name"?: string, "basedOn"?: string, "<part>"?: Part for each part name (wholeTable, headerRow|firstRow, lastRow|totalRow, firstColumn|firstCol, lastColumn|lastCol, bandedRows|band1Horz, band2Horz, bandedColumns|band1Vert, band2Vert, nwCell, neCell, swCell, seCell), "part"?: part name (the Part fields then sit at the top level), "parts"?: [Part & {"part": name}], "bandSize"?: n (rows per band), "para"?: ParaProps, "apply"?: bool} where Part = {"fill"?: "RRGGBB" | null, "font"?: string | null (null or "": inherited), "size"?: pt, "bold"?: bool, "italic"?: bool, "underline"?: bool | "single" | "double" | "thick" | "words" | "dotted" | "dash" | "wave" | "none", "color"?: "RRGGBB" | null, "align"?: "left" | "center" | "right" | "justify" | null, "vAlign"?: "top" | "center" | "bottom" | null, "cellAlign"?: "topLeft" | "topCenter" | "topRight" | "centerLeft" | "center" | "centerRight" | "bottomLeft" | "bottomCenter" | "bottomRight" | null (both alignments), "borders"?: bool | null (true: single lines on every edge, false: none, null: inherit) | Edges | [Edges], "borderColor"?: "RRGGBB", "borderWidth"?: pt} and Edges = {"edges"?: "all" | "none" | "outside" | "inside" | "top" | "bottom" | "left" | "right" | "insideH" | "insideV" (default all), "style"?: "single" | "double" | "dotted" | "dashed" | "dotDash" | "thick" | "triple" | "wave" | "none", "width"?: pt, "color"?: "RRGGBB" | null}',
  ],
  'table.deleteStyle': ['Delete Table Style', '{"style"?: string (default: the current table\'s)}'],
  'review.newComment': ['New Comment', '{"text": string}'],
  'review.reply': ['Reply to comment', '{"id": non-negative JSON integer, "text": string}'],
  'review.editComment': ['Edit Comment', '{"id": non-negative JSON integer, "text": string}'],
  'review.deleteComment': [
    'Delete comment',
    '{"id"?: non-negative JSON integer (omit to use the caret), "all"?: bool}',
  ],
  'review.resolveComment': [
    'Resolve comment',
    '{"id"?: non-negative JSON integer (omit to use the caret), "value"?: bool (omit to toggle)}',
  ],
  'review.trackChanges': ['Track Changes', '{"value"?: bool (omit to toggle)}'],
  'review.acceptAll': ['Accept All Changes', ''],
  'review.rejectAll': ['Reject All Changes', ''],
  'review.accept': ['Accept change', ''],
  'review.reject': ['Reject change', ''],
  'file.properties': [
    'Properties',
    '{"title"?, "subject"?, "author"?, "keywords"?, "comments"?, "category"?, "custom"?: {name: string | null (removes)}}',
  ],
  'design.theme': ['Theme', '{"name": string}'],
  'design.themeFonts': ['Fonts', '{"heading": string, "body"?: string}'],
  'design.styleSet': [
    'Style Set',
    '{"name": "default|basic|lines|shaded|casual|centered|minimalist|title"}',
  ],
  'design.paragraphSpacing': [
    'Paragraph Spacing',
    '{"value": "default|none|compact|tight|open|relaxed|double"}',
  ],
  'design.watermark': [
    'Watermark',
    '{"text"?: string, "remove"?: bool, "diagonal"?: bool, "color"?: "RRGGBB"}',
  ],
  'design.pageColor': ['Page Color', '{"color": "RRGGBB" | null}'],
  'design.pageBorders': [
    'Page Borders',
    '{"kind"?: "box|none", "width"?: pt, "color"?: "RRGGBB", "style"?: "single|double|dotted|dashed|thick|triple|dotDash|wave", "sides"?: {"top"|"left"|"bottom"|"right": {"style"?, "width"?: pt, "color"?: "RRGGBB"} | null} (exactly these sides, instead of `kind`), "applyTo"?: "section|document"}',
  ],
  'references.toc': [
    'Table of Contents',
    '{"levels"?: 1-9, "title"?: string, "pageNumbers"?: bool, "rightAlign"?: bool, "tabLeader"?: "dot|hyphen|underscore|none", "hyperlinks"?: bool, "headingStyles"?: bool, "outlineLevels"?: bool, "tcFields"?: bool, "styleLevels"?: {style name: 1-9}} (replaces an existing table; {} updates it)',
  ],
  'references.updateToc': ['Update Table', ''],
  'references.removeToc': ['Remove Table of Contents', ''],
  'references.addText': ['Add Text', '{"level": 0 (do not show) | 1-9}'],
  'references.footnote': [
    'Insert Footnote',
    '{"text"?: string, "mark"?: string (a custom mark instead of the number)}',
  ],
  'references.endnote': [
    'Insert Endnote',
    '{"text"?: string, "mark"?: string (a custom mark instead of the number)}',
  ],
  'references.convertNotes': [
    'Convert Notes',
    '{"to": "endnote" (footnotes become endnotes) | "footnote" (endnotes become footnotes) | "swap"}',
  ],
  'references.caption': [
    'Insert Caption',
    '{"label"?: "Figure|Table|Equation|any label", "text"?: string, "position"?: "below|above", "excludeLabel"?: bool, "format"?: "ARABIC|alphabetic|ALPHABETIC|roman|ROMAN", "chapter"?: heading level 1-9, "separator"?: "-|.|:|—|–"}',
  ],
  'references.updateFields': [
    'Update Field',
    '{"all"?: bool (the body and every header, footer, note and text box, wherever the caret is; default: the story the caret is in)}',
  ],
  'fields.unlink': ['Unlink Fields', ''],
  'fields.lock': ['Lock Fields', ''],
  'fields.unlock': ['Unlock Fields', ''],
  'references.sources': ['Manage Sources', '{"add"?: Source, "remove"?: tag} → list'],
  'references.citation': [
    'Insert Citation',
    '{"tag"?: string, "source"?: Source (added if new), "pages"?: string}',
  ],
  'references.citationStyle': [
    'Style',
    '{"style": "APA|Chicago|GB/T 7714|GOST (name sort)|GOST (title sort)|Harvard (Anglia)|IEEE|ISO 690 (author-date)|ISO 690 (numerical)|MLA|SIST02|Turabian" (Word\'s style names work too)}',
  ],
  'references.bibliography': ['Bibliography', '{"title"?: string}'],
  'references.tableOfFigures': [
    'Insert Table of Figures',
    '{"label"?: "Figure|Table|Equation" or a caption label of your own, "includeLabel"?: bool, "pageNumbers"?: bool, "rightAlign"?: bool, "tabLeader"?: "dot|hyphen|underscore|none"}',
  ],
  'references.updateFigures': ['Update Table', ''],
  'references.markCitation': ['Mark Citation', '{"entry"?: string}'],
  'references.tableOfAuthorities': ['Insert Table of Authorities', ''],
  'references.updateAuthorities': ['Update Table', ''],
  'insert.crossReference': [
    'Cross-reference',
    '{"to": "heading|bookmark|figure|table|equation|label:<Name> (a caption label of your own)", "target": string (text / name / number), "show"?: "text|page|number|aboveBelow"} or {} to list targets',
  ],
  'references.noteOptions': [
    'Footnote and Endnote',
    '{"kind"?: "footnote|endnote", "pos"?: "pageBottom|beneathText" (footnotes) | "sectEnd|docEnd" (endnotes), "numFmt"?: "decimal|lowerRoman|upperRoman|lowerLetter|upperLetter|…", "numStart"?: 1-32767, "numRestart"?: "continuous|eachSect|eachPage" (each page: footnotes only), "scope"?: "document|section", "footnoteFormat"?: …, "endnoteFormat"?: …} — no settings: the options in effect at the caret',
  ],
  'references.markEntry': [
    'Mark Entry',
    '{"entry"?: string (the selection), "subentry"?: string, "crossReference"?: "See …", "bookmark"?: page-range bookmark, "bold"?: bool, "italic"?: bool, "all"?: bool (Mark All: every paragraph\'s first match of "text" or the selection)}',
  ],
  'references.index': [
    'Insert Index',
    '{"type"?: "indented|runIn", "columns"?: 1-4, "rightAlign"?: bool, "tabLeader"?: "dot|hyphen|underscore|none", "headings"?: bool (letter headings)} (replaces an existing index\'s settings)',
  ],
  'references.updateIndex': ['Update Index', ''],
  'picture.size': [
    'Picture size',
    '{"width"?: pt, "height"?: pt, "lockAspect"?: bool, "scale"?: percent, "original"?: bool} (scale: of the current size, or with original of the picture\'s original size, its pixels at 96 ppi less what is cropped; original alone restores that size; one side alone keeps the proportions unless lockAspect is false; 1–4000 pt: when the proportions are kept, a side past 4000 pt shrinks the other with it)',
  ],
  'picture.crop': [
    'Crop',
    '{"left"?, "top"?, "right"?, "bottom"? (fractions of the source 0–0.95; the two sides of an axis keep at least 5% between them; a side left out is uncropped), "width"?: pt, "height"?: pt (the new display size, in the same undo step; a floating picture also moves by what a left/top crop trims, so the visible part stays put)}',
  ],
  'picture.altText': ['Alt Text', '{"text": string, "title"?: string, "decorative"?: bool}'],
  'object.altText': [
    'Alt Text',
    '{"text"?: string, "title"?: string, "decorative"?: bool} (the selected picture, shape, text box, group or chart)',
  ],
  'picture.corrections': [
    'Corrections',
    '{"brightness"?: -100..100, "contrast"?: -100..100, "sharpen"?: -100..100}',
  ],
  'picture.color': [
    'Picture color',
    '{"mode": "grayscale|sepia|washout|blackAndWhite|saturation|tint", "saturation"?: 0..400}',
  ],
  'picture.iconColor': ['Icon Color', '{"color": "RRGGBB"}'],
  'picture.effects': [
    'Artistic Effects',
    '{"effect": "blur|sharpen|invert|posterize|pixelate|none"} (replaces the picture\'s effect)',
  ],
  'picture.transparency': ['Transparency', '{"percent": 0..100}'],
  'picture.removeBackground': ['Remove Background', '{"tolerance"?: 0..255}'],
  'picture.compress': ['Compress Pictures', '{"maxPixels"?: n}'],
  'picture.reset': ['Reset Picture', ''],
  'picture.style': [
    'Picture Styles',
    '{"style": "simpleFrame|thickFrame|rounded|softEdge|shadow"} (replaces the picture\'s style and border)',
  ],
  'picture.border': [
    'Picture Border',
    '{"color"?: "RRGGBB", "width"?: px} (replaces the picture\'s border)',
  ],
  'arrange.rotate': [
    'Rotate',
    '{"direction": "right|left|flipVertical|flipHorizontal"}  (turns 90° or mirrors the selected picture, shape or text box; its pixels are kept)',
  ],
  'arrange.rotation': [
    'Rotation',
    '{"degrees": number, "flipH"?: bool, "flipV"?: bool}  (the exact angle, clockwise, of the selected picture, shape or text box; normalised to 0–360)',
  ],
  'arrange.wrap': [
    'Wrap Text',
    '{"wrap": "inline|square|tight|through|topAndBottom|behindText|inFrontOfText"}',
  ],
  'arrange.wrapText': [
    'Wrap Text Sides',
    '{"side": "bothSides|left|right|largest"}  (the sides of the selected Square, Tight or Through object text flows on; largest: the wider side, line by line)',
  ],
  'arrange.moveWithText': [
    'Move with Text',
    '{"value": bool}  (true: Move with Text, the floating object\'s vertical position follows its paragraph; false: Fix Position on Page. It stays where it is)',
  ],
  'arrange.position': [
    'Object position',
    '{"preset"?: "topLeft|topCenter|topRight|middleLeft|middleCenter|middleRight|bottomLeft|bottomCenter|bottomRight", "x"?: pt, "y"?: pt}',
  ],
  'arrange.bringForward': ['Bring Forward', ''],
  'arrange.sendBackward': ['Send Backward', ''],
  'arrange.align': ['Object alignment', '{"value": "left|center|right"}'],
  'arrange.bounds': [
    'Move or Resize',
    '{"width"?: pt, "height"?: pt, "x"?: pt, "y"?: pt, "page"?: n, "to"?: Pos}  (x/y: the top-left on page `page` (0-based, default its page); moving an inline object by x/y floats it. to: an In Line with Text object moves to that text position and stays inline, as a drag does)',
  ],
  'shape.outline': [
    'Shape Outline',
    '{"color": "RRGGBB" | null, "width"?: pt}  (a selected drawing canvas: its border)',
  ],
  'shape.effects': [
    'Shape Effects',
    '{"shadow"?: preset|{"preset"?, "color"?: "RRGGBB", "transparency"?: %, "blur"?: pt, "distance"?: pt, "angle"?: deg}|null, "glow"?: pt|{"color"?: "RRGGBB", "size"?: pt, "transparency"?: %}|null, "softEdge"?: pt|null}  (shadow presets: offsetBottomRight, offsetBottom, offsetBottomLeft, offsetRight, offsetCenter, offsetLeft, offsetTopRight, offsetTop, offsetTopLeft; an omitted key is left as it is; applies to every shape in the selection)',
  ],
  'shape.change': ['Change Shape', '{"kind": string}'],
  'shape.textDirection': [
    'Text Direction',
    '{"dir": "horz|vert|vert270|wordArtVert"}  (horizontal, rotate all text 90°, 270°, stacked; the selected text box or the one the caret is in)',
  ],
  'shape.alignText': [
    'Align Text',
    '{"anchor": "t|ctr|b"}  (top, middle, bottom of the box: for turned text, from the side its lines start on)',
  ],
  'shape.fill': [
    'Shape Fill',
    '{"color": "RRGGBB" | null, "transparency"?: %} | {"gradient": {"stops": [{"pos": %, "color": "RRGGBB", "transparency"?: %}], "type"?: "linear|radial|rectangular|path", "angle"?: deg, "focus"?: [l, t, r, b], "tile"?: [l, t, r, b], "scaled"?: bool, "rotateWithShape"?: bool}}  (tile: percent insets of the gradient\'s area; scaled: a linear angle scaled with the shape; a colour alone keeps the shape\'s transparency; angle: linear only, 0 = left to right, 90 = top to bottom; focus: percent insets of where a radial, rectangular or path gradient starts; applies to every selected shape, text box and canvas background)',
  ],
  'insert.smartArt': [
    'SmartArt',
    '{"layout"?: "basicList|process|cycle|hierarchy|pyramid|radial|matrix|venn", "items"?: [string | {"text": string, "level"?: 0-7}], "colors"?: "accent1…accent6|colorful", "width"?: pt, "height"?: pt} (no items: sample items for the layout)',
  ],
  'smartArt.items': [
    'Edit Items',
    '{"items": [string | {"text": string, "level"?: 0-7}]} (replaces the outline)',
  ],
  'smartArt.addShape': [
    'Add Shape',
    '{"after"?: item index (default: the last), "text"?: string, "below"?: bool (a sub-item instead of the next item)}',
  ],
  'smartArt.promote': [
    'Promote',
    '{"index"?: item index (default: the last)} (the item and the items under it move up a level)',
  ],
  'smartArt.demote': [
    'Demote',
    '{"index"?: item index (default: the last)} (the item and the items under it move down a level)',
  ],
  'smartArt.layout': [
    'Change Layout',
    '{"layout": "basicList|process|cycle|hierarchy|pyramid|radial|matrix|venn"}',
  ],
  'smartArt.colors': [
    'Change Colors',
    '{"variant": "accent1|accent2|accent3|accent4|accent5|accent6|colorful"}',
  ],
  'smartArt.reset': [
    'Reset Graphic',
    '{} (back to the default colours; the items and layout stay)',
  ],
  'insert.chart': [
    'Chart',
    '{"type"?: "column|columnStacked|bar|barStacked|line|area|pie|doughnut|scatter", "data"?: {"categories": [string], "series": [{"name": string, "values": [number|null]}]}, "title"?: string, "legend"?: "right|left|top|bottom|none", "dataLabels"?: bool, "width"?: pt, "height"?: pt} (no params: the chart type picker)',
  ],
  'chart.type': [
    'Chart type',
    '{"type": "column|columnStacked|bar|barStacked|line|area|pie|doughnut|scatter"}',
  ],
  'chart.editData': [
    'Edit Data',
    '{"data": {"categories"?: [string], "series"?: [{"name": string, "values": [number|null]}]}}',
  ],
  'chart.title': ['Chart Title', '{"text"?: string|null} (no text: switch the title on or off)'],
  'chart.legend': [
    'Legend',
    '{"pos"?: "right|left|top|bottom|none"} (no pos: switch the legend on or off)',
  ],
  'chart.dataLabels': ['Data Labels', '{"on"?: bool} (no value: switch the data labels on or off)'],
  'insert.wordArt': [
    'WordArt',
    '{"text"?: string, "style"?: WordArt style id (see format.textEffects), "transform"?: "textArchUp"|"textArchDown"|"textCircle"|"textWave1"|… (a DrawingML preset text warp)}',
  ],
  'format.textEffects': [
    'Text Effects',
    '{"style"?: "solid"|"outlined"|"hollow"|"gradient"|"shadowed"|"glowing"|"reflected"|"sunset", "clear"?: bool, "fill"?: "RRGGBB"|"none" (hollow)|{"color": "RRGGBB", "transparency"?: %}|{"gradient": ["RRGGBB", …], "angle"?: deg}|null (the run\'s colour), "outline"?: "RRGGBB"|"none"|{"color"?: "RRGGBB"|null, "width"?: pt, "transparency"?: %}|null, "shadow"?: preset|{"color"?, "transparency"?, "blur"?, "distance"?, "angle"?}|null, "glow"?: pt|{"color"?, "size"?, "transparency"?}|null, "reflection"?: bool|"none"|{"transparency"?: %, "size"?: %, "distance"?: pt}|null}  (an omitted key is left as it is; with a shape selected or the caret in a text box, the box\'s whole text)',
  ],
  'wordArt.style': [
    'WordArt Styles',
    '{"style": "solid"|"outlined"|"hollow"|"gradient"|"shadowed"|"glowing"|"reflected"|"sunset"}',
  ],
  'wordArt.textFill': [
    'Text Fill',
    '{"fill": "RRGGBB"|"none"|{"gradient": ["RRGGBB", …], "angle"?: deg}|null}',
  ],
  'wordArt.textOutline': [
    'Text Outline',
    '{"color"?: "RRGGBB"|null, "width"?: pt} or {"outline": "none"|null}',
  ],
  'wordArt.transform': [
    'Transform',
    '{"preset": "textArchUp"|"textArchDown"|"textCircle"|"textWave1"|"textSlantUp"|"textSlantDown"|"textInflate"|"textDeflate"|"textChevron"|"textChevronInverted"|"textTriangle"|"textTriangleInverted"|… (any DrawingML preset text warp)|"none", "adj"?: n (the preset\'s adjust value)}',
  ],
  'insert.docProperty': [
    'Document Property',
    '{"name": "Title|Author|Subject|Keywords|Comments|Category"}',
  ],
  'insert.signatureLine': ['Signature Line', '{"signer"?: string, "title"?: string}'],
  'insert.spreadsheet': ['Spreadsheet Table', '{"csv"?: string}'],
  'hf.position': ['Header/Footer Position', '{"header"?: pt, "footer"?: pt}'],
  'table.cellMargins': ['Cell Margins', '{"top"?, "left"?, "bottom"?, "right"? (pt)}'],
  'para.setNumberingValue': ['Set Numbering Value', '{"value": n}'],
  'para.defineBullet': ['Define New Bullet', '{"char": string}'],
  'para.defineNumber': [
    'Define New Number Format',
    '{"format": "decimal|upperRoman|lowerLetter…", "text"?: "%1.", "start"?: n}',
  ],
  'review.language': [
    'Language',
    '{"lang"?: "en-US|en-GB|pl-PL|fr-FR|…" (BCP 47; default en-US), "noProof"?: bool, "detect"?: bool (detect language automatically, a preference), "default"?: bool (also the document\'s default and the saved language for future blank documents)}',
  ],
  'styles.rename': [
    'Rename Style',
    '{"style": string (name or id; custom styles only), "name": string}',
  ],
  'developer.richText': ['Rich Text Content Control', '{"title"?: string, "tag"?: string}'],
  'developer.plainText': ['Plain Text Content Control', '{"title"?: string, "tag"?: string}'],
  'developer.picture': ['Picture Content Control', '{"title"?: string, "tag"?: string}'],
  'developer.buildingBlock': [
    'Building Block Gallery Content Control',
    '{"title"?: string, "tag"?: string}',
  ],
  'developer.checkBox': [
    'Check Box Content Control',
    '{"title"?: string, "tag"?: string, "checked"?: bool}',
  ],
  'developer.comboBox': [
    'Combo Box Content Control',
    '{"title"?: string, "tag"?: string, "items"?: [string | {"display": string, "value"?: string}]}',
  ],
  'developer.dropDown': [
    'Drop-Down List Content Control',
    '{"title"?: string, "tag"?: string, "items"?: [string | {"display": string, "value"?: string}]}',
  ],
  'developer.datePicker': [
    'Date Picker Content Control',
    '{"title"?: string, "tag"?: string, "format"?: "M/d/yyyy", "date"?: "YYYY-MM-DD"}',
  ],
  'developer.repeatingSection': [
    'Repeating Section Content Control',
    '{"title"?: string, "tag"?: string}',
  ],
  'developer.properties': [
    'Properties',
    '{"control"?: tag or title, "title"?: string, "tag"?: string, "lockDelete"?: bool, "lockEdit"?: bool, "temporary"?: bool, "multiLine"?: bool, "placeholder"?: string, "items"?: [string | {"display", "value"}], "format"?: "M/d/yyyy", "checkedSymbol"?: char, "uncheckedSymbol"?: char}',
  ],
  'developer.toggleCheckBox': [
    'Toggle Check Box',
    '{"control"?: tag or title, "at"?: pos, "value"?: bool}',
  ],
  'developer.chooseItem': [
    'Choose List Item',
    '{"control"?: tag or title, "at"?: pos, "index"?: number, "value"?: string, "text"?: string}',
  ],
  'developer.setDate': ['Set Date', '{"control"?: tag or title, "at"?: pos, "date": "YYYY-MM-DD"}'],
  'developer.removeControl': ['Remove Content Control', '{"control"?: tag or title, "at"?: pos}'],
};
