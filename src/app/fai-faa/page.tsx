'use client';

import { useEffect, useState } from 'react';
import { SpecSymbolInput } from '@/components/SpecSymbolInput';
import { blankFaiFaaRow, judgeFaiFaaRow, type FaiFaaRow } from '@/lib/faiFaaJudgment';

const storageKey = 'kst-fai-faa-judgment-v1';
const columns: (keyof FaiFaaRow)[] = ['item', 'dimension', 'plusTol', 'minusTol', 'cavity', 'quantity', 'results'];
const inputClass = 'w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none';

function pasteGrid(event: React.ClipboardEvent<HTMLInputElement>): string[][] {
  const html = event.clipboardData.getData('text/html');
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('table');
    if (table) {
      const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.children).filter((cell) => /^(TD|TH)$/.test(cell.tagName)).map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim()));
      if (rows.some((row) => row.length)) return rows;
    }
  }
  return event.clipboardData.getData('text/plain').replace(/\r/g, '').split('\n').map((line) => line.split('\t').map((cell) => cell.trim()));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export default function FaiFaaPage() {
  const [rows, setRows] = useState<FaiFaaRow[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (Array.isArray(saved) && saved.length) {
        setRows(saved.filter((row): row is FaiFaaRow => row && columns.concat('id').every((key) => typeof row[key] === 'string')).slice(0, 200));
      } else setRows([blankFaiFaaRow(1), blankFaiFaaRow(2), blankFaiFaaRow(3)]);
    } catch { setRows([blankFaiFaaRow(1), blankFaiFaaRow(2), blankFaiFaaRow(3)]); }
    setReady(true);
  }, []);
  useEffect(() => { if (ready) localStorage.setItem(storageKey, JSON.stringify(rows)); }, [ready, rows]);

  const update = (id: string, patch: Partial<FaiFaaRow>) => setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  const applyPaste = (event: React.ClipboardEvent<HTMLInputElement>, rowIndex: number, columnIndex: number) => {
    const grid = pasteGrid(event);
    if (!grid.length || !grid.some((row) => row.some(Boolean))) return;
    event.preventDefault();
    const hasHeader = grid[0].some((cell) => /^(?:尺寸|Dimension|項目|Item|\+公差|\-公差|Measurement Result)/i.test(cell));
    const data = (hasHeader ? grid.slice(1) : grid).slice(0, 200);
    if (!data.length) return;
    setRows((current) => {
      const next = [...current];
      while (next.length < Math.min(200, rowIndex + data.length)) next.push(blankFaiFaaRow(next.length + 1));
      data.forEach((values, offset) => {
        const at = rowIndex + offset;
        if (at >= next.length) return;
        const patch: Partial<FaiFaaRow> = {};
        values.forEach((value, colOffset) => { const field = columns[columnIndex + colOffset]; if (field) patch[field] = value; });
        next[at] = { ...next[at], ...patch };
      });
      return next;
    });
    setMessage(`已貼入 ${data.length} 列；請確認尺寸與公差對齊。`);
  };

  const copyResults = async () => {
    const unfinished = rows.findIndex((row) => !['OK', 'NG'].includes(judgeFaiFaaRow(row).status));
    if (unfinished >= 0) { setMessage(`第 ${unfinished + 1} 項尚未完成或格式有誤，請先修正。`); return; }
    const cells = rows.map((row) => {
      const status = judgeFaiFaaRow(row).status;
      return [row.results, status === 'OK' ? 'X' : '', status === 'NG' ? 'X' : ''];
    });
    const html = `<table border="1"><tbody>${cells.map((row) => `<tr>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const plain = cells.map((row) => row.join('\t')).join('\n');
    try {
      if (navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
      } else await navigator.clipboard.writeText(plain);
      setMessage('已複製量測結果、OK、NOT OK 三欄；可貼到 Word 對應儲存格。');
    } catch { setMessage('瀏覽器無法複製表格，請使用「匯出 Word」。'); }
  };

  const exportWord = async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/fai-faa/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) });
      if (!response.ok) throw new Error((await response.json()).error || 'Word 匯出失敗');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = 'FAI-FAA_尺寸量測結果記錄表.docx'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMessage('Word 表格已匯出。');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Word 匯出失敗'); }
    finally { setBusy(false); }
  };

  return <main className="mx-auto max-w-[1500px] space-y-4 p-4 text-slate-800">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><a href="/" className="text-sm text-blue-700 underline">← 返回 FAI 系統</a><h1 className="mt-1 text-xl font-bold">FAI/FAA 尺寸量測結果記錄表</h1><p className="text-sm text-slate-600">貼入 Word 規格與量測值，即時判定後複製回原報告。</p></div>
      <div className="flex flex-wrap gap-2 text-sm"><button type="button" onClick={() => setRows((current) => [...current, blankFaiFaaRow(current.length + 1)])} disabled={rows.length >= 200} className="rounded border px-3 py-2">＋ 新增項次</button><button type="button" onClick={() => void copyResults()} className="rounded border border-blue-500 px-3 py-2 text-blue-700">複製結果／判定</button><button type="button" onClick={() => void exportWord()} disabled={busy} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50">{busy ? '匯出中…' : '匯出 Word 表格'}</button></div>
    </header>
    {message && <p role="status" className="rounded bg-blue-50 px-3 py-2 text-sm text-blue-800">{message}</p>}
    <p className="text-xs text-slate-600">可從 Word 選取多格後，點選本表起始儲存格並貼上。尺寸與公差欄點入後，可使用快速符號列（Ø、R、°、± 等）。量測值以逗號分隔，等於上下限算 OK。</p>
    <div className="overflow-x-auto rounded border bg-white"><table className="w-full min-w-[1130px] table-fixed border-collapse text-sm"><colgroup><col className="w-[65px]"/><col className="w-[145px]"/><col className="w-[120px]"/><col className="w-[120px]"/><col className="w-[80px]"/><col className="w-[90px]"/><col/><col className="w-[70px]"/><col className="w-[85px]"/><col className="w-[65px]"/></colgroup><thead className="bg-slate-100"><tr>{['項目 Item','尺寸／規格 Dimension','+公差 +Tol.','-公差 -Tol.','穴數 Cavity','測試數量 QTY','組織量測結果 Measurement Result (Data)','OK','NOT OK','操作'].map((label) => <th key={label} className="border px-2 py-2 text-center">{label}</th>)}</tr></thead><tbody>
      {rows.map((row, index) => { const judgment = judgeFaiFaaRow(row); return <tr key={row.id} className={judgment.status === 'NG' ? 'bg-red-50' : ''}>
        {columns.map((field, columnIndex) => <td key={field} className="border p-1 align-top">{columnIndex >= 1 && columnIndex <= 3 ? <SpecSymbolInput value={row[field]} dataSpecIdx={index * 3 + columnIndex} onFocusSelect={() => {}} onKeyDown={() => {}} onChange={(value) => update(row.id, { [field]: value })} onPaste={(event) => applyPaste(event, index, columnIndex)} /> : <input value={row[field]} onChange={(event) => update(row.id, { [field]: event.target.value })} onPaste={(event) => applyPaste(event, index, columnIndex)} className={`${inputClass} ${field === 'results' && judgment.status === 'NG' ? 'border-red-600 font-semibold text-red-700' : ''}`} aria-label={`${index + 1} ${field}`} />}{field === 'results' && <div className={`mt-1 text-[11px] ${judgment.status === 'NG' || judgment.status === 'INVALID' ? 'text-red-700' : 'text-slate-500'}`}>{judgment.lower !== null || judgment.upper !== null ? `${judgment.lower ?? '−∞'} ～ ${judgment.upper ?? '+∞'} · ` : ''}{judgment.message}</div>}</td>)}
        <td className="border text-center font-bold text-green-700">{judgment.status === 'OK' ? 'X' : ''}</td><td className="border text-center font-bold text-red-700">{judgment.status === 'NG' ? 'X' : ''}</td><td className="border text-center"><button type="button" onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))} className="text-red-700" aria-label={`刪除第 ${index + 1} 項`}>刪除</button></td>
      </tr>; })}
    </tbody></table></div>
    <div className="flex justify-between text-xs text-slate-500"><span>資料暫存在此瀏覽器；離開後重新開啟仍可繼續編輯。</span><button type="button" onClick={() => { if (window.confirm('清除目前所有 FAI/FAA 判定資料？')) { setRows([blankFaiFaaRow(1), blankFaiFaaRow(2), blankFaiFaaRow(3)]); setMessage('已清除。'); } }} className="text-red-700">清除全部</button></div>
  </main>;
}
