import type { FaiDatabase } from '@/types/fai';

export function generalToleranceCatalogIssue(previous: FaiDatabase, next: FaiDatabase): string | undefined {
  const presets = next.settings.generalTolerancePresets;
  if (!presets.length) return '請至少保留一套一般公差規則。';
  const ids = new Set(presets.map((preset) => preset.id));
  if (ids.size !== presets.length) return '一般公差規則代號不可重複。';
  const removed = new Set(previous.settings.generalTolerancePresets.filter((preset) => !ids.has(preset.id)).map((preset) => preset.id));
  for (const part of next.parts) {
    for (const revision of part.revisions) {
      if (removed.has(revision.generalTolPresetId)) {
        return `「${part.partName}／${revision.revCode}」仍使用這套公差規則，請先更換規則並儲存。`;
      }
    }
  }
}
