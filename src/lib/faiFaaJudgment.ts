export interface FaiFaaRow {
  id: string;
  item: string;
  dimension: string;
  plusTol: string;
  minusTol: string;
  cavity: string;
  quantity: string;
  results: string;
}

export type FaiFaaStatus = 'OK' | 'NG' | 'INCOMPLETE' | 'INVALID' | 'REFERENCE';

export function blankFaiFaaRow(item: number): FaiFaaRow {
  return { id: crypto.randomUUID(), item: String(item), dimension: '', plusTol: '', minusTol: '', cavity: '1', quantity: '5', results: '' };
}

export function normalizeNumber(value: string): number | null {
  const text = value.normalize('NFKC').trim().replace(/[−–—]/g, '-').replace(/,/g, '');
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function splitMeasurements(raw: string): string[] {
  return raw.trim() ? raw.trim().split(/[,，、;；\t\r\n]+/).map((value) => value.trim()).filter(Boolean) : [];
}

export function judgeFaiFaaRow(row: FaiFaaRow): { status: FaiFaaStatus; lower: number | null; upper: number | null; values: string[]; badIndexes: number[]; message: string } {
  const values = splitMeasurements(row.results);
  const incomplete = (message: string) => ({ status: 'INCOMPLETE' as const, lower: null, upper: null, values, badIndexes: [], message });
  if (!row.dimension.trim()) return incomplete('請輸入尺寸／規格');
  if (/^[（(].+[)）]$/.test(row.dimension.trim())) return { status: 'REFERENCE', lower: null, upper: null, values, badIndexes: [], message: '參考尺寸，不做判定' };
  const quantity = normalizeNumber(row.quantity);
  if (quantity === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    return { status: 'INVALID', lower: null, upper: null, values, badIndexes: [], message: '尺寸、公差或測試數量格式有誤' };
  }
  let lower: number | null;
  let upper: number | null;
  if (!row.plusTol.trim() && !row.minusTol.trim()) {
    const parsed = parseAndComputeSpec(row.dimension, null);
    if (parsed.lsl === null && parsed.usl === null) return incomplete('請輸入正負公差，或在尺寸欄輸入完整公差規格');
    lower = parsed.lsl;
    upper = parsed.usl;
  } else {
    if (!row.plusTol.trim() || !row.minusTol.trim()) return incomplete('請輸入正負公差');
    const dimensionText = row.dimension.normalize('NFKC').trim().replace(/^[ØΦ⌀R]\s*/i, '').replace(/\s*(?:mm|°|度)$/i, '').trim();
    const nominal = normalizeNumber(dimensionText);
    const plus = normalizeNumber(row.plusTol);
    const minus = normalizeNumber(row.minusTol);
    if (nominal === null || plus === null || minus === null || plus < 0 || minus > 0) {
      return { status: 'INVALID', lower: null, upper: null, values, badIndexes: [], message: '尺寸、公差或測試數量格式有誤' };
    }
    lower = Number((nominal + minus).toPrecision(15));
    upper = Number((nominal + plus).toPrecision(15));
  }
  if (values.length > quantity) return { status: 'INVALID', lower, upper, values, badIndexes: [], message: `量測值多於 ${quantity} 筆` };
  const badIndexes: number[] = [];
  let invalid = false;
  values.forEach((value, index) => {
    const number = normalizeNumber(value);
    if (number === null) invalid = true;
    else if ((lower !== null && number < lower) || (upper !== null && number > upper)) badIndexes.push(index);
  });
  if (invalid) return { status: 'INVALID', lower, upper, values, badIndexes, message: '量測值包含非數字' };
  if (badIndexes.length) return { status: 'NG', lower, upper, values, badIndexes, message: `${badIndexes.length} 筆超出上下限` };
  if (values.length < quantity) return { status: 'INCOMPLETE', lower, upper, values, badIndexes, message: `尚需 ${quantity - values.length} 筆量測值` };
  return { status: 'OK', lower, upper, values, badIndexes, message: '全部合格' };
}
import { parseAndComputeSpec } from '@/lib/measurementJudgment';
