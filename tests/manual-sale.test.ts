import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Reservation } from '../components/landing-reserva/types';
import type { DepartureSeat, Paquete, SeatLayoutTemplate } from '../types';
import { checkTravelers, emptyTraveler, passengersWithHolder, quoteMatches, roomAllocation, saleQuote, selectedSeatsInfo } from '../lib/reservas/manual-sale';
import { computeReservationPricing, resolveReservationExtraSelections, withSinglePassengerSurcharge } from '../lib/packages/resolve-departure';
import { priceDetail } from '../lib/sales/finance';

const primary = {
  firstName: 'Ana', lastName: 'Pérez', birthDate: '1990-01-01', phone: '1155555555',
  country: 'Argentina', document: '12.345.678',
};
const child = { ...primary, firstName: 'Eva', birthDate: '2020-02-29', document: '99999999', phone: '', usePrimaryPhone: true };
const booking = {
  id: 'test', experienceId: 'pkg', experienceSlug: 'viaje', experienceTitle: 'Viaje', date: 'sin-fecha',
  customerEmail: '', customerName: 'Ana Pérez', createdAt: new Date(), status: 'reserved', paymentMethod: 'admin',
} as const;

test('una ficha por persona, sin descartar acompañantes incompletos', () => {
  for (const size of [1, 2, 3, 50]) {
    const group = [primary, ...Array.from({ length: size - 1 }, (_, i) => ({ ...child, document: `ABC${i}` }))];
    const review = checkTravelers(group);
    assert.equal(review.passengers.length, size);
    assert.equal(review.complete, size);
    assert.equal(review.minors, size - 1);
    assert.ok(review.passengers.every(p => p.phone === primary.phone));
    assert.equal(review.passengers.filter(p => p.document === primary.document).length, 1);
  }
  const pending = checkTravelers([primary, emptyTraveler, child]);
  assert.equal(pending.complete, 2);
  assert.ok(pending.errors[1].document);
  assert.equal(pending.passengers.length, 3);
});

test('DNI repetido, fechas imposibles o futuras, teléfono y email inválidos', () => {
  const r = checkTravelers([primary, { ...child, document: '12345678', birthDate: '2025-02-29' },
    { ...primary, birthDate: '2999-01-01', phone: '--------' }], 'sin-arroba');
  assert.ok(r.errors[0].email);
  assert.match(r.errors[1].document!, /pasajero 1/);
  assert.ok(r.errors[1].birthDate && r.errors[2].birthDate && r.errors[2].phone);
});

test('lectura de reservas antiguas con o sin titular en la lista', () => {
  for (const list of [[primary, child], [child]]) {
    const r = { people: 2, passengerDetails: list, customerDocument: primary.document, customerFirstName: 'Ana' } as Reservation;
    assert.deepEqual(passengersWithHolder(r).map(p => p.firstName), ['Ana', 'Eva']);
  }
});

test('habitaciones suficientes según la capacidad del tipo elegido', () => {
  assert.equal(roomAllocation('twin', 3).quantity, 2);
  assert.equal(roomAllocation('simple', 4).quantity, 4);
  assert.equal(roomAllocation('full-day', 5).quantity, 1);
});

test('los importes por butaca y ascenso concilian con el detalle guardado y el cupón', () => {
  const pkg = { precio: 100000, moneda: 'ARS', gastosAdministrativos: 20000,
    pickupPointsConfig: [{ label: 'Centro', hasExtra: true, extraAmount: 500 }] } as Paquete;
  const seats = [{ seatId: 'A', floor: 0, label: '12' }, { seatId: 'B', floor: 1, label: '28', category: 'panoramicos' }] as DepartureSeat[];
  const template: SeatLayoutTemplate = { id: 'map', name: 'Micro', busType: 'doble', floors: 2, rows: 1, cols: 1,
    createdAt: new Date(), seats, categoryPricing: { panoramicos: { amount: 30000 } } };
  const selected = selectedSeatsInfo(['A', 'B'], seats, template);
  assert.deepEqual(selected.map(s => [s.floor, s.amount]), [[1, 0], [2, 3000000]]);
  const extras = resolveReservationExtraSelections({ paquete: pkg, pickupPoint: 'Centro', selectedSeats: selected.map(s => s.label), seatLayoutTemplate: template });
  const price = computeReservationPricing(pkg, 'sin-fecha', { peopleAdults: 1, peopleMinors: 1, selectedExtras: extras });
  const quote = saleQuote(price, 500000);
  assert.equal(quote.total, 26600000);
  assert.ok(!quoteMatches(quote, { ...quote, extras: quote.extras + 1 }));
  assert.ok(!quoteMatches(quote, { ...quote, discount: 0 }));
  const detail = priceDetail({ ...booking, ...price, currency: quote.currency, amountTotal: quote.total, selectedExtras: extras,
    communityDiscountAmount: quote.discount, originalBaseSubtotalAmount: quote.base,
    baseSubtotalAmount: quote.base - quote.discount });
  assert.equal(detail.inconsistent, false);
  assert.equal(detail.calculated, quote.total);
});

test('el recargo individual figura una sola vez al guardar', () => {
  const pricing = computeReservationPricing({ precio: 1000 } as Paquete, 'sin-fecha', { peopleAdults: 1 });
  const selectedExtras = withSinglePassengerSurcharge(pricing);
  const quote = saleQuote(pricing, 0);
  assert.equal(quote.total, 150000);
  assert.equal(priceDetail({ ...booking, ...pricing, currency: quote.currency, amountTotal: quote.total, selectedExtras }).calculated, quote.total);
});
