import type { DimensionItem } from '@/types/fai';

export const MIN_BALLOON_SCALE = 0.5;
export const MAX_BALLOON_SCALE = 2.5;
export const BALLOON_SCALE_STEP = 0.1;

export function rotateDrawingItems(items: DimensionItem[], degrees: number): DimensionItem[] {
  if (degrees === 0) return items;
  return items.map((item) => {
    const { x, y } = item;
    if (x < 0 || y < 0) return item;
    if (degrees === 90) return { ...item, x: 100 - y, y: x };
    if (degrees === 180) return { ...item, x: 100 - x, y: 100 - y };
    if (degrees === 270) return { ...item, x: y, y: 100 - x };
    return item;
  });
}

export function clampBalloonScale(scale?: number): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return 1;
  const clamped = Math.min(MAX_BALLOON_SCALE, Math.max(MIN_BALLOON_SCALE, scale));
  return Math.round(clamped * 100) / 100;
}

export function stepBalloonScale(current: number, delta: number): number {
  return clampBalloonScale(Math.round((clampBalloonScale(current) + delta) * 10) / 10);
}

export function getBalloonMetrics(
  zoom: number,
  balloonScale?: number
): {
  scale: number;
  radius: number;
  fontSize: number;
  strokeBase: number;
} {
  const scale = clampBalloonScale(balloonScale);
  const baseRadius = Math.max(11, 13 * zoom);
  const baseFont = Math.max(10, 12 * zoom);
  const radius = Math.max(6, Math.round(baseRadius * scale * 10) / 10);
  const fontSize = Math.max(6, Math.round(baseFont * scale));
  const strokeBase = Math.max(1, zoom) * Math.max(0.75, scale);
  return { scale, radius, fontSize, strokeBase };
}

export interface RenderCanvasParams {
  canvas: HTMLCanvasElement;
  img: HTMLImageElement | null;
  imgLoaded: boolean;
  rotation: number;
  zoom: number;
  balloonScale?: number;
  items: DimensionItem[];
  selectedItemId: string | null;
}

export function renderDrawingToCanvas({
  canvas,
  img,
  imgLoaded,
  rotation,
  zoom,
  balloonScale,
  items,
  selectedItemId,
}: RenderCanvasParams): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rot = ((rotation % 360) + 360) % 360;
  const origW = imgLoaded && img ? img.naturalWidth : 1200;
  const origH = imgLoaded && img ? img.naturalHeight : 850;
  const baseW = rot === 90 || rot === 270 ? origH : origW;
  const baseH = rot === 90 || rot === 270 ? origW : origH;

  canvas.width = Math.round(baseW * zoom);
  canvas.height = Math.round(baseH * zoom);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (imgLoaded && img) {
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, (-origW * zoom) / 2, (-origH * zoom) / 2, origW * zoom, origH * zoom);
    ctx.restore();
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('尚未上傳工程圖面，請點擊上方「上傳/更換 PDF 圖面」', canvas.width / 2, canvas.height / 2);
  }

  const { radius, fontSize, strokeBase } = getBalloonMetrics(zoom, balloonScale);

  for (const item of items) {
    if (item.x < 0 || item.y < 0 || (item.no === 1 && item.spec.trim() === '外觀')) continue;
    const cx = (item.x / 100) * canvas.width;
    const cy = (item.y / 100) * canvas.height;
    const isSelected = item.id === selectedItemId;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? '#fef2f2' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = (isSelected ? 2.5 : 1.8) * strokeBase;
    ctx.strokeStyle = isSelected ? '#dc2626' : '#000000';
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#dc2626' : '#000000';
    ctx.font = `bold ${fontSize}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(item.no), cx, cy + 0.5);
    ctx.restore();
  }
}
