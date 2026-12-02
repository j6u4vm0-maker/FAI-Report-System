'use client';

import { useEffect, useState } from 'react';
import { fetchLanEndpoints, type LanUrlItem } from '@/lib/apiClient';

interface LanShareModalProps {
  open: boolean;
  systemRelease?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function LanShareModal({ open, systemRelease, onClose, onToast }: LanShareModalProps) {
  const [urls, setUrls] = useState<LanUrlItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchLanEndpoints()
      .then((list) => setUrls(list))
      .catch(() => setUrls([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">🌐 內網多人共用網址</h2>
            {systemRelease && <div className="mt-0.5 text-[11px] text-slate-500">系統版本：{systemRelease}</div>}
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        <div className="space-y-2 text-xs">
          {loading ? (
            <p className="text-slate-500">正在偵測內網 IP...</p>
          ) : urls.length === 0 ? (
            <p className="text-slate-500">未偵測到區域網路 IP，請確認網路連線。</p>
          ) : (
            urls.map((item) => (
              <div
                key={item.url}
                className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div>
                  <div className="font-bold text-sky-700">{item.url}</div>
                  <div className="text-[11px] text-slate-500">{item.interface}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(item.url);
                      onToast(`✓ 已複製網址：${item.url}`);
                    } catch {
                      onToast('瀏覽器無法自動複製，請選取網址後按 Ctrl+C。');
                    }
                  }}
                  className="rounded bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-700"
                >
                  複製網址
                </button>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
