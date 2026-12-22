import type { Reservation } from '@/components/landing-reserva/types';
import type { Paquete, SeatLayoutTemplate } from '@/types';
import {
  getReservationExtraTotalAmount, resolveReservationExtraSelections, withSinglePassengerSurcharge,
} from '@/lib/packages/resolve-departure';

const labels = {
  payment: 'Pago', refund: 'Devolución', extra: 'Extra', adjustment: 'Ajuste', discount: 'Descuento',
};
type Kind = keyof typeof labels;
type Movement = { movementType?: unknown; status?: unknown; currency?: unknown; amount?: unknown; message?: unknown };
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function ledger(baseTotal: number, payments: Movement[], currency?: string) {
  const rows = [];
  const excluded: string[] = [];
  const excludedMovements = new Set<Movement>();
  let received = 0, refunded = 0, totalAdjustments = 0;
  for (const p of payments) {
    const kind = String(p.movementType ?? 'payment').trim().toLowerCase() as Kind;
    const status = String(p.status ?? '').trim().toLowerCase();
    const allowed = kind === 'payment' ? ['paid', 'approved'] : kind === 'refund' ? ['refunded', 'approved'] : ['recorded'];
    const otherCurrency = currency && p.currency && String(p.currency).toUpperCase() !== currency.toUpperCase();
    // Older manual entries have a movement type but no status.
    if (!Object.hasOwn(labels, kind) || !valid(p.amount) || otherCurrency ||
        (status ? !allowed.includes(status) : !p.movementType)) {
      excluded.push(`${p.message || labels[kind] || 'Movimiento'} · ${otherCurrency ? p.currency : status || 'sin validar'}`);
      excludedMovements.add(p);
      continue;
    }
    const amount = kind === 'refund' || kind === 'discount' ? -p.amount : p.amount;
    const cash = kind === 'payment' || kind === 'refund';
    if (kind === 'payment') received += amount;
    else if (kind === 'refund') refunded += p.amount;
    else totalAdjustments += amount;
    rows.push({ kind, cash, label: labels[kind], detail: String(p.message ?? ''), amount });
  }
  const totalPaid = received - refunded;
  const billedTotal = Math.max(0, baseTotal + totalAdjustments);
  return { rows, excluded, excludedMovements, received, refunded, totalPaid, totalAdjustments, billedTotal, balance: billedTotal - totalPaid };
}

export function priceDetail(r: Reservation) {
  const snapshot = r.pricingSnapshot;
  const discount = r.communityDiscountAmount ?? 0;
  const minors = r.peopleMinors ?? 0;
  const adults = r.peopleAdults ?? r.people - minors;
  const adultPrice = r.unitAmountAdults ?? r.pricingBaseUnitAmount;
  const minorPrice = r.unitAmountMinors ?? r.pricingBaseUnitAmount;
  const extras = (Array.isArray(r.selectedExtras) ? r.selectedExtras : []).filter(Boolean).map(item => ({
    ...item, total: getReservationExtraTotalAmount(item, r.people),
    count: item.scope === 'per_booking' ? 1 : item.scope === 'per_selected_seat' ? Math.max(1, item.quantity ?? 1) : r.people,
  }));
  const savedExtras = r.extrasTotalAmount ?? snapshot?.extrasTotalAmount;
  const extrasTotal = extras.length ? extras.reduce((sum, e) => sum + e.total, 0) : savedExtras ?? 0;
  const units = (!adults || valid(adultPrice)) && (!minors || valid(minorPrice)) && adults + minors === r.people
    ? adults * (adultPrice ?? 0) + minors * (minorPrice ?? 0) : null;
  const net = r.baseSubtotalAmount ?? snapshot?.baseSubtotalAmount;
  const gross = r.originalBaseSubtotalAmount ?? (net != null ? net + discount : units);
  const calculated = gross == null ? null : gross - discount + extrasTotal;
  const inconsistent = !valid(r.amountTotal) || !valid(discount) || !valid(extrasTotal) ||
    extras.some(e => !valid(e.amount) || !valid(e.count)) ||
    (calculated != null && calculated !== r.amountTotal) ||
    (savedExtras != null && savedExtras !== extrasTotal) ||
    (net != null && gross != null && net !== gross - discount) ||
    (units != null && units !== gross) || adults + minors !== r.people ||
    (snapshot != null && (snapshot.amountTotal !== r.amountTotal ||
      (snapshot.extrasTotalAmount != null && snapshot.extrasTotalAmount !== extrasTotal) ||
      (snapshot.baseSubtotalAmount != null && snapshot.baseSubtotalAmount !== net)));
  return { adults, minors, adultPrice, minorPrice, units, gross, discount, extras, extrasTotal, calculated, inconsistent };
}

