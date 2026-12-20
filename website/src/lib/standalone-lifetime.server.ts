import { verifiedLifetimePayment, PLAN_AMOUNTS, type PaymentOrder } from "./standalone-payment";
import { publicDb, sha256Hex } from "./public-db.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";


async function mintPlanKey(product: string, planId: string, orderId: string): Promise<{ key: string; expiresAt: string | null }> {
  const secret = process.env["BOT_INTERNAL_SECRET"]?.trim();
  if (!secret) throw new Error("Key service is not configured.");
  if (product !== "instagram" && product !== "tiktok") throw new Error("Invalid product.");
  const endpoint = product === "instagram"
    ? "https://instagram.ebhedhhe.online/api/public/bot/instagram-key"
    : "https://tiktok.ebhedhhe.online/api/public/bot/tiktok-key";
  const body: Record<string, unknown> = { product, order_id: orderId, plan_id: planId, telegram_chat_id: "0000000000" };
  if (product === "instagram") body.max_devices = 1;
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", "x-bot-internal-secret": secret }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Key generation pending. Please recheck in a moment.");
  const data = await response.json() as { key_code?: unknown; expires_at?: unknown };
  const keyCode = typeof data.key_code === "string" ? data.key_code : "";
  const valid = product === "instagram"
    ? /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(keyCode)
    : /^TT-[A-F0-9]{20}$/.test(keyCode);
  const expiresAt = typeof data.expires_at === "string" ? data.expires_at : null;
  if (!valid || (planId === "lifetime" ? data.expires_at !== null : !expiresAt || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())) throw new Error("Key generation pending. Please recheck in a moment.");
  return { key: keyCode, expiresAt };
}
async function fulfillWithMintedKey(order: { id: string; product: string; plan_id?: string; track_id: string }, key: string, amount: number, currency: string, status: string, providerOrderId: string) {
  const minted = await mintPlanKey(order.product, order.plan_id ?? "lifetime", order.id);
  const { error } = await (publicDb().rpc as any)("fulfill_plan_order_minted", { _order_id: order.id, _key_hash: await sha256Hex(key), _track_id: order.track_id, _amount: amount, _currency: currency, _status: status, _provider_order_id: providerOrderId, _access_key: minted.key, _key_expires_at: minted.expiresAt });
  if (error) throw new Error("Delivery unavailable");
}

