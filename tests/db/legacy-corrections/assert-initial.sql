-- Verify expected listing state and moderation reason after initial.
DO $assert$
DECLARE
  item record;
  actual record;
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
    IF actual.status IS DISTINCT FROM item.status
      OR actual.availability IS DISTINCT FROM item.availability
      OR actual.reason IS DISTINCT FROM CASE WHEN item.status='PENDING'
         THEN 'Publication enrichie à compléter avant republication.'::text ELSE NULL::text END
    THEN
      RAISE EXCEPTION 'SIMP-03 historical correction initial mismatch: %',item.id;
    END IF;
    RAISE NOTICE 'SIMP-03 historical correction initial: % PASS',item.id;
  END LOOP;
END
$assert$;
