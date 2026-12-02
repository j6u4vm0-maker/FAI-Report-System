export function wordTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) => match[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
}

export function wordRows(xml: string): string[][] {
  return [...xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map((match) =>
    [...match[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map((cell) => cell[0]));
}

export function read007cMeasurements(xml: string) {
  const cells: Array<{ no: number; sample: number; column: number; text: string; xml: string }> = [];
  let current: { no: number; start: number; row: number } | undefined;
  for (const row of wordRows(xml)) {
    if (row.length !== 8) { current = undefined; continue; }
    const number = wordTexts(row[0]);
    if (/^\d+$/.test(number[0] ?? '')) {
      current = { no: Number(number[0]), start: number.length >= 3 ? Number(number[2].split('–')[0]) : 1, row: 0 };
    }
    if (!current) continue;
    for (let column = 0; column < 5; column++) cells.push({
      no: current.no, sample: current.start + current.row, column,
      text: wordTexts(row[column + 3]).join('\n'), xml: row[column + 3],
    });
    current.row++;
    if (current.row === 4) current = undefined;
  }
  return cells;
}
