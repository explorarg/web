'use client';

import { Armchair, Loader2 } from 'lucide-react';
import { DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { DepartureSeat, SeatLayoutTemplate } from '@/types';
import SeatMap from './SeatMap';

type Props = {
  data?: { template: SeatLayoutTemplate; seats: DepartureSeat[] } | null;
  title: string;
  loading: boolean;
  selected: string[];
  limit: number;
  currency?: string;
  onChange?: (ids: string[]) => void;
  onRetry?: () => void;
  onSave?: () => void;
  saving?: boolean;
};

export default function SeatDialogContent({ data, title, loading, selected, limit, currency, onChange, onRetry, onSave, saving }: Props) {
  const { floors = 1, cols = 4, aisleCols } = data?.template ?? {};
  const width = Math.max(600, floors * (cols * 46 + (aisleCols?.length ?? 0) * 20 + 72) + 296);
  const pending = limit - selected.length;
  const status = pending === 0 ? 'Selección completa' : pending < 0 ? `Quitá ${-pending}` : `Faltan ${pending}`;
  return (
    <DialogContent style={{ width }} showCloseButton={!saving}
      className="flex max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-[calc(100vw-2rem)]">
      <DialogHeader className="shrink-0 flex-row items-center gap-3 border-b p-3 pr-12 text-left sm:px-5 sm:pr-12">
        <Armchair className="size-10 shrink-0 rounded-xl bg-teal-50 p-2 text-teal-700" />
        <div>
          <DialogTitle className="text-base text-[#12325D]">{title}</DialogTitle>
          <DialogDescription className="text-xs">{onChange ? `${selected.length} de ${limit} seleccionadas` : 'Solo lectura'}
            {data && ` · ${floors} ${floors === 1 ? 'piso' : 'pisos'}`}</DialogDescription>
        </div>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto overscroll-contain bg-slate-50 p-3 sm:p-5">
        {loading ? <div role="status" className="flex justify-center gap-2 py-12 text-sm"><Loader2 className="size-5 animate-spin" /> Cargando butacas…</div>
          : data ? <SeatMap template={data.template} seats={data.seats} selectedSeatIds={selected} maxSelectable={limit}
              currency={currency} onChangeSelected={saving ? undefined : onChange} />
          : <div className="space-y-3 py-8 text-center text-sm">
              <p>No hay un mapa de butacas disponible para esta salida.</p>
              {onRetry && <Button type="button" variant="outline" onClick={onRetry}>Volver a cargar</Button>}
            </div>}
      </div>
      <footer className="flex shrink-0 items-center justify-end gap-2 border-t p-3 sm:px-5">
        {data && onChange && <span role="status" className="mr-auto text-xs font-semibold text-teal-800">{status}</span>}
        {onSave && <DialogClose asChild><Button type="button" variant="outline" disabled={saving}>Cancelar</Button></DialogClose>}
        {onSave ? <Button type="button" disabled={saving || loading || !data || pending !== 0} onClick={onSave}>{saving ? 'Guardando…' : 'Guardar'}</Button>
          : <DialogClose asChild><Button type="button">{!onChange || !data ? 'Cerrar' : pending ? 'Listo' : 'Confirmar selección'}</Button></DialogClose>}
      </footer>
    </DialogContent>
  );
}
