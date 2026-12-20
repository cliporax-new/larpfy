export type PaymentOrder = { id: string; product: string; plan_id?: string; track_id: string | null; amount: number; currency: string };
export const PLAN_AMOUNTS: Record<string, number> = { day: 1, week: 5, month: 10, lifetime: 25 };
export function verifiedLifetimePayment(order: PaymentOrder, p: Record<string, unknown>) {
  const txs = Array.isArray(p.txs) ? p.txs as Record<string, unknown>[] : [];
  const assets = txs.map((t) => String(t.currency ?? t.coin ?? "").toUpperCase());
  if (!txs.length) assets.push(String(p.pay_currency ?? p.to_currency ?? "").toUpperCase());
  return (order.product === "instagram" || order.product === "tiktok") && order.track_id !== null && String(p.track_id) === order.track_id && p.order_id === order.id
    && PLAN_AMOUNTS[order.plan_id ?? "lifetime"] === Number(order.amount) && Number(p.amount) === Number(order.amount) && order.currency === "USD" && String(p.currency).toUpperCase() === "USD"
    && String(p.status).toLowerCase() === "paid" && assets.length > 0 && assets.every((c) => c.length > 0);
}