'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DrawingToolbar } from '@/components/DrawingToolbar';
import { useCanvasViewport } from '@/hooks/useCanvasViewport';
import { uploadDrawingFile } from '@/lib/apiClient';
import {
  clampBalloonScale,
  getBalloonMetrics,
  renderDrawingToCanvas,
  rotateDrawingItems,
} from '@/lib/drawCanvas';
import type { DimensionItem, Revision } from '@/types/fai';

interface DrawingCanvasProps {
  editable: boolean;
  currentRev: Revision | null;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onAddBalloon: (xPct: number, yPct: number) => void;
  onMoveBalloon: (itemId: string, xPct: number, yPct: number) => void;
  onDeleteItem: (itemId: string) => void;
  onRotate: (deltaDeg: 90 | -90) => void;
  onBalloonScaleChange: (nextScale: number) => void;
  onDrawingUploaded: (drawingUrl: string) => void;
  onRemoveDrawing: () => Promise<boolean>;
  onToast: (msg: string) => void;
}

export function DrawingCanvas({
  editable,
  currentRev, selectedItemId, onSelectItem, onAddBalloon,
  onMoveBalloon, onDeleteItem, onRotate, onBalloonScaleChange, onDrawingUploaded, onRemoveDrawing, onToast,
}: DrawingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [mode, setMode] = useState<'balloon' | 'select' | 'delete'>('balloon');
  const [imgLoaded, setImgLoaded] = useState<boolean>(false);
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [viewRotation, setViewRotation] = useState({ revisionId: '', degrees: 0 });
  const balloonScale = clampBalloonScale(currentRev?.balloonScale);
  const rotationOffset = !editable && viewRotation.revisionId === currentRev?.id ? viewRotation.degrees : 0;
  const drawingRotation = (currentRev?.drawingRotation || 0) + rotationOffset;
  const { zoom, setZoom, fitToViewport, spacePressed, isPanning, startPan, movePan, endPan } = useCanvasViewport({
    viewportRef,
    imgRef,
    imgLoaded,
    drawingRotation,
  });
  const baseItems = useMemo(
    () => rotateDrawingItems(currentRev?.items ?? [], rotationOffset),
    [currentRev?.items, rotationOffset]
  );
  const drawingItems = useMemo(
    () => (dragPos ? baseItems.map((it) => (it.id === dragPos.id ? { ...it, x: dragPos.x, y: dragPos.y } : it)) : baseItems),
    [baseItems, dragPos]
  );
  // 僅在球標編號、座標或外觀狀態實際變動時重繪畫布，避免修改規格文字或量測數值時誤重繪底圖。
  const balloonSig = drawingItems
    .map((it) => `${it.id}:${it.no}:${it.x}:${it.y}:${it.spec.trim() === '外觀' ? 1 : 0}`)
    .join('|');
  const stableDrawItemsRef = useRef<{ sig: string; items: DimensionItem[] }>({ sig: '', items: [] });
  if (stableDrawItemsRef.current.sig !== balloonSig) {
    stableDrawItemsRef.current = { sig: balloonSig, items: drawingItems };
  }
  const renderItems = stableDrawItemsRef.current.items;

  const rotateDrawing = (delta: 90 | -90): void => {
    if (!currentRev) return;
    if (editable) {
      onRotate(delta);
      return;
    }
    const revisionId = currentRev.id;
    setViewRotation((previous) => ({
      revisionId,
      degrees: ((previous.revisionId === revisionId ? previous.degrees : 0) + delta + 360) % 360,
    }));
  };

  useEffect(() => {
    const url = currentRev?.drawingUrl;
    if (!url) {
      imgRef.current = null;
      setImgLoaded(false);
      return;
    }
    setImgLoaded(false);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      setImgLoaded(true);
    };
    img.onerror = () => {
      imgRef.current = null;
      setImgLoaded(false);
    };
    img.src = url;
    return () => { img.onload = null; img.onerror = null; };
  }, [currentRev?.drawingUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderDrawingToCanvas({
      canvas,
      img: imgRef.current,
      imgLoaded,
      rotation: drawingRotation,
      zoom,
      balloonScale,
      items: renderItems,
      selectedItemId,
    });
  }, [renderItems, drawingRotation, currentRev?.drawingUrl, imgLoaded, zoom, balloonScale, selectedItemId]);

  useEffect(() => {
    if (!editable) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedItemId) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      onDeleteItem(selectedItemId);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editable, selectedItemId, onDeleteItem]);

  useEffect(() => {
    if (!selectedItemId || dragPos) return;
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    const item = drawingItems.find((it) => it.id === selectedItemId);
    if (!canvas || !viewport || !item || item.x < 0 || item.y < 0) return;
    const targetX = (item.x / 100) * canvas.width;
    const targetY = (item.y / 100) * canvas.height;
    viewport.scrollTo({
      left: Math.max(0, targetX - viewport.clientWidth / 2),
      top: Math.max(0, targetY - viewport.clientHeight / 2),
      behavior: 'smooth',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedItemId, rotationOffset]);

  const getCanvasPct = (e: React.MouseEvent<HTMLCanvasElement>): { xPct: number; yPct: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    return { xPct, yPct };
  };

  const findHitItem = (xPct: number, yPct: number): DimensionItem | undefined => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const { radius } = getBalloonMetrics(zoom, balloonScale);
    const hitRadiusPx = Math.max(radius + 4, 12);
    const clickX = (xPct / 100) * canvas.width;
    const clickY = (yPct / 100) * canvas.height;
    return [...drawingItems].reverse().find((it) => {
      if (it.x < 0 || it.y < 0 || (it.no === 1 && it.spec.trim() === '外觀')) return false;
      const cx = (it.x / 100) * canvas.width;
      const cy = (it.y / 100) * canvas.height;
      return Math.hypot(cx - clickX, cy - clickY) <= hitRadiusPx;
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!currentRev) return;
    if (e.button === 1 || (spacePressed && e.button === 0)) {
      e.preventDefault();
      startPan(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    const pos = getCanvasPct(e);
    if (!pos) return;
    const hit = findHitItem(pos.xPct, pos.yPct);
    if (!editable) {
      if (hit) onSelectItem(hit.id);
      else startPan(e.clientX, e.clientY);
      return;
    }
    if (hit) {
      if (mode === 'delete') {
        onDeleteItem(hit.id);
        return;
      }
      onSelectItem(hit.id);
      setDragPos({ id: hit.id, x: hit.x, y: hit.y });
      return;
    }
    if (mode === 'select') {
      startPan(e.clientX, e.clientY);
      return;
    }
    if (mode === 'balloon') {
      onAddBalloon(pos.xPct, pos.yPct);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (movePan(e.clientX, e.clientY)) return;
    if (!editable || !dragPos) return;
    const pos = getCanvasPct(e);
    if (!pos) return;
    setDragPos((prev) => (prev ? { ...prev, x: pos.xPct, y: pos.yPct } : null));
  };

  const handleMouseRelease = () => {
    endPan();
    if (!dragPos) return;
    const orig = baseItems.find((it) => it.id === dragPos.id);
    if (orig && (orig.x !== dragPos.x || orig.y !== dragPos.y)) {
      onMoveBalloon(dragPos.id, dragPos.x, dragPos.y);
    }
    setDragPos(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentRev) return;
    setUploading(true);
    onToast('⏳ 正在上傳並轉換工程圖面...');
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('讀取檔案失敗'));
        reader.readAsDataURL(file);
      });
      const result = await uploadDrawingFile(file.name, dataBase64);
      if (result.drawingUrl) {
        onDrawingUploaded(result.drawingUrl);
        onToast('✓ 圖面載入完成！現在可以直接在圖面上標記球標');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '圖面上傳失敗';
      onToast(`❌ ${msg}`);
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className="flex flex-col rounded-lg border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0">
      <DrawingToolbar
        editable={editable}
        mode={mode}
        selectedItemId={selectedItemId}
        hasRevision={Boolean(currentRev)}
        uploading={uploading || removing}
        hasDrawing={Boolean(currentRev?.drawingUrl)}
        onRemoveDrawing={() => setConfirmRemoval(true)}
        zoom={zoom}
        balloonScale={balloonScale}
        fileInputRef={fileInputRef}
        onChangeMode={setMode}
        onDeleteSelected={onDeleteItem}
        onChangeBalloonScale={onBalloonScaleChange}
        onFileChange={handleFileChange}
        onRotate={rotateDrawing}
        onChangeZoom={setZoom}
        onFitToView={fitToViewport}
      />
      {editable && confirmRemoval && (
        <div role="alertdialog" aria-label="移除圖面確認" className="space-y-2 border-b border-red-300 bg-red-50 p-3 text-xs">
          <p>確定移除「{currentRev?.revCode}」的標準圖面？球標與尺寸設定會保留，歷史報告仍可使用原圖檔。</p>
          <button type="button" disabled={removing} onClick={async () => {
            setRemoving(true);
            try { if (await onRemoveDrawing()) setConfirmRemoval(false); }
            finally { setRemoving(false); }
          }} className="mr-2 rounded bg-red-700 px-3 py-1 text-white disabled:opacity-40">確認移除圖面</button>
          <button type="button" disabled={removing} onClick={() => setConfirmRemoval(false)} className="rounded border bg-white px-3 py-1">取消移除</button>
        </div>
      )}

      <div ref={viewportRef} className="h-[68vh] overflow-auto bg-slate-200 p-3 lg:h-auto lg:min-h-0 lg:flex-1">
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseRelease}
          onMouseLeave={handleMouseRelease}
          className={`rounded bg-white shadow ${
            isPanning
              ? 'cursor-grabbing'
              : spacePressed || !editable || (editable && mode === 'select')
                ? 'cursor-grab'
                : 'cursor-crosshair'
          }`}
        />
      </div>
    </section>
  );
}
