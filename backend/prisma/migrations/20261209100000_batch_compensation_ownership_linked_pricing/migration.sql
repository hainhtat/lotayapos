ALTER TABLE "Batch" ADD COLUMN "compensationEngine" TEXT NOT NULL DEFAULT 'LEGACY';

ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingRuleId" TEXT;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingRuleVersion" INTEGER;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingScopeKey" TEXT;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingEffectiveFrom" DATETIME;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingEffectiveTo" DATETIME;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingBaseFee" INTEGER;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "additionalParcelAmount" INTEGER;
ALTER TABLE "ParcelLinkGroup" ADD COLUMN "pricingParcelCount" INTEGER;

CREATE TABLE "CompensationEngineActivation" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'global',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "activatedAt" DATETIME,
    "activatedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "LinkedDeliveryPricingRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "hubId" TEXT,
    "shopId" TEXT,
    "version" INTEGER NOT NULL,
    "effectiveFrom" DATETIME NOT NULL,
    "effectiveTo" DATETIME,
    "additionalParcelAmount" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LinkedDeliveryPricingRule_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "Hub" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LinkedDeliveryPricingRule_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "OnlineShop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LinkedDeliveryPricingRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LinkedDeliveryPricingRuleAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ruleId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LinkedDeliveryPricingRuleAudit_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "LinkedDeliveryPricingRule" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LinkedDeliveryPricingRuleAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LinkedDeliveryPricingRule_scopeKey_version_key" ON "LinkedDeliveryPricingRule"("scopeKey", "version");
CREATE INDEX "LinkedDeliveryPricingRule_scopeKey_active_effectiveFrom_effectiveTo_idx" ON "LinkedDeliveryPricingRule"("scopeKey", "active", "effectiveFrom", "effectiveTo");
CREATE INDEX "LinkedDeliveryPricingRuleAudit_ruleId_createdAt_idx" ON "LinkedDeliveryPricingRuleAudit"("ruleId", "createdAt");
CREATE INDEX "LinkedDeliveryPricingRuleAudit_actorId_createdAt_idx" ON "LinkedDeliveryPricingRuleAudit"("actorId", "createdAt");

INSERT INTO "CompensationEngineActivation" ("id", "active", "createdAt", "updatedAt")
VALUES ('global', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "LinkedDeliveryPricingRule" ("id", "scope", "scopeKey", "version", "effectiveFrom", "additionalParcelAmount", "active", "createdAt")
VALUES ('linked-pricing-company-v1', 'COMPANY', 'COMPANY', 1, '1970-01-01 00:00:00.000', 1000, true, CURRENT_TIMESTAMP);
