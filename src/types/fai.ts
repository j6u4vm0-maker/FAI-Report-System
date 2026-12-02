export interface ToolDefinition {
  code: string;
  name: string;
  decimals: number;
}

export interface ToleranceRange {
  min: number;
  max: number;
  tol: number;
}

export interface GeneralTolerancePreset {
  id: string;
  name: string;
  mode: 'single' | 'range';
  singleValue: number;
  angleTol?: number;
  ranges: ToleranceRange[];
}

export interface SystemSettings {
  defaultTool: string;
  autoPinGaugeForDia: boolean;
  tools: ToolDefinition[];
  generalTolerancePresets: GeneralTolerancePreset[];
}

export interface BatchRecord {
  batchNo: string;
  date: string;
  sampleCount?: number;
  moldId?: string;
}

export interface MoldRecord {
  id: string;
  moldNo: string;
  moldCave: string;
}

export interface RevCircle {
  id: string;
  x: number;
  y: number;
  r: number;
  symbol: string;
  label: string;
  num: string;
}

export interface EcSymbolConfig {
  num: string;
  isCurrentChange: boolean;
  ecnNo: string;
  date: string;
  note: string;
}

export interface PreviousItemSnapshot {
  spec: string;
  tool: string;
  samples: string[];
  revSymbol?: string;
  note?: string;
}

export type SpecVersion = 'previous' | 'current';

export interface DimensionItem {
  id: string;
  no: number;
  x: number;
  y: number;
  spec: string;
  tool: string;
  isKey: boolean;
  revSymbol: string;
  isChanged: boolean;
  samples: string[];
  ecNums: string[];
  prevData?: PreviousItemSnapshot | null;
  importedSpecChange?: {
    previousSpec: string;
    symbol: string;
    note: string;
    batchVersions: (SpecVersion | '')[];
  };
}

export interface Revision {
  id: string;
  revCode: string;
  ecnNo: string;
  revDate: string;
  designer: string;
  revNote: string;
  activeRevSymbol: string;
  generalTolPresetId: string;
  drawingUrl: string;
  drawingRotation?: number;
  balloonScale?: number;
  batches: BatchRecord[];
  toolCodesByBatch?: Record<string, string[]>;
  enabledToolCodes?: string[];
  revCircles: RevCircle[];
  ecSymbols?: EcSymbolConfig[];
  standardCompleted?: boolean;
  wordItemLabels?: Record<string, string>;
  moldNo?: string;
  moldCave?: string;
  molds?: MoldRecord[];
  items: DimensionItem[];
}

export interface Part {
  id: string;
  partNo: string;
  partName: string;
  drawingNo: string;
  activeRevisionId: string;
  revisions: Revision[];
}

export interface FaiDatabase {
  storageVersion?: number;
  writeVersion?: number;
  accessRole?: 'admin' | 'operator';
  systemRelease?: string;
  settings: SystemSettings;
  parts: Part[];
}

export interface ReportSnapshot {
  judgmentVersion?: 2;
  wordImport?: {
    fileName: string;
    items: Record<string, { label: string; specification: string; change?: DimensionItem['importedSpecChange'] }>;
  };
  syncState?: {
    updatedAt: string;
    pendingItemIds: string[];
    removedItems: Omit<DimensionItem, 'samples'>[];
  };
  part: Omit<Part, 'revisions'>;
  revision: Omit<Revision, 'items' | 'batches' | 'toolCodesByBatch'> & {
    items: Omit<DimensionItem, 'samples'>[];
  };
  preset: GeneralTolerancePreset | null;
  tools: ToolDefinition[];
  history?: FaiHistoryEntry[];
  historyDeletedIds?: string[];
  historyNotes?: string;
  moldNo?: string;
  moldCave?: string;
  molds?: MoldRecord[];
}

export interface FaiHistoryEntry {
  id: string;
  faiNo: string;
  date: string;
  content: string;
  fileName: string;
  projectNo: string;
  inspector: string;
  confirmer: string;
  sampleSign: string;
}

export interface ReportMeasurements {
  moldCave?: string;
  batches: BatchRecord[];
  toolCodesByBatch: Record<string, string[]>;
  samplesByItem: Record<string, string[]>;
}

export interface ReportSummary {
  id: string;
  partId: string;
  revisionId: string;
  partName: string;
  revisionCode: string;
  name: string;
  kind: 'legacy' | 'report';
  status: 'draft' | 'completed' | 'archived';
  standardMissing?: boolean;
  createdAt: string;
}

export interface MeasurementReport extends ReportSummary {
  version: number;
  snapshot: ReportSnapshot;
  measurements: ReportMeasurements;
}

export type ToleranceType =
  | 'none'
  | 'visual'
  | 'symmetric'
  | 'unilateral_pair'
  | 'unilateral_single'
  | 'min_limit'
  | 'max_limit'
  | 'range'
  | 'general_angle_tol'
  | 'general_tol'
  | 'reference'
  | 'custom';

export interface ParsedTolerance {
  raw: string;
  nominal: number | null;
  plusTol: number | null;
  minusTol: number | null;
  lsl: number | null;
  usl: number | null;
  displaySpec: string;
  tolType: ToleranceType;
  tolTypeLabel: string;
}
