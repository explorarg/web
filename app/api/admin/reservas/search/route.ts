import { NextResponse } from 'next/server';
import { requireAdminToken } from '@/lib/adminAuth';
import { db } from '@/lib/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { matchSale, saleIndex } from '@/lib/sales/search';
import { buildVentaStatuses } from '@/lib/sales/status';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    await requireAdminToken(request);
  } catch {
    return NextResponse.json({ error: 'Autenticación inválida' }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const q = params.get('q')?.trim();
  if (!q || q.length > 120) return NextResponse.json({ error: 'Búsqueda inválida' }, { status: 400 });
  const date = params.get('date');
  const status = params.get('status');
  const packageId = params.get('packageId');
  const method = params.get('paymentMethod');
  const seat = params.get('seat')?.trim();
  const source = collection(db, 'reservas');
  const [snap, packages] = await Promise.all([
    getDocs(date ? query(source, where('date', '==', date))
      : status ? query(source, where('status', '==', status)) : source),
    /\p{L}/u.test(q) ? getDocs(collection(db, 'paquetes')) : null,
  ]);
  const destinations = new Map(packages?.docs.map(p => [p.id, p.get('destino')]));
  const results = [];
  for (const doc of snap.docs) {
    const r = doc.data();
    const paymentMethod = r.createdByAdmin ? 'admin' : r.paymentMethod ?? 'mercadopago';
    if ((packageId && (r.packageId ?? r.experienceId) !== packageId) ||
        (status && r.status !== status) || (method && paymentMethod !== method) ||
        (seat && !r.selectedSeats?.map(String).includes(seat))) continue;
    const match = matchSale(saleIndex({ ...r, id: doc.id }, destinations.get(r.packageId ?? r.experienceId)), q);
    if (!match) continue;
    const statuses = buildVentaStatuses(r as Parameters<typeof buildVentaStatuses>[0]);
    results.push({
      id: doc.id, reservationCode: r.reservationCode, customerName: r.customerName, customerEmail: r.customerEmail,
      status: r.status, ...statuses, packageTitle: r.packageTitle ?? r.experienceTitle, date: r.date,
      people: r.people, paymentMethod, selectedSeats: r.selectedSeats, amountTotal: r.amountTotal,
      currency: r.currency, orderId: r.orderId, mercadoPagoPaymentId: r.mercadoPagoPaymentId,
      vendorName: r.referredBy?.vendorName, match,
    });
  }
  return NextResponse.json({ items: results.sort((a, b) => b.match.score - a.match.score) });
}
