-- Fence stale Durable Object cleanup from deleting a lease acquired by a newer owner.
ALTER TABLE active_quote_hubs
  ADD COLUMN lease_token TEXT NOT NULL DEFAULT '';
