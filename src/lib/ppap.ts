export interface PpapItem { id: string; no: number; page: number; x: number; y: number; spec: string; tool: string; cavity: string; samples: string[] }
export interface PpapDocument {
  id: string; partId: string; partName: string; name: string; version: number; createdAt: string;
  drawingNo: string; revisionCode: string; drawingPages: string[]; items: PpapItem[];
  reportNo: string; testDate: string; standardDate: string; conditions: string; judgmentStandard: string;
  equipment: string; componentName: string; supplier: string; division: string; designChange: string;
  engineeringChange: string; signature: string; position: string; signedDate: string;
}

export function newPpapId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `ppap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export function newPpapDocument(part: { id: string; partName: string; drawingNo: string }): PpapDocument {
  return { id: newPpapId(), partId: part.id, partName: part.partName, name: 'PPAP 尺寸量測報告', version: 1,
    createdAt: new Date().toISOString(), drawingNo: part.drawingNo, revisionCode: '', drawingPages: [], items: [],
    reportNo: '', testDate: '', standardDate: '', conditions: '無 / N/A', judgmentStandard: '', equipment: '',
    componentName: '', supplier: '健和興端子股份有限公司 / KST', division: 'Q.C.', designChange: 'N/A',
    engineeringChange: 'N/A', signature: '', position: 'Q.C.', signedDate: '' };
}
