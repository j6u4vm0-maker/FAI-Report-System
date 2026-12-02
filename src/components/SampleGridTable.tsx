'use client';
import { useMemo, useState } from 'react';
import { PinGaugeCell, formatPinLimit } from '@/components/PinGaugeCell';
import { VisualToggleCell } from '@/components/VisualToggleCell';
import { DEFAULT_SAMPLE_COUNT } from '@/lib/batchSamples';
import { gridSampleRow, lastFilledGridSample, readGridSample, SAMPLE_GRID_CAPACITY, SAMPLE_GRID_ROWS, sampleGridBlocks, writeGridSample } from '@/lib/sampleGrid';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import { specificationForBatch, usesVisualEntry } from '@/lib/reportLayout';
import { getPinGaugeLimits, isPinGauge } from '@/lib/pinGauge';
import { applyMatrixPasteToItems, navigateMeasurementCell, parseClipboardMatrix, type EntryFlowMode } from '@/lib/sampleNavigation';
import { formatSampleByTool } from '@/lib/tolerance';
import type { GeneralTolerancePreset, Revision, ToolDefinition } from '@/types/fai';

const BLOCKS_PER_PAGE = 8;
const SAMPLES_PER_PAGE = BLOCKS_PER_PAGE * SAMPLE_GRID_CAPACITY;

