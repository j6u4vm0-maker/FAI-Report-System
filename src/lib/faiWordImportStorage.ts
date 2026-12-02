import { randomUUID } from 'node:crypto';
import { appendDrawingStandard, ensureSeparatedDatabase, readDrawingDatabase, StandardInputError } from '@/lib/dbService';
import { getCurrentEcSymbolLabel } from '@/lib/ecSymbolUtils';
import { WORD_STANDARD_IMPORT, wordPartIdentity, type WordFaiPreview } from '@/lib/faiWordImport';
import { buildNewPart, getRevisionNumber } from '@/lib/partActions';
import { prisma } from '@/lib/prisma';
import { createDefaultAppearanceItem } from '@/lib/reportLayout';
import type { DimensionItem, Revision } from '@/types/fai';

export interface WordFaiConfirmation extends WordFaiPreview {
  kind: typeof WORD_STANDARD_IMPORT;
  id: string;
  partId?: string;
  presetId: string;
}

export interface WordStandardResult {
  partId: string;
  partName: string;
  revisionId: string;
  revisionCode: string;
}

const shortText = (value: unknown, max = 500): value is string => typeof value === 'string' && value.length <= max;

export function checkedWordConfirmation(value: WordFaiConfirmation): WordFaiConfirmation {
  const invalid = () => new StandardInputError('請重新整理系統，再預覽要建立圖面檢驗標準的 Word 檔。');
  if (!value || value.kind !== WORD_STANDARD_IMPORT || typeof value.id !== 'string'
      || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value.id)) throw invalid();
  if (!shortText(value.partName, 100) || !value.partName.trim() || !shortText(value.drawingNo, 100) || !value.drawingNo.trim()
      || !shortText(value.presetId) || (value.partId !== undefined && !shortText(value.partId))) throw invalid();
  if (value.moldNo !== undefined && !shortText(value.moldNo, 100)) throw invalid();
  if (value.moldCave !== undefined && !shortText(value.moldCave, 100)) {
    throw new StandardInputError('模穴數最多 100 個字元。');
  }
  if (value.molds !== undefined && (!Array.isArray(value.molds) || value.molds.length > 20
      || !value.molds.every((mold) => mold && shortText(mold.id, 100) && shortText(mold.moldNo, 100) && shortText(mold.moldCave, 100)))) throw invalid();
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > 300
      || !value.items.every((item) => item && [item.label, item.spec, item.originalSpec, item.tool].every((field) => shortText(field))
        && (item.isKey === undefined || typeof item.isKey === 'boolean')
        && item.label.trim() && (item.spec.trim() || item.imageOnlySpec === true && item.originalSpec.includes('[Image]')))) throw invalid();
  if (new Set(value.items.map((item) => item.label)).size !== value.items.length) throw invalid();
  const validNums = (nums: unknown): nums is string[] => Array.isArray(nums) && nums.length <= 100
    && nums.every((num) => typeof num === 'string' && /^\d{1,3}$/.test(num));
  if (value.currentEcNums !== undefined && !validNums(value.currentEcNums)) throw invalid();
  for (const item of value.items) {
    if (item.marks && (!shortText(item.marks.revSymbol) || !validNums(item.marks.ecNums) || typeof item.marks.isChanged !== 'boolean')) throw invalid();
    if (!item.change) continue;
    const { previousSpec, symbol, note } = item.change;
    if (!shortText(previousSpec) || !previousSpec.trim() || !shortText(symbol, 3) || !/^\d{0,3}$/.test(symbol) || !shortText(note)) throw invalid();
    if (item.change.previousTool !== undefined && !shortText(item.change.previousTool)) throw invalid();
  }
  return value;
}

