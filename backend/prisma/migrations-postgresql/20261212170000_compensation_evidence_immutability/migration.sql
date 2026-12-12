ALTER TABLE "RiderCompensationEvent"
  ADD CONSTRAINT "RiderCompensationEvent_parcel_requires_way_check"
  CHECK ("scope" <> 'PARCEL' OR "sourceWayId" IS NOT NULL);

CREATE FUNCTION "guardRiderCompensationEventImmutableContext"() RETURNS trigger AS $$
BEGIN
  IF NEW."eventKey" IS DISTINCT FROM OLD."eventKey"
    OR NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."scope" IS DISTINCT FROM OLD."scope"
    OR NEW."sourceEventReference" IS DISTINCT FROM OLD."sourceEventReference"
    OR NEW."sourceReferencesJson" IS DISTINCT FROM OLD."sourceReferencesJson"
    OR NEW."sourceParcelId" IS DISTINCT FROM OLD."sourceParcelId"
    OR NEW."sourceWayId" IS DISTINCT FROM OLD."sourceWayId"
    OR NEW."linkGroupId" IS DISTINCT FROM OLD."linkGroupId"
    OR NEW."batchId" IS DISTINCT FROM OLD."batchId"
    OR NEW."batchEngine" IS DISTINCT FROM OLD."batchEngine"
    OR NEW."completingRiderId" IS DISTINCT FROM OLD."completingRiderId"
    OR NEW."townshipId" IS DISTINCT FROM OLD."townshipId"
    OR NEW."hubId" IS DISTINCT FROM OLD."hubId"
    OR NEW."eventAt" IS DISTINCT FROM OLD."eventAt"
    OR NEW."businessDate" IS DISTINCT FROM OLD."businessDate"
    OR NEW."hubTimezone" IS DISTINCT FROM OLD."hubTimezone"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'compensation event identity and context are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensationEvent_immutable_context_update"
BEFORE UPDATE ON "RiderCompensationEvent"
FOR EACH ROW EXECUTE FUNCTION "guardRiderCompensationEventImmutableContext"();

CREATE FUNCTION "denyRiderCompensationEventDelete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'compensation event evidence cannot be deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensationEvent_no_delete"
BEFORE DELETE ON "RiderCompensationEvent"
FOR EACH ROW EXECUTE FUNCTION "denyRiderCompensationEventDelete"();

CREATE FUNCTION "guardRiderCompensationSnapshotImmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."eventId" IS DISTINCT FROM OLD."eventId"
    OR NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."riderId" IS DISTINCT FROM OLD."riderId"
    OR NEW."townshipId" IS DISTINCT FROM OLD."townshipId"
    OR NEW."hubId" IS DISTINCT FROM OLD."hubId"
    OR NEW."businessDate" IS DISTINCT FROM OLD."businessDate"
    OR NEW."ruleId" IS DISTINCT FROM OLD."ruleId"
    OR NEW."ruleVersion" IS DISTINCT FROM OLD."ruleVersion"
    OR NEW."method" IS DISTINCT FROM OLD."method"
    OR NEW."fixedUnit" IS DISTINCT FROM OLD."fixedUnit"
    OR NEW."percentageRateBps" IS DISTINCT FROM OLD."percentageRateBps"
    OR NEW."baseAmount" IS DISTINCT FROM OLD."baseAmount"
    OR NEW."additionalParcelAmount" IS DISTINCT FROM OLD."additionalParcelAmount"
    OR NEW."eligibleParcelCount" IS DISTINCT FROM OLD."eligibleParcelCount"
    OR NEW."feeSnapshot" IS DISTINCT FROM OLD."feeSnapshot"
    OR NEW."fixedComponent" IS DISTINCT FROM OLD."fixedComponent"
    OR NEW."percentageComponent" IS DISTINCT FROM OLD."percentageComponent"
    OR NEW."finalAmount" IS DISTINCT FROM OLD."finalAmount"
    OR NEW."roundingMethod" IS DISTINCT FROM OLD."roundingMethod"
    OR NEW."roundingEvidence" IS DISTINCT FROM OLD."roundingEvidence"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'compensation earning snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensation_snapshot_update_guard"
BEFORE UPDATE ON "RiderCompensation"
FOR EACH ROW EXECUTE FUNCTION "guardRiderCompensationSnapshotImmutable"();

CREATE FUNCTION "denyCompensationEvidenceDelete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'compensation evidence cannot be deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensation_snapshot_no_delete"
BEFORE DELETE ON "RiderCompensation"
FOR EACH ROW EXECUTE FUNCTION "denyCompensationEvidenceDelete"();

CREATE FUNCTION "denyCompensationExceptionAuditMutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'compensation exception audit history is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiderCompensationExceptionAudit_no_update"
BEFORE UPDATE ON "RiderCompensationExceptionAudit"
FOR EACH ROW EXECUTE FUNCTION "denyCompensationExceptionAuditMutation"();

CREATE TRIGGER "RiderCompensationExceptionAudit_no_delete"
BEFORE DELETE ON "RiderCompensationExceptionAudit"
FOR EACH ROW EXECUTE FUNCTION "denyCompensationExceptionAuditMutation"();
