import { paymentDb, botCall, deliverOrder } from './public-payments.ts';
import { PUBLIC_PLANS } from './public-payment-plans.ts';
import { PRODUCTS, parsePurchase } from './public-products.ts';
import { BOT_HOME, BOT_BOTTOM_MENU } from './public-bot-menu.ts';
import { BINANCE_PAY_ID, binanceSignature, eligibleTransaction, parseTransactionId, type PayTransaction } from './binance-wallet-policy.ts';
import { reportBotEvent } from './public-bot-notifications.ts';
const say = (chat: string, text: string, reply_markup?: unknown) => botCall('sendMessage', { chat_id: chat, text, ...(reply_markup ? { reply_markup } : {}) });
const check = (error: unknown) => { if (error) throw new Error('Subscription storage unavailable'); };
const admins = () => Array.from(new Set(['TELEGRAM_ADMIN_CHAT_ID_1','TELEGRAM_ADMIN_CHAT_ID_2','TELEGRAM_ADMIN_CHAT_ID_3'].map(n=>Deno.env.get(n)).filter((v): v is string=>Boolean(v))));
// Re-notify the admin at most this often for the same stuck receipt, so a user
// pressing "Check payment" repeatedly cannot spam the admin chat, but a review
// request that was missed (or sent before Approve existed) resurfaces.
const ADMIN_RENOTIFY_MS = 6 * 60 * 60 * 1000;
async function receipts(): Promise<PayTransaction[]> {
 const key=Deno.env.get('BINANCE_API_KEY'), secret=Deno.env.get('BINANCE_API_SECRET');
 if (!key || !secret) throw new Error('Binance auto-verification is not configured');
 const query=new URLSearchParams({limit:'100',timestamp:String(Date.now()),recvWindow:'10000'}).toString();
 const response=await fetch(`https://api.binance.com/sapi/v1/pay/transactions?${query}&signature=${await binanceSignature(query,secret)}`,{headers:{'X-MBX-APIKEY':key},signal:AbortSignal.timeout(15000)});
 const data=await response.json(); if(!response.ok || data.code!=='000000' || !Array.isArray(data.data)) throw new Error('Binance auto-verification unavailable'); return data.data;
}
function adminReviewMessage(o: Record<string, unknown>, submittedId: string, reason: string) {
 const plan=PUBLIC_PLANS[o.plan_id as keyof typeof PUBLIC_PLANS];
 return {
  text:`🧾 Binance payment · Manual verification needed\n\n${PRODUCTS[o.product as keyof typeof PRODUCTS].title} · ${plan?.title ?? o.plan_id}\nAmount: ${Number(o.amount)} USDT\nUser chat ID: ${o.telegram_chat_id}\nBinance Order/Transaction ID: ${submittedId}\nOrder: ${o.id}\n\n${reason}\nCheck this payment in your Binance Pay history. Tap Approve only if ${Number(o.amount)} USDT was received on Pay ID ${BINANCE_PAY_ID}; the user then gets the APK + key automatically.`,
  reply_markup:{inline_keyboard:[[{text:'✅ Approve & send key',callback_data:`binance:approve:${o.id}`}],[{text:'🔄 Recheck auto-verify',callback_data:`binance:review:${o.id}`},{text:'❌ Reject',callback_data:`binance:reject:${o.id}`}]]},
 };
}
async function notifyAdminsForReview(db: ReturnType<typeof paymentDb>, o: Record<string, unknown>, c: Record<string, unknown>, reason: string, force = false) {
 const last=c.admin_notified_at ? Date.parse(String(c.admin_notified_at)) : 0;
 if(!force && Number.isFinite(last) && Date.now()-last < ADMIN_RENOTIFY_MS) return false;
 const message=adminReviewMessage(o,String(c.submitted_id),reason);
 let sent=false;
 for(const admin of admins()) { try { await say(admin,message.text,message.reply_markup); sent=true; } catch { /* try the next admin */ } }
 if(sent) await db.from('binance_checkouts').update({admin_notified_at:new Date().toISOString()}).eq('order_id',o.id);
 return sent;
}
export async function verifyBinanceSubscription(chat: string,id: string) {
 const db=paymentDb();
 const {data:o,error}=await db.from('oxapay_orders').select('*').eq('id',id).eq('telegram_chat_id',chat).eq('payment_provider','binance').maybeSingle(); check(error); if(!o) return;
 if(o.status==='paid' && o.payment_verified_at){await deliverOrder(id); return;}
 const {data:c,error:ce}=await db.from('binance_checkouts').select('*').eq('order_id',id).single(); check(ce); if(!c || c.status==='rejected') return;
 if(!c.submitted_id){await say(chat,'Send the Binance Order ID / Transaction ID for this subscription payment.');return;}
 // Same receipt already approved on another order of this user (duplicate
 // checkout): point at the delivered purchase instead of pending forever.
 const {data:claim}=await db.from('binance_subscription_claims').select('order_id').eq('alias',c.submitted_id).maybeSingle();
 if(claim && claim.order_id!==id){
  const {data:other}=await db.from('oxapay_orders').select('id,telegram_chat_id,status,payment_verified_at').eq('id',claim.order_id).maybeSingle();
  if(other?.status==='paid' && other.payment_verified_at && String(other.telegram_chat_id)===chat){
   await db.from('binance_checkouts').update({status:'rejected'}).eq('order_id',id).in('status',['pending','review']);
   await deliverOrder(other.id,true).catch(()=>undefined);
   await say(chat,'✅ This Binance payment was already approved and your APK + key were sent again above. Tap “My APK & keys” anytime to get them again.');
   return;
  }
  await say(chat,'⚠️ This Binance transaction ID has already been used for another purchase, so it cannot be approved again. Contact @TheDanielBrooks with your receipt if this is a mistake. Do not pay again.');
  return;
 }
 let tx: PayTransaction | undefined;
 let matched: PayTransaction | undefined;
 let autoReason='Auto-verification could not find this receipt in the latest Binance Pay transactions.';
 try {const list=await receipts();tx=list.find(t=>eligibleTransaction(t,c.submitted_id,Number(o.amount),c.created_at));matched=tx ?? list.find(t=>t.orderId===c.submitted_id||t.transactionId===c.submitted_id);}
 catch (e) { autoReason=e instanceof Error && e.message.includes('not configured') ? 'Auto-verification is not configured on the server, so this payment needs manual approval.' : 'Auto-verification is temporarily unavailable, so this payment needs manual approval.'; }
 if(tx){
  const aliases=Array.from(new Set([c.submitted_id,tx.orderId,tx.transactionId].filter((v): v is string=>typeof v==='string' && Boolean(v))));
  const {error:fe}=await db.rpc('fulfill_binance_subscription',{p_order_id:id,p_aliases:aliases,p_amount:Number(tx.amount),p_verified:true});
  if(!fe){await deliverOrder(id);await reportBotEvent(db,botCall,Deno.env.get('PUBLIC_BOT_NOTIFICATION_CHAT_ID'),'sale',id);return;}
  autoReason='Auto-verification matched the receipt but fulfilment failed; please verify manually.';
 }
 const {error:re}=await db.from('binance_checkouts').update({status:'review'}).eq('order_id',id).in('status',['pending','review']);check(re);
 const {data:fresh}=await db.from('binance_checkouts').select('*').eq('order_id',id).single();
 await notifyAdminsForReview(db,o,fresh ?? c,matched ? `Binance shows ${matched.amount} ${matched.currency ?? ''} for this transaction, but this plan costs ${Number(o.amount)} USDT.` : autoReason);
 await say(chat,matched ? `⏳ Binance shows ${matched.amount} ${matched.currency ?? ''} for this transaction, but this plan costs ${Number(o.amount)} USDT. Your payment has been sent to the admin for manual verification. Do not pay again.` : '⏳ Your Binance payment has been sent to the admin for manual verification. Your selected subscription is reserved — do not pay again. Your APK + access key will arrive here as soon as the admin approves it.',{inline_keyboard:[[{text:'🔄 Check payment',callback_data:`binance:check:${id}`}],[{text:'💬 Contact owner',url:'https://t.me/TheDanielBrooks'}]]});
}
async function approveBinanceSubscription(adminChat: string,id: string) {
 const db=paymentDb();
 const {data:o,error}=await db.from('oxapay_orders').select('*').eq('id',id).eq('payment_provider','binance').maybeSingle(); check(error);
 if(!o){await say(adminChat,'⚠️ Binance order not found.');return;}
 if(o.status==='paid' && o.payment_verified_at){await deliverOrder(id).catch(()=>undefined);await say(adminChat,'✅ This Binance order was already approved; the APK + key were sent to the user again.');return;}
 const {data:c,error:ce}=await db.from('binance_checkouts').select('*').eq('order_id',id).single(); check(ce);
 if(!c?.submitted_id){await say(adminChat,'⚠️ This order has no Binance transaction ID yet, so it cannot be approved.');return;}
 if(c.status==='rejected'){await say(adminChat,'⚠️ This Binance receipt was already rejected. Ask the user to submit the transaction ID again if it should be reviewed.');return;}
 // The admin attests the payment arrived in Binance Pay history. The RPC
 // still claims the receipt alias atomically, so one receipt can only ever
 // fulfil one order, and the fixed product/plan terms come from the order.
 const {error:fe}=await db.rpc('fulfill_binance_subscription',{p_order_id:id,p_aliases:[c.submitted_id],p_amount:Number(o.amount),p_verified:true});
 if(fe){
  const {data:claim}=await db.from('binance_subscription_claims').select('order_id').eq('alias',c.submitted_id).maybeSingle();
  await say(adminChat,claim && claim.order_id!==id ? '⚠️ Could not approve: this Binance transaction ID was already used for another purchase.' : '⚠️ Could not approve this Binance payment. Please recheck the receipt and try again.');
  return;
 }
 await deliverOrder(id);
 await reportBotEvent(db,botCall,Deno.env.get('PUBLIC_BOT_NOTIFICATION_CHAT_ID'),'sale',id).catch(()=>undefined);
 await say(adminChat,`✅ Approved. ${PRODUCTS[o.product as keyof typeof PRODUCTS].title} · ${o.plan_id} APK + key sent to user ${o.telegram_chat_id}.`);
}
export async function handleBinanceSubscription(chat:string,updateId:number,text?:string,action?:string):Promise<boolean>{
 const db=paymentDb();
 if(text==='/wallet'||text==='/addfunds'||text==='💰 Wallet'||text==='➕ Add Funds'||action?.startsWith('wallet:')){await botCall('sendMessage',{chat_id:chat,...BOT_HOME});await say(chat,'Choose your app and subscription.',BOT_BOTTOM_MENU);return true;}
 if(action?.startsWith('binance:approve:')||action?.startsWith('binance:review:')||action?.startsWith('binance:reject:')){
  if(!admins().includes(chat)) return true;
  const id=action.split(':')[2];if(!/^[a-f0-9-]{36}$/.test(id))return true;
  if(action.startsWith('binance:approve:')){await approveBinanceSubscription(chat,id);return true;}
  const {data:o}=await db.from('oxapay_orders').select('telegram_chat_id,status').eq('id',id).eq('payment_provider','binance').maybeSingle();if(!o)return true;
  if(o.status==='paid'){await say(chat,'✅ This Binance order is already approved and delivered.');return true;}
  if(action.startsWith('binance:review:')){
   // Force a fresh admin review message even if one was sent recently: the
   // admin explicitly asked to recheck, and auto-verify may still be down.
   const {data:c}=await db.from('binance_checkouts').select('*').eq('order_id',id).maybeSingle();
   if(c?.submitted_id) await db.from('binance_checkouts').update({admin_notified_at:null}).eq('order_id',id);
   await verifyBinanceSubscription(o.telegram_chat_id,id);
  }
  else {const {error}=await db.from('binance_checkouts').update({status:'rejected'}).eq('order_id',id).in('status',['pending','review']);check(error);await say(o.telegram_chat_id,'❌ Your Binance payment receipt could not be approved. Please contact @TheDanielBrooks with your payment receipt for help. Do not pay again until the owner replies.');await say(chat,'❌ Rejected. The user has been informed.');}return true;
 }
 if(action?.startsWith('binance:check:')){const id=action.split(':')[2];if(/^[a-f0-9-]{36}$/.test(id))await verifyBinanceSubscription(chat,id);return true;}
 if(action?.startsWith('pay:binance:')){
  const p=parsePurchase(action.replace('pay:binance:','buy:'));if(!p)return true;const plan=PUBLIC_PLANS[p.plan];
  const {data:existing,error:ee}=await db.from('oxapay_orders').select('*').eq('telegram_update_id',updateId).maybeSingle();check(ee);
  let o=existing;
  if(!o){const {data,error}=await db.from('oxapay_orders').insert({telegram_chat_id:chat,telegram_update_id:updateId,product:p.product,plan_id:p.plan,amount:plan.amount,currency:'USD',duration_days:plan.days,payment_provider:'binance'}).select('*').single();check(error);o=data;}
  if(!o||o.telegram_chat_id!==chat||o.product!==p.product||o.plan_id!==p.plan||o.payment_provider!=='binance')throw new Error('Order conflict');
  const {data:old,error:oe}=await db.from('binance_checkouts').select('*').eq('order_id',o.id).maybeSingle();check(oe);let c=old;
  if(!c){const {data,error}=await db.from('binance_checkouts').insert({order_id:o.id,payment_usdt:plan.amount}).select('*').single();check(error);c=data;}
  if(!c)throw new Error('Unable to create Binance checkout');
  if(!o.track_id){const {error}=await db.from('oxapay_orders').update({track_id:`binance:${o.id}`}).eq('id',o.id).is('track_id',null);check(error);}
  await say(chat,`💳 Binance Pay\n${PRODUCTS[p.product].title} · ${plan.title}\n\nSend: ${plan.amount} USDT\nBinance Pay ID: ${BINANCE_PAY_ID}\n\nAfter payment, tap “Submit transaction ID”. Your matching APK + access key will arrive after verification.`,{inline_keyboard:[[{text:'📋 Copy Pay ID',copy_text:{text:BINANCE_PAY_ID}},{text:'📋 Copy amount',copy_text:{text:String(plan.amount)}}],[{text:'✅ Submit transaction ID',callback_data:`binance:submit:${o.id}`}],[{text:'⬅️ Choose payment method',callback_data:`buy:${p.product}:${p.plan}`}]]});return true;
 }
 if(action?.startsWith('binance:submit:')){
  const id=action.split(':')[2];if(!/^[a-f0-9-]{36}$/.test(id))return true;
  const {data:o}=await db.from('oxapay_orders').select('id').eq('id',id).eq('telegram_chat_id',chat).eq('payment_provider','binance').maybeSingle();if(!o)return true;
  const {error}=await db.from('bot_wallet_sessions').upsert({telegram_chat_id:chat,step:'transaction',request_id:id});check(error);await say(chat,'Send the Binance Order ID / Transaction ID for this subscription payment.');return true;
 }
 if(!text||text.startsWith('/')&&text!=='/cancel')return false;
 const {data:s,error}=await db.from('bot_wallet_sessions').select('*').eq('telegram_chat_id',chat).maybeSingle();check(error);if(!s)return false;
 const {data:o}=await db.from('oxapay_orders').select('id').eq('id',s.request_id).eq('telegram_chat_id',chat).eq('payment_provider','binance').maybeSingle();
 if(text==='/cancel'||!o){await db.from('bot_wallet_sessions').delete().eq('telegram_chat_id',chat);await botCall('sendMessage',{chat_id:chat,...BOT_HOME});return true;}
 const receipt=parseTransactionId(text);if(!receipt){await say(chat,'Send a valid Binance transaction ID.');return true;}
 const {error:se}=await db.from('binance_checkouts').update({submitted_id:receipt,status:'pending',admin_notified_at:null}).eq('order_id',o.id).in('status',['pending','review','rejected']);check(se);await verifyBinanceSubscription(chat,o.id);
 await db.from('bot_wallet_sessions').delete().eq('telegram_chat_id',chat).eq('request_id',o.id);return true;
}
