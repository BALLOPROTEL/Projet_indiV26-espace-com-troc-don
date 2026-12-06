-- Synthetic cases transferred from apps/api/test/listings.integration-spec.ts.
-- Run only in the isolated hosted CI fixture database, inside a transaction.
BEGIN;
SET LOCAL search_path TO public;
SET LOCAL statement_timeout = '30s';

INSERT INTO "Listing" ("id","ownerId","title","description","operationType","status","availabilityStatus","createdAt","updatedAt")
SELECT v.id, 'correction-fixture-owner', v.id, 'Synthetic historical correction test',
       v.operation::"ListingOperationType", 'APPROVED',
       v.availability::"ListingAvailabilityStatus", '2026-09-27 10:00:00', '2026-09-27 10:00:00'
FROM (VALUES
  ('correction-missing-images','DONATION','AVAILABLE'),
  ('correction-blank-fifth','TRADE','AVAILABLE'),
  ('correction-dirty-extra','TRADE','AVAILABLE'),
  ('correction-reserved','DONATION','RESERVED'),
  ('correction-tab-fifth','TRADE','AVAILABLE'),
  ('correction-valid-v','TRADE','AVAILABLE')
) AS v(id,operation,availability);

INSERT INTO "ListingImage" ("id","listingId","objectKey","mimeType","sizeBytes","position","createdAt")
SELECT l.id || '-image-' || n, l.id, 'synthetic-correction/' || l.id || '/' || n || '.jpg',
       'image/jpeg', 128, n, '2026-09-27 10:30:00'
FROM "Listing" l CROSS JOIN generate_series(0,4) n
WHERE l.id IN ('correction-blank-fifth','correction-dirty-extra','correction-tab-fifth','correction-valid-v');

INSERT INTO "ListingTradeWish" ("id","listingId","label","position","createdAt")
SELECT v.id || '-wish-' || (w.position-1), v.id, w.label, w.position-1, '2026-09-27 10:35:00'
FROM (VALUES
 ('correction-blank-fifth', ARRAY['Console','Tablette','Écran','Clavier','   ']),
 ('correction-dirty-extra', ARRAY['Console','Tablette','Écran','Clavier','Casque','   ']),
 ('correction-tab-fifth', ARRAY['Console','Tablette','Écran','Clavier',E'\t']),
 ('correction-valid-v', ARRAY['velo','liv','Console','Tablette','Écran'])
) AS v(id,labels)
CROSS JOIN LATERAL unnest(v.labels) WITH ORDINALITY AS w(label,position);