export async function createWordFaiImport(input: WordFaiConfirmation): Promise<WordStandardResult> {
  await ensureSeparatedDatabase();
  return prisma.$transaction(async (tx) => {
    // Claim the write lock before reading standards. The preview ID also makes confirmation retryable.
    await tx.$executeRaw`UPDATE FaiStandardVersion SET version = version + 1 WHERE id = 1
      AND NOT EXISTS (SELECT 1 FROM Revision WHERE id = ${input.id})`;
    const [saved] = await tx.$queryRaw<WordStandardResult[]>`
      SELECT r.id AS revisionId, r.partId, p.partName, r.revCode AS revisionCode
      FROM Revision r JOIN Part p ON p.id = r.partId WHERE r.id = ${input.id}`;
    if (saved) return saved;
    const db = await readDrawingDatabase(tx, false);
    const existing = db.parts.find((part) => wordPartIdentity(part.partName) === wordPartIdentity(input.partName));
    if (existing?.id !== input.partId) throw new StandardInputError('品名資料已變更，請重新預覽。');
    if (existing && wordPartIdentity(existing.drawingNo) !== wordPartIdentity(input.drawingNo)) {
      throw new StandardInputError('Word 圖號與此品名目前的圖號不同，請先核對。');
    }
    if (db.settings.generalTolerancePresets.length && !db.settings.generalTolerancePresets.some((preset) => preset.id === input.presetId)) {
      throw new StandardInputError('所選一般公差已變更，請重新預覽。');
    }
    const tools = new Set(db.settings.tools.map((tool) => tool.code));
    const unknownTool = input.items.find((item) => !tools.has(item.tool)
      && !(item.imageOnlySpec === true && item.originalSpec.includes('[Image]') && item.tool === ''));
    if (unknownTool) throw new StandardInputError(`原項次 ${unknownTool.label} 請選擇有效的量具。`);
    const appearances = input.items.filter((item) => item.spec.trim() === '外觀');
    if (appearances.length > 1) throw new StandardInputError('外觀只能有一項。');
    const appearance = appearances[0];
    if (appearance && appearance.tool !== 'E') throw new StandardInputError('外觀請選擇 E 目視量具。');
    const appearanceItem = { ...createDefaultAppearanceItem(), samples: [] };
    const items: DimensionItem[] = [appearanceItem];
    const wordItemLabels: Record<string, string> = {};
    if (appearance) wordItemLabels[appearanceItem.id] = appearance.label;
    for (const source of input.items) {
      if (source === appearance) continue;
      const id = randomUUID();
      const change = source.change;
      items.push({
        id, no: items.length + 1, x: -10, y: -10, spec: source.spec.trim(), tool: source.tool,
        isKey: source.isKey === true, isChanged: source.marks?.isChanged ?? !!change,
        revSymbol: source.marks?.revSymbol ?? (change?.symbol ? '△' + change.symbol : ''),
        ecNums: source.marks?.ecNums ?? (change?.symbol ? [change.symbol] : []), samples: [],
        ...(change && { prevData: { spec: change.previousSpec.trim(), tool: change.previousTool ?? source.tool, samples: [], note: change.note } }),
      });
      wordItemLabels[id] = source.label;
    }

    const seed = buildNewPart({
      partName: input.partName, drawingNo: input.drawingNo, drawingUrl: '', generalTolPresetId: input.presetId,
    }, db.settings.defaultTool);
    const part = existing ? { ...existing } : { ...seed, id: randomUUID() };
    const ecSymbols = [...new Set(items.flatMap((item) => item.ecNums))].map((num) => ({
      num, isCurrentChange: input.currentEcNums?.includes(num) ?? true, ecnNo: '', date: '', note: '',
    }));
    const revisionCode = existing
      ? `Ver.${Math.max(existing.revisions.length, ...existing.revisions.map((entry) => getRevisionNumber(entry.revCode))) + 1}`
      : 'Ver.1';
    const revision: Revision = {
      ...seed.revisions[0], id: input.id, revCode: revisionCode, items, wordItemLabels, revNote: '由 Word 匯入',
      moldNo: input.molds ? input.molds.map((mold) => mold.moldNo.trim()).filter(Boolean).join(' / ') : input.moldNo?.trim(),
      moldCave: input.molds ? input.molds.map((mold) => mold.moldCave.trim()).filter(Boolean).join(' / ') : input.moldCave?.trim(),
      molds: input.molds?.map((mold) => ({ ...mold, moldNo: mold.moldNo.trim(), moldCave: mold.moldCave.trim() })),
      ecSymbols, activeRevSymbol: getCurrentEcSymbolLabel(ecSymbols),
      enabledToolCodes: [...new Set(items.map((item) => item.tool).filter((tool) => tools.has(tool)))],
    };
    part.activeRevisionId = revision.id;
    await appendDrawingStandard(tx, part, revision, !existing);
    return { partId: part.id, partName: part.partName, revisionId: revision.id, revisionCode };
  }, { timeout: 120_000 });
}
