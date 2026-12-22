import type { DepartureSeat } from '@/types';

// Only this cart item's hold may be released and reselected in the editor.
export function cartSeatOptions(seats: DepartureSeat[], holdId: string) {
  return seats.map(seat => seat.status === 'held' && holdId && seat.holdId === holdId
    ? { ...seat, status: 'available' as const } : seat);
}

export function cartSeatSelection(seats: DepartureSeat[], original: string[], draft?: string[]) {
  const available = seats.filter(s => s.status === 'available');
  if (draft) {
    const ids = new Set(available.map(s => s.seatId));
    return draft.filter(id => ids.has(id));
  }
  const byLabel = new Map(available.map(s => [s.label, s.seatId]));
  return original.map(label => byLabel.get(String(label).split(' (')[0].trim()) ?? '').filter(Boolean);
}
