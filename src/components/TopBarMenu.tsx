'use client';

import { useEffect, useRef, useState } from 'react';

export interface TopBarMenuAction {
  label: string;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  tone?: 'default' | 'primary' | 'danger';
}

interface TopBarMenuProps {
  label: string;
  actions: TopBarMenuAction[];
}

export function TopBarMenu({ label, actions }: TopBarMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const actionClass = (tone: TopBarMenuAction['tone']) =>
    `block w-full whitespace-nowrap rounded px-3 py-2 text-left text-xs font-semibold ${
      tone === 'primary' ? 'text-blue-700 hover:bg-blue-50'
        : tone === 'danger' ? 'text-red-700 hover:bg-red-50'
          : 'text-slate-700 hover:bg-slate-100'
    }`;

  return (
    <div ref={rootRef} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        className="whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
        {label} <span aria-hidden="true">▾</span>
      </button>
      {open && <div role="menu" className="absolute right-0 z-40 mt-1 min-w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
        {actions.map((action) => action.href ? (
          <a key={action.label} role="menuitem" href={action.href} onClick={() => setOpen(false)} className={actionClass(action.tone)}>
            {action.label}
          </a>
        ) : (
          <button key={action.label} type="button" role="menuitem" disabled={action.disabled}
            onClick={() => { setOpen(false); action.onSelect?.(); }} className={`${actionClass(action.tone)} disabled:cursor-not-allowed disabled:opacity-40`}>
            {action.label}
          </button>
        ))}
      </div>}
    </div>
  );
}