export function SampleGridTable({revision,preset,tools,readOnly,entryFlow='byDimension',onUpdate,selectedItemId,onSelectItem}:{
  revision:Revision;preset:GeneralTolerancePreset|null;tools:ToolDefinition[];readOnly:boolean;entryFlow?:EntryFlowMode;
  onUpdate:(update:(revision:Revision)=>Revision)=>boolean;selectedItemId:string|null;onSelectItem:(id:string)=>void;
}){
  const count=revision.batches[0]?.sampleCount??DEFAULT_SAMPLE_COUNT;
  const visible=Math.max(count,lastFilledGridSample(revision.items));
  const [selectedPage,setSelectedPage]=useState(0);
  const lastPage=Math.ceil(visible/SAMPLES_PER_PAGE)-1;
  const page=Math.min(selectedPage,lastPage);
  const pageStart=page*SAMPLES_PER_PAGE;
  const blocks=sampleGridBlocks(visible,page*BLOCKS_PER_PAGE,BLOCKS_PER_PAGE);
  const parsedByItem=useMemo(()=>new Map(revision.items.map(item=>[item.id,parseAndComputeSpec(specificationForBatch(item,0),preset)])),[revision.items,preset]);
  const keyDown=(event:React.KeyboardEvent<HTMLElement>)=>{
    navigateMeasurementCell(event.currentTarget.closest('table'),event.currentTarget,event,entryFlow);
  };
  return <div className="overflow-auto rounded-lg border border-slate-300 bg-white">
    {lastPage > 0 && <nav aria-label="樣品範圍" className="flex flex-wrap items-center gap-3 border-b p-3 text-sm">
      <button type="button" disabled={page===0} onClick={()=>setSelectedPage(page-1)} className="rounded border px-3 py-1 disabled:opacity-40">上一段樣品</button>
      <span>顯示樣品 {pageStart+1}～{blocks.at(-1)?.end}／{visible}</span>
      <button type="button" disabled={page===lastPage} onClick={()=>setSelectedPage(page+1)} className="rounded border px-3 py-1 disabled:opacity-40">下一段樣品</button>
    </nav>}
    <p className="border-b bg-slate-50 px-3 py-1.5 text-xs text-slate-600">可將 Excel 多格或二維表格貼到任一量測格；支援方向鍵 ↑↓←→ 與 Enter／Tab 快速移動（目視格可按 O / N 或點擊切換）。</p>
    <table className="w-full min-w-[900px] border-collapse text-sm">
      <thead className="sticky top-0 z-10 bg-slate-100"><tr><th className="border p-2">項次</th><th className="w-56 border p-2 text-left">Specification 規格值</th><th className="w-32 border p-2">Tool 量具</th><th className="border p-2">Dimension Measurement 尺寸量測（每段最多 20 件，超出自動續段）</th></tr></thead>
      <tbody>{revision.items.flatMap((item,itemIndex)=>blocks.map(block=>{
        const parsed=parsedByItem.get(item.id)??parseAndComputeSpec(specificationForBatch(item,0),preset);
        const pin=isPinGauge(item.tool),visual=usesVisualEntry(item);
        const limits=getPinGaugeLimits(parsed);
        const canFillPin=pin&&!readOnly&&limits.go!==null&&limits.noGo!==null;
        const write=(sample:number,value:string)=>onUpdate(current=>({...current,items:current.items.map(entry=>entry.id===item.id?{...entry,samples:writeGridSample(entry.samples,sample,value)}:entry)}));
        const fillEmptyPinSamples=()=>{
          if(!canFillPin)return;
          const payload=JSON.stringify({mode:'pinGaugeNumbers',go:formatPinLimit(limits.go,item.tool,tools),noGo:formatPinLimit(limits.noGo,item.tool,tools)});
          onUpdate(current=>({...current,items:current.items.map(entry=>{
            if(entry.id!==item.id)return entry;
            let samples=entry.samples;
            for(let s=0;s<count;s++){if(!readGridSample(samples,0,s).trim())samples=writeGridSample(samples,s,payload);}
            return {...entry,samples};
          })}));
        };
        const paste=(event:React.ClipboardEvent<HTMLInputElement>,sample:number)=>{
          const text=event.clipboardData.getData('text/plain');if(!/[\t\r\n]/.test(text))return;
          event.preventDefault();
          const matrix=parseClipboardMatrix(text);
          if(matrix.length<=1&&(matrix[0]?.length??0)<=1){
            const single=(matrix[0]?.[0]??'').trim();
            if(single)write(sample,single);
            return;
          }
          onUpdate(current=>({...current,items:applyMatrixPasteToItems(current.items,itemIndex,0,sample,matrix,entryFlow,(samples,_col,row,value)=>writeGridSample(samples,row,value))}));
        };
        return <tr key={item.id+'-'+block.start} data-grid-item={item.no} data-grid-start={block.start} onClick={()=>onSelectItem(item.id)} className={selectedItemId===item.id?'bg-amber-50':'bg-white'}>
          <td className="border p-2 text-center align-middle"><button type="button" onClick={()=>onSelectItem(item.id)} className={`h-7 min-w-7 font-bold ${item.isKey?'border-2 border-slate-900':''}`}>{item.no}</button>
            <div className="mt-1 whitespace-nowrap text-xs text-slate-600">樣品 {block.start+1}～{block.end}</div>{item.revSymbol&&<div className="mt-1 text-xs text-red-700">{item.revSymbol}</div>}</td>
          <td className="border p-2 align-top"><div className="font-semibold">{item.spec}</div><div className="mt-1 text-xs text-slate-600">上下限：{parsed.lsl??'—'} ～ {parsed.usl??'—'}</div>
            {canFillPin&&block.start===0&&<button type="button" onClick={(e)=>{e.stopPropagation();fillEmptyPinSamples();}} className="mt-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100">⚡ 空白件帶入標準針規</button>}
            {item.prevData?.spec&&item.isChanged&&<div className="mt-1 text-xs text-rose-700">設變前：{item.prevData.spec}</div>}</td>
          <td className="border p-2 text-center align-middle"><span className="font-semibold">{item.tool}</span><div className="mt-1 text-xs text-slate-600">{tools.find(tool=>tool.code===item.tool)?.name}</div></td>
          <td className="border p-2"><div className="grid gap-x-3 gap-y-1" style={{gridTemplateColumns:`repeat(${block.columns}, minmax(110px, 1fr))`}}>
            {Array.from({length:SAMPLE_GRID_ROWS},(_,row)=>Array.from({length:block.columns},(_,column)=>{
              const sample=gridSampleRow(block.start,row,column);
              if(sample>=block.end)return <div key={sample} className="min-h-8 rounded bg-slate-100"/>;
              const value=readGridSample(item.samples,0,sample);
              const status=evaluateMeasurement(value,parsed,visual,false,item.tool);
              const missing=sample<count&&!value.trim();
              const style=status==='NG'?'border-red-500 bg-red-50 font-bold text-red-700':status==='INVALID'?'border-amber-500 bg-amber-50 text-amber-900':missing?'border-amber-300 bg-amber-50':'border-slate-300 bg-white';
              const label=`項次 ${item.no}、第 ${sample+1} 件`;
              const disabled=readOnly||sample>=count&&!value.trim();
              const fieldClass=`w-full min-w-0 rounded border px-2 py-1 text-center font-mono text-sm ${style} disabled:opacity-70`;
              return <div key={sample} className="flex items-start gap-1" data-sample-number={sample+1}>
                <span className="min-w-6 shrink-0 pt-1 text-right text-xs tabular-nums text-slate-500">{sample+1}</span>
                {pin?<PinGaugeCell value={value} limits={limits} tool={item.tool} tools={tools} status={status} disabled={disabled} label={label} navItem={itemIndex} navCol={0} navSample={sample} inputClassName={fieldClass} onChange={(next)=>write(sample,next)} onFocus={()=>onSelectItem(item.id)} onKeyDown={keyDown}/>
                :visual?<VisualToggleCell value={value} status={status} missing={missing} disabled={disabled} ariaLabel={label} navItem={itemIndex} navCol={0} navSample={sample} className="w-full min-w-0 py-1 font-mono text-sm" onChange={(next)=>write(sample,next)} onFocus={()=>onSelectItem(item.id)} onKeyDown={keyDown}/>
                :<input data-nav-item={itemIndex} data-nav-col={0} data-nav-sample={sample} data-nav-sub={0} disabled={disabled} aria-invalid={status==='INVALID'} aria-label={label} value={value} onKeyDown={keyDown} onFocus={()=>onSelectItem(item.id)} onChange={event=>write(sample,event.target.value)} onPaste={event=>paste(event,sample)} onBlur={event=>{const formatted=formatSampleByTool(event.target.value,item.tool,tools);if(formatted!==value)write(sample,formatted);}} className={fieldClass}/>}
              </div>;
            }))}
          </div></td>
        </tr>;
      }))}</tbody>
    </table>
  </div>;
}
