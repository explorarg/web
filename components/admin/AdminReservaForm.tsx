'use client';

import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PassengerCards, { focusPassenger } from './PassengerCards';
import { checkTravelers, emptyTraveler, roomAllocation, saleQuote, selectedSeatsInfo, type Traveler } from '@/lib/reservas/manual-sale';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { Loader2, Trash2, CheckCircle2, XCircle, TicketPercent } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import type {
  ReservationRoomSelection,
  ReservationRoomType,
  ReservationStatus,
} from '@/components/landing-reserva/types';
import type { Vendor, ReferralLink } from '@/types/vendor';
import type { DepartureSeat, Paquete, SeatLayoutTemplate } from '@/types';
import { getVendors, getReferralLinksByVendor } from '@/lib/vendors';
import SeatMap from '@/components/seats/SeatMap';
import {
  computeReservationPricing,
  getReservationExtraTotalAmount,
  getOperationalDepartureDates,
  resolveDepartureConfig,
  resolveReservationExtraSelections,
  withSinglePassengerSurcharge,
} from '@/lib/packages/resolve-departure';
import {
  getPackageRoomTypes,
  getPackageRoomTypeLabel,
  getPackageRoomTypeOptions,
  getRoomSelectionSummary,
} from '@/lib/reservas/room-types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  paquetes: Paquete[];
  submissionMode?: 'admin' | 'vendor';
  lockedVendor?: Pick<Vendor, 'id' | 'name' | 'email'> | null;
  existingReservationsHref?: string;
  successRedirectBuilder?: (reservationId: string) => string;
};

type FormState = {
  customerEmail: string;
  customerComments: string;
  selectedPackageId: string;
  date: string;
  adults: number;
  minors: number;
  status: ReservationStatus;
  allowOverbook: boolean;
  vendorId: string;
  selectedReferralCode: string;
  manualReferralCode: string;
  pickupPoint: string;
  roomType: ReservationRoomType | '';
  roomSelection: ReservationRoomSelection[];
  selectedSeatIds: string[];
  passengerDetails: Traveler[];
};

const getDefaultFormState = (paquetes: Paquete[]): FormState => ({
  customerEmail: '',
  customerComments: '',
  selectedPackageId: paquetes[0]?.id ?? '',
  date: 'sin-fecha',
  adults: 1,
  minors: 0,
  status: 'reserved',
  allowOverbook: false,
  vendorId: '',
  selectedReferralCode: '',
  manualReferralCode: '',
  pickupPoint: '',
  roomType: '',
  roomSelection: [],
  selectedSeatIds: [],
  passengerDetails: [{ ...emptyTraveler }],
});

const formatAmountCents = (amount: number, currency: string): string => {
  const value = Math.max(0, Number(amount) || 0) / 100;
  if (currency === 'ARS') return `$${value.toLocaleString('es-AR')}`;
  if (currency === 'BRL') return `R$ ${value.toLocaleString('pt-BR')}`;
  if (currency === 'USD') return `USD ${value.toLocaleString('en-US')}`;
  return `${value.toFixed(2)} ${currency}`;
};

type AttachmentPreview = {
  id: string;
  key: string;
  url: string;
  name: string;
  type?: string;
};

const statusOptions: { value: ReservationStatus; label: string }[] = [
  { value: 'reserved', label: 'Reservada (pendiente de cobro)' },
  { value: 'pending', label: 'Pendiente' },
  { value: 'completed', label: 'Completada' },
];

// Componente de feedback de validación
function ValidationFeedback({ valid, message }: { valid: boolean | null; message?: string }) {
  if (valid === null) return null;
  return (
    <div className="mt-1 flex items-center gap-1 text-xs">
      {valid ? (
        <CheckCircle2 className="h-3 w-3 text-green-600" />
      ) : (
        <XCircle className="h-3 w-3 text-red-600" />
      )}
      <span className={valid ? 'text-green-600' : 'text-red-600'}>{message}</span>
    </div>
  );
}

// Componente de sección modular
function FormSection({
  title,
  description,
  children,
  optional = false,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  optional?: boolean;
}) {
  return (
    <div className="space-y-4 rounded-2xl border border-gray-100 bg-white/80 p-3 shadow-sm transition-all hover:shadow-md sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            {title}
            {optional && <span className="text-xs font-normal text-gray-400">(opcional)</span>}
          </h3>
          {description && <p className="text-xs text-gray-500 mt-1">{description}</p>}
        </div>
      </div>
      <div className="pt-2">{children}</div>
    </div>
  );
}

