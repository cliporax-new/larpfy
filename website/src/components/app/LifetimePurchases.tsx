import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, CalendarClock, Check, Copy, Download, KeyRound, PartyPopper, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { checkoutSession } from "@/lib/checkout-session";
import { listLifetimePurchases, recheckLifetimePurchase } from "@/lib/lifetime.functions";
import { getLifetimeKey } from "@/lib/lifetime.functions";
import { useEffect, useState } from "react";
import { OwnerContact, ProductVideo } from "@/components/site/EditorProductInfo";
import { EDITOR_DETAILS, paidSupportMessage, type EditorProduct } from "@/lib/product-details";
import { saveApk } from "@/lib/apk-download";

function PurchaseKey({ id }: { id: string }) {
  const retrieve = useServerFn(getLifetimeKey);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { let active = true; retrieve({ data: { purchaseId: id } }).then(data => { if (active) { setKey(data.access_key); setError(!data.access_key); } }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [id, retrieve]);
  if (!key) return <p className="mt-4 text-sm text-muted-foreground">{error ? "Key delivery unavailable. Contact the owner with your order reference." : "Retrieving your private access key…"}</p>;
  const copy = async () => { try { await navigator.clipboard.writeText(key); setCopied(true); toast.success("Access key copied"); setTimeout(() => setCopied(false), 2500); } catch { toast.error("Could not copy key."); } };
  return <div className="mt-4">
    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"><KeyRound className="size-3.5" />Your access key</p>
    <div className="key-box mt-2 flex items-center gap-2 rounded-xl border border-sky-200 bg-white/85 p-2 pl-4">
      <code className="min-w-0 flex-1 break-all text-base font-bold sm:text-lg">{key}</code>
      <Button className="shrink-0" onClick={copy}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? "Copied" : "Copy key"}</Button>
    </div>
  </div>;
}

const CONFETTI = ["#38bdf8", "#818cf8", "#e879f9", "#34d399", "#fbbf24", "#38bdf8", "#e879f9", "#818cf8"];

