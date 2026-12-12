-- A parcel event must describe one completed, unlinked delivery way and the
-- parcel's actual batch, rider, township and hub context.
CREATE TRIGGER "RiderCompensationEvent_validate_parcel_provenance_insert"
BEFORE INSERT ON "RiderCompensationEvent"
WHEN NEW."scope" = 'PARCEL' AND NOT EXISTS (
  SELECT 1
  FROM "DeliveryWay" way
  JOIN "Parcel" parcel ON parcel."id" = NEW."sourceParcelId"
  JOIN "Batch" batch ON batch."id" = parcel."batchId"
  WHERE way."id" = NEW."sourceWayId"
    AND way."parcelId" = parcel."id"
    AND way."riderId" = NEW."completingRiderId"
    AND way."outcome" = 'DELIVERED'
    AND way."completedAt" IS NOT NULL
    AND way."completedAt" = NEW."eventAt"
    AND parcel."riderId" = NEW."completingRiderId"
    AND parcel."townshipId" = NEW."townshipId"
    AND parcel."linkGroupId" IS NULL
    AND parcel."batchId" = NEW."batchId"
    AND batch."id" = NEW."batchId"
    AND batch."hubId" = NEW."hubId"
    AND batch."compensationEngine" = NEW."batchEngine"
    AND batch."compensationEngine" = 'NEW'
    AND NEW."sourceEventReference" = way."id"
    AND NEW."eventKey" = ('parcel:' || way."id")
)
BEGIN
  SELECT RAISE(ABORT, 'parcel compensation event provenance is inconsistent');
END;

-- The ownership value may be chosen when a batch is created, but can never
-- be changed afterwards through ordinary SQL or application updates.
CREATE TRIGGER "Batch_compensationEngine_validate_insert"
BEFORE INSERT ON "Batch"
WHEN NEW."compensationEngine" NOT IN ('LEGACY', 'NEW')
BEGIN
  SELECT RAISE(ABORT, 'invalid batch compensation engine');
END;

CREATE TRIGGER "Batch_compensationEngine_validate_update"
BEFORE UPDATE OF "compensationEngine" ON "Batch"
WHEN NEW."compensationEngine" NOT IN ('LEGACY', 'NEW')
BEGIN
  SELECT RAISE(ABORT, 'invalid batch compensation engine');
END;

CREATE TRIGGER "Batch_compensationEngine_immutable"
BEFORE UPDATE OF "compensationEngine" ON "Batch"
WHEN NEW."compensationEngine" IS NOT OLD."compensationEngine"
BEGIN
  SELECT RAISE(ABORT, 'batch compensation engine ownership is immutable');
END;
