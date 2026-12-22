type Field = { label: string; value: string; text: string };
export type SaleMatch = { score: number; reason: string };

const normalize = (value: unknown) => String(value ?? '').normalize('NFD')
  .replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
const digits = (s: string) => s.replace(/\D/g, '');
const code = (s: string) => s.replace(/^0+(?=\d)/, '');
const phone = (s: string) => digits(s).replace(/^0054|^54(?=\d{10,11}$)/, '').replace(/^9(?=\d{10}$)|^0/, '');

// Both reservation snapshots and pending orders can have partially populated fields.
export function saleIndex(r: Record<string, any>, destination?: string) {
  const fields: Field[] = [];
  function add(label: string, ...values: unknown[]) {
    for (const value of values) {
      const text = normalize(value);
      if (text) fields.push({ label, value: String(value), text });
    }
  }
  add('Reserva', r.reservationCode);
  add('ID', r.id, r.orderId, r.payment?.externalReference);
  add('Titular', r.customerName, r.customer?.name, [r.customerFirstName, r.customerLastName].join(' '));
  add('Email', r.customerEmail, r.customer?.email);
  add('Documento', r.customerDocument, r.customer?.document);
  add('Teléfono', r.customerPhone, r.customer?.phone);
  add('Vendedor', r.referredBy?.vendorName);
  add('Destino', destination);
  add('Mercado Pago', r.mercadoPagoPaymentId, r.payment?.paymentId);
  for (const p of Array.isArray(r.passengerDetails) ? r.passengerDetails : []) {
    add('Pasajero', [p?.firstName, p?.lastName].join(' '));
    add('Documento', p?.document);
    add('Teléfono', p?.phone);
  }
  for (const item of [r, ...(Array.isArray(r.items) ? r.items : [])]) {
    add('Paquete', item?.packageTitle, item?.experienceTitle, item?.destino, item?.packageSnapshot?.destino);
    add('ID', item?.holdId);
    for (const seat of Array.isArray(item?.selectedSeats) ? item.selectedSeats : []) add('Butaca', `Butaca ${seat}`);
    add('Salida', item?.date, item?.date?.split?.('-').reverse().join('/'));
  }
  return fields;
}

export function matchSale(fields: Field[], input: string): SaleMatch | null {
  const q = normalize(input);
  if (!q) return null;
  const date = q.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (date) {
    const iso = `${date[3]}-${date[2].padStart(2, '0')}-${date[1].padStart(2, '0')}`;
    const departure = fields.find(f => f.label === 'Salida' && f.text === iso);
    return departure ? { score: 90, reason: `Salida: ${iso}` } : null;
  }
  const number = q.match(/^(?:(?:reserva|venta)\s*)?#?\s*(\d+)$/)?.[1];
  const hit = (f: Field, score: number) => ({ score, reason: `${f.label}: ${f.value}` });
  if (number) {
    const exact = fields.find(f => f.label === 'Reserva' && code(f.text) === code(number));
    if (exact) return hit(exact, 100);
    if (q !== number) return null;
  }
  const exact = fields.find(f => f.text === q);
  if (exact) return hit(exact, 90);
  if (/^[+\d().\s-]+$/.test(q)) {
    const n = digits(q);
    if (n.length < 6 || /^\d{4}-\d{2}-\d{2}$/.test(q)) return null;
    const contact = fields.find(f =>
      (f.label === 'Documento' && /^\d[\d. -]*$/.test(f.text) && digits(f.text) === n) ||
      (f.label === 'Teléfono' && (phone(f.text) === phone(q) || (n.length >= 8 && digits(f.text).endsWith(n)))));
    return contact ? hit(contact, 80) : null;
  }
  const matches = new Set<Field>();
  for (const part of q.split(' ')) {
    const field = fields.find(f => /^\d+$/.test(part)
      ? (f.label === 'Reserva' && code(f.text) === code(part)) || f.text === part
      : f.text.includes(part));
    if (!field) return null;
    matches.add(field);
  }
  return { score: matches.size === 1 ? 60 : 40, reason: [...matches].map(f => hit(f, 0).reason).join(' · ') };
}
