import type { ParsedTolerance } from '@/types/fai';
import type { MeasurementJudgment } from '@/lib/measurementJudgment';

export type GaugeResult = '' | 'pass' | 'fail';
export interface PinGaugeSample {
  mode: 'pinGauge';
  go: GaugeResult;
  noGo: GaugeResult;
}
export interface PinGaugeNumbers { mode: 'pinGaugeNumbers'; go: string; noGo: string }
export function readPinGaugeNumbers(value: string): PinGaugeNumbers | null {
  if (!value || value.trimStart()[0] !== '{') return null;
  try {
    const data = JSON.parse(value);
    return data?.mode === 'pinGaugeNumbers' && typeof data.go === 'string' && typeof data.noGo === 'string' ? data : null;
  } catch { return null; }
}

export function isPinGauge(tool: string): boolean {
  return tool.trim().toUpperCase() === 'P';
}

export function readPinGaugeSample(value: string): PinGaugeSample | null {
  if (!value || value.trimStart()[0] !== '{') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || (parsed as { mode?: unknown }).mode !== 'pinGauge') return null;
    const sample = parsed as Partial<PinGaugeSample>;
    const valid = (result: unknown): result is GaugeResult => result === '' || result === 'pass' || result === 'fail';
    if (!valid(sample.go) || !valid(sample.noGo)) return null;
    return { mode: 'pinGauge', go: sample.go, noGo: sample.noGo };
  } catch {
    return null;
  }
}

export function writePinGaugeSample(sample: PinGaugeSample): string {
  return JSON.stringify(sample);
}

export function getPinGaugeLimits(spec: ParsedTolerance): { go: number | null; noGo: number | null } {
  return { go: spec.lsl, noGo: spec.usl };
}

export function evaluatePinGaugeSample(value: string, spec: ParsedTolerance): MeasurementJudgment | null {
  const written = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*GO\s*[,，;；/\s]+\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*NO\s*[- ]?\s*GO\s*$/i.exec(value);
  const numbers = readPinGaugeNumbers(value) ?? (written ? { mode: 'pinGaugeNumbers' as const, go: written[1], noGo: written[2] } : null);
  if (numbers) {
    const go = numbers.go.trim();
    const noGo = numbers.noGo.trim();
    if (!go && !noGo) return 'EMPTY';
    const valid = (v: string) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v) && Number.isFinite(Number(v));
    if ((go && !valid(go)) || (noGo && !valid(noGo)) || spec.lsl === null || spec.usl === null) return 'INVALID';
    if ((go && Number(go) !== spec.lsl) || (noGo && Number(noGo) !== spec.usl)) return 'NG';
    if (!go || !noGo) return 'INVALID';
    return 'OK';
  }
  const sample = readPinGaugeSample(value);
  if (!sample) return null;
  if (!sample.go && !sample.noGo) return 'EMPTY';
  if (!sample.go || !sample.noGo) return 'INVALID';
  return sample.go === 'pass' && sample.noGo === 'fail' ? 'OK' : 'NG';
}

export function formatPinGaugeSample(value: string, spec: ParsedTolerance): string {
  const numbers = readPinGaugeNumbers(value);
  if (numbers) return `${numbers.go || '未填'} GO\n${numbers.noGo || '未填'} NO GO`;
  const sample = readPinGaugeSample(value);
  if (!sample) return value;
  const limits = getPinGaugeLimits(spec);
  const go = limits.go === null ? 'GO' : `${limits.go} GO`;
  const noGo = limits.noGo === null ? 'NO GO' : `${limits.noGo} NO GO`;
  const result = (state: GaugeResult) => state === 'pass' ? '通過 Pass' : state === 'fail' ? '不通過 Fail' : '未填';
  return `${go}: ${result(sample.go)}\n${noGo}: ${result(sample.noGo)}`;
}
