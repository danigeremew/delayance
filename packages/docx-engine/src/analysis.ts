import { createHash } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import type { AnalysisNode, DocumentAnalysis } from '@delayance/document-model';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
});

const bodyParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  // Spaces at the edges of a run are content, and "007" is text, not the number 7.
  trimValues: false,
  parseTagValue: false,
});

/** Bump when extraction changes, so stored analyses are rebuilt by the worker. */
export const EXTRACTOR_VERSION = 2;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  return value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
}

function textFrom(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const row = value as Record<string, unknown>;
  return typeof row['#text'] === 'string' ? row['#text'] : '';
}

/**
 * The body is parsed with `preserveOrder`: runs, links, tracked changes and tables are siblings
 * whose order is the reading order, which the grouped object form loses.
 */
type XmlNode = Record<string, unknown>;

function tagOf(node: XmlNode): string {
  return Object.keys(node).find((key) => key !== ':@') ?? '';
}

function childrenOf(node: XmlNode): XmlNode[] {
  const value = node[tagOf(node)];
  return Array.isArray(value) ? (value as XmlNode[]) : [];
}

function attribute(node: XmlNode | undefined, name: string): string {
  const attributes = node?.[':@'] as Record<string, unknown> | undefined;
  return String(attributes?.[`@_${name}`] ?? '');
}

function child(nodes: XmlNode[], tag: string): XmlNode | undefined {
  return nodes.find((node) => tagOf(node) === tag);
}

/** Properties, removed content and field codes are not part of the visible text. */
const HIDDEN = new Set([
  'pPr',
  'rPr',
  'sdtPr',
  'sdtEndPr',
  'del',
  'moveFrom',
  'delText',
  'instrText',
]);

/** Both branches of AlternateContent describe the same content; read it once. */
function visibleChildren(node: XmlNode): XmlNode[] {
  const children = childrenOf(node);
  if (tagOf(node) !== 'AlternateContent') return children;
  const branch = child(children, 'Fallback') ?? child(children, 'Choice');
  return branch ? [branch] : [];
}

function inlineText(node: XmlNode): string {
  const tag = tagOf(node);
  if (HIDDEN.has(tag)) return '';
  if (tag === 't') {
    return childrenOf(node)
      .map((part) => textFrom(part))
      .join('');
  }
  if (tag === 'tab' || tag === 'ptab') return '\t';
  if (tag === 'br' || tag === 'cr') return '\n';
  if (tag === 'noBreakHyphen') return '-';
  return visibleChildren(node).map(inlineText).join('');
}

/** Paragraphs and tables in reading order, looking through content controls and other wrappers. */
function blocks(nodes: XmlNode[]): XmlNode[] {
  return nodes.flatMap((node) => {
    const tag = tagOf(node);
    if (tag === 'p' || tag === 'tbl') return [node];
    return HIDDEN.has(tag) ? [] : blocks(visibleChildren(node));
  });
}

function rows(nodes: XmlNode[], tag: 'tr' | 'tc'): XmlNode[] {
  return nodes.flatMap((node) => {
    if (tagOf(node) === tag) return [node];
    return HIDDEN.has(tagOf(node)) ? [] : rows(visibleChildren(node), tag);
  });
}

function blockText(block: XmlNode): string {
  if (tagOf(block) === 'p') return childrenOf(block).map(inlineText).join('');
  return rows(childrenOf(block), 'tr')
    .map((row) =>
      rows(childrenOf(row), 'tc')
        .map((cell) => blocks(childrenOf(cell)).map(blockText).filter(Boolean).join('\n'))
        .filter(Boolean)
        .join(' | '),
    )
    .filter(Boolean)
    .join('\n');
}

function paragraphStyle(paragraph: XmlNode): string {
  const props = child(childrenOf(paragraph), 'pPr');
  return attribute(props && child(childrenOf(props), 'pStyle'), 'val');
}

function headingLevel(style: string): number | undefined {
  const match = /(?:heading|h)\s*([1-6])/i.exec(style);
  return match ? Number(match[1]) : undefined;
}

const ALIGNMENTS: Record<string, string> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
  distribute: 'justify',
};

function isOn(props: XmlNode | undefined, tag: string): boolean {
  const found = props && child(childrenOf(props), tag);
  return Boolean(found) && !['0', 'false', 'none'].includes(attribute(found, 'val'));
}

/** A few words about a paragraph's look, so the AI can match or change it. */
function paragraphFormat(block: XmlNode, style: string, level: number | undefined): string {
  const props = child(childrenOf(block), 'pPr');
  const runs = childrenOf(block).filter((node) => tagOf(node) === 'r' && inlineText(node).trim());
  const every = (tag: string) =>
    runs.length > 0 && runs.every((run) => isOn(child(childrenOf(run), 'rPr'), tag));
  return [
    level || !style || /^normal$/i.test(style) ? '' : `style ${style}`,
    ALIGNMENTS[attribute(props && child(childrenOf(props), 'jc'), 'val')] ?? '',
    props && child(childrenOf(props), 'numPr') ? 'list' : '',
    every('b') ? 'bold' : '',
    every('i') ? 'italic' : '',
  ]
    .filter(Boolean)
    .join(', ')
    .slice(0, 200);
}

type AnalysisObject = NonNullable<DocumentAnalysis['objects']>[number];

