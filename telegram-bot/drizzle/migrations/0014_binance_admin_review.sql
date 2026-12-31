-- Manual Binance review: remember when the admin was last asked to verify a
-- receipt, so stuck payments resurface to the admin (with Approve/Reject)
-- instead of sitting in 'review' forever, without spamming on every
-- "Check payment" press.
ALTER TABLE public.binance_checkouts
  ADD COLUMN IF NOT EXISTS admin_notified_at timestamptz;
