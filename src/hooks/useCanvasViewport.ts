'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;
const VIEWPORT_PADDING = 24;

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

interface UseCanvasViewportParams {
  viewportRef: RefObject<HTMLDivElement | null>;
  imgRef: RefObject<HTMLImageElement | null>;
  imgLoaded: boolean;
  drawingRotation: number;
}

/**
 * 管理工程圖視口縮放、適應視窗計算、Ctrl+滾輪縮放與空白鍵／拖曳平移。
 */
export function useCanvasViewport({
  viewportRef,
  imgRef,
  imgLoaded,
  drawingRotation,
}: UseCanvasViewportParams) {
  const [zoom, setZoomState] = useState<number>(1);
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const zoomRef = useRef<number>(1);
  const panRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  const setZoom = useCallback((nextZoom: number) => {
    const clamped = clampZoom(nextZoom);
    zoomRef.current = clamped;
    setZoomState(clamped);
  }, []);

  const fitToViewport = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rot = ((drawingRotation % 360) + 360) % 360;
    const origW = imgLoaded && imgRef.current ? imgRef.current.naturalWidth : 1200;
    const origH = imgLoaded && imgRef.current ? imgRef.current.naturalHeight : 850;
    const baseW = rot === 90 || rot === 270 ? origH : origW;
    const baseH = rot === 90 || rot === 270 ? origW : origH;
    const availW = Math.max(200, viewport.clientWidth - VIEWPORT_PADDING);
    const availH = Math.max(200, viewport.clientHeight - VIEWPORT_PADDING);
    const ratio = Math.min(availW / baseW, availH / baseH);
    setZoom(ratio);
  }, [drawingRotation, imgLoaded, imgRef, setZoom, viewportRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      setSpacePressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onBlur = () => setSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const oldZoom = zoomRef.current;
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      const nextZoom = clampZoom(oldZoom + delta);
      if (nextZoom === oldZoom) return;
      const rect = viewport.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const contentX = (viewport.scrollLeft + pointerX) / oldZoom;
      const contentY = (viewport.scrollTop + pointerY) / oldZoom;
      zoomRef.current = nextZoom;
      setZoomState(nextZoom);
      requestAnimationFrame(() => {
        viewport.scrollLeft = Math.max(0, contentX * nextZoom - pointerX);
        viewport.scrollTop = Math.max(0, contentY * nextZoom - pointerY);
      });
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [viewportRef]);

  const startPan = useCallback((clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    panRef.current = {
      active: true,
      moved: false,
      startX: clientX,
      startY: clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
  }, [viewportRef]);

  const movePan = useCallback((clientX: number, clientY: number): boolean => {
    const pan = panRef.current;
    if (!pan.active) return false;
    const viewport = viewportRef.current;
    if (!viewport) return true;
    const dx = clientX - pan.startX;
    const dy = clientY - pan.startY;
    if (!pan.moved && Math.hypot(dx, dy) > 3) {
      pan.moved = true;
      setIsPanning(true);
    }
    viewport.scrollLeft = pan.scrollLeft - dx;
    viewport.scrollTop = pan.scrollTop - dy;
    return true;
  }, [viewportRef]);

  const endPan = useCallback((): boolean => {
    const pan = panRef.current;
    if (!pan.active) return false;
    const moved = pan.moved;
    pan.active = false;
    pan.moved = false;
    setIsPanning(false);
    return moved;
  }, []);

  return {
    zoom,
    setZoom,
    fitToViewport,
    spacePressed,
    isPanning,
    startPan,
    movePan,
    endPan,
  };
}
