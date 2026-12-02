'use client';

import { useEffect, useState } from 'react';
import { uploadDrawingFile } from '@/lib/apiClient';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import { newPpapDocument, newPpapId, type PpapDocument, type PpapItem } from '@/lib/ppap';
import type { Part } from '@/types/fai';

const fields: [keyof PpapDocument, string][] = [
  ['reportNo', '報告編號 Report No.'], ['testDate', '測試日期 Test Date'], ['revisionCode', '圖面版次 Revision'],
  ['standardDate', '圖面發行日期 Drawing Date'], ['conditions', '試驗條件 Test Conditions'],
  ['judgmentStandard', '判定標準 Judgement Standard'], ['equipment', '測試儀器 Test Equipment'],
  ['componentName', '零組件名稱 Component Name'], ['supplier', '組織／供應商 Supplier'],
  ['division', '檢驗單位 Inspection Division'], ['designChange', '設計變更 Design Change'],
  ['engineeringChange', '工程變更文件 Engineering Change'], ['signature', '簽名 Signature'],
  ['position', '職稱 Position'], ['signedDate', '簽署日期 Signature Date'],
];
const inputClass = 'rounded border border-slate-300 px-2 py-1 text-sm';

export default function PpapPage() {
  const [parts, setParts] = useState<Part[]>([]);
  const [reports, setReports] = useState<PpapDocument[]>([]);
  const [doc, setDoc] = useState<PpapDocument | null>(null);
  const [partId, setPartId] = useState('');
  const [page, setPage] = useState(0);
  const [movingItemId, setMovingItemId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([fetch('/api/db').then((r) => r.json()), fetch('/api/ppap').then((r) => r.json())])
      .then(async ([db, saved]) => {
        const available: Part[] = db.parts ?? [];
        const query = new URLSearchParams(window.location.search);
        const selected = query.get('partId');
        const targetId = available.some((part) => part.id === selected) ? selected! : available[0]?.id ?? '';
        const entries: PpapDocument[] = Array.isArray(saved) ? saved : [];
        setParts(available); setPartId(targetId); setReports(entries);
        const existing = entries.find((entry) => entry.partId === targetId);
        if (existing) { setDoc(existing); return; }
        if (query.get('start') !== '1') { setDoc(null); return; }
        const part = available.find((entry) => entry.id === targetId);
        if (!part) return;
        const response = await fetch('/api/ppap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newPpapDocument(part)) });
        const created = await response.json();
        if (!response.ok) throw new Error(created.error || '建立 PPAP 報告失敗');
        setReports((list) => [created, ...list]); setDoc(created); setMessage('PPAP 報告已建立，請上傳客供圖。');
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : '無法載入品名或 PPAP 報告。'));
  }, []);
  const update = (patch: Partial<PpapDocument>) => setDoc((current) => current ? { ...current, ...patch } : current);
  const updateItem = (id: string, patch: Partial<PpapItem>) => update({ items: doc?.items.map((item) => item.id === id ? { ...item, ...patch } : item) });
  const create = async () => {
    const part = parts.find((entry) => entry.id === partId);
    if (!part) return;
    const next = newPpapDocument(part);
    const res = await fetch('/api/ppap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    if (!res.ok) return setMessage((await res.json()).error);
    const saved = await res.json() as PpapDocument;
    setReports((list) => [saved, ...list]); setDoc(saved); setMessage('PPAP 報告已建立。');
  };
  const copy = async () => {
    if (!doc) return;
    const next: PpapDocument = { ...doc, id: newPpapId(), version: 1, createdAt: new Date().toISOString(),
      name: `${doc.name} 副本`, reportNo: '', testDate: '', signedDate: '', signature: '',
      items: doc.items.map((item) => ({ ...item, id: newPpapId(), samples: ['', '', '', '', ''] })) };
    const res = await fetch('/api/ppap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    if (!res.ok) return setMessage((await res.json()).error);
    const saved = await res.json() as PpapDocument;
    setReports((list) => [saved, ...list]); setDoc(saved); setMessage('已沿用 PPAP 圖面與球標建立新報告，量測值已清空。');
  };
  const save = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      const res = await fetch('/api/ppap', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      setDoc(result); setReports((list) => list.map((entry) => entry.id === result.id ? result : entry)); setMessage('PPAP 報告已儲存。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '儲存失敗'); }
    finally { setBusy(false); }
  };
  const upload = async (file: File) => {
    setBusy(true);
    try {
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
      const result = await uploadDrawingFile(file.name, data);
      update({ drawingPages: result.pages ?? (result.drawingUrl ? [result.drawingUrl] : []), items: [] }); setPage(0);
      setMessage('圖面已上傳。請點擊圖面放置球標，完成後儲存報告。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '上傳失敗'); }
    finally { setBusy(false); }
  };
  const addBalloon = (event: React.MouseEvent<HTMLImageElement>) => {
    if (!doc) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (movingItemId) {
      updateItem(movingItemId, { page, x: (event.clientX - rect.left) / rect.width * 100, y: (event.clientY - rect.top) / rect.height * 100 });
      setMovingItemId(null);
      return;
    }
    update({ items: [...doc.items, { id: newPpapId(), no: doc.items.length + 1, page,
      x: (event.clientX - rect.left) / rect.width * 100, y: (event.clientY - rect.top) / rect.height * 100,
      spec: '', tool: 'C', cavity: '1', samples: ['', '', '', '', ''] }] });
  };
  const exportWord = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      const drawings = await Promise.all(doc.drawingPages.map(async (url, index) => {
        const image = new Image(); image.src = url;
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject; });
        const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('無法繪製圖面'); ctx.drawImage(image, 0, 0);
        const radius = Math.max(12, canvas.width / 55);
        ctx.font = `bold ${Math.round(radius * 1.1)}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const item of doc.items.filter((entry) => entry.page === index)) {
          const x = item.x * canvas.width / 100, y = item.y * canvas.height / 100;
          ctx.fillStyle = 'white'; ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(2, radius / 7);
          ctx.beginPath(); ctx.arc(x, y, radius, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#111827'; ctx.fillText(String(item.no), x, y);
        }
        return { data: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height };
      }));
      const res = await fetch('/api/ppap/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc, drawings }) });
      if (!res.ok) throw new Error((await res.json()).error);
      const link = document.createElement('a'); link.href = URL.createObjectURL(await res.blob());
      link.download = `PPAP_${doc.partName}_${doc.reportNo || '尺寸量測'}.docx`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Word 匯出失敗'); }
    finally { setBusy(false); }
  };
  return <main className="mx-auto max-w-7xl space-y-4 p-5 text-slate-800">
    <div className="flex items-center gap-4"><a href="/" className="text-blue-700 underline">返回 FAI 系統</a><h1 className="text-xl font-bold">PPAP 尺寸量測報告 / Dimension Measurement Report</h1></div>
    <div className="flex flex-wrap items-center gap-2 rounded border bg-slate-50 p-3">
      <select value={partId} onChange={(e) => { const id = e.target.value; setPartId(id); setDoc(reports.find((entry) => entry.partId === id) ?? null); setPage(0); }} className={inputClass}>{parts.map((part) => <option key={part.id} value={part.id}>{part.partName}</option>)}</select>
      <button onClick={() => void create()} className="rounded bg-blue-700 px-3 py-1 text-white">新增 PPAP 報告</button>
      <select value={doc?.id ?? ''} onChange={(e) => { setDoc(reports.find((entry) => entry.id === e.target.value) ?? null); setPage(0); }} className={inputClass}>
        <option value="">選擇 PPAP 報告</option>{reports.filter((entry) => entry.partId === partId).map((entry) => <option key={entry.id} value={entry.id}>{entry.partName} · {entry.revisionCode || '未設版次'} · {entry.name}</option>)}
      </select>
      {doc && <><button disabled={busy} onClick={() => void save()} className="rounded bg-slate-800 px-3 py-1 text-white">儲存</button><button disabled={busy} onClick={() => void copy()} className="rounded border border-blue-400 px-3 py-1 text-blue-800">沿用此 PPAP 圖面建立新報告</button><button disabled={busy} onClick={() => void exportWord()} className="rounded bg-green-700 px-3 py-1 text-white">匯出 Word</button></>}
    </div>
    {message && <p role="status" className="text-sm text-blue-700">{message}</p>}
    {parts.find((part) => part.id === partId)?.drawingNo.toUpperCase().startsWith('KC-') && <p className="text-sm text-violet-700">KC- 圖號通常為客供圖。PPAP 圖面請於下方另行上傳。</p>}
    {doc && <>
      <div className="grid grid-cols-1 gap-2 rounded border p-3 md:grid-cols-3">
        <label>報告名稱<input value={doc.name} onChange={(e) => update({ name: e.target.value })} className={`block w-full ${inputClass}`} /></label>
        <label>PPAP 圖號 Drawing No.<input value={doc.drawingNo} onChange={(e) => update({ drawingNo: e.target.value })} className={`block w-full ${inputClass}`} /></label>
        {fields.map(([key, label]) => <label key={key}>{label}<input value={String(doc[key])} onChange={(e) => update({ [key]: e.target.value })} className={`block w-full ${inputClass}`} /></label>)}
      </div>
      <section className="rounded border p-3"><h2 className="mb-2 font-bold">PPAP 專用圖面與球標（從 1 開始）</h2>
        <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); }} />
        <div className="my-2 flex gap-2">{doc.drawingPages.map((_, index) => <button key={index} onClick={() => setPage(index)} className={`rounded border px-2 ${page === index ? 'bg-blue-100' : ''}`}>圖面 {index + 1}</button>)}</div>
        {movingItemId && <p className="mb-2 text-sm text-blue-700">請點擊圖面，設定球標 {doc.items.find((item) => item.id === movingItemId)?.no} 的新位置。</p>}
        {doc.drawingPages[page] && <div className="relative inline-block max-w-full border"><img src={doc.drawingPages[page]} alt={`PPAP 圖面 ${page + 1}`} onClick={addBalloon} className="block max-h-[700px] max-w-full cursor-crosshair" />
          {doc.items.filter((item) => item.page === page).map((item) => <span key={item.id} style={{ left: `${item.x}%`, top: `${item.y}%` }} className="pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-black bg-white text-xs font-bold">{item.no}</span>)}</div>}
      </section>
      <section className="overflow-x-auto rounded border p-3"><h2 className="mb-2 font-bold">量測結果 / Measurement Data · 5 PCS</h2>
        <table className="w-full border-collapse text-sm"><thead><tr>{['項目 No.','規格 Specification','量具 Tool','穴數 Cavity','樣品 1','樣品 2','樣品 3','樣品 4','樣品 5','判定 Result','操作'].map((label) => <th key={label} className="border p-1">{label}</th>)}</tr></thead><tbody>
          {doc.items.map((item) => { const spec = parseAndComputeSpec(item.spec, null); const judgments = item.samples.map((value) => evaluateMeasurement(value, spec, item.tool === 'E', false, item.tool)); const ng = judgments.includes('NG'); const complete = item.tool === 'P' ? judgments[0] === 'OK' : judgments.every((status) => status === 'OK');
            return <tr key={item.id}><td className="border text-center">{item.no}</td><td className="border p-1"><input value={item.spec} onChange={(e) => updateItem(item.id, { spec: e.target.value })} className={`${inputClass} w-32`} /></td>
              <td className="border p-1"><select value={item.tool} onChange={(e) => updateItem(item.id, { tool: e.target.value })} className={inputClass}>{['C','F','M','P','E','B'].map((tool) => <option key={tool}>{tool}</option>)}</select></td>
              <td className="border p-1"><input value={item.cavity} onChange={(e) => updateItem(item.id, { cavity: e.target.value })} className={`${inputClass} w-12`} /></td>
              {item.samples.map((value, index) => <td key={index} className="border p-1">{item.tool === 'P' && index > 0 ? <span className="text-xs text-slate-400">同批</span> : <input value={value} placeholder={item.tool === 'P' ? '11.50GO,12.50NOGO' : ''} onChange={(e) => updateItem(item.id, { samples: item.samples.map((old, at) => at === index ? e.target.value : old) })} className={`${inputClass} ${item.tool === 'P' ? 'w-36' : 'w-24'} ${judgments[index] === 'NG' ? 'border-red-600 bg-red-50 text-red-700' : ''}`} />}</td>)}
              <td className={`border text-center ${ng ? 'font-bold text-red-700' : ''}`}>{ng ? 'NOT OK' : complete ? 'OK' : '未完成'}</td>
              <td className="border p-1"><button onClick={() => { setPage(item.page); setMovingItemId(item.id); }} className="mr-2 text-blue-700">移動球標</button><button onClick={() => update({ items: doc.items.filter((entry) => entry.id !== item.id).map((entry, index) => ({ ...entry, no: index + 1 })) })} className="text-red-700">刪除</button></td></tr>; })}</tbody></table>
      </section>
    </>}
  </main>;
}
