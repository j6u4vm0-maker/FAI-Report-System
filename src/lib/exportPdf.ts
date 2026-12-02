export interface PdfPageInput {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * 將高解析度 JPEG 頁面陣列組裝為標準多頁 PDF 1.4 檔案（零外部相依）
 */
export function buildPdfFromJpegPages(pages: PdfPageInput[]): Buffer {
  const objects: Array<{ id: number; buf: Buffer }> = [];

  const addObj = (content: Buffer | string): number => {
    const id = objects.length + 1;
    objects.push({
      id,
      buf: Buffer.isBuffer(content) ? content : Buffer.from(content, 'latin1'),
    });
    return id;
  };

  // Reserve 1: Catalog, 2: Pages
  addObj('');
  addObj('');

  const pageIds: number[] = [];

  for (const page of pages) {
    const jpg = page.data;
    const widthPx = Math.max(1, Math.round(page.width || 1200));
    const heightPx = Math.max(1, Math.round(page.height || 1697));
    const isLandscape = widthPx > heightPx;
    const pageW = isLandscape ? 841.89 : 595.28;
    const pageH = isLandscape ? 595.28 : 841.89;

    const margin = 16;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = Math.min(availW / widthPx, availH / heightPx);
    const drawW = (widthPx * scale).toFixed(2);
    const drawH = (heightPx * scale).toFixed(2);
    const drawX = ((pageW - widthPx * scale) / 2).toFixed(2);
    const drawY = ((pageH - heightPx * scale) / 2).toFixed(2);

    const imgHeader = Buffer.from(
      `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`,
      'latin1'
    );
    const imgFooter = Buffer.from('\nendstream', 'latin1');
    const imgObjId = addObj(Buffer.concat([imgHeader, jpg, imgFooter]));

    const contentStream = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im1 Do\nQ\n`;
    const contentObjId = addObj(
      `<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`
    );

    const pageObjId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im1 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
    pageIds.push(pageObjId);
  }

  objects[0].buf = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1');
  objects[1].buf = Buffer.from(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    'latin1'
  );

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let offset = chunks[0].length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const head = Buffer.from(`${obj.id} 0 obj\n`, 'latin1');
    const foot = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(head, obj.buf, foot);
    offset += head.length + obj.buf.length + foot.length;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));

  return Buffer.concat(chunks);
}
