-- Only run on the separate local Partner database through setup.js.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'khojo_partner_dev' THEN RAISE EXCEPTION 'Partner database only'; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS partner;
CREATE TABLE IF NOT EXISTS partner.workspace (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 payload jsonb,
 saved_at timestamptz,
 CHECK (payload IS NULL OR (jsonb_typeof(payload->'bookings')='array' AND jsonb_typeof(payload->'profiles')='array'))
);
INSERT INTO partner.workspace(singleton) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS partner.reports (
 id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now(),
 subject text NOT NULL, business text NOT NULL, reason text NOT NULL, details text NOT NULL, status text NOT NULL DEFAULT 'pending'
);
-- Read models for the local pilot. Update the whole workspace via the revision-checked API.
CREATE OR REPLACE VIEW partner.businesses AS
 SELECT (pos-1)::integer AS business_id, obj->>'name' AS name, obj->>'handle' AS handle, obj->>'location' AS location
 FROM partner.workspace, jsonb_array_elements(payload->'profiles') WITH ORDINALITY AS p(obj,pos);
CREATE OR REPLACE VIEW partner.listings AS
 SELECT (obj->>'biz')::integer AS business_id, obj->>'id' AS listing_id, obj->>'name' AS name,
 (obj->>'price')::numeric AS price_inr, (obj->>'active')::boolean AS active, obj->>'category' AS category
 FROM partner.workspace, jsonb_array_elements((payload->'activities') || (payload->'catalog')) AS a(obj);
CREATE OR REPLACE VIEW partner.bookings AS
 SELECT (obj->>'biz')::integer AS business_id, obj->>'id' AS booking_id, obj->>'activity' AS listing_id,
 obj->>'name' AS guest_name, (obj->>'date')::date AS booking_date, obj->>'time' AS slot_time,
 (obj->>'guests')::integer AS guests, (obj->>'price')::numeric AS amount_inr,
 (obj->>'paid')::boolean AS paid, obj->>'status' AS status, obj->'refund' AS refund
 FROM partner.workspace, jsonb_array_elements(payload->'bookings') AS b(obj);
REVOKE ALL ON SCHEMA partner FROM PUBLIC;
GRANT USAGE ON SCHEMA partner TO khojo_partner_local;
GRANT SELECT, UPDATE ON partner.workspace TO khojo_partner_local;
GRANT SELECT ON partner.bookings, partner.listings, partner.businesses TO khojo_partner_local;
GRANT INSERT ON partner.reports TO khojo_partner_local;
COMMIT;
