import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { extractDocumentAnalysis } from './analysis';

async function analyze(body: string) {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <w:body>${body}</w:body>
</w:document>`,
  );
  return extractDocumentAnalysis(await zip.generateAsync({ type: 'nodebuffer' }));
}

const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (content: string) => `<w:p>${content}</w:p>`;

describe('DOCX analysis text', () => {
  it('keeps text around line breaks and tabs inside one run', async () => {
    const result = await analyze(
      p('<w:r><w:t>One</w:t><w:br/><w:t>Two</w:t><w:tab/><w:t>Three</w:t></w:r>'),
    );
    expect(result.plainText).toBe('One\nTwo\tThree');
  });

  it('keeps spaces between runs, number-only runs and entities', async () => {
    const result = await analyze(
      p(run('Year ') + run('007') + run(' &amp; ') + run('2.50')) + p(run('&amp;'.repeat(5000))),
    );
    expect(result.nodes[0]?.text).toBe('Year 007 & 2.50');
    expect(result.nodes[1]?.text).toBe('&'.repeat(5000));
  });

  it('reads links, insertions, fields and content controls but not removed text', async () => {
    const result = await analyze(
      p(
        run('A ') +
          `<w:hyperlink>${run('link')}</w:hyperlink>` +
          `<w:ins>${run(' added')}</w:ins>` +
          '<w:del><w:r><w:delText> removed</w:delText></w:r></w:del>' +
          '<w:r><w:instrText>PAGE</w:instrText></w:r>' +
          `<w:fldSimple>${run(' field')}</w:fldSimple>` +
          `<w:sdt><w:sdtPr/><w:sdtContent>${run(' control')}</w:sdtContent></w:sdt>`,
      ) +
        `<w:sdt><w:sdtContent>${p(run('Wrapped paragraph'))}</w:sdtContent></w:sdt>` +
        p(
          `<mc:AlternateContent><mc:Choice>${run('Once')}</mc:Choice><mc:Fallback>${run('Once')}</mc:Fallback></mc:AlternateContent>`,
        ),
    );
    expect(result.plainText).toBe('A link added field control\nWrapped paragraph\nOnce');
  });

  it('keeps tables in reading order and counts paragraphs, headings and bookmarks', async () => {
    const cell = (text: string) => `<w:tc>${p(run(text))}</w:tc>`;
    const result = await analyze(
      p(`<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${run('Title')}`) +
        p('') +
        `<w:tbl><w:tr>${cell('a')}${cell('b')}</w:tr><w:tr>${cell('c')}</w:tr></w:tbl>` +
        p(`<w:bookmarkStart w:name="end"/>${run('After')}`),
    );
    expect(result.plainText).toBe('Title\na | b\nc\nAfter');
    expect(result.nodes.map((node) => [node.id, node.kind, node.level])).toEqual([
      ['p:0', 'heading', 2],
      ['t:0', 'table', undefined],
      ['p:2', 'paragraph', undefined],
    ]);
    expect(result.nodes[2]?.location).toMatchObject({ kind: 'bookmark', value: 'end' });
    expect(result).toMatchObject({ headingCount: 1, tableCount: 1, extractorVersion: 2 });
  });

  it('returns no text for an empty body and rejects a non-DOCX archive', async () => {
    expect((await analyze('')).plainText).toBe('');
    const zip = await new JSZip().file('other.txt', 'x').generateAsync({ type: 'nodebuffer' });
    await expect(extractDocumentAnalysis(zip)).rejects.toThrow('Not a DOCX');
    await expect(extractDocumentAnalysis(Buffer.from('not a zip'))).rejects.toThrow();
  });
});

describe('what the AI needs to change a document', () => {
  it('describes formatting, objects and styles', async () => {
    const run = (text: string, props = '') =>
      `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t>${text}</w:t></w:r>`;
    const picture =
      '<w:r><w:drawing><wp:inline><wp:docPr id="1" name="P" descr="Logo"/><a:graphic><a:graphicData><pic:pic/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<w:document xmlns:w="w" xmlns:wp="wp" xmlns:a="a" xmlns:pic="pic"><w:body>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('Bold line', '<w:b/>')}</w:p>
        <w:p>${run('Partly ', '<w:b w:val="0"/>')}${run('bold', '<w:b/>')}</w:p>
        <w:p>${picture}</w:p>
        <w:p><w:pPr><w:pStyle w:val="Quote"/><w:numPr/></w:pPr>${run('Item')}</w:p>
        <w:tbl><w:tr><w:tc><w:p>${picture}</w:p></w:tc></w:tr></w:tbl>
      </w:body></w:document>`,
    );
    zip.file(
      'word/styles.xml',
      '<w:styles xmlns:w="w"><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style><w:style w:type="character" w:styleId="S"><w:name w:val="Strong"/></w:style></w:styles>',
    );
    const analysis = await extractDocumentAnalysis(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(analysis.nodes.map((node) => node.format)).toEqual([
      'center, bold',
      undefined,
      'style Quote, list',
      undefined,
    ]);
    expect(analysis.objects).toEqual([
      { after: 2, kind: 'picture', name: 'Logo' },
      { after: 4, kind: 'picture', name: 'Logo' },
    ]);
    expect(analysis.styles).toEqual(['Quote']);
  });
});
