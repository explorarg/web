import type { Reservation } from '@/components/landing-reserva/types';
import type { ledger } from '@/lib/sales/finance';
import { priceDetail } from '@/lib/sales/finance';

type Props = {
  sale: Reservation;
  summary: ReturnType<typeof ledger>;
  money: (amount: number) => string;
  fee?: number;
  preview: boolean;
  error?: string;
};

export default function SaleFinance({ sale, summary, money, fee, preview, error }: Props) {
  const d = priceDetail(sale);
  const storedFee = d.extras.find(e => e.code === 'administrativeFee')?.amount ?? 0;
  const line = (label: string, value: number, detail = '', strong = false, key = label) => (
    <div key={key} className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
      <dt className="min-w-0 break-words">{label}
        {detail && <span className="block text-xs font-normal text-slate-500">{detail}</span>}
      </dt>
      <dd className={`shrink-0 tabular-nums ${value < 0 ? 'text-emerald-700' : ''}`}>{money(value)}</dd>
    </div>
  );
  const movements = (cash: boolean) => summary.rows.filter(row => row.cash === cash)
    .map((row, i) => line(row.label, row.amount, row.detail, false, `${row.kind}-${i}`));
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <h2 className="font-semibold text-teal-800">Resumen financiero de la venta</h2>
      <p className="mb-3 text-xs text-slate-500">{sale.currency.toUpperCase()} · {preview ? 'Vista previa sin guardar' : 'Importes registrados'}</p>
      {error && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-amber-900">{error}</p>}
      {d.inconsistent && <div role="alert" className="my-2 rounded-lg bg-amber-50 p-3 text-amber-950">
        <strong>Revisar desglose histórico</strong>
        <p>Registrado: {money(sale.amountTotal)}</p>
        {d.calculated != null && <p>Calculado: {money(d.calculated)} · Diferencia: {money(sale.amountTotal - d.calculated)}</p>}
        {d.units != null && d.units !== d.gross && <p>Por tarifas individuales: {money(d.units)}</p>}
        <p>El saldo usa el importe registrado.</p>
      </div>}
      {fee != null && fee !== storedFee && <p className="mb-2 rounded-lg bg-sky-50 p-2 text-xs text-sky-900">
        Gastos administrativos por persona: {money(storedFee)} en la venta y {money(fee)} en la tarifa actual. Se conserva el precio histórico.
      </p>}
      <dl>
        {d.adults > 0 && d.adultPrice != null && line('Adultos', d.adults * d.adultPrice, `${d.adults} × ${money(d.adultPrice)}`)}
        {d.minors > 0 && d.minorPrice != null && line('Menores', d.minors * d.minorPrice, `${d.minors} × ${money(d.minorPrice)}`)}
        {d.gross != null ? line('Subtotal del paquete', d.gross, '', true) : <div>Sin subtotal histórico disponible</div>}
        {line('Descuento de comunidad', -d.discount, sale.communityPromotionCode || '')}
        {d.discount > 0 && d.gross != null && line('Paquete con descuento', d.gross - d.discount, '', true)}
      </dl>
      <dl className="mt-2 border-t pt-2">
        {d.extras.map((e, i) => line(e.label || e.code, e.total,
          e.scope === 'per_booking' ? 'Por reserva' : `${e.count} × ${money(e.amount)}`, false, `${e.code}-${i}`))}
        {line('Subtotal de extras', d.extrasTotal, !d.extras.length && d.extrasTotal ? 'Sin detalle histórico' : '', true)}
        {line('Total de la reserva', sale.amountTotal, '', true)}
      </dl>
      {!error && <>
        <dl className="mt-2 border-t pt-2">
          {movements(false)}
          {line('Ajustes netos', summary.totalAdjustments)}
          {summary.totalAdjustments < -sale.amountTotal && <div className="text-amber-800">Los descuentos superan el importe de la venta. Se aplicó el mínimo de cero.</div>}
          {line('Total de la venta', summary.billedTotal, '', true)}
        </dl>
        <details open={summary.rows.length <= 5} className="mt-2 border-t pt-3">
          <summary className="cursor-pointer font-medium">Pagos y devoluciones</summary>
          <dl>{movements(true)}</dl>
        </details>
        <dl>
          {line('Cobros', summary.received)}
          {line('Devoluciones', -summary.refunded)}
          {line('Total abonado neto', summary.totalPaid, '', true)}
        </dl>
        {summary.excluded.length > 0 && <details className="my-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
          <summary className="cursor-pointer">{summary.excluded.length} movimientos excluidos del saldo</summary>
          {summary.excluded.map((text, i) => <p key={i}>{text}</p>)}
        </details>}
        <div className={`mt-3 flex flex-wrap justify-between gap-2 rounded-xl p-3 font-semibold ${summary.balance > 0 ? 'bg-amber-50 text-amber-900' : 'bg-teal-50 text-teal-900'}`}>
          <span>{summary.balance > 0 ? 'Saldo pendiente' : summary.balance < 0 ? 'Saldo a favor' : 'Saldo conciliado'}</span>
          <span className="tabular-nums">{money(Math.abs(summary.balance))}</span>
        </div>
      </>}
    </section>
  );
}
