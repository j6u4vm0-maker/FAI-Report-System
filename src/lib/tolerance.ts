import type {
  GeneralTolerancePreset,
  ParsedTolerance,
  ToolDefinition,
} from '@/types/fai';

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function getToolDecimals(toolCode: string, tools: ToolDefinition[]): number {
  const found = tools.find((t) => t.code === toolCode);
  if (found && found.decimals !== undefined) {
    return Number(found.decimals);
  }
  if (found && /投影機|Projection/i.test(found.name)) {
    return 3;
  }
  return toolCode === 'F' || toolCode === 'P' ? 3 : 2;
}

export function formatSampleByTool(
  valStr: string | null | undefined,
  toolCode: string,
  tools: ToolDefinition[]
): string {
  if (valStr === null || valStr === undefined) return '';
  const trimmed = String(valStr).trim();
  if (!trimmed) return '';
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return trimmed;
  const [prefix, fraction = ''] = trimmed.split('.');
  const whole = /^[+-]?$/.test(prefix) ? prefix + '0' : prefix;
  const decimals = Math.max(0, Math.min(4, getToolDecimals(toolCode, tools)));
  if (fraction.length > decimals) return trimmed;
  return decimals ? `${whole}.${fraction.padEnd(decimals, '0')}` : whole;
}

export function lookupGeneralTolerance(
  nominal: number | null,
  preset: GeneralTolerancePreset | null | undefined
): number {
  if (!preset || nominal === null || Number.isNaN(nominal)) return 0;
  if (preset.mode === 'single') {
    return Number(preset.singleValue) || 0;
  }
  const absNom = Math.abs(nominal);
  for (const range of preset.ranges || []) {
    if (absNom > range.min && absNom <= range.max) {
      return Number(range.tol) || 0;
    }
    if (range.min === 0 && absNom >= 0 && absNom <= range.max) {
      return Number(range.tol) || 0;
    }
  }
  return Number(preset.singleValue) || 0;
}

function emptySpec(raw: string, tolType: 'none' | 'visual' | 'reference' | 'custom', label: string): ParsedTolerance {
  return {
    raw,
    displaySpec: raw,
    nominal: null,
    plusTol: null,
    minusTol: null,
    lsl: null,
    usl: null,
    tolType,
    tolTypeLabel: label,
  };
}

