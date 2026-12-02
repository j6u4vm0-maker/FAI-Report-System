import { normalizeGridSampleCount } from '@/lib/sampleGrid';

// A sample count is explicit. Measurement Q'TY and mold cavities are different fields.
const label = '(?:樣品數量?|樣本數量?|抽樣數量?|送樣數量?|sample\\s*(?:quantity|q\\s*[\u0027’]?\\s*ty\\.?|count|size))';
const separator = '[\\s:/／()]*';
const unit = '(?:pcs?\\.?|pieces?|samples?|件|個|只|支|顆|粒)?';
const labels = new RegExp(`^${separator}(?:${label}${separator})+$`, 'i');
const inline = new RegExp(`^${separator}(?:${label}${separator})+([0-9]+)\\s*${unit}\\s*$`, 'i');
const valuePattern = new RegExp(`^([0-9]+)\\s*${unit}\\s*$`, 'i');

export function readWordSampleCount(tables: { rows: string[][] }[], paragraphs: string[] = []) {
  const candidates = new Set<number>();
  const normalize = (value: string) => value.normalize('NFKC').trim();
  const add = (match: RegExpMatchArray | null) => {
    if (match) candidates.add(Number(match[1]));
  };
  for (const paragraph of paragraphs) add(normalize(paragraph).match(inline));
  for (const { rows } of tables) {
    for (const row of rows) {
      const cells = row.map(normalize);
      cells.forEach((cell, index) => {
        add(cell.match(inline));
        if (labels.test(cell)) add((cells[index + 1] ?? '').match(valuePattern));
      });
    }
  }
  if (!candidates.size) return { message: 'Word 未找到明確的樣品數，可直接輸入或帶入模穴數。' };
  if (candidates.size > 1) return { message: 'Word 有不同的樣品數，請核對本案號後直接輸入。' };
  const sampleCount = normalizeGridSampleCount([...candidates][0]);
  return sampleCount === undefined
    ? { message: 'Word 的樣品數無法使用，請核對後輸入正整數。' }
    : { sampleCount };
}
