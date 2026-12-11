-- Add an ownership token so an obsolete Durable Object instance cannot
-- delete a lease acquired by a newer instance for the same canonical instrument.
ALTER TABLE active_quote_hubs
  ADD COLUMN lease_token TEXT NOT NULL DEFAULT '';