export function LifetimePurchases() {
  const { user } = useAuth();
  const list = useServerFn(listLifetimePurchases);
  const verify = useServerFn(recheckLifetimePurchase);
  const qc = useQueryClient();
  const [checking, setChecking] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const { data, error, isPending, refetch } = useQuery({ queryKey: ["lifetime-purchases", user?.id], enabled: !!user, queryFn: () => list(), retry: false, refetchInterval: query => query.state.data?.purchases.some(p => p.status === "pending") ? 15000 : false });
  const recheck = async (id: string) => {
    setChecking(id);
    try { await verify({ data: { purchaseId: id } }); await qc.invalidateQueries({ queryKey: ["lifetime-purchases", user?.id] }); }
    catch { toast.error("Payment could not be verified. Please try again later."); }
    finally { setChecking(null); }
  };
  const download = async (id: string, product: EditorProduct) => {
    setDownloading(id);
    try {
      const session = await checkoutSession();
      if (!session) throw new Error("Please log in again.");
      const response = await fetch("/api/public/lifetime-apk", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ purchaseId: id }) });
      if (!response.ok) throw new Error(response.status === 401 ? "Please log in again to download your APK." : response.status === 403 ? "This APK requires your verified purchase." : "APK delivery is temporarily unavailable. Please try again later.");
      if (!response.headers.get("Content-Type")?.includes("application/vnd.android.package-archive")) throw new Error("Unexpected download response. Please try again later.");
      saveApk(await response.blob(), product);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Download unavailable."); }
    finally { setDownloading(null); }
  };
  if (isPending) return <p className="mt-8 text-sm text-muted-foreground">Loading your purchases…</p>;
  if (error) return <div className="mt-8 space-y-3"><p className="text-destructive">Couldn't load your purchases. Your existing purchases have not been changed.</p><Button variant="outline" onClick={() => refetch()}><RefreshCw className="size-4" />Retry purchases</Button></div>;
  if (!data?.purchases.length) return <section className="mt-8 border-y border-border py-6"><h2 className="font-semibold">Your purchases</h2><p className="mt-2 text-sm text-muted-foreground">No website purchases yet. After verified payment, your access key, expiry details and Download APK button will appear here.</p></section>;
  return <section className="mt-10"><h2 className="pro-title mb-6 text-xl">Your purchases</h2><div className="grid gap-4 md:grid-cols-2">
    {data.purchases.map((p) => { const delivered = p.status === "fulfilled" && !!p.payment_verified_at; const planLabel = p.plan_id === "day" ? "Daily · 1 day" : p.plan_id === "week" ? "Weekly · 7 days" : p.plan_id === "month" ? "Monthly · 30 days" : "Lifetime · No expiry"; return <article key={p.id} className={`pro-panel p-5 sm:p-6 ${delivered ? "key-welcome-card" : ""}`}>
      {delivered ? CONFETTI.map((c, i) => <span key={i} className="key-confetti" style={{ left: `${6 + i * 12}%`, background: c, animationDelay: `${i * 0.13}s` }} />) : null}
      {delivered ? <div className="flex items-start gap-3">
        <span className="key-welcome-badge grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-lg shadow-sky-300/50"><PartyPopper className="size-6" /></span>
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold">Welcome aboard! <Sparkles className="size-4 text-sky-500" /></h3>
          <p className="text-sm text-muted-foreground">Payment successful — your {p.product === "instagram" ? "Instagram" : "TikTok"} Editor key is ready.</p>
        </div>
      </div> : <h3 className="font-semibold">{p.product === "instagram" ? "Instagram" : "TikTok"} Editor</h3>}
      <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-white/60 p-3"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Product</p><p className="mt-0.5 font-semibold">{p.product === "instagram" ? "Instagram" : "TikTok"} Editor</p></div>
        <div className="rounded-xl bg-white/60 p-3"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Plan</p><p className="mt-0.5 font-semibold">{planLabel} · ${Number(p.amount)}</p></div>
        <div className="rounded-xl bg-white/60 p-3"><p className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-muted-foreground"><CalendarClock className="size-3.5" />Valid until</p><p className="mt-0.5 font-semibold">{p.key_expires_at ? new Date(p.key_expires_at).toLocaleString() : "Lifetime"}</p></div>
        <div className="rounded-xl bg-white/60 p-3"><p className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-muted-foreground"><BadgeCheck className="size-3.5" />Status</p><p className="mt-0.5 font-semibold">{delivered ? "Active · Delivered" : p.status === "expired" ? "Expired" : p.status === "revoked" ? "Unavailable" : p.status === "reserved" ? "Invoice not ready" : "Pending payment"}</p></div>
      </div>
      {!delivered ? <p className="mt-3 text-sm font-semibold">{p.status === "expired" ? "Payment failed or expired · No access delivered" : p.status === "revoked" ? "Access unavailable" : p.status === "reserved" ? "Invoice not ready · Contact owner before retrying" : "Pending payment · Awaiting server verification"}</p> : null}
      <p className="mt-2 break-all text-xs text-muted-foreground">Order: {p.id}</p>
      {p.status === "fulfilled" && p.payment_verified_at && p.product in EDITOR_DETAILS ? <>
        <PurchaseKey id={p.id} />
        <Button className="mt-4 w-full sm:w-auto" disabled={downloading !== null} onClick={() => download(p.id, p.product as EditorProduct)}><Download className="size-4" />{downloading === p.id ? "Downloading…" : "Download APK"}</Button>
        <ol className="mt-5 space-y-2 rounded-xl bg-white/60 p-4 text-sm">
          <li className="flex gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-500 text-xs font-bold text-white">1</span>Download the APK above and install it on your Android phone.</li>
          <li className="flex gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-500 text-xs font-bold text-white">2</span>Open the app and paste your access key (one click copy above).</li>
          <li className="flex gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-500 text-xs font-bold text-white">3</span>Tap login — your plan is active until the expiry shown above. Keep this key private, it works on one device.</li>
        </ol>
        <ProductVideo product={p.product as EditorProduct} howTo />
        <p className="mt-3 text-xs text-muted-foreground">Edited analytics change presentation only, not real views, engagement or earnings.</p>
      </> : p.status !== "revoked" ? <>
        {p.status === "pending" && p.payment_url && /^https:\/\/([a-z0-9-]+\.)*oxapay\.com\//i.test(p.payment_url) ? <Button asChild className="mt-4"><a href={p.payment_url} target="_blank" rel="noopener noreferrer">Continue payment</a></Button> : null}
        <Button className="mt-4 ml-2" disabled={checking === p.id} variant="outline" onClick={() => recheck(p.id)}><RefreshCw className="size-4" />{checking === p.id ? "Verifying…" : "Check payment"}</Button>
        <p className="mt-3 text-xs text-muted-foreground">Payment can take time to verify. A return page or screenshot does not confirm payment.</p>
      </> : null}
      {p.product in EDITOR_DETAILS ? <div className="mt-5"><OwnerContact message={paidSupportMessage(p.product as EditorProduct, p.id)} /></div> : null}
    </article>; })}
  </div></section>;
}