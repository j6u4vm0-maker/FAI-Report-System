import type { DimensionItem } from '@/types/fai';

export type EntryFlowMode = 'byDimension' | 'byPiece';

interface NavTarget {
  el: HTMLElement;
  item: number;
  col: number;
  sample: number;
  sub: number;
}

export function parseClipboardMatrix(text: string): string[][] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((line) => line.split('\t'));
}

export function applyMatrixPasteToItems(
  items: readonly DimensionItem[],
  startItemIndex: number,
  column: number,
  startSample: number,
  matrix: readonly string[][],
  flowMode: EntryFlowMode,
  writer: (samples: readonly string[], column: number, row: number, value: string) => string[],
): DimensionItem[] {
  const maxWidth = Math.max(0, ...matrix.map((row) => row.length));
  if (!matrix.length || maxWidth === 0) return [...items];

  const isSingleRow = matrix.length === 1;
  const isSingleCol = matrix.length > 1 && maxWidth === 1;
  const next = items.map((item) => ({ ...item }));

  if (isSingleRow) {
    const target = next[startItemIndex];
    if (!target) return next;
    let samples = target.samples;
    matrix[0].forEach((val, offset) => {
      samples = writer(samples, column, startSample + offset, val.trim());
    });
    target.samples = samples;
    return next;
  }

  if (isSingleCol && flowMode === 'byDimension') {
    const target = next[startItemIndex];
    if (!target) return next;
    let samples = target.samples;
    matrix.forEach((rowCells, offset) => {
      samples = writer(samples, column, startSample + offset, (rowCells[0] ?? '').trim());
    });
    target.samples = samples;
    return next;
  }

  matrix.forEach((rowCells, itemOffset) => {
    const target = next[startItemIndex + itemOffset];
    if (!target) return;
    let samples = target.samples;
    rowCells.forEach((val, sampleOffset) => {
      samples = writer(samples, column, startSample + sampleOffset, val.trim());
    });
    target.samples = samples;
  });
  return next;
}

function canMoveHorizontally(target: HTMLElement, direction: 'left' | 'right'): boolean {
  if (!(target instanceof HTMLInputElement)) return true;
  const len = target.value.length;
  if (len === 0) return true;
  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? 0;
  if (start === 0 && end === len) return true;
  return direction === 'left' ? start === 0 && end === 0 : start === len && end === len;
}

function readNavTargets(container: HTMLElement): NavTarget[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-nav-item]:not(:disabled)'));
  return nodes.map((el) => ({
    el,
    item: Number(el.dataset.navItem ?? 0),
    col: Number(el.dataset.navCol ?? 0),
    sample: Number(el.dataset.navSample ?? 0),
    sub: Number(el.dataset.navSub ?? 0),
  }));
}

function focusElement(el: HTMLElement): void {
  el.focus();
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (el instanceof HTMLInputElement) el.select();
}

function findRectNeighbor(
  targets: readonly NavTarget[],
  current: HTMLElement,
  direction: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const curCx = curRect.left + curRect.width / 2;
  const curCy = curRect.top + curRect.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of targets) {
    if (candidate.el === current) continue;
    const rect = candidate.el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = cx - curCx;
    const dy = cy - curCy;

    if (direction === 'ArrowUp' && dy >= -4) continue;
    if (direction === 'ArrowDown' && dy <= 4) continue;
    if (direction === 'ArrowLeft' && dx >= -4) continue;
    if (direction === 'ArrowRight' && dx <= 4) continue;

    // 主方向距離優先，次軸偏移加權懲罰，讓上下保持同欄、左右保持同行。
    const score =
      direction === 'ArrowUp' || direction === 'ArrowDown'
        ? Math.abs(dy) + Math.abs(dx) * 3.5
        : Math.abs(dx) + Math.abs(dy) * 3.5;

    if (score < bestScore) {
      bestScore = score;
      best = candidate.el;
    }
  }
  return best;
}

export function navigateMeasurementCell(
  container: HTMLElement | null,
  current: HTMLElement,
  event: React.KeyboardEvent<HTMLElement>,
  flowMode: EntryFlowMode,
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return false;
  const key = event.key;

  if (key === 'ArrowLeft' && !canMoveHorizontally(current, 'left')) return false;
  if (key === 'ArrowRight' && !canMoveHorizontally(current, 'right')) return false;

  if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
    if (!container) return false;
    const targets = readNavTargets(container);
    const neighbor = findRectNeighbor(targets, current, key);
    if (!neighbor) return false;
    event.preventDefault();
    focusElement(neighbor);
    return true;
  }

  if (key !== 'Enter' && key !== 'Tab') return false;
  if (!container) return false;
  const ordered = readNavTargets(container).sort((a, b) => {
    if (a.col !== b.col) return a.col - b.col;
    if (flowMode === 'byPiece') {
      if (a.sample !== b.sample) return a.sample - b.sample;
      if (a.item !== b.item) return a.item - b.item;
      return a.sub - b.sub;
    }
    if (a.item !== b.item) return a.item - b.item;
    if (a.sample !== b.sample) return a.sample - b.sample;
    return a.sub - b.sub;
  });
  const index = ordered.findIndex((entry) => entry.el === current);
  if (index < 0) return false;
  const next = ordered[index + (event.shiftKey ? -1 : 1)];
  if (!next) return false;
  event.preventDefault();
  focusElement(next.el);
  return true;
}
