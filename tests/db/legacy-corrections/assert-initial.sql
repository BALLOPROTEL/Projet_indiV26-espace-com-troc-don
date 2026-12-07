-- Verify expected listing state and moderation reason after initial.
DO $assert$
DECLARE
  item record;
  actual record;
  expected_reason text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('correction-missing-images','PENDING','AVAILABLE'),
    ('correction-blank-fifth','PENDING','AVAILABLE'),
    ('correction-dirty-extra','PENDING','AVAILABLE'),
    ('correction-reserved','PENDING','RESERVED'),
    ('correction-tab-fifth','APPROVED','AVAILABLE'),
    ('correction-valid-v','APPROVED','AVAILABLE')
  ) AS t(id,status,availability) LOOP
    SELECT l."status"::text AS status, l."availabilityStatus"::text AS availability, l."moderationReason" AS reason
      INTO STRICT actual FROM public."Listing" l WHERE l.id=item.id;
    -- Compute the expected value separately to avoid ambiguity between
    -- PL/pgSQL IF ... THEN and a SQL CASE ... THEN in its condition.
    expected_reason := NULL;
    IF item.status = 'PENDING' THEN
      expected_reason := 'Publication enrichie à compléter avant republication.';
    END IF;
    IF actual.status IS DISTINCT FROM item.status
      OR actual.availability IS DISTINCT FROM item.availability
      OR actual.reason IS DISTINCT FROM expected_reason
    THEN
      RAISE EXCEPTION 'SIMP-03 historical correction initial mismatch: %',item.id;
    END IF;
    RAISE NOTICE 'SIMP-03 historical correction initial: % PASS',item.id;
  END LOOP;
END
$assert$;
