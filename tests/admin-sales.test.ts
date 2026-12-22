import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SaleFinance from '../components/admin/SaleFinance';
import { saleIndex, matchSale } from '../lib/sales/search';
import { ledger, editPrice, priceDetail } from '../lib/sales/finance';
import type { Reservation } from '../components/landing-reserva/types';

const sale = {
  reservationCode: '0301', currency: 'ars', people: 2, peopleAdults: 2, peopleMinors: 0,
  packageTitle: 'Villa Carlos Paz', date: '2027-12-28', selectedSeats: ['29', '28'],
  unitAmountAdults: 47999000, unitAmountMinors: 47999000,
  originalBaseSubtotalAmount: 95998000, baseSubtotalAmount: 95998000,
  extrasTotalAmount: 4000000, amountTotal: 99998000,
  selectedExtras: [{ code: 'administrativeFee', label: 'Gastos', amount: 2000000, scope: 'per_person' }],
} as Reservation;

test('0301: distintos formatos, campos combinados y sin coincidencias numéricas parciales', () => {
  const index = saleIndex({ ...sale, customerName: 'José González', customerPhone: '+54 9 11 3210-9876',
    passengerDetails: [{ firstName: 'María', lastName: 'Pérez', document: '12345678' }] });
  for (const text of ['0301', '301', '#0301', '#301', 'Reserva 0301', 'Venta 301']) {
    assert.equal(matchSale(index, text)?.score, 100);
  }
  for (const text of ['Carlos Paz Gonzalez', 'Perez Maria', '12.345.678', '11 3210-9876', '28/12/2027']) {
    assert.ok(matchSale(index, text), text);
  }
  assert.equal(matchSale(saleIndex({ reservationCode: '1301', customerPhone: '1130111111' }), '301'), null);
  assert.equal(matchSale(index, 'Carlos Mendoza'), null);
  assert.ok(matchSale(saleIndex(sale, 'Córdoba'), 'cordoba 301'));
  assert.ok(matchSale(index, '28-12-2027'));
  assert.ok(matchSale(index, 'butaca 29'));
});

test('el resumen distingue una tarifa actual distinta de un error histórico', () => {
  const summary = ledger(sale.amountTotal, [{ status: 'paid', amount: 99999000 }]);
  const render = (r: Reservation) => renderToStaticMarkup(createElement(SaleFinance, {
    sale: r, summary, fee: 3000000, preview: false, money: n => `$${n / 100}`,
  }));
  const html = render(sale);
  assert.match(html, /Saldo a favor/);
  assert.match(html, /\$10</);
  assert.match(html, /tarifa actual/);
  assert.doesNotMatch(html, /Revisar desglose/);
  assert.match(render({ ...sale, amountTotal: 135998000 }), /Revisar desglose/);
});

test('0301: desglose, sobrepago, control de diferencias y edición sin cambio de tarifas', () => {
  assert.equal(priceDetail(sale).calculated, 99998000);
  assert.equal(priceDetail(sale).inconsistent, false);
  assert.equal(priceDetail({ ...sale, amountTotal: 135998000 }).inconsistent, true);
  const s = ledger(sale.amountTotal, [{ amount: 49999000, status: 'paid' }, { amount: 50000000, status: 'paid' }]);
  assert.equal(s.balance, -1000);
  assert.equal(editPrice(sale, { people: 2, seats: ['28', '29'], pickup: '' }), null);
});

test('menores, descuento histórico, butacas, tarifa por reserva y recargo individual', () => {
  const r = { ...sale, peopleAdults: 1, peopleMinors: 1, unitAmountAdults: 10000, unitAmountMinors: 5000,
    originalBaseSubtotalAmount: 15000, baseSubtotalAmount: 14000, communityDiscountAmount: 1000,
    selectedExtras: [{ amount: 500, scope: 'per_booking' }, { amount: 200, scope: 'per_selected_seat', quantity: 2 }],
    extrasTotalAmount: 900, amountTotal: 14900 } as Reservation;
  assert.equal(priceDetail(r).calculated, 14900);
  const edited = editPrice(r, { people: 3, seats: ['29', '28'], pickup: '' });
  assert.equal(edited?.amountTotal, 24900);
  assert.equal(edited?.pricingSnapshot.baseSubtotalAmount, 24000);
  const one = editPrice({ ...sale, selectedSeats: [] }, { people: 1, seats: [], pickup: '' });
  assert.equal(one?.amountTotal, 47999000 * 1.5 + 2000000);
});

test('incluye todos los cobros válidos, ajustes, descuentos y reintegros en la moneda de la venta', () => {
  const s = ledger(10000, [
    ...Array.from({ length: 55 }, () => ({ amount: 100, status: 'approved' })),
    ...['pending', 'cancelled', 'rejected', 'refunded'].map(status => ({ amount: 500, status })),
    { amount: 100, currency: 'usd', status: 'paid' },
    { amount: 500, movementType: 'refund', status: 'refunded' },
    { amount: 300, movementType: 'extra', status: 'recorded' },
    { amount: 200, movementType: 'discount', status: 'recorded' },
    { amount: 100, movementType: 'adjustment', status: 'recorded' },
  ], 'ARS');
  assert.equal(s.excluded.length, 5);
  assert.equal(s.totalPaid, 5000);
  assert.equal(s.billedTotal, 10200);
  assert.equal(s.balance, 5200);
});
