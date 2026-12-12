ALTER TABLE "Rider" ADD COLUMN "variableCompensationEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "RiderCompensationRule" (
    "id" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "townshipId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "fixedUnit" TEXT,
    "baseAmount" INTEGER,
    "additionalParcelAmount" INTEGER,
    "percentageRateBps" INTEGER,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RiderCompensationRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RiderCompensationRule_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationRule_townshipId_fkey" FOREIGN KEY ("townshipId") REFERENCES "Township"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationRule_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RiderCompensationRuleAudit" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RiderCompensationRuleAudit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RiderCompensationRuleAudit_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "RiderCompensationRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RiderCompensationRuleAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RiderCompensationRule_riderId_townshipId_version_key" ON "RiderCompensationRule"("riderId", "townshipId", "version");
CREATE INDEX "RiderCompensationRule_riderId_townshipId_active_effectiveFrom_effectiveTo_idx" ON "RiderCompensationRule"("riderId", "townshipId", "active", "effectiveFrom", "effectiveTo");
CREATE INDEX "RiderCompensationRuleAudit_ruleId_createdAt_idx" ON "RiderCompensationRuleAudit"("ruleId", "createdAt");
CREATE INDEX "RiderCompensationRuleAudit_actorId_createdAt_idx" ON "RiderCompensationRuleAudit"("actorId", "createdAt");