export default function AdminReservaForm({
  paquetes,
  submissionMode = 'admin',
  lockedVendor = null,
  successRedirectBuilder,
}: Props) {
  const isVendorMode = submissionMode === 'vendor';
  const router = useRouter();
  const { user } = useAuth();

  const [form, setForm] = useState<FormState>(() => {
    return getDefaultFormState(paquetes);
  });

  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const seatRequest = useRef(0);
  const [attachments, setAttachments] = useState<AttachmentPreview[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [stockInfo, setStockInfo] = useState<{ baseCapacity: number; available: number } | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [referralLinks, setReferralLinks] = useState<ReferralLink[]>([]);
  const [seatDialogOpen, setSeatDialogOpen] = useState(false);
  const [seatLoading, setSeatLoading] = useState(false);
  const [seatData, setSeatData] = useState<{ template: SeatLayoutTemplate; seats: DepartureSeat[] } | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponQuote, setCouponQuote] = useState<{ couponCode: string; discount: { nombre: string; montoDescuento: number }; totalCents: number } | null>(null);
  const [couponQuoteLoading, setCouponQuoteLoading] = useState(false);
  const [couponQuoteError, setCouponQuoteError] = useState('');

  // Derivados del formulario
  const selectedPaquete = useMemo(
    () => paquetes.find((item) => item.id === form.selectedPackageId) ?? null,
    [paquetes, form.selectedPackageId]
  );

  const peopleTotal = useMemo(
    () => Math.max(0, (Number(form.adults) || 0) + (Number(form.minors) || 0)),
    [form.adults, form.minors]
  );

  const dateOptions = useMemo<string[]>(() => {
    if (!selectedPaquete) return [];
    return getOperationalDepartureDates(selectedPaquete);
  }, [selectedPaquete]);

  const formattedDateLabel = useMemo(() => {
    if (!form.date || form.date === 'sin-fecha') return 'Sin fecha específica';
    try {
      return new Date(`${form.date}T12:00:00`).toLocaleDateString('es-AR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return form.date;
    }
  }, [form.date]);

  const resolvedSelectedDeparture = useMemo(() => {
    if (!selectedPaquete) return null;
    return resolveDepartureConfig(selectedPaquete, form.date);
  }, [selectedPaquete, form.date]);

  const currency = (resolvedSelectedDeparture?.currency ?? 'ars').toUpperCase();

  const pickupPointOptions = useMemo(
    () =>
      (resolvedSelectedDeparture?.pickupPointsConfig ?? []).filter(
        (item) => String(item?.label ?? '').trim().length > 0
      ),
    [resolvedSelectedDeparture?.pickupPointsConfig]
  );

  const pickupPointTimes = useMemo(
    () =>
      new Map(
        pickupPointOptions.map((item) => [String(item.label).trim(), String(item.time ?? '').trim() || null])
      ),
    [pickupPointOptions]
  );

  const seats = useMemo(() => selectedSeatsInfo(form.selectedSeatIds, seatData?.seats ?? [], seatData?.template),
    [seatData, form.selectedSeatIds]);
  const selectedSeatLabels = useMemo(() => seats.map(s => s.label), [seats]);
  const selectedExtras = useMemo(() => {
    if (!selectedPaquete) return [];
    return resolveReservationExtraSelections({
      paquete: selectedPaquete,
      pickupPoint: form.pickupPoint || null,
      selectedSeats: selectedSeatLabels,
      seatLayoutTemplate: seatData?.template ?? null,
    });
  }, [form.pickupPoint, seatData?.template, selectedPaquete, selectedSeatLabels]);

  const availableRoomTypeOptions = useMemo(() => getPackageRoomTypeOptions(selectedPaquete), [selectedPaquete]);
  const availableRoomTypes = useMemo(() => getPackageRoomTypes(selectedPaquete), [selectedPaquete]);
  const computedPricing = useMemo(() => {
    if (!selectedPaquete || !peopleTotal) return null;
    return computeReservationPricing(selectedPaquete, form.date, {
      peopleAdults: Math.max(0, Number(form.adults) || 0),
      peopleMinors: Math.max(0, Number(form.minors) || 0),
      roomType: form.roomType,
      selectedExtras,
    });
  }, [form.adults, form.date, form.minors, form.roomType, selectedExtras, selectedPaquete, peopleTotal]);

  const quote = computedPricing && saleQuote(computedPricing, couponQuote?.discount.montoDescuento ?? 0);
  const review = useMemo(() => checkTravelers(form.passengerDetails, form.customerEmail), [form.passengerDetails, form.customerEmail]);
  const primary = review.passengers[0];
  const maxPeople = Math.min(50, resolvedSelectedDeparture?.maxPeople ?? 50);
  const agesMismatch = review.errors.every(e => !e.birthDate) && review.minors !== form.minors;

  const seatsEnabled = Boolean(
    resolvedSelectedDeparture?.seatsEnabled && resolvedSelectedDeparture?.seatLayoutId
  );

  const validations = {
    hasEnoughPeople: peopleTotal >= 1 && peopleTotal <= maxPeople,
    roomCompatible: !availableRoomTypes.length || availableRoomTypes.includes(form.roomType),
    seatsSelected: !seatsEnabled || (peopleTotal === new Set(selectedSeatLabels).size && peopleTotal === seats.length),
  };

  // Limpiar una habitación que no esté disponible para el paquete seleccionado.
  useEffect(() => {
    const hasStoredRoom = Boolean(form.roomType) || form.roomSelection.length > 0;
    const roomIsUnavailable =
      availableRoomTypes.length === 0 ||
      (form.roomType && !availableRoomTypes.includes(form.roomType as ReservationRoomType));
    if (hasStoredRoom && roomIsUnavailable) {
      setForm((prev) => ({ ...prev, roomType: '', roomSelection: [] }));
    }
  }, [availableRoomTypes, form.roomSelection.length, form.roomType]);

  // Cargar vendedores y códigos
  useEffect(() => {
    if (lockedVendor) {
      setVendors([
        {
          id: lockedVendor.id,
          name: lockedVendor.name,
          email: lockedVendor.email,
          active: true,
          defaultCommission: { type: 'percent', value: 0, currency: 'ars' },
        },
      ]);
      setForm((prev) => ({ ...prev, vendorId: lockedVendor.id }));
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const list = await getVendors({ activeOnly: true, limit: 200 });
        if (!cancelled) setVendors(list);
      } catch {
        // ignore
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [lockedVendor]);

  useEffect(() => {
    if (isVendorMode) {
      setReferralLinks([]);
      return;
    }
    let cancelled = false;
    const loadLinks = async () => {
      if (!form.vendorId) {
        setReferralLinks([]);
        return;
      }
      try {
        const links = await getReferralLinksByVendor(form.vendorId);
        if (!cancelled) setReferralLinks(links);
      } catch {
        setReferralLinks([]);
      }
    };
    loadLinks();
    return () => {
      cancelled = true;
    };
  }, [isVendorMode, form.vendorId]);

  useEffect(() => {
    if (!isVendorMode) return;
    setForm((prev) => {
      if (!prev.selectedReferralCode && !prev.manualReferralCode) {
        return prev;
      }
      return {
        ...prev,
        selectedReferralCode: '',
        manualReferralCode: '',
      };
    });
  }, [isVendorMode]);

  const referralLinksForPackage = useMemo(() => {
    const packageId = String(selectedPaquete?.id ?? '').trim();
    if (!packageId) return referralLinks;
    return referralLinks.filter((link) => {
      const linkPackageId = String(link.packageId ?? link.experienceId ?? '').trim();
      return !linkPackageId || linkPackageId === packageId;
    });
  }, [referralLinks, selectedPaquete?.id]);

  // Cargar stock
  useEffect(() => {
    const run = async () => {
      if (!user || !selectedPaquete?.id || form.date === 'sin-fecha') {
        setStockInfo(null);
        return;
      }
      setStockLoading(true);
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `${isVendorMode ? '/api/vendor/stock' : '/api/admin/stock'}?packageId=${encodeURIComponent(selectedPaquete.id)}&date=${encodeURIComponent(form.date)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) throw new Error('No se pudo cargar el stock');
        const data = await res.json();
        setStockInfo({ baseCapacity: data.baseCapacity ?? 0, available: data.available ?? 0 });
      } catch {
        setStockInfo(null);
      } finally {
        setStockLoading(false);
      }
    };
    run();
  }, [form.date, isVendorMode, selectedPaquete?.id, user]);

  // Cargar mapa de butacas
  const fetchSeatMap = useCallback(async () => {
    if (!user || !selectedPaquete?.id || form.date === 'sin-fecha' || !seatsEnabled) return;
    const request = ++seatRequest.current;
    setSeatLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `${isVendorMode ? '/api/vendor/seats' : '/api/admin/seats'}?packageId=${encodeURIComponent(selectedPaquete.id)}&date=${encodeURIComponent(form.date)}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error || 'No se pudo cargar el mapa de butacas');
      }
      const json = await res.json();
      if (request !== seatRequest.current) return;
      if (!json?.enabled) {
        setSeatData(null);
        setForm((prev) => (prev.selectedSeatIds.length === 0 ? prev : { ...prev, selectedSeatIds: [] }));
        return;
      }
      setSeatData({ template: json.template, seats: json.seats });
    } catch (error) {
      if (request !== seatRequest.current) return;
      setSeatData(null);
      toast.error(error instanceof Error ? error.message : 'No se pudo cargar el mapa de butacas.');
    } finally {
      if (request === seatRequest.current) setSeatLoading(false);
    }
  }, [user, selectedPaquete?.id, form.date, seatsEnabled, isVendorMode]);

  useEffect(() => {
    seatRequest.current++;
    setSeatLoading(false);
    setSeatData(null);
    setForm((prev) => (prev.selectedSeatIds.length === 0 ? prev : { ...prev, selectedSeatIds: [] }));
    if (seatsEnabled) void fetchSeatMap();
  }, [seatsEnabled, fetchSeatMap]);

  useEffect(() => {
    const normalizedCode = couponCode.trim().toUpperCase();
    if (isVendorMode || !normalizedCode) {
      setCouponQuote(null);
      setCouponQuoteError('');
      setCouponQuoteLoading(false);
      return;
    }
    if (!user || !selectedPaquete || !form.date || !EMAIL_REGEX.test(form.customerEmail.trim()) || peopleTotal < 1) {
      setCouponQuote(null);
      setCouponQuoteError('Completá el email, el paquete, la fecha y los pasajeros para validar el cupón.');
      setCouponQuoteLoading(false);
      return;
    }
    if (currency !== 'ARS') {
      setCouponQuote(null);
      setCouponQuoteError('Los cupones solo se pueden aplicar a ventas en ARS.');
      setCouponQuoteLoading(false);
      return;
    }
    const controller = new AbortController();
    setCouponQuote(null);
    setCouponQuoteError('');
    setCouponQuoteLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/admin/reservas/coupon-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            packageId: selectedPaquete.id,
            date: form.date,
            peopleAdults: Math.max(0, Number(form.adults) || 0),
            peopleMinors: Math.max(0, Number(form.minors) || 0),
            roomType: form.roomType || undefined,
            pickupPoint: form.pickupPoint || undefined,
            selectedSeats: seatsEnabled ? selectedSeatLabels : [],
            customerEmail: form.customerEmail.trim().toLowerCase(),
            couponCode: normalizedCode,
          }),
          signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error ?? 'No se pudo validar el cupón.');
        if (!controller.signal.aborted) setCouponQuote(result);
      } catch (error) {
        if (!controller.signal.aborted) setCouponQuoteError(error instanceof Error ? error.message : 'No se pudo validar el cupón.');
      } finally {
        if (!controller.signal.aborted) setCouponQuoteLoading(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [couponCode, currency, form.adults, form.customerEmail, form.date, form.minors, form.pickupPoint, form.roomType, isVendorMode, peopleTotal, seatsEnabled, selectedPaquete, selectedSeatLabels, user]);

  // Manejar cambios en el formulario
  const handleFormChange = (field: keyof FormState, value: any) => {
    if (field === 'selectedPackageId') {
      setForm(prev => ({ ...prev, selectedPackageId: value, date: 'sin-fecha', pickupPoint: '', selectedSeatIds: [], roomType: '', roomSelection: [] }));
      return;
    }
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const changeCount = (field: 'adults' | 'minors', input: string) => {
    const other = field === 'adults' ? form.minors : form.adults;
    const value = Math.max(0, Math.min(50 - other, Math.floor(Number(input) || 0)));
    const count = value + other;
    const keep = Math.max(1, count);
    const removed = form.passengerDetails.slice(keep);
    if ((removed.some(p => p.firstName || p.lastName || p.phone || p.document || p.birthDate || p.usePrimaryPhone ||
        (p.country && p.country !== primary.country)) || form.selectedSeatIds.length > keep) &&
        !window.confirm(`Al reducir el grupo se quitarán los últimos pasajeros y las butacas sobrantes. ¿Continuar?`)) return;
    const passengerDetails = form.passengerDetails.slice(0, keep);
    while (passengerDetails.length < keep) passengerDetails.push({ ...emptyTraveler, country: primary.country });
    setForm(prev => ({ ...prev, [field]: value, passengerDetails, selectedSeatIds: prev.selectedSeatIds.slice(0, keep),
      roomSelection: prev.roomType ? [roomAllocation(prev.roomType, count)] : [] }));
  };

  const handleTravelerChange = (index: number, field: keyof Traveler, value: string | boolean) => {
    setForm((prev) => ({
      ...prev,
      passengerDetails: prev.passengerDetails.map((item, itemIndex) => {
        if (itemIndex === index) return { ...item, [field]: value };
        if (!index && field === 'country' && item.country === prev.passengerDetails[0].country)
          return { ...item, country: String(value) };
        return item;
      }),
    }));
  };

  // Manejo de archivos
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files?.length) return;
    setUploadingFiles(true);
    const uploaded: AttachmentPreview[] = [];
    for (const file of Array.from(files)) {
      const formData = new FormData();
      const key = `reservas/${crypto.randomUUID()}-${file.name}`;
      formData.append('file', file);
      formData.append('key', key);
      try {
        const response = await fetch('/api/upload', {
          method: 'POST',
          body: formData,
        });
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          toast.error('No se pudo subir el archivo', {
            description: error?.error ?? 'Reintentá con otro archivo',
          });
          continue;
        }
        const data = await response.json();
        uploaded.push({
          id: crypto.randomUUID(),
          key: data.key,
          url: data.url,
          name: file.name,
          type: file.type,
        });
      } catch {
        toast.error('Error subiendo archivo');
      }
    }
    setAttachments((prev) => [...prev, ...uploaded]);
    setUploadingFiles(false);
    if (event.target) {
      event.target.value = '';
    }
  };

  const handleRemoveAttachment = async (attachment: AttachmentPreview) => {
    try {
      await fetch('/api/upload', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: attachment.key }),
      });
    } catch {
      toast.error('No pudimos eliminar el archivo');
      return;
    }
    setAttachments((prev) => prev.filter((item) => item.id !== attachment.id));
  };

  // Submit
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isVendorMode && couponCode.trim() && (!couponQuote || couponQuoteLoading || couponQuoteError)) {
      toast.error(couponQuoteError || 'Esperá a que el cupón termine de validarse.');
      return;
    }
    setAttempted(true);
    if (submitting || uploadingFiles) return;
    if (!validations.hasEnoughPeople || !quote) return void toast.error(`Seleccioná entre 1 y ${maxPeople} pasajeros.`);
    if (!validations.roomCompatible) return void toast.error('Seleccioná la distribución de habitaciones.');
    if (!validations.seatsSelected) return void toast.error('Elegí una salida y una butaca por pasajero.');
    const invalid = review.errors.findIndex(e => Object.keys(e).length);
    if (invalid >= 0) {
      focusPassenger(invalid, Object.keys(review.errors[invalid])[0]);
      return void toast.error(`Revisá los datos del pasajero ${invalid + 1}.`);
    }
    if (agesMismatch) return void toast.error('Revisá las cantidades de adultos y menores.');
    if (couponQuote && quote.total !== couponQuote.totalCents) return void toast.error('La tarifa cambió. Actualizá la página para revisar la venta.');
    if (!selectedPaquete) {
      toast.error('Seleccioná un paquete antes de continuar');
      return;
    }
    if (!user) {
      toast.error('Debes iniciar sesión para crear la reserva');
      return;
    }

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const requestBody = {
        packageId: selectedPaquete.id,
        date: form.date,
        peopleAdults: form.adults,
        peopleMinors: form.minors,
        expectedQuote: quote,
        ...(!isVendorMode ? { status: form.status } : {}),
        ...(!isVendorMode ? { allowOverbook: Boolean(form.allowOverbook) } : {}),
        customerEmail: form.customerEmail.trim(),
        customerFirstName: primary.firstName,
        customerLastName: primary.lastName,
        customerPhone: primary.phone,
        customerCountry: primary.country,
        customerDocument: primary.document,
        customerBirthDate: primary.birthDate,
        ...(!isVendorMode && couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        customerComments: form.customerComments || undefined,
        passengerDetails: review.passengers,
        ...(form.pickupPoint ? { pickupPoint: form.pickupPoint } : {}),
        ...(form.pickupPoint ? { pickupPointTime: pickupPointTimes.get(form.pickupPoint) || null } : {}),
        ...(form.roomType ? { roomType: form.roomType } : {}),
        ...(form.roomSelection.length > 0 ? { roomSelection: form.roomSelection } : {}),
        ...(seatsEnabled ? { selectedSeats: selectedSeatLabels } : {}),
        ...(!isVendorMode && attachments.length > 0
          ? {
              attachments: attachments.map((item) => ({
                key: item.key,
                url: item.url,
                name: item.name,
                type: item.type,
                uploadedBy: 'admin',
              })),
            }
          : {}),
        ...(form.vendorId ? { vendorId: form.vendorId } : {}),
        ...(!isVendorMode && form.manualReferralCode.trim()
          ? { referralCode: form.manualReferralCode.trim() }
          : !isVendorMode && form.selectedReferralCode.trim()
            ? { referralCode: form.selectedReferralCode.trim() }
            : {}),
      };

      const response = await fetch('/api/admin/reservas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(
          errorData?.detail ? `${errorData.error} (${errorData.detail})` : errorData?.error ?? 'No se pudo crear la reserva'
        );
      }

      const payload = await response.json();
      toast.success('Reserva creada exitosamente');
      router.push(
        successRedirectBuilder
          ? successRedirectBuilder(payload.id)
          : submissionMode === 'vendor'
            ? '/vendedor/reservas'
            : `/admin/ventas/${payload.id}`
      );
    } catch (error) {
      console.error('[AdminReservaForm] Error creando reserva:', error);
      toast.error(error instanceof Error ? error.message : 'No pudimos crear la reserva, revisá los datos e intentá otra vez');
    } finally {
      setSubmitting(false);
    }
  };

  const money = (value: number) => formatAmountCents(value, currency);
  const seatList = seats.length > 0 && <div className="mt-3 divide-y rounded-xl border bg-white px-3 text-sm">
    {seats.map(s => <div key={s.id} className="flex flex-wrap items-center gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Butaca {s.label} <span className="text-xs font-normal text-slate-500">· Piso {s.floor}</span></p>
        <span className={`inline-block rounded-md border px-2 py-0.5 text-xs ${s.tone}`}>{s.category}</span>
      </div>
      <span className="font-medium tabular-nums">{s.amount ? `+ ${money(s.amount)}` : 'Incluida'}</span>
      <Button type="button" variant="ghost" size="icon" aria-label={`Quitar butaca ${s.label}`} disabled={submitting}
        onClick={() => handleFormChange('selectedSeatIds', form.selectedSeatIds.filter(id => id !== s.id))}>
        <Trash2 className="size-4" />
      </Button>
    </div>)}
    <p className="flex justify-between gap-2 py-3 font-semibold text-teal-800">Adicional de butacas
      <span>{money(seats.reduce((sum, s) => sum + s.amount, 0))}</span>
    </p>
  </div>;
  const priceLine = (label: string, value: string, strong = false) => (
    <div className={`flex items-baseline justify-between gap-2 py-1 ${strong ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
      <dt className="min-w-0 break-words">{label}</dt><dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
  const breakdown = quote && computedPricing && <details id="sale-total" className="group mt-4 scroll-mt-32 rounded-xl border border-teal-100 bg-teal-50/60">
    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-3 text-teal-950">
      <span className="text-sm font-semibold">Total de la venta
        <span className="block text-xs font-normal text-teal-700 group-open:hidden">Ver desglose ▾</span>
        <span className="hidden text-xs font-normal text-teal-700 group-open:block">Ocultar desglose ▴</span>
      </span>
      <strong className="text-lg tabular-nums">{money(quote.total)}</strong>
    </summary>
    <div className="space-y-3 border-t bg-white p-3 text-sm">
      <dl>
        {form.adults > 0 && priceLine(`Adultos · ${form.adults} × ${money(computedPricing.unitAmountAdults)}`, money(form.adults * computedPricing.unitAmountAdults))}
        {form.minors > 0 && priceLine(`Menores · ${form.minors} × ${money(computedPricing.unitAmountMinors)}`, money(form.minors * computedPricing.unitAmountMinors))}
        {priceLine('Subtotal del paquete', money(quote.base), true)}
      </dl>
      <dl className="border-t pt-2">
        {withSinglePassengerSurcharge({ selectedExtras, people: peopleTotal, baseSubtotalAmount: quote.base })
          .filter(e => e.source !== 'seatCategory').map(e => <div key={e.code}>
            {priceLine(`${e.label}${e.scope === 'per_person' ? ` · ${peopleTotal} × ${money(e.amount)}` : ''}`,
              `+ ${money(getReservationExtraTotalAmount(e, peopleTotal))}`)}
          </div>)}
        {seats.map(s => <div key={s.id}>
          {priceLine(`Butaca ${s.label} · ${s.category} · Piso ${s.floor}`, s.amount ? `+ ${money(s.amount)}` : 'Incluida')}
        </div>)}
        {priceLine('Subtotal de adicionales', money(quote.extras), true)}
      </dl>
      <dl className="border-t pt-2">
        {priceLine('Subtotal sin descuentos', money(quote.base + quote.extras))}
        {priceLine(couponQuote ? `Cupón ${couponQuote.couponCode}` : 'Descuentos', `${quote.discount ? '− ' : ''}${money(quote.discount)}`)}
        {priceLine(`Total final · ${currency}`, money(quote.total), true)}
      </dl>
    </div>
  </details>;

  return (
    <div className="space-y-6">
      {quote && <button type="button" className="sticky top-16 z-20 flex w-full flex-wrap justify-between rounded-xl bg-teal-800 px-4 py-3 text-sm font-semibold text-white lg:hidden"
        onClick={() => {
          const total = document.getElementById('sale-total') as HTMLDetailsElement;
          total.open = true;
          total.scrollIntoView({ block: 'start' });
        }}><span>Ver total y desglose ↓</span><span>{money(quote.total)}</span></button>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="min-w-0 space-y-5">
          <form id="manual-sale" noValidate onSubmit={handleSubmit} className="space-y-5">
            {/* Sección 1: Datos básicos de la reserva */}
            <FormSection title="Información de la reserva">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="md:col-span-2 space-y-1.5">
                  <Label>Paquete *</Label>
                  <Select
                    value={form.selectedPackageId}
                    onValueChange={(value) => handleFormChange('selectedPackageId', value)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Seleccioná un paquete" />
                    </SelectTrigger>
                    <SelectContent>
                      {paquetes.map((pkg) => (
                        <SelectItem key={pkg.id} value={pkg.id}>
                          {pkg.titulo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {!isVendorMode && (
                  <div className="space-y-1.5">
                    <Label>Estado</Label>
                    <Select value={form.status} onValueChange={(value) => handleFormChange('status', value as ReservationStatus)}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Estado" />
                      </SelectTrigger>
                      <SelectContent>
                        {statusOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2 mt-4">
                <div className="space-y-1.5">
                  <Label>Fecha / salida *</Label>
                  {dateOptions.length > 0 ? (
                    <Select value={form.date} onValueChange={(value) => handleFormChange('date', value)}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Seleccioná una fecha" />
                      </SelectTrigger>
                      <SelectContent>
                        {dateOptions.map((slot) => (
                          <SelectItem key={slot} value={slot}>
                            {slot}
                          </SelectItem>
                        ))}
                        <SelectItem value="sin-fecha">Sin fecha específica</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      type="date"
                      value={form.date === 'sin-fecha' ? '' : form.date}
                      onChange={(event) => handleFormChange('date', event.target.value || 'sin-fecha')}
                    />
                  )}
                  {seatsEnabled && form.date === 'sin-fecha' && <p className="text-xs text-amber-800">Elegí una salida para habilitar las butacas.</p>}
                  <div className="flex flex-wrap gap-2 text-xs text-gray-500 mt-1">
                    {form.date !== 'sin-fecha' && (
                      <span>
                        {stockLoading
                          ? 'Cargando cupos...'
                          : stockInfo
                            ? `Cupo base: ${stockInfo.baseCapacity} · Disponible: ${stockInfo.available}`
                            : 'Stock no disponible'}
                      </span>
                    )}
                  </div>
                  {!isVendorMode && form.date !== 'sin-fecha' && (
                    <label className="mt-2 flex select-none items-center gap-2 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        checked={form.allowOverbook}
                        onChange={(e) => handleFormChange('allowOverbook', e.target.checked)}
                        className="h-4 w-4 rounded border-gray-300"
                      />
                      Permitir sobreventa (ignorar cupo disponible)
                    </label>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-gray-600">Adultos</Label>
                      <Input
                        type="number"
                        min={0}
                        max={50}
                        value={form.adults}
                        aria-label="Adultos"
                        onChange={(e) => changeCount('adults', e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-gray-600">Menores</Label>
                      <Input
                        type="number"
                        min={0}
                        max={50}
                        value={form.minors}
                        aria-label="Menores"
                        onChange={(e) => changeCount('minors', e.target.value)}
                      />
                    </div>
                  </div>
                  <ValidationFeedback
                    valid={validations.hasEnoughPeople}
                    message={validations.hasEnoughPeople ? `${peopleTotal} en total` : `Seleccioná entre 1 y ${maxPeople} pasajeros.`}
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Máximo por reserva:{' '}
                    {maxPeople}
                  </p>
                </div>
              </div>
            </FormSection>

            {/* Sección 2: Datos del viaje */}
            {(pickupPointOptions.length > 0 || seatsEnabled || selectedPaquete) && (
              <FormSection title="Detalles del viaje">
                <div className="grid gap-4 md:grid-cols-2">
                  {pickupPointOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>Lugar de ascenso</Label>
                      <Select value={form.pickupPoint || 'none'} onValueChange={(value) => handleFormChange('pickupPoint', value === 'none' ? '' : value)}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Seleccioná un ascenso" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sin ascenso</SelectItem>
                          {pickupPointOptions.map((item) => (
                            <SelectItem key={item.label} value={item.label}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-gray-500 mt-1">
                        {form.pickupPoint
                          ? `Horario: ${pickupPointTimes.get(form.pickupPoint) || 'A confirmar'}`
                          : 'Podés dejarlo sin definir si todavía no está confirmado.'}
                      </p>
                    </div>
                  )}

                  {selectedPaquete && availableRoomTypes.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>Distribución de habitaciones *</Label>
                      <Select
                        value={form.roomType || undefined}
                        onValueChange={(value) => {
                          const roomType = value as ReservationRoomType;
                          setForm((prev) => ({
                            ...prev,
                            roomType,
                            roomSelection: [roomAllocation(roomType, peopleTotal)],
                          }));
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Seleccioná un tipo de habitación" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableRoomTypeOptions.map((option) => (
                            <SelectItem key={option.id} value={option.id}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <ValidationFeedback
                        valid={validations.roomCompatible}
                        message={
                          validations.roomCompatible
                            ? `${form.roomSelection[0]?.quantity ?? 1} × ${getPackageRoomTypeLabel(selectedPaquete, form.roomType)}.`
                            : 'Seleccioná uno de los tipos de habitación disponibles.'
                        }
                      />
                    </div>
                  )}
                </div>

                {seatsEnabled && form.date !== 'sin-fecha' && (
                  <div className="mt-4 rounded-2xl border border-gray-100 bg-gray-50 p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-semibold text-gray-900">Butacas</div>
                        <div className="text-xs text-gray-600">
                          Seleccionadas: <span className="font-semibold text-gray-900">{selectedSeatLabels.length}</span> / {peopleTotal}
                        </div>
                        <ValidationFeedback
                          valid={validations.seatsSelected}
                          message={validations.seatsSelected ? 'Todas las butacas seleccionadas' : `Pendientes: ${peopleTotal - seats.length}`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={seatLoading || submitting}
                          onClick={() => {
                            setSeatDialogOpen(true);
                            if (!seatData) void fetchSeatMap();
                          }}
                        >
                          {seats.length ? 'Modificar selección' : 'Elegir butacas'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={seatLoading || submitting}
                          onClick={() => handleFormChange('selectedSeatIds', [])}
                        >
                          Limpiar
                        </Button>
                      </div>
                    </div>

                    {seatList}
                  </div>
                )}
              </FormSection>
            )}

            {peopleTotal > 0 && <FormSection title="Pasajeros">
              <PassengerCards travelers={form.passengerDetails} review={review} attempted={attempted}
                onChange={handleTravelerChange} email={form.customerEmail} onEmail={value => handleFormChange('customerEmail', value)} />
              {agesMismatch && <div role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                Las edades no coinciden con la cantidad de adultos y menores elegida.
                <Button type="button" variant="outline" className="mt-2 block" onClick={() => setForm(prev => ({
                  ...prev, adults: peopleTotal - review.minors, minors: review.minors,
                }))}>Usar {peopleTotal - review.minors} adultos y {review.minors} menores</Button>
              </div>}
            </FormSection>}

            {/* Sección 5: Referidos */}
            {!isVendorMode && (
              <FormSection title="Referidos y comisiones" optional>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="space-y-1.5">
                    {lockedVendor ? (
                      <div className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                        <div className="font-medium text-gray-900">{lockedVendor.name}</div>
                        <div className="text-xs text-gray-500">{lockedVendor.email}</div>
                      </div>
                    ) : (
                      <Select
                        value={form.vendorId || 'none'}
                        onValueChange={(value) => {
                          handleFormChange('vendorId', value === 'none' ? '' : value);
                          handleFormChange('selectedReferralCode', '');
                          handleFormChange('manualReferralCode', '');
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Seleccioná un vendedor" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sin vendedor</SelectItem>
                          {vendors.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Select
                      value={form.selectedReferralCode || 'none'}
                      onValueChange={(value) => {
                        handleFormChange('selectedReferralCode', value === 'none' ? '' : value);
                        handleFormChange('manualReferralCode', '');
                      }}
                      disabled={!form.vendorId || referralLinksForPackage.length === 0}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Elegí un código del vendedor" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Sin código</SelectItem>
                        {referralLinksForPackage.length === 0 ? (
                          <SelectItem value="__no_codes__" disabled>
                            Sin códigos disponibles
                          </SelectItem>
                        ) : (
                          referralLinksForPackage.map((l) => (
                            <SelectItem key={l.id} value={l.code}>
                              {l.code} {l.experienceName ? `· ${l.experienceName}` : ''}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Input
                      placeholder="o ingresá un código manual"
                      value={form.manualReferralCode}
                      onChange={(e) => {
                        handleFormChange('manualReferralCode', e.target.value);
                        if (e.target.value.trim()) handleFormChange('selectedReferralCode', '');
                      }}
                    />
                  </div>
                </div>
              </FormSection>
            )}

            {/* Sección 6: Comentarios y archivos */}
            <FormSection title="Comentarios y comprobantes" optional>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Comentarios del cliente</Label>
                  <Textarea
                    value={form.customerComments}
                    onChange={(event) => handleFormChange('customerComments', event.target.value)}
                    placeholder="Anotá condiciones especiales, requerimientos o cualquier observación"
                    className="min-h-[100px]"
                  />
                </div>

                {!isVendorMode && <div className="space-y-3">
                  <Label>Comprobantes y archivos</Label>
                  <div className="flex items-center gap-3">
                    <Button variant="outline" className="rounded-full px-4" asChild>
                      <label className="cursor-pointer">
                        {uploadingFiles ? 'Subiendo...' : 'Subir archivos'}
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          multiple
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </label>
                    </Button>
                    {uploadingFiles && <span className="text-xs text-gray-500">Procesando archivos...</span>}
                  </div>
                  {attachments.length > 0 ? (
                    <div className="space-y-2 rounded-2xl border border-dashed border-gray-100 bg-gray-50 p-3">
                      {attachments.map((attachment) => (
                        <div
                          key={attachment.id}
                          className="flex items-center justify-between gap-3 rounded-lg bg-white/80 p-3"
                        >
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-900">{attachment.name}</p>
                            <p className="text-xs text-gray-500">{attachment.type || 'Archivo adjunto'}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveAttachment(attachment)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">Aún no cargaste comprobantes.</p>
                  )}
                </div>}
              </div>
            </FormSection>

          </form>
        </div>

        {/* Columna derecha: Resumen */}
        <Card className="h-fit min-w-0 bg-gradient-to-b from-secondary/10 to-white/70 shadow-lg lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-auto">
          <CardHeader className="space-y-2">
            <CardTitle className="text-base font-semibold text-gray-900">Resumen de la venta</CardTitle>
            <p className="text-xs text-gray-500">Revisá los datos antes de confirmar.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1 rounded-2xl border border-gray-100 bg-white/80 p-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">Paquete</p>
              <p className="text-sm font-semibold text-gray-900">{selectedPaquete?.titulo || 'No seleccionado'}</p>
              <Badge variant="outline" className="text-xs mt-1">
                Reserva manual
              </Badge>
            </div>

            {selectedPaquete && (
              <>
                <div className="space-y-1 rounded-2xl border border-gray-100 bg-white/80 p-4">
                  <p className="text-xs uppercase tracking-wide text-gray-500">Fecha</p>
                  <p className="text-sm font-semibold text-gray-900">{formattedDateLabel}</p>
                  <p className="text-xs text-gray-500 mt-1">Adultos: {form.adults} · Menores: {form.minors}</p>
                  <p className="text-sm text-teal-800">Pasajeros completos: {Math.min(peopleTotal, review.complete)} de {peopleTotal}</p>
                  {stockInfo && (
                    <p className="text-xs text-gray-500 mt-1">
                      Cupo base: {stockInfo.baseCapacity} · Disponible: {stockInfo.available}
                    </p>
                  )}
                  {form.roomSelection.length > 0 && (
                    <p className="text-xs text-gray-500 mt-1">Habitaciones: {getRoomSelectionSummary(form.roomSelection)}</p>
                  )}
                </div>

                {computedPricing && (
                  <div className="space-y-1 rounded-2xl border border-gray-100 bg-white/80 p-4">
                    {seats.map(s => <p key={s.id} className="flex justify-between gap-2 text-xs">
                      <span>Butaca {s.label} · {s.category} · Piso {s.floor}</span>
                      <span>{s.amount ? `+ ${money(s.amount)}` : 'Incluida'}</span>
                    </p>)}
                    {!isVendorMode && <div className="mt-4 space-y-2 border-t border-gray-100 pt-3">
                      <Label htmlFor="manual-sale-coupon" className="flex items-center gap-1.5 text-xs font-semibold normal-case tracking-normal text-gray-700"><TicketPercent className="h-3.5 w-3.5 text-[#18878B]" />Cupón de comunidad</Label>
                      <Input id="manual-sale-coupon" value={couponCode} onChange={(event) => setCouponCode(event.target.value.toUpperCase())} placeholder="Ingresá el código" autoComplete="off" className="h-10 uppercase" />
                      {couponQuoteLoading && <div className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Validando cupón…</div>}
                      {!couponQuoteLoading && couponQuote && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{couponQuote.discount.nombre} · Cupón {couponQuote.couponCode} validado.</div>}
                      {!couponQuoteLoading && couponQuoteError && <p role="alert" className="text-xs text-rose-700">{couponQuoteError}</p>}
                    </div>}
                    {breakdown}
                  </div>
                )}
              </>
            )}

            <div className="space-y-1 break-words rounded-2xl border border-gray-100 bg-white/80 p-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">Titular</p>
              <p className="text-sm font-semibold text-gray-900">
                {primary.firstName || primary.lastName
                  ? `${primary.firstName} ${primary.lastName}`.trim()
                  : 'Sin nombre'}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {form.customerEmail || 'Sin email'}
              </p>
              {primary.phone && (
                <p className="text-xs text-gray-500 mt-1">
                  {primary.phone}
                </p>
              )}
            </div>

            {attachments.length > 0 && (
              <div className="space-y-1 rounded-2xl border border-gray-100 bg-white/80 p-4">
                <p className="text-xs uppercase tracking-wide text-gray-500">Comprobantes</p>
                <p className="text-sm text-gray-900">{attachments.length} archivo{attachments.length > 1 ? 's' : ''} adjunto{attachments.length > 1 ? 's' : ''}</p>
              </div>
            )}
            <Button form="manual-sale" type="submit" variant="success" disabled={submitting || uploadingFiles || couponQuoteLoading}
              className="w-full py-6 text-base">{submitting ? 'Guardando reserva…' : 'Reservar'}</Button>
          </CardContent>
        </Card>
      </div>

      {/* Modal de butacas */}
      <Dialog open={seatDialogOpen} onOpenChange={setSeatDialogOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[90dvh] sm:max-w-2xl">
          <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 sm:pl-6">
            <DialogTitle>Seleccionar butacas</DialogTitle>
            <DialogDescription>{seats.length} de {peopleTotal} seleccionadas · Adicional: {money(seats.reduce((sum, s) => sum + s.amount, 0))}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 overflow-auto overscroll-contain p-3 sm:p-6">
            {seatLoading && (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
              </div>
            )}
            {!seatLoading && !seatData && <Button type="button" variant="outline" onClick={fetchSeatMap}>Volver a cargar el mapa</Button>}
            {seatData && (
              <SeatMap
                template={seatData.template}
                seats={seatData.seats}
                selectedSeatIds={form.selectedSeatIds}
                onChangeSelected={(next) => handleFormChange('selectedSeatIds', next)}
                maxSelectable={peopleTotal}
                compact
              />
            )}
          </div>
          <div className="flex shrink-0 justify-end border-t p-3">
            <Button type="button" onClick={() => setSeatDialogOpen(false)}>Listo</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
