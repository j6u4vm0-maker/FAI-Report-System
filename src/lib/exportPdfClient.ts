import { renderDrawingToCanvas } from '@/lib/drawCanvas';
import type { Revision } from '@/types/fai';

export interface PdfDrawingPage {
  blob: Blob;
  width: number;
  height: number;
}

function loadDrawingImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入工程圖面圖片，請確認圖面檔案是否存在'));
    img.src = url;
  });
}

/**
 * 在瀏覽器離屏 Canvas 繪製純淨球標工程圖面（黑框白底圓圈，無標題列）並轉為高畫質 JPEG 頁面
 */
export async function renderBalloonDrawingPdfPage(rev: Revision): Promise<PdfDrawingPage> {
  const startedAt = performance.now();
  if (!rev.drawingUrl) {
    throw new Error('此版次尚未上傳工程圖面，請先上傳 PDF 或圖片後再匯出');
  }

  const img = await loadDrawingImage(rev.drawingUrl);
  const rotation = rev.drawingRotation || 0;
  const rot = ((rotation % 360) + 360) % 360;
  const baseW = rot === 90 || rot === 270 ? img.naturalHeight : img.naturalWidth;
  const baseH = rot === 90 || rot === 270 ? img.naturalWidth : img.naturalHeight;
  const longEdge = Math.max(baseW, baseH);
  const exportScale = longEdge > 3200 ? 3200 / longEdge : Math.max(1, Math.min(2, 1600 / longEdge));

  const canvas = document.createElement('canvas');
  renderDrawingToCanvas({
    canvas,
    img,
    imgLoaded: true,
    rotation,
    zoom: exportScale,
    balloonScale: rev.balloonScale,
    items: rev.items,
    selectedItemId: null,
  });

  const drawnAt = performance.now();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('PDF 圖面影像編碼失敗'));
    }, 'image/jpeg', 0.92);
  });
  const encodedAt = performance.now();
  console.info('[FAI export timing] PDF browser render', {
    drawMs: Math.round(drawnAt - startedAt),
    jpegEncodeMs: Math.round(encodedAt - drawnAt),
    imageBytes: blob.size,
    width: canvas.width,
    height: canvas.height,
  });

  return {
    blob,
    width: canvas.width,
    height: canvas.height,
  };
}