export function parseLegacySpec(
  rawSpec: string,
  gtPreset: GeneralTolerancePreset | null | undefined
): ParsedTolerance {
  const str = String(rawSpec || '').trim();
  if (!str) return emptySpec('', 'none', '未輸入');
  if (/^[（(].*[)）]$/.test(str)) return emptySpec(str, 'reference', '參考尺寸 (不做判定)');

  const norm = str
    .replace(/＋/g, '+')
    .replace(/－/g, '-')
    .replace(/\+\/-|\+-|-\+/g, '±')
    .replace(/，/g, ',')
    .replace(/～/g, '~');

  if (!/\d/.test(norm)) return emptySpec(str, 'visual', '外觀/定性判定');

  const cleaned = norm.replace(/^\d+\s*-\s*(?=[ØΦR\d])/i, '');
  const isAngle = /[°度]/.test(cleaned);
  const unitSuffix = isAngle ? '°' : '';

  const symMatch = cleaned.match(/([ØΦR]?\s*)(\d+(?:\.\d+)?)\s*[°度]?\s*±\s*(\d+(?:\.\d+)?)\s*[°度]?/i);
  if (symMatch) {
    const nominal = parseFloat(symMatch[2]);
    const tol = parseFloat(symMatch[3]);
    return {
      raw: str,
      displaySpec: str,
      nominal,
      plusTol: tol,
      minusTol: tol,
      lsl: round4(nominal - tol),
      usl: round4(nominal + tol),
      tolType: 'symmetric',
      tolTypeLabel: `${isAngle ? '角度' : ''}±對稱公差 (±${tol}${unitSuffix})`,
    };
  }

  const asymMatch = cleaned.match(
    /([ØΦR]?\s*)(\d+(?:\.\d+)?)\s*[°度]?\s*([+-]\s*\d+(?:\.\d+)?|\b0\b)\s*[°度]?\s*\/\s*([+-]?\s*\d+(?:\.\d+)?)\s*[°度]?/i
  );
  if (asymMatch) {
    const nominal = parseFloat(asymMatch[2]);
    const t1Str = asymMatch[3].replace(/\s+/g, '');
    const t2Str = asymMatch[4].replace(/\s+/g, '');
    const v1 = parseFloat(t1Str);
    const v2 = parseFloat(t2Str);
    const minusTol = t1Str.startsWith('-') ? Math.abs(v1) : Math.abs(v2);
    const plusTol = t1Str.startsWith('-') ? Math.abs(v2) : Math.abs(v1);
    return {
      raw: str,
      displaySpec: str,
      nominal,
      plusTol,
      minusTol,
      lsl: round4(nominal - minusTol),
      usl: round4(nominal + plusTol),
      tolType: 'unilateral_pair',
      tolTypeLabel:
        plusTol === 0 || minusTol === 0
          ? `${isAngle ? '角度' : ''}單邊公差 (+${plusTol}${unitSuffix}/-${minusTol}${unitSuffix})`
          : `${isAngle ? '角度' : ''}雙邊非對稱 (+${plusTol}${unitSuffix}/-${minusTol}${unitSuffix})`,
    };
  }

  const singleUniMatch = cleaned.match(
    /([ØΦR]?\s*)(\d+(?:\.\d+)?)\s*[°度]?\s+([+-]\d+(?:\.\d+)?)\s*[°度]?(?!\s*\/)/i
  );
  if (singleUniMatch) {
    const nominal = parseFloat(singleUniMatch[2]);
    const delta = parseFloat(singleUniMatch[3]);
    const plusTol = delta > 0 ? delta : 0;
    const minusTol = delta < 0 ? Math.abs(delta) : 0;
    const suffix = delta > 0 ? `+${plusTol}/-0` : `+0/-${minusTol}`;
    return {
      raw: str,
      displaySpec: `${str} (${suffix})`,
      nominal,
      plusTol,
      minusTol,
      lsl: round4(nominal - minusTol),
      usl: round4(nominal + plusTol),
      tolType: 'unilateral_single',
      tolTypeLabel: `單邊公差 (${suffix})`,
    };
  }

  const minMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[°度]?\s*(?:MIN|以上|≥)/i) || cleaned.match(/(?:≥|>=)\s*(\d+(?:\.\d+)?)/);
  if (minMatch) {
    const val = parseFloat(minMatch[1]);
    return {
      raw: str,
      displaySpec: str,
      nominal: val,
      plusTol: null,
      minusTol: 0,
      lsl: val,
      usl: null,
      tolType: 'min_limit',
      tolTypeLabel: `下限規格 (≥${val}${unitSuffix})`,
    };
  }

  const maxMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[°度]?\s*(?:MAX|以下|≤)/i) || cleaned.match(/(?:≤|<=|不可大於)\s*(\d+(?:\.\d+)?)/);
  if (maxMatch) {
    const val = parseFloat(maxMatch[1]);
    return {
      raw: str,
      displaySpec: str,
      nominal: val,
      plusTol: 0,
      minusTol: val,
      lsl: 0,
      usl: val,
      tolType: 'max_limit',
      tolTypeLabel: `上限規格 (≤${val}${unitSuffix})`,
    };
  }

  const basicAngleMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*[°度]$/i);
  if (basicAngleMatch) {
    const nominal = parseFloat(basicAngleMatch[1]);
    const aTol = gtPreset?.angleTol !== undefined ? Number(gtPreset.angleTol) : 0.5;
    return {
      raw: str,
      displaySpec: `${nominal}°±${aTol}°`,
      nominal,
      plusTol: aTol,
      minusTol: aTol,
      lsl: round4(nominal - aTol),
      usl: round4(nominal + aTol),
      tolType: 'general_angle_tol',
      tolTypeLabel: `未註明角度→套用角度一般公差 (±${aTol}°)`,
    };
  }

  const basicMatch = cleaned.match(/^([ØΦR]?\s*)(\d+(?:\.\d+)?)$/i);
  if (basicMatch) {
    const nominal = parseFloat(basicMatch[2]);
    const gTol = lookupGeneralTolerance(nominal, gtPreset);
    return {
      raw: str,
      displaySpec: `${str}±${gTol.toFixed(2)}`,
      nominal,
      plusTol: gTol,
      minusTol: gTol,
      lsl: round4(nominal - gTol),
      usl: round4(nominal + gTol),
      tolType: 'general_tol',
      tolTypeLabel: `未註明→自動套用一般公差 (±${gTol.toFixed(2)})`,
    };
  }

  return emptySpec(str, 'custom', '自訂文字規格');
}

export type SampleJudgment = 'EMPTY' | 'OK' | 'NG';

export function evaluateLegacySample(
  valStr: string | null | undefined,
  lsl: number | null,
  usl: number | null
): SampleJudgment {
  if (valStr === null || valStr === undefined || String(valStr).trim() === '') return 'EMPTY';
  const s = String(valStr).trim().toUpperCase();
  if (s === 'NG' || s === 'NOT OK') return 'NG';
  if (s === 'OK' || s.includes('GO')) return 'OK';
  const num = parseFloat(s);
  if (!Number.isNaN(num)) {
    if (lsl !== null && num < lsl) return 'NG';
    if (usl !== null && num > usl) return 'NG';
    return 'OK';
  }
  return 'OK';
}
