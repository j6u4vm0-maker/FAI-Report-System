'use client';

import { useState } from 'react';
import type { GeneralTolerancePreset } from '@/types/fai';

interface Props {
  current: GeneralTolerancePreset | null;
  usedBy: string[];
  count: number;
  onDelete: () => void;
}

export function GeneralToleranceDelete({ current, usedBy, count, onDelete }: Props) {
  const [confirming, setConfirming] = useState(false);
  if (!current) return null;
  const reason = usedBy.length ? `仍使用此規則的版次：${usedBy.join('、')}。請先更換規則並儲存。`
    : count <= 1 ? '請至少保留一套一般公差規則。' : '';
  return (
    <div className="mb-3 space-y-2 text-xs">
      <button type="button" disabled={!!reason} onClick={() => setConfirming(true)}
        className="rounded border border-red-300 px-3 py-1.5 text-red-700 disabled:opacity-40">刪除整套規則</button>
      {reason && <p className="text-slate-600">{reason}</p>}
      {confirming && !reason && (
        <div role="alertdialog" aria-label="刪除公差規則確認" className="rounded border border-red-300 bg-red-50 p-2">
          <p>確定移除「{current.name}」整套規則？按「儲存並套用」後生效。</p>
          <button type="button" onClick={onDelete} className="mr-2 rounded bg-red-700 px-3 py-1 text-white">確認刪除規則</button>
          <button type="button" onClick={() => setConfirming(false)} className="rounded border bg-white px-3 py-1">取消刪除規則</button>
        </div>
      )}
    </div>
  );
}
