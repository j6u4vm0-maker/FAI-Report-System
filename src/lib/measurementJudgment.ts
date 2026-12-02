import { evaluateLegacySample, lookupGeneralTolerance, parseLegacySpec } from '@/lib/tolerance';
import type { GeneralTolerancePreset, ParsedTolerance, ToleranceType } from '@/types/fai';
import { evaluatePinGaugeSample, isPinGauge } from '@/lib/pinGauge';

const DECIMAL = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const SIGNED = `[+-]?${DECIMAL}`;
const OFFSET = `[+-]\\s*${DECIMAL}`;
const BOUND = `(?:${OFFSET}|0(?:\\.0+)?)`;
const NUMBER = new RegExp(`^${SIGNED}$`);
const displayNumber = new Intl.NumberFormat('en-US', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 15 });
const NOMINAL = `[ØΦ⌀R]?\\s*(${SIGNED})\\s*[°度]?`;
const SYMMETRIC = new RegExp(`^${NOMINAL}\\s*±\\s*(${DECIMAL})\\s*[°度]?$`, 'i');
const PAIR = new RegExp(`^${NOMINAL}(\\s*${OFFSET}|\\s+0(?:\\.0+)?)\\s*[°度]?\\s*/\\s*(${BOUND})\\s*[°度]?$`, 'i');
const SINGLE = new RegExp(`^${NOMINAL}\\s*(${OFFSET})\\s*[°度]?$`, 'i');
const BASIC = new RegExp(`^${NOMINAL}$`, 'i');
const MIN = new RegExp(`^(?:[≥]|>=)\\s*(${SIGNED})\\s*[°度]?$|^${NOMINAL}\\s*(?:MIN|以上|≥)$`, 'i');
const MAX = new RegExp(`^(?:[≤]|<=|不可大於)\\s*(${SIGNED})\\s*[°度]?$|^${NOMINAL}\\s*(?:MAX|以下|≤)$`, 'i');
const RANGE = new RegExp(`^(${SIGNED})\\s*[°度]?\\s*~\\s*(${SIGNED})\\s*[°度]?$`, 'i');

function normalize(text: string): string {
  return text.normalize('NFKC').replace(/−/g, '-').replace(/\u2300/g, 'Ø');
}

function parsed(raw: string, tolType: ToleranceType, tolTypeLabel: string, data: Partial<ParsedTolerance> = {}): ParsedTolerance {
  return { raw, displaySpec: raw, tolType, tolTypeLabel, nominal: null, plusTol: null, minusTol: null, lsl: null, usl: null, ...data };
}

export function parseAndComputeSpec(rawSpec: string, preset: GeneralTolerancePreset | null | undefined, legacy = false): ParsedTolerance {
  if (legacy) return parseLegacySpec(rawSpec, preset);
  const raw = rawSpec.trim();
  const unsupported = () => parsed(raw, 'custom', '無法判讀規格');
  if (!raw) return parsed(raw, 'none', '未輸入規格');
  const spec = normalize(raw);
  if (/^\(.+\)$/.test(spec)) return parsed(raw, 'reference', '參考尺寸（不做判定）');
  if (!/\d/.test(spec)) {
    return /[\p{L}]/u.test(spec) ? parsed(raw, 'visual', '外觀／定性判定') : unsupported();
  }
  const clean = spec
    .replace(/(?:\+\/-|\+-|-\+)/g, '±')
    .replace(/^\d+\s*(?:[x×]|-)\s*(?=[ØΦR\d])/i, '')
    .replace(/\s*mm$/i, '')
    .trim();
  const angle = /[°度]/.test(clean);
  const withOffsets = (nominal: number, lower: number, upper: number, kind: ToleranceType, label: string, displaySpec = raw) => {
    if (![nominal, lower, upper, nominal + lower, nominal + upper].every(Number.isFinite)) return unsupported();
    return parsed(raw, kind, label, {
      nominal, displaySpec, plusTol: upper, minusTol: -lower,
      lsl: Number((nominal + lower).toPrecision(15)), usl: Number((nominal + upper).toPrecision(15)),
    });
  };
  const symmetric = SYMMETRIC.exec(clean);
  if (symmetric) return withOffsets(Number(symmetric[1]), -Number(symmetric[2]), Number(symmetric[2]), 'symmetric', '± 對稱公差');
  const pair = PAIR.exec(clean);
  if (pair) {
    const first = Number(pair[2].replace(/\s/g, ''));
    const second = Number(pair[3].replace(/\s/g, ''));
    return withOffsets(Number(pair[1]), Math.min(first, second), Math.max(first, second), 'unilateral_pair', '上下公差');
  }
  const single = SINGLE.exec(clean);
  if (single) {
    const offset = Number(single[2].replace(/\s/g, ''));
    return withOffsets(Number(single[1]), Math.min(0, offset), Math.max(0, offset), 'unilateral_single', '單邊公差');
  }
  const min = MIN.exec(clean);
  const max = MAX.exec(clean);
  if (min || max) {
    const match = min ?? max!;
    const value = Number(match[1] ?? match[2]);
    if (!Number.isFinite(value)) return unsupported();
    return min ? parsed(raw, 'min_limit', '下限規格', { nominal: value, lsl: value })
      : parsed(raw, 'max_limit', '上限規格', { nominal: value, usl: value });
  }
  const range = RANGE.exec(clean);
  if (range) {
    const [lsl, usl] = [Number(range[1]), Number(range[2])];
    if (!Number.isFinite(lsl) || !Number.isFinite(usl) || lsl > usl) return unsupported();
    return parsed(raw, 'range', '上下限規格', { lsl, usl });
  }
  const basic = BASIC.exec(clean);
  if (basic && preset) {
    const nominal = Number(basic[1]);
    const tolerance = angle ? (preset.angleTol ?? 0.5) : lookupGeneralTolerance(nominal, preset);
    if (!Number.isFinite(tolerance) || tolerance < 0) return unsupported();
    const text = displayNumber.format(tolerance);
    const display = angle ? `${raw}±${text}°` : `${raw.replace(/\s*mm$/i, '')}±${text}${/mm$/i.test(raw) ? ' mm' : ''}`;
    return withOffsets(nominal, -tolerance, tolerance, angle ? 'general_angle_tol' : 'general_tol', '套用一般公差', display);
  }
  return unsupported();
}

export type MeasurementJudgment = 'EMPTY' | 'OK' | 'NG' | 'INVALID' | 'REFERENCE';

export function evaluateMeasurement(value: string, spec: ParsedTolerance, visualTool: boolean, legacy = false, tool = ''): MeasurementJudgment {
  if (isPinGauge(tool)) {
    const pinGaugeResult = evaluatePinGaugeSample(value, spec);
    if (pinGaugeResult) return pinGaugeResult;
  }
  if (legacy) return evaluateLegacySample(value, spec.lsl, spec.usl);
  const sample = normalize(value).trim().toUpperCase();
  if (!sample) return 'EMPTY';
  if (visualTool || spec.tolType === 'visual') {
    if (sample === 'OK' || sample === 'GO') return 'OK';
    if (['NG', 'NOT OK', 'NOGO', 'NO GO', 'NO-GO'].includes(sample)) return 'NG';
    return 'INVALID';
  }
  const number = Number(sample);
  if (!NUMBER.test(sample) || !Number.isFinite(number)) return 'INVALID';
  if (spec.tolType === 'reference') return 'REFERENCE';
  if (spec.lsl === null && spec.usl === null) return 'INVALID';
  if ((spec.lsl !== null && number < spec.lsl) || (spec.usl !== null && number > spec.usl)) return 'NG';
  return 'OK';
}
