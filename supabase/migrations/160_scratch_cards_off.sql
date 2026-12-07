-- Scratch cards are put away for now (the owner's call). OFF hides them from
-- the Perks tab and the server refuses plays (buy_scratch checks scratch_on).
-- Turn them back on in Settings → Admin → Rewards → SCRATCH CARDS.
update public.points_settings set scratch_on = false;
