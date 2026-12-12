CREATE FUNCTION "guardRiderCompensationEventParcelProvenance"() RETURNS trigger AS $$
BEGIN
  IF NEW."scope" = 'PARCEL' AND NOT EXISTS (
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
  ) THEN
    RAISE EXCEPTION 'parcel compensation event provenance is inconsistent';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensationEvent_validate_parcel_provenance_insert"
BEFORE INSERT ON "RiderCompensationEvent"
FOR EACH ROW EXECUTE FUNCTION "guardRiderCompensationEventParcelProvenance"();

CREATE FUNCTION "guardBatchCompensationEngineOwnership"() RETURNS trigger AS $$
BEGIN
  IF NEW."compensationEngine" NOT IN ('LEGACY', 'NEW') THEN
    RAISE EXCEPTION 'invalid batch compensation engine';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."compensationEngine" IS DISTINCT FROM OLD."compensationEngine" THEN
    RAISE EXCEPTION 'batch compensation engine ownership is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Batch_compensationEngine_validate_insert"
BEFORE INSERT ON "Batch"
FOR EACH ROW EXECUTE FUNCTION "guardBatchCompensationEngineOwnership"();

CREATE TRIGGER "Batch_compensationEngine_immutable"
BEFORE UPDATE OF "compensationEngine" ON "Batch"
FOR EACH ROW EXECUTE FUNCTION "guardBatchCompensationEngineOwnership"();
