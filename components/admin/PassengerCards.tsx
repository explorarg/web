'use client';

import { useState } from 'react';
import { CheckCircle2, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArgentineDateInput } from '@/components/ui/argentine-date-input';
import type { checkTravelers, Traveler } from '@/lib/reservas/manual-sale';

const fields = {
  firstName: 'Nombre', lastName: 'Apellido', document: 'DNI o pasaporte',
  birthDate: 'Fecha de nacimiento', phone: 'Teléfono', country: 'País', email: 'Email (opcional)',
};
type Field = keyof typeof fields;
type Props = {
  travelers: Traveler[];
  review: ReturnType<typeof checkTravelers>;
  email: string;
  onEmail: (email: string) => void;
  onChange: (index: number, field: keyof Traveler, value: string | boolean) => void;
  attempted: boolean;
};

export function focusPassenger(index: number, field = 'firstName') {
  const card = document.getElementById(`traveler-${index}`) as HTMLDetailsElement | null;
  if (!card) return;
  card.open = true;
  requestAnimationFrame(() => {
    const input = document.getElementById(`traveler-${index}-${field}`);
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: 'center' });
  });
}

export default function PassengerCards({ travelers, review, email, onEmail, onChange, attempted }: Props) {
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const touch = (id: string) => setTouched(prev => new Set(prev).add(id));
  return <div className="space-y-3">
    <p className="text-sm font-medium text-teal-800" aria-live="polite">
      {review.complete} de {travelers.length} completos
    </p>
    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
      <div className="h-full bg-teal-600 transition-all" style={{ width: `${100 * review.complete / travelers.length}%` }} />
    </div>
    {travelers.map((p, i) => {
      const errors = review.errors[i];
      const complete = !Object.keys(errors).length;
      const id = `traveler-${i}`;
      const person = review.passengers[i];
      return <details id={id} key={id} open={i === 0} className="group rounded-xl border border-slate-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl p-3 sm:p-4">
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-teal-800">Pasajero {i + 1} · {i === 0 ? 'Titular' : 'Acompañante'}</span>
            <span className="block break-words text-sm font-semibold text-slate-900">{[p.firstName, p.lastName].join(' ').trim() || 'Completar datos'}</span>
            <span className="block break-words text-xs text-slate-500">
              {[p.document, !errors.birthDate && `${person.age} años · ${person.travelerType === 'minor' ? 'Menor' : 'Adulto'}`].filter(Boolean).join(' · ')}
            </span>
          </span>
          {complete ? <CheckCircle2 aria-label="Completo" className="size-5 text-teal-700" /> :
            <span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Pendiente</span>}
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-4 border-t px-3 py-4 sm:grid-cols-2 sm:px-4">
          {(Object.keys(fields) as Field[]).map(field => {
            if (i && field === 'email') return null;
            const key = `${id}-${field}`;
            const linked = field === 'phone' && p.usePrimaryPhone;
            const issue = (attempted || touched.has(key) || (field === 'document' && errors.document?.includes('pasajero'))) && errors[field];
            return <div key={key} className="min-w-0 space-y-1.5">
              <Label htmlFor={key}>{fields[field]}{field !== 'email' && ' *'}</Label>
              {field === 'birthDate' ?
                <ArgentineDateInput id={key} placeholder="DD/MM/AAAA" value={p.birthDate}
                  onChange={v => onChange(i, field, v)} onBlur={() => touch(key)} invalidateDraft /> :
                <Input id={key} type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                  autoComplete="off" readOnly={Boolean(linked)} aria-invalid={Boolean(issue)}
                  aria-describedby={issue ? `${key}-error` : undefined}
                  value={field === 'email' ? email : linked ? travelers[0].phone : p[field]}
                  onChange={e => field === 'email' ? onEmail(e.target.value) : onChange(i, field, e.target.value)}
                  onBlur={() => touch(key)} />}
              {i > 0 && field === 'phone' && <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={!!linked} onChange={e => onChange(i, 'usePrimaryPhone', e.target.checked)} />
                Usar teléfono del titular
              </label>}
              {issue && <p role="alert" id={`${key}-error`} className="text-xs text-rose-700">{issue}</p>}
            </div>;
          })}
          {i + 1 < travelers.length && <Button type="button" variant="outline" className="self-end" onClick={() => {
            const first = Object.keys(errors)[0];
            if (first) {
              Object.keys(errors).forEach(f => touch(`${id}-${f}`));
              focusPassenger(i, first);
              return;
            }
            (document.getElementById(id) as HTMLDetailsElement).open = false;
            focusPassenger(i + 1);
          }}>Continuar al pasajero {i + 2}</Button>}
        </div>
      </details>;
    })}
  </div>;
}
