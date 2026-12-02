'use client';
import { useState } from 'react';
import { appearanceCounts } from '@/lib/sampleGrid';

export function AppearanceCountsModal({samples,total,onApply,onClose}:{samples:readonly string[];total:number;onApply:(ok:number,ng:number)=>boolean;onClose:()=>void}){
  const existing=appearanceCounts(samples,0,total);
  const [ok,setOk]=useState(String(total-existing.ng));
  const [ng,setNg]=useState(String(existing.ng));
  const [error,setError]=useState('');
  const valid=/^\d+$/.test(ok)&&/^\d+$/.test(ng)&&Number(ok)+Number(ng)===total;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
    <form role="dialog" aria-modal="true" aria-labelledby="appearance-counts-title" className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl"
      onSubmit={event=>{event.preventDefault();if(!valid)return;try{if(onApply(Number(ok),Number(ng)))onClose();else setError('目前無法填寫此報告，請重新確認報告狀態。');}catch(error){setError(error instanceof Error?error.message:'外觀填入失敗');}}}>
      <h2 id="appearance-counts-title" className="text-lg font-bold">外觀 OK／NG 數量快填</h2>
      <p className="text-sm text-slate-600">樣品數 {total} 件。目前 OK {existing.ok}、NG {existing.ng}、未填 {existing.unfilled}。</p>
      <div className="grid grid-cols-2 gap-4">
        <label className="text-sm font-semibold text-emerald-800">OK 數量<input autoFocus type="number" min="0" max={total} step="1" value={ok} onChange={event=>setOk(event.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-slate-900"/></label>
        <label className="text-sm font-semibold text-red-700">NG 數量<input type="number" min="0" max={total} step="1" value={ng} onChange={event=>setNg(event.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-slate-900"/></label>
      </div>
      <div className="flex gap-2 text-sm"><button type="button" onClick={()=>{setOk(String(total));setNg('0');}} className="rounded border px-3 py-1.5">全數 OK</button><button type="button" onClick={()=>{setOk('0');setNg(String(total));}} className="rounded border px-3 py-1.5">全數 NG</button></div>
      <p className={`text-sm ${valid?'text-emerald-700':'text-amber-800'}`}>合計 {Number(ok||0)+Number(ng||0)}／{total} 件，兩者合計須等於樣品數。</p>
      <p className="text-xs leading-relaxed text-slate-600">會盡量保留既有 OK／NG 的樣品位置，再依順序補齊其餘結果。套用後仍可逐格調整。</p>
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded border px-3 py-2">取消</button><button disabled={!valid} className="rounded bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-40">套用外觀結果</button></div>
    </form>
  </div>;
}
