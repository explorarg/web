'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Bath, Check, CircleGauge, Footprints, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getSeatCategoryPricingFromTemplate, SEAT_CATEGORY_CODES, SEAT_CATEGORY_DEFINITIONS } from '@/lib/seats/categories';
import type { DepartureSeat, SeatLayoutTemplate, SeatStatus } from '@/types';

type Props = {
  template: SeatLayoutTemplate;
  seats: DepartureSeat[];
  selectedSeatIds?: string[];
  maxSelectable?: number;
  onChangeSelected?: (ids: string[]) => void;
  onSeatClick?: (seat: DepartureSeat) => void;
  currency?: string;
};

export const seatStates = {
  available: { label: 'Disponible', className: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  held: { label: 'En proceso', className: 'border-amber-300 bg-amber-50 text-amber-900' },
  reserved: { label: 'Reservada', className: 'border-slate-300 bg-slate-200 text-slate-600' },
  paid: { label: 'Pagada / Ocupada', className: 'border-slate-600 bg-slate-600 text-white' },
  blocked: { label: 'Bloqueada', className: 'border-rose-300 bg-rose-50 text-rose-800' },
  disabled: { label: 'No disponible', className: 'border-dashed border-slate-300 bg-slate-50 text-slate-500 line-through' },
  selected: { label: 'Seleccionada', className: 'border-blue-700 bg-blue-600 text-white' },
};

const specialCells = {
  driver: { label: 'Chofer', icon: CircleGauge },
  wc: { label: 'Baño', icon: Bath },
  stairs: { label: 'Escalera', icon: Footprints },
};

function rowLabel(row: number): string {
  return (row < 26 ? '' : rowLabel(Math.floor(row / 26) - 1)) + String.fromCharCode(65 + row % 26);
}

export default function SeatMap({ template, seats, selectedSeatIds: selected = [], maxSelectable,
  onChangeSelected, onSeatClick, currency = 'ARS' }: Props) {
  const [preview, setPreview] = useState<string>();
  const viewport = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setScrollable(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  const { floors, cols, rows, aisleCols = [], showRowLabels = true } = template;
  const positions = useMemo(() => new Map(seats.map(s => [`${s.floor}:${s.row}:${s.col}`, s])), [seats]);
  const specials = useMemo(() => new Map(template.specialCells?.map(s => [`${s.floor}:${s.row}:${s.col}`, s])), [template]);
  const prices = getSeatCategoryPricingFromTemplate(template);
  const categories = SEAT_CATEGORY_CODES.filter(code => seats.some(s => s.category === code));
  const amount = (s: DepartureSeat) => s.category ? Math.round((prices[s.category]?.amount ?? 0) * 100) : 0;
  const formatter = new Intl.NumberFormat('es-AR', { style: 'currency', currency: currency || 'ARS', minimumFractionDigits: 0 });
  const price = (cents: number) => cents ? `+ ${formatter.format(cents / 100)}` : 'Incluida';
  const chosen = selected.map(id => seats.find(s => s.seatId === id)).filter((s): s is DepartureSeat => !!s);
  const current = seats.find(s => s.seatId === preview) ?? chosen.at(-1);
  const full = maxSelectable != null && selected.length >= maxSelectable;
  const category = (s: DepartureSeat) => s.category ? SEAT_CATEGORY_DEFINITIONS[s.category] : undefined;
  const state = (s: DepartureSeat) => selected.includes(s.seatId) ? seatStates.selected : seatStates[s.status];
  const describe = (s: DepartureSeat) =>
    `Butaca ${s.label} · Piso ${s.floor + 1}, fila ${rowLabel(s.row)} · ${category(s)?.label ?? 'Estándar'} · ${price(amount(s))} · ${state(s).label}`;
  const columns = Array.from({ length: cols }, (_, i) => i);
  const tracks = columns.map(i => `${i && aisleCols.includes(i) ? '14px ' : ''}var(--seat)`).join(' ');
  const legend: (SeatStatus | 'selected')[] = ['available', 'selected', 'held', 'reserved', 'paid', 'blocked', 'disabled'];

  return (
    <div className="@container min-w-0 text-slate-800">
      <div className={cn('grid items-start gap-3', maxSelectable != null && (floors === 1
        ? '@[34rem]:grid-cols-[minmax(0,1fr)_14rem]' : floors === 2
        ? '@[46rem]:grid-cols-[minmax(0,1fr)_14rem]' : '@[61rem]:grid-cols-[minmax(0,1fr)_14rem]'))}>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs">
            {legend.filter(key => key === 'selected' || seats.some(s => s.status === key)).map(key =>
              <span key={key} className="flex items-center gap-1">
                <span className={cn('size-3 rounded border', seatStates[key].className)} />{seatStates[key].label}
              </span>)}
          </div>
          {scrollable && <p className="flex items-center justify-center gap-2 text-xs text-slate-600">
            <ArrowLeftRight size={15} /> Deslizá para ver {floors > 1 ? `los ${floors} pisos` : 'todas las butacas'}
          </p>}
          <div className="sticky top-0 z-10 flex min-h-10 items-center justify-center rounded-xl bg-[#12325D] px-3 py-2 text-center text-xs font-medium text-white" aria-live="polite">
            {current ? describe(current) : 'Tocá una butaca o pasá el cursor para consultar su ubicación y precio.'}
          </div>
          <div ref={viewport} role="region" aria-label="Pisos del micro" tabIndex={0} className="overflow-x-auto overscroll-x-contain pb-2">
            <div className="mx-auto flex w-max gap-2 px-1 [--seat:36px] @min-[64rem]:gap-3 @min-[64rem]:[--seat:40px]">
              {Array.from({ length: floors }, (_, floor) => {
                const available = seats.filter(s => s.floor === floor && s.status === 'available' && !selected.includes(s.seatId)).length;
                return (
                  <section key={floor} aria-label={`Piso ${floor + 1}`} className="min-w-44 rounded-[24px] border border-slate-200 bg-white px-2.5 py-3 shadow-sm">
                    <header className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#12325D]">Piso {floor + 1}</h3>
                      <span className="rounded-full bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800">{available} libres</span>
                    </header>
                    <div className="mx-auto my-2 w-4/5 rounded-t-[50%] border-t-4 border-sky-100 pt-1 text-center text-[10px] font-bold uppercase tracking-widest text-slate-500">Frente</div>
                    <div className="mx-auto grid w-fit items-center gap-1.5" style={{ gridTemplateColumns: `${showRowLabels ? '16px ' : ''}${tracks}` }}>
                      {Array.from({ length: rows }, (_, row) => (
                        <div key={row} className="contents">
                          {showRowLabels && <span className="text-center text-[11px] font-semibold text-slate-500">{rowLabel(row)}</span>}
                          {columns.map(col => {
                            const key = `${floor}:${row}:${col}`;
                            const s = positions.get(key);
                            const cell = specials.get(key);
                            const special = cell && cell.type !== 'empty' && specialCells[cell.type];
                            const active = s && selected.includes(s.seatId);
                            const allowed = s && (onSeatClick || (onChangeSelected && (active || (s.status === 'available' && !full))));
                            return (
                              <div key={key} className="contents">
                                {col > 0 && aisleCols.includes(col) && <span className="mx-auto h-full border-l border-dashed border-slate-200" />}
                                {cell && special ? (
                                  <div title={cell.label || special?.label} className="flex size-[var(--seat)] flex-col items-center justify-center rounded-lg bg-slate-100 text-[9px] text-slate-600">
                                    {special && <special.icon size={15} />}
                                    <span className="max-w-full truncate">{cell.label || special?.label}</span>
                                  </div>
                                ) : cell || !s ? <span className="size-[var(--seat)]" /> : (
                                  <button type="button" aria-label={describe(s)} title={describe(s)} aria-pressed={active} aria-disabled={!allowed}
                                    onFocus={() => setPreview(s.seatId)} onMouseEnter={() => setPreview(s.seatId)}
                                    onClick={() => {
                                      setPreview(s.seatId);
                                      if (!allowed) return;
                                      if (onSeatClick) return onSeatClick(s);
                                      onChangeSelected?.(active ? selected.filter(id => id !== s.seatId) : [...selected, s.seatId]);
                                    }}
                                    className={cn('relative flex size-[var(--seat)] items-center justify-center rounded-t-xl rounded-b-lg border border-b-[3px] text-xs font-bold transition focus-visible:ring-2 focus-visible:ring-sky-500',
                                      state(s).className, allowed ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : 'cursor-help')}>
                                    {s.label}
                                    {category(s) && <span className={cn('absolute bottom-0.5 h-1 w-5 rounded-full ring-1 ring-white', category(s)?.activeAccent)} />}
                                    {active && <Check className="absolute -right-1 -top-1 size-3.5 rounded-full bg-white text-blue-700 shadow" strokeWidth={3} />}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
            {categories.map(code => <span key={code} className="flex items-center gap-1.5">
              <span className={cn('h-1.5 w-4 rounded-full', SEAT_CATEGORY_DEFINITIONS[code].activeAccent)} />
              {SEAT_CATEGORY_DEFINITIONS[code].label} · {price(Math.round((prices[code]?.amount ?? 0) * 100))}
            </span>)}
          </div>
        </div>
        {maxSelectable != null && (
          <aside className="rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-sm @[46rem]:sticky @[46rem]:top-0">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#12325D]">{onChangeSelected ? 'Tu selección' : 'Butacas asignadas'}</h3>
              {onChangeSelected && selected.length > 0 && <button type="button" className="p-1 font-semibold text-teal-800 underline" onClick={() => onChangeSelected([])}>Limpiar</button>}
            </div>
            <p className="mt-1 text-slate-600">{selected.length} de {maxSelectable} · {selected.length > maxSelectable
              ? `Sobran: ${selected.length - maxSelectable}` : full ? 'Selección completa' : `Pendientes: ${maxSelectable - selected.length}`}</p>
            <div className="my-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-teal-500 transition-all" style={{ width: `${100 * selected.length / Math.max(1, maxSelectable)}%` }} />
            </div>
            <ul className="max-h-[36dvh] divide-y divide-slate-100 overflow-auto">
              {chosen.map(s => <li key={s.seatId} className="flex items-center justify-between gap-1 py-2">
                <div><strong>Butaca {s.label} · Piso {s.floor + 1}</strong>
                  <p className="mt-1 text-slate-600">{category(s)?.label ?? 'Estándar'} · {price(amount(s))}</p>
                </div>
                {onChangeSelected && <button type="button" className="rounded-full p-2 hover:bg-rose-50 hover:text-rose-700" aria-label={`Quitar butaca ${s.label} del piso ${s.floor + 1}`}
                  onClick={() => onChangeSelected(selected.filter(id => id !== s.seatId))}><X size={15} /></button>}
              </li>)}
            </ul>
            <p className="mt-2 flex flex-wrap justify-between gap-1 border-t pt-3 font-bold text-teal-800">Adicional <span>{formatter.format(chosen.reduce((sum, s) => sum + amount(s), 0) / 100)}</span></p>
          </aside>
        )}
      </div>
    </div>
  );
}