/** Pictures, shapes and charts inside a block. What is drawn inside one of them is part of it. */
function objectsIn(node: XmlNode): Omit<AnalysisObject, 'after'>[] {
  const tag = tagOf(node);
  if (['pPr', 'rPr', 'del', 'moveFrom'].includes(tag)) return [];
  if (tag === 'drawing' || tag === 'pict' || tag === 'object') {
    const find = (nodes: XmlNode[], wanted: (name: string) => boolean): XmlNode | undefined => {
      for (const item of nodes) {
        const found = wanted(tagOf(item)) ? item : find(childrenOf(item), wanted);
        if (found) return found;
      }
      return undefined;
    };
    const inside = childrenOf(node);
    const has = (name: string) => Boolean(find(inside, (value) => value === name));
    const name = attribute(
      find(inside, (value) => value === 'docPr'),
      'descr',
    ).slice(0, 200);
    return [
      {
        kind: has('chart') ? 'chart' : has('pic') || has('imagedata') ? 'picture' : 'shape',
        ...(name ? { name } : {}),
      },
    ];
  }
  return visibleChildren(node).flatMap(objectsIn);
}

function metadataValue(value: unknown): string | undefined {
  const text = textFrom(value).trim();
  return text || undefined;
}

/** Extracts intelligence data without attempting to recreate DOCX layout or styles. */
export async function extractDocumentAnalysis(buffer: Buffer): Promise<DocumentAnalysis> {
  const fileHash = createHash('sha256').update(buffer).digest('hex');
  const zip = await JSZip.loadAsync(buffer);
  const documentXml = await zip.file('word/document.xml')?.async('string');
  if (!documentXml) throw new Error('Not a DOCX file: word/document.xml is missing');

  const tree = bodyParser.parse(documentXml) as XmlNode[];
  const root = child(tree, 'document');
  const body = root && child(childrenOf(root), 'body');
  const nodes: AnalysisNode[] = [];
  let paragraphIndex = 0;
  let tableCount = 0;
  let figureCount = 0;
  const objects: AnalysisObject[] = [];

  for (const block of blocks(body ? childrenOf(body) : [])) {
    const text = blockText(block).trim();
    if (tagOf(block) === 'tbl') {
      nodes.push({
        id: `t:${tableCount}`,
        kind: 'table',
        text,
        location: { kind: 'table', value: String(tableCount), excerpt: text.slice(0, 240) },
      });
      tableCount++;
      objects.push(...objectsIn(block).map((item) => ({ ...item, after: nodes.length })));
      continue;
    }
    const style = paragraphStyle(block);
    const level = headingLevel(style);
    const format = paragraphFormat(block, style, level);
    const bookmark = childrenOf(block)
      .filter((node) => tagOf(node) === 'bookmarkStart')
      .map((node) => attribute(node, 'name'))
      .find(Boolean);
    if (text) {
      nodes.push({
        id: `p:${paragraphIndex}`,
        kind: level ? 'heading' : 'paragraph',
        text,
        ...(level ? { level } : {}),
        ...(format ? { format } : {}),
        location: bookmark
          ? { kind: 'bookmark', value: bookmark, excerpt: text.slice(0, 240) }
          : {
              kind: level ? 'heading' : 'paragraph',
              value: String(paragraphIndex),
              excerpt: text.slice(0, 240),
            },
      });
      if (/\b(?:figure|fig\.)\b/i.test(text)) figureCount++;
    }
    objects.push(...objectsIn(block).map((item) => ({ ...item, after: nodes.length })));
    paragraphIndex++;
  }

  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  const styleRows = stylesXml
    ? asArray(
        (
          (parser.parse(stylesXml) as Record<string, unknown>).styles as
            Record<string, Record<string, unknown> | Record<string, unknown>[]> | undefined
        )?.style,
      )
    : [];
  const styles = styleRows
    .filter((row) => row['@_type'] === 'paragraph' || row['@_type'] === 'table')
    .map((row) => String((row.name as Record<string, unknown> | undefined)?.['@_val'] ?? ''))
    .filter((name) => name && name.length <= 200)
    .slice(0, 100);

  const commentsXml = await zip.file('word/comments.xml')?.async('string');
  const commentsRoot = commentsXml
    ? ((parser.parse(commentsXml) as Record<string, unknown>).comments as
        Record<string, unknown> | undefined)
    : undefined;
  const commentCount = asArray(
    commentsRoot?.comment as Record<string, unknown> | Record<string, unknown>[],
  ).length;
  const coreXml = await zip.file('docProps/core.xml')?.async('string');
  const core = coreXml
    ? ((parser.parse(coreXml) as Record<string, unknown>).coreProperties as
        Record<string, unknown> | undefined)
    : undefined;
  const keywords =
    metadataValue(core?.keywords)
      ?.split(/[;,]/)
      .map((keyword) => keyword.trim())
      .filter(Boolean) ?? [];

  return {
    schemaVersion: 1,
    extractorVersion: EXTRACTOR_VERSION,
    fileHash,
    extractedAt: new Date().toISOString(),
    ...(metadataValue(core?.title) ? { title: metadataValue(core?.title) } : {}),
    metadata: {
      ...(metadataValue(core?.creator) ? { author: metadataValue(core?.creator) } : {}),
      ...(metadataValue(core?.subject) ? { subject: metadataValue(core?.subject) } : {}),
      keywords,
    },
    nodes,
    plainText: nodes
      .map((node) => node.text)
      .filter(Boolean)
      .join('\n'),
    headingCount: nodes.filter((node) => node.kind === 'heading').length,
    tableCount,
    figureCount,
    commentCount,
    ...(objects.length ? { objects } : {}),
    ...(styles.length ? { styles } : {}),
  };
}
