export function expenseTotal(amount: number, quantity: number | null, unitPrice: number | null) {
  if (quantity != null && (!Number.isFinite(quantity) || quantity <= 0 || unitPrice == null || !Number.isFinite(unitPrice) || unitPrice <= 0)) throw new Error("INVALID_QUANTITY");
  const total = quantity == null ? amount : quantity * (unitPrice ?? 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error("INVALID_COST");
  return Math.round(total * 100) / 100;
}