export interface PaymentSelectionCandidate {
  uid: string;
  remaining: number;
  blocked: boolean;
}

/** Seleciona os lançamentos mais recentes que podem compor o débito atual. */
export function chooseDefaultPaymentItems(itemsOldestFirst: readonly PaymentSelectionCandidate[], currentDebt: number): string[] {
  let remainingDebt = Math.max(0, Number(currentDebt) || 0);
  const chosen: string[] = [];
  for (const item of [...itemsOldestFirst].reverse()) {
    if (remainingDebt <= 0.009) break;
    if (item.blocked || item.remaining <= 0) continue;
    chosen.push(item.uid);
    remainingDebt = Number((remainingDebt - Math.min(remainingDebt, item.remaining)).toFixed(2));
  }
  return chosen;
}
