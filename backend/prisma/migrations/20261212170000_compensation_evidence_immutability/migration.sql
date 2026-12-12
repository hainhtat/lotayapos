-- Keep compensation identity and earning snapshots immutable while allowing
-- the explicitly defined event/earning lifecycle fields to advance.
CREATE TRIGGER "RiderCompensationEvent_immutable_context_update"
BEFORE UPDATE ON "RiderCompensationEvent"
WHEN NEW."eventKey" IS NOT OLD."eventKey"
  OR NEW."id" IS NOT OLD."id"
  OR NEW."scope" IS NOT OLD."scope"
  OR NEW."sourceEventReference" IS NOT OLD."sourceEventReference"
  OR NEW."sourceReferencesJson" IS NOT OLD."sourceReferencesJson"
  OR NEW."sourceParcelId" IS NOT OLD."sourceParcelId"
  OR NEW."sourceWayId" IS NOT OLD."sourceWayId"
  OR NEW."linkGroupId" IS NOT OLD."linkGroupId"
  OR NEW."batchId" IS NOT OLD."batchId"
  OR NEW."batchEngine" IS NOT OLD."batchEngine"
  OR NEW."completingRiderId" IS NOT OLD."completingRiderId"
  OR NEW."townshipId" IS NOT OLD."townshipId"
  OR NEW."hubId" IS NOT OLD."hubId"
  OR NEW."eventAt" IS NOT OLD."eventAt"
  OR NEW."businessDate" IS NOT OLD."businessDate"
  OR NEW."hubTimezone" IS NOT OLD."hubTimezone"
  OR NEW."createdAt" IS NOT OLD."createdAt"
BEGIN
  SELECT RAISE(ABORT, 'compensation event identity and context are immutable');
END;

CREATE TRIGGER "RiderCompensationEvent_no_delete"
BEFORE DELETE ON "RiderCompensationEvent"
BEGIN
  SELECT RAISE(ABORT, 'compensation event evidence cannot be deleted');
END;

CREATE TRIGGER "RiderCompensation_parcel_requires_way_insert"
BEFORE INSERT ON "RiderCompensationEvent"
WHEN NEW."scope" = 'PARCEL' AND NEW."sourceWayId" IS NULL
BEGIN
  SELECT RAISE(ABORT, 'parcel compensation events require a source delivery way');
END;

CREATE TRIGGER "RiderCompensation_parcel_requires_way_update"
BEFORE UPDATE ON "RiderCompensationEvent"
WHEN NEW."scope" = 'PARCEL' AND NEW."sourceWayId" IS NULL
BEGIN
  SELECT RAISE(ABORT, 'parcel compensation events require a source delivery way');
END;

CREATE TRIGGER "RiderCompensation_snapshot_update_guard"
BEFORE UPDATE ON "RiderCompensation"
WHEN NEW."eventId" IS NOT OLD."eventId"
  OR NEW."id" IS NOT OLD."id"
  OR NEW."riderId" IS NOT OLD."riderId"
  OR NEW."townshipId" IS NOT OLD."townshipId"
  OR NEW."hubId" IS NOT OLD."hubId"
  OR NEW."businessDate" IS NOT OLD."businessDate"
  OR NEW."ruleId" IS NOT OLD."ruleId"
  OR NEW."ruleVersion" IS NOT OLD."ruleVersion"
  OR NEW."method" IS NOT OLD."method"
  OR NEW."fixedUnit" IS NOT OLD."fixedUnit"
  OR NEW."percentageRateBps" IS NOT OLD."percentageRateBps"
  OR NEW."baseAmount" IS NOT OLD."baseAmount"
  OR NEW."additionalParcelAmount" IS NOT OLD."additionalParcelAmount"
  OR NEW."eligibleParcelCount" IS NOT OLD."eligibleParcelCount"
  OR NEW."feeSnapshot" IS NOT OLD."feeSnapshot"
  OR NEW."fixedComponent" IS NOT OLD."fixedComponent"
  OR NEW."percentageComponent" IS NOT OLD."percentageComponent"
  OR NEW."finalAmount" IS NOT OLD."finalAmount"
  OR NEW."roundingMethod" IS NOT OLD."roundingMethod"
  OR NEW."roundingEvidence" IS NOT OLD."roundingEvidence"
  OR NEW."createdAt" IS NOT OLD."createdAt"
BEGIN
  SELECT RAISE(ABORT, 'compensation earning snapshots are immutable');
END;

CREATE TRIGGER "RiderCompensation_snapshot_no_delete"
BEFORE DELETE ON "RiderCompensation"
BEGIN
  SELECT RAISE(ABORT, 'compensation earning evidence cannot be deleted');
END;

CREATE TRIGGER "RiderCompensationExceptionAudit_no_update"
BEFORE UPDATE ON "RiderCompensationExceptionAudit"
BEGIN
  SELECT RAISE(ABORT, 'compensation exception audit history is append-only');
END;

CREATE TRIGGER "RiderCompensationExceptionAudit_no_delete"
BEFORE DELETE ON "RiderCompensationExceptionAudit"
BEGIN
  SELECT RAISE(ABORT, 'compensation exception audit history is append-only');
END;
