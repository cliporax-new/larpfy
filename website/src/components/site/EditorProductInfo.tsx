import { useState } from "react";
import { Copy, ExternalLink, MessageCircle, ArrowUpRight } from "lucide-react";
import { PlanPaymentDialog } from "./PlanPaymentDialog";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EDITOR_DETAILS, WEBSITE_PLANS, TELEGRAM_BOT, ownerDraft, shorterAccessMessage, type EditorProduct } from "@/lib/product-details";

export function OwnerContact({ message }: { message: string }) {
  return <div className="flex flex-wrap gap-2">
    <Button asChild variant="outline"><a href={ownerDraft(message)} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" />Contact owner</a></Button>
    <Button variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(message); toast.success("Message copied"); } catch { toast.error("Could not copy message."); } }}><Copy className="size-4" />Copy message</Button>
  </div>;
}
export function ProductVideo({ product, howTo = false }: { product: EditorProduct; howTo?: boolean }) {
  const details = EDITOR_DETAILS[product];
  return <div className="mt-6 space-y-3">
    <h4 className="font-semibold">{details.name} · {howTo ? "How to use" : "Demo"}</h4>
    <iframe className="aspect-video w-full rounded-lg border border-border" src={details.embed} title={`${details.name} ${howTo ? "how-to guide" : "demo"}`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    <a href={details.video} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm text-primary underline"><ExternalLink className="size-4" />Watch on YouTube</a>
  </div>;
}
export function ShorterPlans({ product }: { product: EditorProduct }) {
  const [paymentPlan, setPaymentPlan] = useState<{ product: EditorProduct; planKey: "day" | "week" | "month" | "lifetime"; name: string; price: number; billingPeriod: string } | null>(null);
  return <section className="mt-8 border-t border-border pt-7">
    <div className="space-y-2"><h4 className="text-lg font-bold">Choose your plan</h4><span className="block text-sm font-bold text-primary">Buy right here on the website</span></div>
    <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Select Daily, Weekly, Monthly or Lifetime, pay securely, and your access key with full details appears on this website right after payment verification.</p>
    <p className="mt-4 text-xs font-semibold uppercase text-muted-foreground">Website plans · {EDITOR_DETAILS[product].name}</p>
    <div className="mt-3 divide-y divide-border">{WEBSITE_PLANS.map(p => <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-5"><div className="min-w-0 space-y-1.5"><p className="text-base font-bold">{p.name}</p><p className="text-sm text-muted-foreground">{p.days === null ? "No expiry" : `${p.days} ${p.days === 1 ? "day" : "days"}`}</p><p className="text-base font-bold text-primary">${p.price}</p><p className="text-xs text-muted-foreground">Website plan · Key delivered here</p></div><Button type="button" variant="outline" size="sm" className="h-11 px-3" aria-label={`Buy ${EDITOR_DETAILS[product].name} ${p.name} on website`} onClick={() => setPaymentPlan({ product, planKey: p.id, name: `${EDITOR_DETAILS[product].name} ${p.name}`, price: p.price, billingPeriod: p.id })}>Buy now<ArrowUpRight className="size-4" /></Button></div>)}</div>
    <p className="my-4 text-xs leading-relaxed text-muted-foreground">After payment, your key, expiry date and APK download are shown in your website purchase history. No Telegram bot needed.</p>
    <p className="mb-2 text-xs text-muted-foreground">Need help? Speak with @TheDanielBrooks</p><OwnerContact message={shorterAccessMessage(product)} />
    <PlanPaymentDialog plan={paymentPlan} open={paymentPlan !== null} onOpenChange={(open) => { if (!open) setPaymentPlan(null); }} />
  </section>;
}
export function EditorProductInfo({ product }: { product: EditorProduct }) {
  return <><p className="mt-5 text-sm leading-relaxed text-muted-foreground">Edited analytics are presentation changes only—not increases in real views, engagement or earnings.</p><ProductVideo product={product} /><ShorterPlans product={product} /></>;
}