type Change = { people: number; adults?: number | null; minors?: number | null; seats: string[]; pickup: string };
const seatKey = (seats: string[]) => JSON.stringify([...seats].sort());

// Only changed choices get new prices. A contact edit must never reprice a booking.
export function editPrice(r: Reservation, change: Change, pkg?: Paquete | null, template?: SeatLayoutTemplate | null) {
  if (!Number.isInteger(change.people) || change.people < 1 || change.people > 50) throw new Error('Cantidad de pasajeros inválida.');
  const seatsChanged = seatKey(change.seats) !== seatKey(r.selectedSeats ?? []);
  const pickupChanged = change.pickup.trim() !== (r.pickupPoint ?? '').trim();
  const minors = change.minors ?? Math.min(r.peopleMinors ?? 0, change.people);
  const adults = change.adults ?? change.people - minors;
  const peopleChanged = r.people !== change.people || minors !== (r.peopleMinors ?? 0) || adults !== (r.peopleAdults ?? r.people - minors);
  if (!peopleChanged && !seatsChanged && !pickupChanged) return null;
  if (adults + minors !== change.people || adults < 0 || minors < 0) throw new Error('Revisá la cantidad de adultos y menores.');
  const d = priceDetail(r);
  if (d.inconsistent || d.gross == null || (!d.extras.length && d.extrasTotal))
    throw new Error('Revisá el desglose histórico antes de cambiar pasajeros o adicionales.');
  let gross = d.gross;
  if (peopleChanged) {
    if ((adults && !valid(d.adultPrice)) || (minors && !valid(d.minorPrice)))
      throw new Error('Falta la tarifa histórica de los pasajeros.');
    gross = (d.adultPrice ?? 0) * adults + (d.minorPrice ?? 0) * minors;
  }
  if (gross < d.discount) throw new Error('El descuento supera el nuevo subtotal.');
  const replace = (e: { code: string; source?: string | null }) =>
    (pickupChanged && e.code === 'pickupPoint') || (seatsChanged && (e.source === 'seatCategory' || e.source === 'seatLayout'));
  let selectedExtras = [...(r.selectedExtras ?? [])].filter(e => !replace(e));
  if (seatsChanged || pickupChanged) {
    if (!pkg || (seatsChanged && change.seats.length && !template)) throw new Error('Faltan tarifas de butacas o ascenso.');
    selectedExtras.push(...resolveReservationExtraSelections({
      paquete: pkg, pickupPoint: change.pickup, selectedSeats: change.seats, seatLayoutTemplate: template,
    }).filter(replace));
  }
  if (change.people !== r.people) selectedExtras = withSinglePassengerSurcharge({ selectedExtras, people: change.people, baseSubtotalAmount: gross });
  const extrasTotalAmount = selectedExtras.reduce((sum, e) => sum + getReservationExtraTotalAmount(e, change.people), 0);
  const baseSubtotalAmount = gross - d.discount;
  const amountTotal = baseSubtotalAmount + extrasTotalAmount;
  const unitAmount = Math.round(amountTotal / change.people);
  return {
    people: change.people, peopleAdults: adults, peopleMinors: minors, selectedExtras,
    originalBaseSubtotalAmount: gross, baseSubtotalAmount, extrasTotalAmount, amountTotal,
    pricingSnapshot: { ...r.pricingSnapshot, unitAmount, unitPrice: unitAmount / 100, people: change.people,
      amountTotal, baseSubtotalAmount, extrasTotalAmount, currency: r.currency.toUpperCase(), paymentMethod: r.paymentMethod },
  };
}
