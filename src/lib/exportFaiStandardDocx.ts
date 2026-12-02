import { buildFai007cDocx } from '@/lib/exportFai007cDocx';
import type { GeneralTolerancePreset, Part, Revision, ToolDefinition } from '@/types/fai';

export function buildFaiStandardDocx(part: Part, revision: Revision, preset: GeneralTolerancePreset | null, tools?: ToolDefinition[]): Buffer {
  return buildFai007cDocx(part, revision, preset, tools);
}
