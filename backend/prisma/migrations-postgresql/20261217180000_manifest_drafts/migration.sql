CREATE TABLE "ParcelManifestDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "documentJson" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX "ParcelManifestDraft_batchId_fingerprint_key" ON "ParcelManifestDraft"("batchId", "fingerprint");
CREATE INDEX "ParcelManifestDraft_batchId_createdAt_idx" ON "ParcelManifestDraft"("batchId", "createdAt");
