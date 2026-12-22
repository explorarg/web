import { NextResponse } from 'next/server';
import { requireAdminToken } from '@/lib/adminAuth';
import { db } from '@/lib/firebase';
import { collection, documentId, getDocs, limit, orderBy, query, startAfter } from 'firebase/firestore';
import { serializeFirestoreData } from '@/lib/utils/serialize';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    await requireAdminToken(request);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Autenticación inválida' },
      { status: 401 }
    );
  }

  try {
    const params = new URL(request.url).searchParams;
    async function page(name: string) {
      const cursor = params.get(name);
      if (cursor === '') return { items: [], next: '' };
      const snapshot = await getDocs(query(collection(db, name), orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []), limit(100)));
      return {
        items: snapshot.docs.map(d => ({ ...d.data(), id: d.id })),
        next: snapshot.size === 100 ? snapshot.docs[99].id : '',
      };
    }
    const [reservas, orders] = await Promise.all([page('reservas'), page('orders')]);

    return NextResponse.json({
      ok: true,
      reservas: serializeFirestoreData(reservas.items),
      orders: serializeFirestoreData(orders.items),
      next: reservas.next || orders.next ? { reservas: reservas.next, orders: orders.next } : null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudieron cargar las ventas' },
      { status: 500 }
    );
  }
}
