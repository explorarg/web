import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartSeatOptions, cartSeatSelection } from '../lib/seats/cart-selection';
import type { DepartureSeat } from '../types';

const seats: DepartureSeat[] = ['11', '21', '31'].map((label, floor) => ({
  id: label, seatId: `seat-${label}`, label, floor, row: 0, col: 0, baseStatus: 'available',
  status: floor === 2 ? 'available' : 'held', holdId: floor === 0 ? 'own' : 'other',
}));

test('solo se pueden volver a elegir las butacas retenidas por el mismo ítem', () => {
  const options = cartSeatOptions(seats, 'own');
  assert.deepEqual(options.map(s => s.status), ['available', 'held', 'available']);
  assert.equal(seats[0].status, 'held');
  assert.deepEqual(cartSeatSelection(options, ['11 (Fila A, Col 1)', '21']), ['seat-11']);
});

test('refrescar el mapa conserva el cambio de piso o la selección vacía y quita las ocupadas', () => {
  const options = cartSeatOptions(seats, 'own');
  assert.deepEqual(cartSeatSelection(options, ['11'], ['seat-31', 'seat-21']), ['seat-31']);
  assert.deepEqual(cartSeatSelection(options, ['11'], []), []);
});