function merchantKey() { const key = process.env["OXAPAY_MERCHANT_API_KEY"]?.trim(); if (!key) throw new Error("Payments are not configured."); return key; }
export async function verifyCallbackOrder(input: unknown) {
  const order = input as PaymentOrder;
  if (!order?.track_id) throw new Error("Order unavailable");
  if ((input as { status?: string }).status === "fulfilled") return;
  const key = merchantKey();
  const response = await fetch(`https://api.oxapay.com/v1/payment/${encodeURIComponent(order.track_id)}`, { headers: { merchant_api_key: key }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Provider unavailable");
  const json = await response.json() as { data?: Record<string, unknown> };
  if (!json.data) throw new Error("Payment verification unavailable");
  if (await updateTerminalOrder(order, json.data)) return;
  if (!verifiedLifetimePayment(order,json.data)) throw new Error("Payment mismatch");
  await fulfillWithMintedKey(order as { id: string; product: string; plan_id?: string; track_id: string }, key, Number(order.amount), "USD", "paid", order.id);
}
export async function verifyStandaloneOrder(id: string, db: SupabaseClient<Database>) {
  const { data: order, error } = await (supabaseAdmin.from("lifetime_orders") as any).select("id,user_id,product,plan_id,duration_days,key_expires_at,amount,currency,status,track_id,payment_url,created_at,payment_verified_at" as any).eq("id", id).maybeSingle();
  if (error || !order) throw new Error("Order unavailable.");
  if (order.status === "fulfilled") return order;
  if (!order.track_id || !["pending", "expired"].includes(order.status)) return order;
  const key = merchantKey();
  const response = await fetch(`https://api.oxapay.com/v1/payment/${encodeURIComponent(order.track_id)}`, { headers: { merchant_api_key: key }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Payment verification unavailable.");
  const json = await response.json() as { data?: Record<string, unknown> };
  if (!json.data) throw new Error("Payment verification unavailable.");
  if (await updateTerminalOrder(order, json.data)) return { ...order, status: "expired" };
  if (String(json.data.status).toLowerCase() !== "paid") return order;
  if (!verifiedLifetimePayment(order, json.data)) throw new Error("Payment mismatch.");
  await fulfillWithMintedKey(order, key, Number(json.data.amount), String(json.data.currency), String(json.data.status), String(json.data.order_id));
  const { data: receipt, error: readError } = await (supabaseAdmin.from("lifetime_orders") as any).select("id,user_id,product,plan_id,duration_days,key_expires_at,amount,currency,status,track_id,payment_url,created_at,payment_verified_at" as any).eq("id", id).single();
  if (readError) throw new Error("Purchase unavailable.");
  return receipt;
}

async function updateTerminalOrder(order: PaymentOrder, data: Record<string, unknown>) {
  const status = String(data.status).toLowerCase();
  if (!["expired", "failed"].includes(status)) return false;
  if (String(data.track_id) !== order.track_id || data.order_id !== order.id || Number(data.amount) !== Number(order.amount) || String(data.currency).toUpperCase() !== "USD") throw new Error("Payment mismatch");
  const { error } = await publicDb().rpc("mark_lifetime_terminal", { _order_id: order.id, _key_hash: await sha256Hex(merchantKey()), _track_id: String(order.track_id), _provider_order_id: order.id, _status: status });
  if (error) throw new Error("Payment verification unavailable");
  return true;
}

export async function standaloneCheckout(product: string, planId: string, origin: string, db: SupabaseClient<Database>) {
  const key = merchantKey();
  const amount = PLAN_AMOUNTS[planId];
  if (!amount || (product !== "instagram" && product !== "tiktok")) throw new Error("Invalid plan.");
  const { data, error } = await (db.rpc as any)("reserve_plan_order_mint", { _product: product, _plan_id: planId, _key_hash: await sha256Hex(key) });
  const order = data as { id?: string; payment_url?: string; status?: string; invoice_claim?: boolean } | null;
  if (error || !order?.id) throw new Error(error?.message ?? "Checkout unavailable.");
  if (order.payment_url) return { url: order.payment_url };
  if (!order.invoice_claim) throw new Error("Pending checkout needs owner review. No duplicate invoice was created.");
  // A recovered reservation without an invoice requires reconciliation, never a second invoice.
  const created = await db.from("lifetime_orders").select("created_at").eq("id", order.id).single();
  if (created.data && Date.now() - Date.parse(created.data.created_at) > 10000) throw new Error("A pending checkout needs owner review. No duplicate payment was created.");
  const response = await fetch("https://api.oxapay.com/v1/payment/invoice", { method: "POST", headers: { "Content-Type": "application/json", merchant_api_key: key }, body: JSON.stringify({ amount, currency: "USD", to_currency: "USDT", lifetime: 60, order_id: order.id, description: `LARPFY ${product} ${planId}`, callback_url: `${origin}/api/public/lifetime-payment`, return_url: `${origin}/dashboard/billing` }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Could not create payment. Contact owner before trying again.");
  const result = await response.json() as { data?: { track_id?: string | number; payment_url?: string } };
  if (!result.data?.track_id || !result.data.payment_url) throw new Error("Invoice unavailable.");
  const url = new URL(result.data.payment_url);
  if (url.protocol !== "https:" || (url.hostname !== "oxapay.com" && !url.hostname.endsWith(".oxapay.com"))) throw new Error("Invalid checkout URL.");
  const { error: saveError } = await db.rpc("attach_lifetime_invoice", { _order_id: order.id, _track_id: String(result.data.track_id), _url: url.toString() });
  if (saveError) throw new Error("Checkout needs owner review.");
  return { url: url.toString() };
}