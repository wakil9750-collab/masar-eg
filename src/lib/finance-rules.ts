export function invoiceBalance(total: number, payments: { amount: number; state: string }[]) {
  const received = payments.filter((p) => p.state === "verified").reduce((sum, p) => sum + p.amount, 0);
  return { received, remaining: Math.max(0, total - received) };
}