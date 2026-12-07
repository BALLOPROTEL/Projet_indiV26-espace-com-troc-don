-- Strict equality for the synthetic fixture only; not a live-data reconciliation.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
DO $check$
DECLARE
  item record;
  legacy_count bigint;
  current_count bigint;
  mismatch_count bigint;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('Listing','catalog',3),
    ('ListingImage','catalog',15),
    ('ListingTradeWish','catalog',10),
    ('Proposal','marketplace',2),
    ('MarketplaceTransaction','marketplace',2)
  ) AS t(table_name,owner_schema,expected) LOOP
    EXECUTE format('SELECT count(*) FROM public.%I',item.table_name) INTO legacy_count;
    EXECUTE format('SELECT count(*) FROM %I.%I',item.owner_schema,item.table_name) INTO current_count;
    IF legacy_count <> item.expected OR current_count <> item.expected THEN
      RAISE EXCEPTION 'Fixture count mismatch for %: legacy %, current %, expected %',
        item.table_name,legacy_count,current_count,item.expected;
    END IF;
    -- JSONB normalizes enum labels across schemas and compares nulls as well.
    -- Only Listing has three extra V2 columns; all shared fields must match.
    EXECUTE format(
      'SELECT count(*) FROM public.%I old FULL JOIN %I.%I cur ON old.id=cur.id
       WHERE old.id IS NULL OR cur.id IS NULL OR to_jsonb(old) IS DISTINCT FROM %s',
      item.table_name,item.owner_schema,item.table_name,
      CASE WHEN item.table_name='Listing'
        THEN 'to_jsonb(cur) - ARRAY[''category'',''city'',''condition'']'
        ELSE 'to_jsonb(cur)' END
    ) INTO mismatch_count;
    IF mismatch_count <> 0 THEN
      RAISE EXCEPTION 'Fixture shared-field mismatch for %: %',item.table_name,mismatch_count;
    END IF;
    RAISE NOTICE 'SIMP-03 %: % rows copied, 0 mismatches',item.table_name,current_count;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM marketplace."Proposal" p
    LEFT JOIN catalog."Listing" target ON target.id=p."targetListingId"
    LEFT JOIN catalog."Listing" offered ON offered.id=p."offeredListingId"
    WHERE target.id IS NULL OR (p."offeredListingId" IS NOT NULL AND offered.id IS NULL)
  ) OR EXISTS (
    SELECT 1 FROM marketplace."MarketplaceTransaction" t
    LEFT JOIN marketplace."Proposal" p ON p.id=t."proposalId"
    LEFT JOIN catalog."Listing" target ON target.id=t."targetListingId"
    LEFT JOIN catalog."Listing" offered ON offered.id=t."offeredListingId"
    WHERE p.id IS NULL OR target.id IS NULL
      OR (t."offeredListingId" IS NOT NULL AND offered.id IS NULL)
      OR ROW(t."targetListingId",t."offeredListingId",t."requesterId")
         IS DISTINCT FROM ROW(p."targetListingId",p."offeredListingId",p."requesterId")
      OR t."ownerId" IS DISTINCT FROM target."ownerId"
      OR (offered.id IS NOT NULL AND t."requesterId" IS DISTINCT FROM offered."ownerId")
  ) OR EXISTS (
    SELECT 1 FROM catalog."ListingImage" i LEFT JOIN catalog."Listing" l ON l.id=i."listingId" WHERE l.id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM catalog."ListingTradeWish" w LEFT JOIN catalog."Listing" l ON l.id=w."listingId" WHERE l.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Fixture cross-service relation mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM catalog."Listing" WHERE "category" IS NOT NULL OR "city" IS NOT NULL OR "condition" IS NOT NULL) THEN
    RAISE EXCEPTION 'Fixture new enrichment fields unexpectedly populated';
  END IF;
END
$check$;
SELECT 'SIMP-03 synthetic historical copy: PASS (5 tables, 32 rows, DON/TROC relations)';
ROLLBACK;
