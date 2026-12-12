CREATE TABLE "RiderCompensationEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventKey" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "sourceEventReference" TEXT NOT NULL,
    "sourceReferencesJson" TEXT,
    "sourceParcelId" TEXT,
    "sourceWayId" TEXT,
    "linkGroupId" TEXT,
    "batchId" TEXT NOT NULL,
    "batchEngine" TEXT NOT NULL,
    "completingRiderId" TEXT,
    "townshipId" TEXT,
    "hubId" TEXT,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "businessDate" TIMESTAMP(3),
    "hubTimezone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiderCompensationEvent_scope_check" CHECK (("scope" = 'PARCEL' AND "sourceParcelId" IS NOT NULL AND "linkGroupId" IS NULL) OR ("scope" = 'LINK_GROUP' AND "sourceParcelId" IS NULL AND "linkGroupId" IS NOT NULL)),
    CONSTRAINT "RiderCompensationEvent_batchEngine_check" CHECK ("batchEngine" IN ('LEGACY', 'NEW')),
    CONSTRAINT "RiderCompensationEvent_status_check" CHECK ("status" IN ('READY', 'BLOCKED', 'POSTED', 'FAILED')),
    CONSTRAINT "RiderCompensationEvent_sourceReference_check" CHECK (length(trim("eventKey")) > 0 AND length(trim("sourceEventReference")) > 0 AND length(trim("hubTimezone")) > 0),
    CONSTRAINT "RiderCompensationEvent_sourceParcelId_fkey" FOREIGN KEY ("sourceParcelId") REFERENCES "Parcel" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_sourceWayId_fkey" FOREIGN KEY ("sourceWayId") REFERENCES "DeliveryWay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_linkGroupId_fkey" FOREIGN KEY ("linkGroupId") REFERENCES "ParcelLinkGroup" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_completingRiderId_fkey" FOREIGN KEY ("completingRiderId") REFERENCES "Rider" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_townshipId_fkey" FOREIGN KEY ("townshipId") REFERENCES "Township" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationEvent_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "Hub" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "townshipId" TEXT NOT NULL,
    "hubId" TEXT NOT NULL,
    "businessDate" TIMESTAMP(3) NOT NULL,
    "ruleId" TEXT NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "fixedUnit" TEXT,
    "percentageRateBps" INTEGER,
    "baseAmount" INTEGER,
    "additionalParcelAmount" INTEGER,
    "eligibleParcelCount" INTEGER NOT NULL,
    "feeSnapshot" INTEGER NOT NULL,
    "fixedComponent" INTEGER NOT NULL,
    "percentageComponent" INTEGER NOT NULL,
    "finalAmount" INTEGER NOT NULL,
    "roundingMethod" TEXT NOT NULL,
    "roundingEvidence" TEXT NOT NULL,
    "postingStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "journalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiderCompensation_method_inputs_check" CHECK (("method" = 'PERCENTAGE' AND "fixedUnit" IS NULL AND "baseAmount" IS NULL AND "additionalParcelAmount" IS NULL AND "percentageRateBps" IS NOT NULL) OR ("method" = 'FIXED' AND "fixedUnit" IN ('PER_DELIVERY', 'PER_PARCEL', 'BASE_PLUS_ADDITIONAL') AND "baseAmount" IS NOT NULL AND "percentageRateBps" IS NULL AND (("fixedUnit" = 'BASE_PLUS_ADDITIONAL' AND "additionalParcelAmount" IS NOT NULL) OR ("fixedUnit" IN ('PER_DELIVERY', 'PER_PARCEL') AND "additionalParcelAmount" IS NULL))) OR ("method" = 'HYBRID' AND "fixedUnit" IN ('PER_DELIVERY', 'PER_PARCEL', 'BASE_PLUS_ADDITIONAL') AND "baseAmount" IS NOT NULL AND "percentageRateBps" IS NOT NULL AND (("fixedUnit" = 'BASE_PLUS_ADDITIONAL' AND "additionalParcelAmount" IS NOT NULL) OR ("fixedUnit" IN ('PER_DELIVERY', 'PER_PARCEL') AND "additionalParcelAmount" IS NULL)))),
    CONSTRAINT "RiderCompensation_amounts_check" CHECK ("ruleVersion" BETWEEN 1 AND 2147483647 AND "eligibleParcelCount" BETWEEN 1 AND 2147483647 AND "feeSnapshot" BETWEEN 0 AND 2147483647 AND "fixedComponent" BETWEEN 0 AND 2147483647 AND "percentageComponent" BETWEEN 0 AND 2147483647 AND "finalAmount" BETWEEN 0 AND 2147483647 AND "finalAmount" = "fixedComponent" + "percentageComponent" AND "finalAmount" <= "feeSnapshot" AND ("percentageRateBps" IS NULL OR "percentageRateBps" BETWEEN 0 AND 2147483647) AND ("baseAmount" IS NULL OR "baseAmount" BETWEEN 0 AND 2147483647) AND ("additionalParcelAmount" IS NULL OR "additionalParcelAmount" BETWEEN 0 AND 2147483647)),
    CONSTRAINT "RiderCompensation_postingStatus_check" CHECK (("postingStatus" = 'PENDING' AND "journalEntryId" IS NULL) OR ("postingStatus" = 'FAILED' AND "journalEntryId" IS NULL) OR ("postingStatus" = 'POSTED' AND "journalEntryId" IS NOT NULL)),
    CONSTRAINT "RiderCompensation_roundingEvidence_check" CHECK (length(trim("roundingMethod")) > 0 AND length(trim("roundingEvidence")) > 0),
    CONSTRAINT "RiderCompensation_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "RiderCompensationEvent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensation_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensation_townshipId_fkey" FOREIGN KEY ("townshipId") REFERENCES "Township" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensation_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "Hub" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensation_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "RiderCompensationRule" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensation_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensationException" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "deduplicationKey" TEXT NOT NULL,
    "diagnosticDetails" TEXT,
    "resolvedById" TEXT,
    "resolutionActorIdentity" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiderCompensationException_type_check" CHECK ("type" IN ('MISSING_RULE', 'AMBIGUOUS_RULE', 'INACTIVE_RULE', 'INVALID_RULE_PERIOD', 'MISSING_TOWNSHIP', 'MISSING_FEE_SNAPSHOT', 'COMPENSATION_EXCEEDS_FEE', 'LINKED_GROUP_INVALID', 'FEE_ALLOCATION_UNRESOLVED', 'CALCULATION_FAILED')),
    CONSTRAINT "RiderCompensationException_status_check" CHECK ("status" IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
    CONSTRAINT "RiderCompensationException_resolution_check" CHECK ("status" <> 'RESOLVED' OR ("resolvedAt" IS NOT NULL AND COALESCE(length(trim("resolutionReason")), 0) > 0 AND ("resolvedById" IS NOT NULL OR COALESCE(length(trim("resolutionActorIdentity")), 0) > 0))),
    CONSTRAINT "RiderCompensationException_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "RiderCompensationEvent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationException_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensationExceptionAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "exceptionId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorIdentity" TEXT,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiderCompensationExceptionAudit_action_check" CHECK ("action" IN ('OPENED', 'ACKNOWLEDGED', 'RESOLVED', 'REOPENED')),
    CONSTRAINT "RiderCompensationExceptionAudit_actor_check" CHECK ("actorId" IS NOT NULL OR COALESCE(length(trim("actorIdentity")), 0) > 0),
    CONSTRAINT "RiderCompensationExceptionAudit_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "RiderCompensationException" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationExceptionAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensationPostingAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "earningId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "workerIdentity" TEXT,
    "actorId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "journalEntryId" TEXT,
    CONSTRAINT "RiderCompensationPostingAttempt_status_check" CHECK (("status" = 'STARTED' AND "completedAt" IS NULL AND "journalEntryId" IS NULL AND "failureCode" IS NULL AND "failureMessage" IS NULL) OR ("status" IN ('FAILED', 'ABANDONED') AND "completedAt" IS NOT NULL AND "journalEntryId" IS NULL AND COALESCE(length(trim("failureCode")), 0) > 0) OR ("status" = 'POSTED' AND "completedAt" IS NOT NULL AND "journalEntryId" IS NOT NULL AND "failureCode" IS NULL AND "failureMessage" IS NULL)),
    CONSTRAINT "RiderCompensationPostingAttempt_actor_check" CHECK ("actorId" IS NOT NULL OR COALESCE(length(trim("workerIdentity")), 0) > 0),
    CONSTRAINT "RiderCompensationPostingAttempt_attemptNumber_check" CHECK ("attemptNumber" BETWEEN 1 AND 2147483647),
    CONSTRAINT "RiderCompensationPostingAttempt_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "RiderCompensation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationPostingAttempt_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationPostingAttempt_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensationOutbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "earningId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseExpiresAt" TIMESTAMP(3),
    "leaseToken" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RiderCompensationOutbox_status_check" CHECK ("status" IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    CONSTRAINT "RiderCompensationOutbox_attemptCount_check" CHECK ("attemptCount" BETWEEN 0 AND 2147483647),
    CONSTRAINT "RiderCompensationOutbox_lease_check" CHECK (("status" = 'PROCESSING' AND "leaseExpiresAt" IS NOT NULL AND "leaseToken" IS NOT NULL AND length(trim("leaseToken")) > 0) OR ("status" <> 'PROCESSING' AND "leaseExpiresAt" IS NULL AND "leaseToken" IS NULL)),
    CONSTRAINT "RiderCompensationOutbox_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "RiderCompensation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RiderCompensationEvent_eventKey_key" ON "RiderCompensationEvent"("eventKey");
CREATE INDEX "RiderCompensationEvent_batchId_businessDate_idx" ON "RiderCompensationEvent"("batchId", "businessDate");
CREATE INDEX "RiderCompensationEvent_completingRiderId_townshipId_businessDate_idx" ON "RiderCompensationEvent"("completingRiderId", "townshipId", "businessDate");
CREATE INDEX "RiderCompensationEvent_scope_linkGroupId_idx" ON "RiderCompensationEvent"("scope", "linkGroupId");
CREATE INDEX "RiderCompensationEvent_sourceParcelId_idx" ON "RiderCompensationEvent"("sourceParcelId");
CREATE INDEX "RiderCompensationEvent_sourceWayId_idx" ON "RiderCompensationEvent"("sourceWayId");
CREATE UNIQUE INDEX "RiderCompensation_eventId_key" ON "RiderCompensation"("eventId");
CREATE UNIQUE INDEX "RiderCompensation_journalEntryId_key" ON "RiderCompensation"("journalEntryId");
CREATE INDEX "RiderCompensation_riderId_businessDate_idx" ON "RiderCompensation"("riderId", "businessDate");
CREATE INDEX "RiderCompensation_townshipId_businessDate_idx" ON "RiderCompensation"("townshipId", "businessDate");
CREATE INDEX "RiderCompensation_postingStatus_createdAt_idx" ON "RiderCompensation"("postingStatus", "createdAt");
CREATE UNIQUE INDEX "RiderCompensationException_deduplicationKey_key" ON "RiderCompensationException"("deduplicationKey");
CREATE INDEX "RiderCompensationException_status_type_createdAt_idx" ON "RiderCompensationException"("status", "type", "createdAt");
CREATE INDEX "RiderCompensationException_eventId_createdAt_idx" ON "RiderCompensationException"("eventId", "createdAt");
CREATE INDEX "RiderCompensationExceptionAudit_exceptionId_createdAt_idx" ON "RiderCompensationExceptionAudit"("exceptionId", "createdAt");
CREATE INDEX "RiderCompensationExceptionAudit_actorId_createdAt_idx" ON "RiderCompensationExceptionAudit"("actorId", "createdAt");
CREATE UNIQUE INDEX "RiderCompensationPostingAttempt_earningId_attemptNumber_key" ON "RiderCompensationPostingAttempt"("earningId", "attemptNumber");
CREATE UNIQUE INDEX "RiderCompensationPostingAttempt_journalEntryId_key" ON "RiderCompensationPostingAttempt"("journalEntryId");
CREATE INDEX "RiderCompensationPostingAttempt_status_startedAt_idx" ON "RiderCompensationPostingAttempt"("status", "startedAt");
CREATE UNIQUE INDEX "RiderCompensationOutbox_earningId_key" ON "RiderCompensationOutbox"("earningId");
CREATE UNIQUE INDEX "RiderCompensationOutbox_leaseToken_key" ON "RiderCompensationOutbox"("leaseToken");
CREATE INDEX "RiderCompensationOutbox_status_availableAt_idx" ON "RiderCompensationOutbox"("status", "availableAt");
CREATE INDEX "RiderCompensationOutbox_status_leaseExpiresAt_idx" ON "RiderCompensationOutbox"("status", "leaseExpiresAt");
