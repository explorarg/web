import type { DepartureSeat, ReservationTravelerDetails, SeatLayoutTemplate } from '@/types';
import type { Reservation } from '@/components/landing-reserva/types';
import { isValidIsoDateString } from '@/lib/utils/argentine-date';
import { normalizeTravelerDetails } from './traveler-utils';
import { ROOM_TYPE_CONFIG } from './room-types';
import { isSeatCategoryCode, SEAT_CATEGORY_DEFINITIONS } from '@/lib/seats/categories';
import { getSeatCategoryExtraSelections, type computeReservationPricing } from '@/lib/packages/resolve-departure';

export type Traveler = Required<Omit<ReservationTravelerDetails, 'travelerType'>> & { usePrimaryPhone?: boolean };
export const emptyTraveler: Traveler = { firstName: '', lastName: '', document: '', birthDate: '', phone: '', country: '' };
export const documentKey = (value: string) => value.toUpperCase().replace(/[\s.-]/g, '');

// Older vendor reservations stored only accompanying travelers.
export function passengersWithHolder(r: Reservation) {
  const list = Array.isArray(r.passengerDetails) ? r.passengerDetails.filter(Boolean) : [];
  const holder = {
    firstName: r.customerFirstName ?? '', lastName: r.customerLastName ?? '',
    phone: r.customerPhone ?? '', country: r.customerCountry ?? '',
    birthDate: r.customerBirthDate ?? '', document: r.customerDocument ?? '',
  };
  if (list.length >= r.people) return list;
  const sameDocument = holder.document && documentKey(holder.document) === documentKey(list[0]?.document ?? '');
  const sameName = holder.firstName && holder.firstName === list[0]?.firstName && holder.lastName === list[0]?.lastName;
  if (sameDocument || (!holder.document && sameName)) return list;
  return [holder, ...list];
}

export function checkTravelers(input: Traveler[], email = '') {
  const documents = new Map<string, number>();
  const passengers = input.map((p, i) => normalizeTravelerDetails({
    ...p, phone: i && p.usePrimaryPhone ? input[0].phone : p.phone,
    travelerType: undefined,
  }));
  const errors = passengers.map((p, i) => {
    const issues: Partial<Record<keyof Traveler | 'email', string>> = {};
    if (p.firstName.length < 2 || p.firstName.length > 80) issues.firstName = 'Ingresá el nombre (2 a 80 caracteres).';
    if (p.lastName.length < 2 || p.lastName.length > 80) issues.lastName = 'Ingresá el apellido (2 a 80 caracteres).';
    const key = documentKey(p.document);
    if (!/^[\p{L}\d]{3,40}$/u.test(key) || p.document.length > 40) issues.document = 'Ingresá un DNI o pasaporte válido.';
    else if (documents.has(key)) issues.document = `El documento ya corresponde al pasajero ${documents.get(key)}.`;
    else documents.set(key, i + 1);
    if (!isValidIsoDateString(p.birthDate) || new Date(`${p.birthDate}T00:00:00`) > new Date() || p.age > 120)
      issues.birthDate = 'Revisá la fecha de nacimiento.';
    if (p.phone.replace(/\D/g, '').length < 8 || p.phone.length > 40 || !/^[\d +().-]+$/.test(p.phone))
      issues.phone = 'Ingresá un teléfono con al menos 8 dígitos.';
    if (p.country.length < 2 || p.country.length > 40) issues.country = 'Ingresá el país.';
    if (!i && email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) issues.email = 'Revisá el email.';
    return issues;
  });
  const minors = passengers.filter((p, i) => !errors[i].birthDate && p.travelerType === 'minor').length;
  return { passengers, errors, minors, complete: errors.filter(e => !Object.keys(e).length).length };
}

export function roomAllocation(roomType: string, people: number) {
  const capacity = ROOM_TYPE_CONFIG[roomType]?.maxOccupancy;
  const quantity = capacity && roomType !== 'full-day' ? Math.ceil(people / capacity) : 1;
  return { roomType, quantity: Math.max(1, quantity) };
}

export function selectedSeatsInfo(ids: string[], seats: DepartureSeat[], template: SeatLayoutTemplate | undefined) {
  const byId = new Map(seats.map(s => [s.seatId, s]));
  return ids.flatMap(id => {
    const s = byId.get(id);
    if (!s) return [];
    const category = isSeatCategoryCode(s.category) ? SEAT_CATEGORY_DEFINITIONS[s.category] : null;
    const extra = getSeatCategoryExtraSelections({ selectedSeats: [s.label], seatLayoutTemplate: template })[0];
    return [{ id, label: s.label, floor: s.floor + 1, category: category?.label ?? 'Estándar',
      tone: category?.surfaceClass ?? 'bg-slate-100 text-slate-700', amount: extra?.amount ?? 0 }];
  });
}

export function saleQuote(pricing: ReturnType<typeof computeReservationPricing>, discount: number) {
  return {
    currency: (pricing.currency ?? 'ars').toUpperCase(),
    base: pricing.baseSubtotalAmount, extras: pricing.extrasTotalAmount,
    discount, total: Math.max(0, pricing.subtotalAmount - discount),
  };
}

export function quoteMatches(expected: ReturnType<typeof saleQuote>, actual: ReturnType<typeof saleQuote>) {
  return expected.currency === actual.currency && expected.base === actual.base && expected.extras === actual.extras &&
    expected.discount === actual.discount && expected.total === actual.total;
}
