import request from "supertest";
import { app } from "../src/app.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { prisma } from "../src/config/database.js";

const testRoles = ["SUPERADMIN","OPERATIONS_MANAGER","FINANCE","DISPATCHER","RIDER","AUDITOR"];
const token = (role = "FINANCE") => signAccessToken({ sub: `contract-${role.toLowerCase()}`, email: `${role.toLowerCase()}@contract.test`, role, tokenVersion:0 });

describe("protected API contracts", () => {
  beforeAll(async()=>{await prisma.hub.upsert({where:{id:"contract-hub"},update:{},create:{id:"contract-hub",name:"Contract Hub"}});await prisma.onlineShop.upsert({where:{id:"shop-1"},update:{active:true},create:{id:"shop-1",name:"Contract Shop"}});for(const role of testRoles)await prisma.user.upsert({where:{id:`contract-${role.toLowerCase()}`},update:{active:true,role,tokenVersion:0},create:{id:`contract-${role.toLowerCase()}`,name:role,email:`${role.toLowerCase()}@contract.test`,username:`contract-${role.toLowerCase()}`,passwordHash:"test-only",role,hubId:role==="SUPERADMIN"?null:"contract-hub"}});});
  afterAll(async()=>{await prisma.user.deleteMany({where:{id:{in:testRoles.map(role=>`contract-${role.toLowerCase()}`)}}});await prisma.onlineShop.delete({where:{id:"shop-1"}});await prisma.hub.deleteMany({where:{id:"contract-hub"}});});
  test("does not expose public registration", async () => {
    const response = await request(app).post("/api/v1/auth/register").send({ name: "New User", email: "new@example.com", password: "strong-password" });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });
  test("does not trust a Superadmin token claim without an active persisted administrator", async () => {
    const unpersisted = signAccessToken({sub:"missing-superadmin",email:"missing@example.com",role:"SUPERADMIN",tokenVersion:0});
    const response = await request(app).post("/api/v1/auth/register").set("Authorization", `Bearer ${unpersisted}`).send({ name: "New User", username: "new.user", email: "new@example.com", password: "strong-password" });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });
  test("protects master data and validates hub creation", async () => {
    const unauthenticated = await request(app).get("/api/v1/master-data");
    expect(unauthenticated.status).toBe(401);
    const invalid = await request(app).post("/api/v1/master-data/hubs").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({ name: "x" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
  });
  test("shop reads reject riders and scope batch history to the reader's hub", async () => {
    const otherHub = `other-hub-${Date.now()}`;
    const ownBatch = `own-shop-batch-${Date.now()}`;
    const otherBatch = `other-shop-batch-${Date.now()}`;
    await prisma.hub.create({ data: { id: otherHub, name: otherHub } });
    try {
      await prisma.batch.createMany({ data: [
        { id: ownBatch, shopId: "shop-1", hubId: "contract-hub", pickupDate: new Date("2026-09-01"), label: "Own batch" },
        { id: otherBatch, shopId: "shop-1", hubId: otherHub, pickupDate: new Date("2026-09-02"), label: "Other batch" },
      ] });
      const riderList = await request(app).get("/api/v1/master-data/shops").set("Authorization", `Bearer ${token("RIDER")}`);
      const riderDetail = await request(app).get("/api/v1/master-data/shops/shop-1").set("Authorization", `Bearer ${token("RIDER")}`);
      expect(riderList.status).toBe(403);
      expect(riderDetail.status).toBe(403);
      const finance = await request(app).get("/api/v1/master-data/shops/shop-1").set("Authorization", `Bearer ${token("FINANCE")}`);
      expect(finance.status).toBe(200);
      expect(finance.body.data.batches.map((batch: { id: string }) => batch.id)).toContain(ownBatch);
      expect(finance.body.data.batches.map((batch: { id: string }) => batch.id)).not.toContain(otherBatch);
    } finally {
      await prisma.batch.deleteMany({ where: { id: { in: [ownBatch, otherBatch] } } });
      await prisma.hub.delete({ where: { id: otherHub } });
    }
  });
  test("location suggestions require parcel-entry role, hub scope, and bounded rows", async () => {
    const batchId = `suggestion-batch-${Date.now()}`;
    await prisma.batch.create({ data: { id: batchId, shopId: "shop-1", hubId: "contract-hub", pickupDate: new Date("2026-10-20"), label: "Suggestion contract" } });
    const path = `/api/v1/operations/batches/${batchId}/parcels/location-suggestions`;
    try {
      expect((await request(app).post(path).send({ rows: [{ customerName: "May" }] })).status).toBe(401);
      expect((await request(app).post(path).set("Authorization", `Bearer ${token("FINANCE")}`).send({ rows: [{ customerName: "May" }] })).status).toBe(403);
      expect((await request(app).post(path).set("Authorization", `Bearer ${token("DISPATCHER")}`).send({ rows: [] })).status).toBe(400);
      const response = await request(app).post(path).set("Authorization", `Bearer ${token("DISPATCHER")}`).send({ rows: [{ customerName: "May", customerPhone: "09123456789" }] });
      expect(response.status).toBe(200);
      expect(response.body.data.rows).toEqual([{ index: 0, kind: "NONE", candidates: [] }]);
      await prisma.user.update({ where: { id: "contract-dispatcher" }, data: { hubId: null } });
      const unscoped = await request(app).post(path).set("Authorization", `Bearer ${token("DISPATCHER")}`).send({ rows: [{ customerName: "May" }] });
      expect(unscoped.status).toBe(404);
    } finally {
      await prisma.user.update({ where: { id: "contract-dispatcher" }, data: { hubId: "contract-hub" } });
      await prisma.batch.delete({ where: { id: batchId } });
    }
  });
  test("requires a bounded idempotency key for expense writes", async () => {
    const response = await request(app).post("/api/v1/finance/expenses").set("Authorization", `Bearer ${token("FINANCE")}`).send({ businessDate: "2026-08-11", categoryId: "expense-rent", wallet: "CASH", amount: 1000, description: "Rent" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
  const batchPayload = {
    shopId: "shop-1",
    pickupDate: "2026-08-11",
    batchName: "duplicate order import",
    advancePaid: 1000,
    fundingWallet: "CASH",
    parcels: [
      { trackingNumber: "CURRENT-001", orderId: "OS-100", customerName: "One", address: "Address 1", codAmount: 1000, townshipId: "township-1" },
      { trackingNumber: "CURRENT-002", orderId: "OS-100", customerName: "Two", address: "Address 2", codAmount: 2000, townshipId: "township-1" },
    ],
  };

  test("requires an explicit balanced wallet split when Finance records an advance", async () => {
    const response = await request(app)
      .post("/api/v1/operations/batches")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({
        shopId: "shop-1",
        pickupDate: "2026-08-11",
        batchName: "duplicate order import",
        advancePaid: 1000,
        fundingWallet: "CASH",
        idempotencyKey: "wallet-split-contract",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_WALLET_SPLIT");
  });

  test("rejects protected requests without a token", async () => {
    const response = await request(app).get("/api/v1/finance/ledger");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });

  test("protects parcel status history", async () => {
    const response = await request(app).get("/api/v1/parcels/parcel-1/history");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });

  test("protects parcel field-edit history", async () => {
    const response = await request(app).get("/api/v1/parcels/parcel-1/field-history");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });

  test("protects rider-authorized parcel detail", async () => {
    const response = await request(app).get("/api/v1/parcels/parcel-1");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });

  test("rejects negative rider settlement wallet amounts before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/finance/rider-settlements")
      .set("Authorization", `Bearer ${token()}`)
      .send({
        riderId: "rider-1",
        businessDate: "2026-08-10",
        cash: -1,
        kbzPay: 0,
        wavePay: 0,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
  test("validates settlement variance evidence before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/finance/rider-settlements")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ riderId: "rider-1", businessDate: "2026-08-10", cash: 1, kbzPay: 0, wavePay: 0, varianceReason: "x" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("validates manual rider payment evidence before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/finance/rider-settlements")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ riderId: "rider-1", businessDate: "2026-08-10", cash: 1, kbzPay: 0, wavePay: 0, manualEntryReason: "x" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("validates rider outstanding business dates and protects settlement drafts by role", async () => {
    const invalidDate = await request(app)
      .get("/api/v1/finance/rider-outstanding?businessDate=invalid")
      .set("Authorization", `Bearer ${token("FINANCE")}`);
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.error.code).toBe("VALIDATION_ERROR");

    const forbidden = await request(app)
      .get("/api/v1/finance/os-settlement-drafts")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
  });

  test("validates rider settlement preview dates", async () => {
    const response = await request(app)
      .get("/api/v1/finance/rider-settlements/preview?businessDate=invalid")
      .set("Authorization", `Bearer ${token("RIDER")}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("validates OS settlement batch selection and adjustment evidence", async () => {
    const missingBatches = await request(app)
      .post("/api/v1/finance/os-settlements/preview")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ shopId: "shop-1", batchIds: [] });
    expect(missingBatches.status).toBe(400);
    expect(missingBatches.body.error.code).toBe("VALIDATION_ERROR");

    const missingReason = await request(app)
      .post("/api/v1/finance/os-settlements")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ shopId: "shop-1", batchIds: ["batch-1"], businessDate: "2026-08-13", wallet: "CASH", adjustmentAmount: 1, idempotencyKey: "os-settlement-1" });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("allows Superadmin to list OS settlements across hubs without a hubId", async () => {
    const response = await request(app)
      .get("/api/v1/finance/os-settlements")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`);
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(Array.isArray(response.body.data)).toBe(true);
  });

  test("allows Auditor to list OS settlements in hub scope and denies preview", async () => {
    const list = await request(app)
      .get("/api/v1/finance/os-settlements")
      .set("Authorization", `Bearer ${token("AUDITOR")}`);
    expect(list.status).toBe(200);
    expect(list.body.success).toBe(true);
    expect(Array.isArray(list.body.data)).toBe(true);

    const preview = await request(app)
      .post("/api/v1/finance/os-settlements/preview")
      .set("Authorization", `Bearer ${token("AUDITOR")}`)
      .send({ shopId: "shop-1", batchIds: ["batch-1"] });
    expect(preview.status).toBe(403);
  });

  test("protects OS pending-return list and receive endpoints", async () => {
    const unauthenticated = await request(app).get("/api/v1/finance/os-pending-returns");
    expect(unauthenticated.status).toBe(401);

    const list = await request(app)
      .get("/api/v1/finance/os-pending-returns")
      .set("Authorization", `Bearer ${token("AUDITOR")}`);
    expect(list.status).toBe(200);
    expect(list.body.success).toBe(true);
    expect(list.body.data).toHaveProperty("items");
    expect(list.body.data).toHaveProperty("summary");

    const denied = await request(app)
      .post("/api/v1/finance/os-returns/receive")
      .set("Authorization", `Bearer ${token("AUDITOR")}`)
      .send({ parcelId: "parcel-1", businessDate: "2026-08-13", idempotencyKey: "auditor-denied-receive" });
    expect(denied.status).toBe(403);

    const dispatcherDenied = await request(app)
      .post("/api/v1/finance/os-returns/receive")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ parcelId: "parcel-1", businessDate: "2026-08-13", idempotencyKey: "dispatcher-denied-receive" });
    expect(dispatcherDenied.status).toBe(403);

    const superadminList = await request(app)
      .get("/api/v1/finance/os-pending-returns")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`);
    expect(superadminList.status).toBe(200);
    expect(superadminList.body.success).toBe(true);
    expect(Array.isArray(superadminList.body.data.items)).toBe(true);

    const invalid = await request(app)
      .post("/api/v1/finance/os-returns/receive")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ businessDate: "2026-08-13", idempotencyKey: "missing-parcel-id" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");

    const invalidKey = await request(app)
      .post("/api/v1/finance/os-returns/receive")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ parcelId: "parcel-1", businessDate: "2026-08-13", idempotencyKey: "bad key" });
    expect(invalidKey.status).toBe(400);
    expect(invalidKey.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("limits OS settlement reversals to finance roles", async () => {
    const response = await request(app)
      .post("/api/v1/finance/os-settlements/os-1/reversal")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ businessDate: "2026-08-13", reason: "Incorrect statement" });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("prevents invalid rider wallet declarations before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/finance/rider-settlements/declarations")
      .set("Authorization", `Bearer ${token("RIDER")}`)
      .send({ businessDate: "2026-08-11", cash: -1, kbzPay: 0, wavePay: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("allows only riders to declare remittances", async () => {
    const response = await request(app)
      .post("/api/v1/finance/rider-settlements/declarations")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ businessDate: "2026-08-11", cash: 0, kbzPay: 0, wavePay: 0 });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("rejects invalid assigned-parcel query values before listing", async () => {
    const response = await request(app)
      .get("/api/v1/parcels?assignedToMe=maybe")
      .set("Authorization", `Bearer ${token("RIDER")}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects duplicate parcel IDs before bulk assignment persistence", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/bulk-assign")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ parcelIds: ["parcel-1", "parcel-1"], riderId: "rider-1" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_PARCEL_IDS");
  });

  test("returns a validation error for an incomplete bulk assignment request", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/bulk-assign")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ parcelIds: [], riderId: "" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("requires a reason when reassigning a parcel", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/parcel-1/reassign")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ riderId: "rider-2", reason: "x" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("requires a reason when correcting a delivered parcel rider", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/parcel-1/correct-rider")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ riderId: "rider-2", reason: "x" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("blocks finance from correcting delivered parcel riders", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/parcel-1/correct-rider")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ riderId: "rider-2", reason: "Wrong rider before settlement" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("accepts actual COD in the partial-return request contract", async () => {
    const response = await request(app)
      .post("/api/v1/parcels/parcel-1/status")
      .set("Authorization", `Bearer ${token("RIDER")}`)
      .send({ status: "PARTIAL", reasonCode: "ITEM_REJECTED", actualCodCollected: 60000, collectionWallet: "KBZ_PAY" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("rejects negative actual COD before service execution", async () => {
    const response = await request(app)
      .post("/api/v1/parcels/parcel-1/status")
      .set("Authorization", `Bearer ${token("RIDER")}`)
      .send({ status: "PARTIAL", reasonCode: "ITEM_REJECTED", actualCodCollected: -1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects malformed delivery collection payloads before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/finance/ledger/delivery-collections")
      .set("Authorization", `Bearer ${token()}`)
      .send({ parcelId: "parcel-1", businessDate: "not-a-date", wallet: "CASH", collectedCod: -1, collectedDeliveryFee: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects ledger reversal requests from operations managers", async () => {
    const response = await request(app)
      .post("/api/v1/finance/ledger/reversals")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ sourceType: "DELIVERY_COLLECTION", sourceId: "entry-1", businessDate: "2026-08-10", reason: "Correction" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("rejects rider access to operations batches", async () => {
    const response = await request(app)
      .get("/api/v1/operations/batches")
      .set("Authorization", `Bearer ${token("RIDER")}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("validates batch pagination and date filters", async () => {
    const response = await request(app)
      .get("/api/v1/operations/batches?page=0&pageSize=201&dateFrom=08-10-2026")
      .set("Authorization", `Bearer ${token("FINANCE")}`);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects finance access to operations alerts", async () => {
    const response = await request(app)
      .get("/api/v1/operations/alerts")
      .set("Authorization", `Bearer ${token("FINANCE")}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("enforces the batch creation role matrix before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/operations/batches")
      .set("Authorization", `Bearer ${token("AUDITOR")}`)
      .send(batchPayload);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("prevents dispatchers from posting pickup advances", async () => {
    const response = await request(app)
      .post("/api/v1/operations/batches/batch-1/pickup-advances")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ fundingWallet: "CASH" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("validates Finance pickup-advance wallet selection before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/operations/batches/batch-1/pickup-advances")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ fundingWallet: "CARD" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects riders from the ERP dashboard", async () => {
    const response = await request(app)
      .get("/api/v1/master-data/dashboard")
      .set("Authorization", `Bearer ${token("RIDER")}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("protects alert acknowledgement from unauthorized roles", async () => {
    const response = await request(app)
      .post("/api/v1/operations/alerts/alert-1/acknowledge")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("validates pending-return extensions before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/parcel-1/return-extension")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ days: 31, reason: "Customer requested more time" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects operations-manager access to cashbook close", async () => {
    const response = await request(app)
      .post("/api/v1/finance/cashbook/close")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ businessDate: "2026-08-10" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("requires a reason for cashbook variance approval", async () => {
    const response = await request(app)
      .post("/api/v1/finance/cashbook/variance-approval")
      .set("Authorization", `Bearer ${token()}`)
      .send({ businessDate: "2026-08-10", reason: "x" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("allows only Superadmin to request a controlled cashbook reopen", async () => {
    const response = await request(app)
      .post("/api/v1/finance/cashbook/reopen")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ businessDate: "2026-08-10", reason: "Correction" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("rejects malformed bulk dispatch payloads before assignment", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/bulk-assign")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ parcelIds: [], riderId: "rider-1" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects bulk dispatch selections larger than 500 parcels before assignment", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/bulk-assign")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({
        parcelIds: Array.from({ length: 501 }, (_, index) => `parcel-${index}`),
        riderId: "rider-1",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("returns a validation error for invalid manifest status filters", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/manifest")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ riderIds: ["rider-1"], statuses: ["BOGUS"] });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("lets Superadmin preview delivery status without selecting riders or a hub", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/manifest/preview")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`)
      .send({ statuses: ["DELIVERED", "OUT_FOR_DELIVERY"] });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.summary).toEqual(expect.objectContaining({ parcelCount: expect.any(Number) }));
  });

  test("lets Finance preview a filtered manifest without a PDF", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/manifest/preview")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ dateFrom: "2026-08-13", dateTo: "2026-08-13", statuses: ["DELIVERED"] });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      sections: expect.any(Array),
      summary: expect.objectContaining({ parcelCount: expect.any(Number), delivered: expect.any(Number) }),
    });
  });

  test("lets Auditor preview all hub riders when riderIds is an empty array", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/manifest/preview")
      .set("Authorization", `Bearer ${token("AUDITOR")}`)
      .send({ riderIds: [], statuses: ["DELIVERED"] });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.summary).toEqual(expect.objectContaining({ parcelCount: expect.any(Number) }));
  });

  test("rejects rider access to delivery-status preview", async () => {
    const response = await request(app)
      .post("/api/v1/operations/parcels/manifest/preview")
      .set("Authorization", `Bearer ${token("RIDER")}`)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("rejects unknown parcel assignment filters", async () => {
    const response = await request(app)
      .get("/api/v1/parcels?assignmentStatus=queued")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("bounds parcel pagination before querying", async () => {
    const response = await request(app)
      .get("/api/v1/parcels?page=0&pageSize=101")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
  test("accepts additive comma-separated township IDs and validates their bounds", async () => {
    const authorization = `Bearer ${token("OPERATIONS_MANAGER")}`;
    const valid = await request(app)
      .get("/api/v1/parcels?townshipIds=township-a%2Ctownship-b&pageSize=10")
      .set("Authorization", authorization);
    expect(valid.status).toBe(200);

    for (const townshipIds of ["", "township-a,,township-b", "township-a,township-a", Array.from({ length: 51 }, (_, index) => `township-${index}`).join(",")]) {
      const invalid = await request(app)
        .get(`/api/v1/parcels?townshipIds=${encodeURIComponent(townshipIds)}`)
        .set("Authorization", authorization);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  test("rejects unknown parcel sort fields and directions", async () => {
    for (const query of ["sortBy=updatedAt", "sortBy=codAmount&sortDirection=sideways"]) {
      const response = await request(app)
        .get(`/api/v1/parcels?${query}`)
        .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  test("sorts parcels before pagination with a stable ID tie-breaker", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopId = `sort-shop-${suffix}`;
    const batchId = `sort-batch-${suffix}`;
    const ids = ["a", "b", "c", "d"].map((letter) => `sort-parcel-${suffix}-${letter}`);
    await prisma.onlineShop.create({ data: { id: shopId, name: `Sort shop ${suffix}` } });
    try {
      await prisma.batch.create({ data: { id: batchId, shopId, hubId: "contract-hub", pickupDate: new Date("2026-09-15T00:00:00.000Z"), label: `Sort batch ${suffix}` } });
      await prisma.parcel.createMany({ data: ids.map((id, index) => ({ id, batchId, trackingNumber: `SORT-${suffix}-${index}`, customerName: `Sort ${index}`, address: "Sort address", codAmount: [200, 100, 100, 300][index], status: "CREATED" })) });

      const fetch = async (page: number, direction: "asc" | "desc") => {
        const response = await request(app)
          .get(`/api/v1/parcels?batchId=${batchId}&sortBy=codAmount&sortDirection=${direction}&page=${page}&pageSize=2`)
          .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
        expect(response.status).toBe(200);
        expect(response.body.pagination).toMatchObject({ page, pageSize: 2, total: 4 });
        return response.body.data.map((parcel: { id: string }) => parcel.id);
      };
      expect([...(await fetch(1, "asc")), ...(await fetch(2, "asc"))]).toEqual([ids[1], ids[2], ids[0], ids[3]]);
      expect([...(await fetch(1, "desc")), ...(await fetch(2, "desc"))]).toEqual([ids[3], ids[0], ids[1], ids[2]]);
    } finally {
      await prisma.parcel.deleteMany({ where: { batchId } });
      await prisma.batch.deleteMany({ where: { id: batchId } });
      await prisma.onlineShop.deleteMany({ where: { id: shopId } });
    }
  });

  test("sorts generated tracking numbers numerically across pages", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopId = `tracking-sort-shop-${suffix}`;
    const batchId = `tracking-sort-batch-${suffix}`;
    await prisma.onlineShop.create({ data: { id: shopId, name: `Tracking sort shop ${suffix}` } });
    try {
      await prisma.batch.create({ data: { id: batchId, shopId, hubId: "contract-hub", pickupDate: new Date("2026-09-17T00:00:00.000Z"), label: `Tracking sort batch ${suffix}` } });
      await prisma.parcel.createMany({ data: [
        { batchId, trackingNumber: "LTY-9998", trackingSequence: 9998, customerName: "A", address: "A", codAmount: 0 },
        { batchId, trackingNumber: "LTY-9999", trackingSequence: 9999, customerName: "B", address: "B", codAmount: 0 },
        { batchId, trackingNumber: "LTY-10000", trackingSequence: 10000, customerName: "C", address: "C", codAmount: 0 },
        { batchId, trackingNumber: `CUSTOM-${suffix}`, customerName: "D", address: "D", codAmount: 0 },
      ] });
      const fetch = async (page: number, direction: "asc" | "desc") => {
        const response = await request(app)
          .get(`/api/v1/parcels?batchId=${batchId}&sortBy=trackingNumber&sortDirection=${direction}&page=${page}&pageSize=2`)
          .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
        expect(response.status).toBe(200);
        return response.body.data.map((parcel: { trackingNumber: string }) => parcel.trackingNumber);
      };
      expect([...(await fetch(1, "asc")), ...(await fetch(2, "asc"))]).toEqual(["LTY-9998", "LTY-9999", "LTY-10000", `CUSTOM-${suffix}`]);
      expect([...(await fetch(1, "desc")), ...(await fetch(2, "desc"))]).toEqual(["LTY-10000", "LTY-9999", "LTY-9998", `CUSTOM-${suffix}`]);
      const detail = await request(app)
        .get(`/api/v1/operations/batches/${batchId}`)
        .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
      expect(detail.status).toBe(200);
      expect(detail.body.data.parcels.map((parcel: { trackingNumber: string }) => parcel.trackingNumber))
        .toEqual(["LTY-9998", "LTY-9999", "LTY-10000", `CUSTOM-${suffix}`]);
    } finally {
      await prisma.parcel.deleteMany({ where: { batchId } });
      await prisma.batch.deleteMany({ where: { id: batchId } });
      await prisma.onlineShop.deleteMany({ where: { id: shopId } });
    }
  });

  test("sorts OS order IDs naturally before pagination", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopId = `order-sort-shop-${suffix}`;
    const batchId = `order-sort-batch-${suffix}`;
    await prisma.onlineShop.create({ data: { id: shopId, name: `Order sort shop ${suffix}` } });
    try {
      await prisma.batch.create({ data: { id: batchId, shopId, hubId: "contract-hub", pickupDate: new Date("2026-09-17T00:00:00.000Z"), label: `Order sort batch ${suffix}` } });
      await prisma.parcel.createMany({ data: ["162", "2", "101", "17", "OS-10", "OS-2"].map((orderId, index) => ({ batchId, trackingNumber: `ORDER-${suffix}-${index}`, orderId, customerName: "Customer", address: "Address", codAmount: 0 })) });
      const fetch = async (page: number, direction: "asc" | "desc") => {
        const response = await request(app)
          .get(`/api/v1/parcels?batchId=${batchId}&sortBy=orderId&sortDirection=${direction}&page=${page}&pageSize=3`)
          .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
        expect(response.status).toBe(200);
        expect(response.body.pagination).toMatchObject({ total: 6, page, pageSize: 3 });
        return response.body.data.map((parcel: { orderId: string }) => parcel.orderId);
      };
      expect([...(await fetch(1, "asc")), ...(await fetch(2, "asc"))]).toEqual(["2", "17", "101", "162", "OS-2", "OS-10"]);
      expect([...(await fetch(1, "desc")), ...(await fetch(2, "desc"))]).toEqual(["OS-10", "OS-2", "162", "101", "17", "2"]);
    } finally {
      await prisma.parcel.deleteMany({ where: { batchId } });
      await prisma.batch.deleteMany({ where: { id: batchId } });
      await prisma.onlineShop.deleteMany({ where: { id: shopId } });
    }
  });

  test("unified parcel search returns duplicate Order IDs across pages and combines scoped filters", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopIds = [`unified-shop-a-${suffix}`, `unified-shop-b-${suffix}`];
    const batchIds = [`unified-batch-a-${suffix}`, `unified-batch-b-${suffix}`];
    try {
      await prisma.onlineShop.createMany({ data: shopIds.map((id, index) => ({ id, name: `Unified shop ${index} ${suffix}` })) });
      await prisma.batch.createMany({ data: batchIds.map((id, index) => ({ id, shopId: shopIds[index === 1 ? 1 : 0]!, hubId: "contract-hub", pickupDate: new Date("2026-09-20T00:00:00.000Z"), label: `Unified batch ${index} ${suffix}` })) });
      await prisma.parcel.createMany({ data: [
        { batchId: batchIds[0]!, trackingNumber: `UNIFIED-EXACT-${suffix}`, orderId: "116", customerName: "Exact Customer", customerPhone: "09123456789", address: "No 8 Main Road", township: "Kamayut", codAmount: 0 },
        { batchId: batchIds[0]!, trackingNumber: `UNIFIED-SAME-SHOP-${suffix}`, orderId: "116", customerName: "Second Customer", address: "Side Road", township: "Hlaing", codAmount: 0 },
        { batchId: batchIds[1]!, trackingNumber: `UNIFIED-OTHER-SHOP-${suffix}`, orderId: "116", customerName: "Third Customer", address: "Market Road", township: "Kamayut", codAmount: 0 },
        { batchId: batchIds[0]!, trackingNumber: `UNIFIED-PARTIAL-${suffix}`, orderId: "X-116-A", customerName: "Fourth Customer", address: "Address", township: "Hlaing", codAmount: 0 },
      ] });
      const fetch = async (query: string, page = 1) => request(app)
        .get(`/api/v1/parcels?q=${encodeURIComponent(query)}&pageSize=2&page=${page}`)
        .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
      const exact = await fetch("116");
      expect(exact.status).toBe(200);
      expect(exact.body.pagination).toMatchObject({ total: 4, page: 1, pageSize: 2 });
      expect(exact.body.data.map((parcel: { orderId: string }) => parcel.orderId)).toEqual(["116", "116"]);
      const secondPage = await fetch("116", 2);
      expect(secondPage.body.pagination).toMatchObject({ total: 4, page: 2, pageSize: 2 });
      const beyondLastPage = await fetch("116", 3);
      expect(beyondLastPage.status).toBe(200);
      expect(beyondLastPage.body.pagination).toMatchObject({ total: 4, page: 3, pageSize: 2, totalPages: 2 });
      expect(beyondLastPage.body.data).toEqual([]);
      const allMatchingIds = [...exact.body.data, ...secondPage.body.data].map((parcel: { id: string }) => parcel.id);
      expect(new Set(allMatchingIds).size).toBe(4);
      expect([...exact.body.data, ...secondPage.body.data].map((parcel: { orderId: string }) => parcel.orderId)).toContain("X-116-A");
      const otherShop = await request(app)
        .get(`/api/v1/parcels?q=116&shopId=${shopIds[1]}&pageSize=10`)
        .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
      expect(otherShop.status).toBe(200);
      expect(otherShop.body.data.map((parcel: { orderId: string }) => parcel.orderId)).toEqual(["116"]);
      const exactTracking = await fetch(`UNIFIED-EXACT-${suffix}`);
      expect(exactTracking.body.data[0].orderId).toBe("116");
      const phone = await fetch("၀၉၁၂၃၄၅၆၇၈၉");
      expect(phone.body.data.map((parcel: { customerName: string }) => parcel.customerName)).toContain("Exact Customer");
      const township = await fetch("Kamayut");
      expect(township.body.data.map((parcel: { township: string }) => parcel.township)).toEqual(["Kamayut", "Kamayut"]);
      const address = await fetch("Main Road");
      expect(address.body.data.map((parcel: { customerName: string }) => parcel.customerName)).toContain("Exact Customer");
    } finally {
      await prisma.parcel.deleteMany({ where: { batchId: { in: batchIds } } });
      await prisma.batch.deleteMany({ where: { id: { in: batchIds } } });
      await prisma.onlineShop.deleteMany({ where: { id: { in: shopIds } } });
    }
  });

  test("multiword token matches are included in search totals and every result page", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopId = `token-search-shop-${suffix}`;
    const batchId = `token-search-batch-${suffix}`;
    const ids = [`token-search-exact-${suffix}`, `token-search-name-${suffix}`, `token-search-address-${suffix}`];
    const query = `Alpha ${suffix} North`;
    try {
      await prisma.onlineShop.create({ data: { id: shopId, name: `Token search shop ${suffix}` } });
      await prisma.batch.create({ data: { id: batchId, shopId, hubId: "contract-hub", pickupDate: new Date("2026-09-20T00:00:00.000Z"), label: `Token search batch ${suffix}` } });
      await prisma.parcel.createMany({ data: [
        { id: ids[0]!, batchId, trackingNumber: `TOKEN-SEARCH-EXACT-${suffix}`, customerName: query, address: "Unrelated address", codAmount: 0 },
        { id: ids[1]!, batchId, trackingNumber: `TOKEN-SEARCH-NAME-${suffix}`, customerName: `Alpha ${suffix} Middle North`, address: "Unrelated address", codAmount: 0 },
        { id: ids[2]!, batchId, trackingNumber: `TOKEN-SEARCH-ADDRESS-${suffix}`, customerName: "Other customer", address: `North Street near Alpha ${suffix}`, codAmount: 0 },
      ] });

      const fetch = async (page: number) => request(app)
        .get(`/api/v1/parcels?q=${encodeURIComponent(query)}&sortBy=trackingNumber&sortDirection=asc&pageSize=1&page=${page}`)
        .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
      const pages = await Promise.all([1, 2, 3, 4].map(fetch));
      for (const [index, response] of pages.entries()) {
        expect(response.status).toBe(200);
        expect(response.body.pagination).toMatchObject({ total: 3, page: index + 1, pageSize: 1, totalPages: 3 });
      }
      const resultIds = pages.slice(0, 3).flatMap((response) => response.body.data.map((parcel: { id: string }) => parcel.id));
      expect(pages.map((response) => response.body.data.length)).toEqual([1, 1, 1, 0]);
      expect(pages[3]!.body.data).toEqual([]);
      expect(new Set(resultIds).size).toBe(3);
      expect(resultIds.sort()).toEqual([...ids].sort());
    } finally {
      await prisma.parcel.deleteMany({ where: { id: { in: ids } } });
      await prisma.batch.deleteMany({ where: { id: batchId } });
      await prisma.onlineShop.deleteMany({ where: { id: shopId } });
    }
  });

  test("sorts parcels by related pickup date and shop name", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const shopIds = [`sort-shop-a-${suffix}`, `sort-shop-z-${suffix}`];
    const batchIds = [`sort-batch-a-${suffix}`, `sort-batch-z-${suffix}`];
    const parcelIds = [`sort-related-a-${suffix}`, `sort-related-z-${suffix}`];
    try {
      await prisma.onlineShop.createMany({ data: [
        { id: shopIds[0]!, name: `A shop ${suffix}` },
        { id: shopIds[1]!, name: `Z shop ${suffix}` },
      ] });
      await prisma.batch.createMany({ data: [
        { id: batchIds[0]!, shopId: shopIds[0]!, hubId: "contract-hub", pickupDate: new Date("2026-09-16T00:00:00.000Z"), label: `A batch ${suffix}` },
        { id: batchIds[1]!, shopId: shopIds[1]!, hubId: "contract-hub", pickupDate: new Date("2026-09-15T00:00:00.000Z"), label: `Z batch ${suffix}` },
      ] });
      await prisma.parcel.createMany({ data: [
        { id: parcelIds[0]!, batchId: batchIds[0]!, trackingNumber: `SORT-REL-A-${suffix}`, customerName: "A", address: "Address", codAmount: 0 },
        { id: parcelIds[1]!, batchId: batchIds[1]!, trackingNumber: `SORT-REL-Z-${suffix}`, customerName: "Z", address: "Address", codAmount: 0 },
      ] });
      const sortedIds = async (sortBy: "pickupDate" | "shopName") => {
        const response = await request(app)
          .get(`/api/v1/parcels?trackingNumber=SORT-REL-&sortBy=${sortBy}&sortDirection=asc`)
          .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`);
        expect(response.status).toBe(200);
        return response.body.data.map((parcel: { id: string }) => parcel.id);
      };
      expect(await sortedIds("pickupDate")).toEqual([parcelIds[1], parcelIds[0]]);
      expect(await sortedIds("shopName")).toEqual([parcelIds[0], parcelIds[1]]);
    } finally {
      await prisma.parcel.deleteMany({ where: { id: { in: parcelIds } } });
      await prisma.batch.deleteMany({ where: { id: { in: batchIds } } });
      await prisma.onlineShop.deleteMany({ where: { id: { in: shopIds } } });
    }
  });

  test("validates configured reason-code creation", async () => {
    const response = await request(app)
      .post("/api/v1/master-data/reason-codes")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ code: "x", labelEn: "No answer", labelMy: "မကိုင်", outcome: "DELIVERED" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("requires username when creating a rider", async () => {
    const response = await request(app)
      .post("/api/v1/master-data/riders")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`)
      .send({ name: "Rider One", email: "rider@example.com", password: "strong-password", hubId: "hub-1", payModel: "PERCENTAGE", commissionRateBps: 4000, monthlySalary: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects invalid rider username format before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/master-data/riders")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`)
      .send({ name: "Rider One", username: "ab", email: "rider@example.com", password: "strong-password", hubId: "hub-1", payModel: "PERCENTAGE", commissionRateBps: 4000, monthlySalary: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects invalid rider pay-model combinations before persistence", async () => {
    const response = await request(app)
      .post("/api/v1/master-data/riders")
      .set("Authorization", `Bearer ${token("SUPERADMIN")}`)
      .send({
        name: "Rider One",
        username: "rider.one",
        email: "rider@example.com",
        password: "strong-password",
        hubId: "hub-1",
        payModel: "PERCENTAGE",
        commissionRateBps: 0,
        monthlySalary: 0,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_COMMISSION_RATE");
  });

  test("accepts full parcel lifecycle statuses in the status contract", async () => {
    const response = await request(app)
      .post("/api/v1/parcels/parcel-1/status")
      .set("Authorization", `Bearer ${token("FINANCE")}`)
      .send({ status: "CREATED", note: "correction" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  test("validates multi-township delivery fee updates before persistence", async () => {
    const response = await request(app)
      .patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ townshipIds: [], deliveryFee: -1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects non-integer multi-township delivery fee before persistence", async () => {
    const response = await request(app)
      .patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ townshipIds: ["township-1"], deliveryFee: 3.5 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const prismaMax = await request(app)
      .patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`)
      .send({ townshipIds: ["township-1"], deliveryFee: 2_147_483_648 });
    expect(prismaMax.status).toBe(400);
    expect(prismaMax.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("searches riders by identity or hub and paginates without returning the full list", async () => {
    const suffix = Date.now().toString();
    const userIds = [`rider-search-a-${suffix}`, `rider-search-b-${suffix}`];
    const riderIds = [`rider-search-row-a-${suffix}`, `rider-search-row-b-${suffix}`];
    try {
      for (let index = 0; index < userIds.length; index += 1) {
        await prisma.user.create({ data: { id: userIds[index]!, name: `Rider Search Person ${suffix} ${index}`, username: `riderfind${suffix}${index}`, email: `rider-find-${suffix}-${index}@contract.test`, passwordHash: "test-only", role: "RIDER", hubId: "contract-hub" } });
        await prisma.rider.create({ data: { id: riderIds[index]!, userId: userIds[index]!, hubId: "contract-hub", payModel: "PERCENTAGE", commissionRateBps: 4000 } });
      }
      const byUsername = await request(app).get(`/api/v1/master-data/riders?page=1&pageSize=1&search=riderfind${suffix}0`).set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      expect(byUsername.status).toBe(200);
      expect(byUsername.body.data.items).toHaveLength(1);
      expect(byUsername.body.data.items[0].user.username).toBe(`riderfind${suffix}0`);
      const firstPage = await request(app).get(`/api/v1/master-data/riders?page=1&pageSize=1&search=${encodeURIComponent(`Rider Search Person ${suffix}`)}`).set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      const secondPage = await request(app).get(`/api/v1/master-data/riders?page=2&pageSize=1&search=${encodeURIComponent(`Rider Search Person ${suffix}`)}`).set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      expect(firstPage.body.data.pagination).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
      expect(secondPage.body.data.pagination).toMatchObject({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
      expect(secondPage.body.data.items[0].id).not.toBe(firstPage.body.data.items[0].id);
      const oversizedPage = await request(app).get("/api/v1/master-data/riders?page=100001&pageSize=1").set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      expect(oversizedPage.status).toBe(400);
      expect(oversizedPage.body.error.code).toBe("VALIDATION_ERROR");
      const byHub = await request(app).get("/api/v1/master-data/riders?page=1&pageSize=1&search=Contract%20Hub").set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      expect(byHub.body.data.pagination).toMatchObject({ page: 1, pageSize: 1, totalPages: expect.any(Number) });
      expect(byHub.body.data.items).toHaveLength(1);
      const unpagedMasterData = await request(app).get("/api/v1/master-data?includeRiders=false").set("Authorization", `Bearer ${token("SUPERADMIN")}`);
      expect(unpagedMasterData.status).toBe(200);
      expect(unpagedMasterData.body.data.riders).toEqual([]);
    } finally {
      await prisma.rider.deleteMany({ where: { id: { in: riderIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
  });

  test("saves individual township fee rows atomically as global delivery fees", async () => {
    const suffix = Date.now().toString();
    const regionId = `fee-region-${suffix}`;
    const districtId = `fee-district-${suffix}`;
    const townshipIds = [`fee-township-a-${suffix}`, `fee-township-b-${suffix}`];
    await prisma.regionState.create({ data: { id: regionId, code: regionId, nameEn: `Fee Region ${suffix}`, nameMy: `Fees ${suffix}` } });
    await prisma.district.create({ data: { id: districtId, code: districtId, regionStateId: regionId, nameEn: `Fee District ${suffix}`, nameMy: `Fees ${suffix}` } });
    try {
      await prisma.township.createMany({ data: townshipIds.map((id, index) => ({ id, code: id, districtId, nameEn: `Fee Township ${index} ${suffix}`, deliveryFee: 1000 })) });
      const response = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees/bulk").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({ rows: [
        { townshipId: townshipIds[0], deliveryFee: 4500 },
        { townshipId: townshipIds[1], deliveryFee: 5200 },
      ] });
      expect(response.status).toBe(200);
      expect(response.body.data.map((township: { id: string; deliveryFee: number }) => [township.id, township.deliveryFee])).toEqual(expect.arrayContaining([[townshipIds[0], 4500], [townshipIds[1], 5200]]));

      const tooLarge = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees/bulk").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({ rows: [
        { townshipId: townshipIds[0], deliveryFee: 2_147_483_648 },
      ] });
      expect(tooLarge.status).toBe(400);
      expect(tooLarge.body.error.code).toBe("VALIDATION_ERROR");
      expect(await prisma.township.findUnique({ where: { id: townshipIds[0] }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 4500 });

      const duplicate = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees/bulk").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({ rows: [
        { townshipId: townshipIds[0], deliveryFee: 1 }, { townshipId: townshipIds[0], deliveryFee: 2 },
      ] });
      expect(duplicate.status).toBe(400);
      const missing = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees/bulk").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({ rows: [
        { townshipId: townshipIds[0], deliveryFee: 1 }, { townshipId: `missing-${suffix}`, deliveryFee: 2 },
      ] });
      expect(missing.status).toBe(404);
      expect(await prisma.township.findUnique({ where: { id: townshipIds[0] }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 4500 });
    } finally {
      await prisma.township.deleteMany({ where: { id: { in: townshipIds } } });
      await prisma.district.delete({ where: { id: districtId } });
      await prisma.regionState.delete({ where: { id: regionId } });
    }
  });

  test("creates rider and initial township compensation rules atomically under Superadmin only", async () => {
    const suffix = Date.now().toString();
    const regionId = `rider-create-region-${suffix}`;
    const districtId = `rider-create-district-${suffix}`;
    const townshipIds = [`rider-create-township-a-${suffix}`, `rider-create-township-b-${suffix}`];
    const username = `ridercreate${suffix}`;
    const email = `rider-create-${suffix}@contract.test`;
    const badUsername = `riderbadcreate${suffix}`;
    const badEmail = `rider-bad-create-${suffix}@contract.test`;
    const opUsername = `rideropcreate${suffix}`;
    const opEmail = `rider-op-create-${suffix}@contract.test`;
    const salaryUsername = `ridersalarycreate${suffix}`;
    const salaryEmail = `rider-salary-create-${suffix}@contract.test`;
    let riderId: string | undefined;
    let opRiderId: string | undefined;
    let salaryRiderId: string | undefined;
    await prisma.regionState.create({ data: { id: regionId, code: regionId, nameEn: `Rider Create Region ${suffix}`, nameMy: "" } });
    await prisma.district.create({ data: { id: districtId, code: districtId, regionStateId: regionId, nameEn: `Rider Create District ${suffix}`, nameMy: "" } });
    try {
      await prisma.township.createMany({ data: townshipIds.map((id, index) => ({ id, code: id, districtId, nameEn: `Rider Create Township ${index} ${suffix}`, deliveryFee: 4_000 })) });
      const base = { name: `Rider Create ${suffix}`, username, email, password: "strong-password", hubId: "contract-hub", payModel: "PERCENTAGE", commissionRateBps: 4_000, monthlySalary: 0 };
      const effectiveFrom = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      const created = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
        ...base,
        compensationRules: [
          { townshipId: townshipIds[0], method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom },
          { townshipId: townshipIds[1], method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 2_000, effectiveFrom },
        ],
      });
      expect(created.status).toBe(201);
      riderId = created.body.data.id;
      expect(created.body.data.compensationRules).toHaveLength(2);
      expect(created.body.data.compensationRules).toEqual(expect.arrayContaining([
        expect.objectContaining({ townshipId: townshipIds[0], method: "PERCENTAGE", percentageRateBps: 5_000, version: 1, createdById: "contract-superadmin" }),
        expect.objectContaining({ townshipId: townshipIds[1], method: "FIXED", baseAmount: 2_000, version: 1, createdById: "contract-superadmin" }),
      ]));
      expect(await prisma.township.findUnique({ where: { id: townshipIds[0] }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 4_000 });

      const salaryCreated = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
        ...base, name: `Salary Rider ${suffix}`, username: salaryUsername, email: salaryEmail,
        payModel: "SALARY", commissionRateBps: 0, monthlySalary: 100_000, variableCompensationEnabled: true,
        compensationRules: [{ townshipId: townshipIds[0], method: "PERCENTAGE", percentageRateBps: 2_500, effectiveFrom }],
      });
      expect(salaryCreated.status).toBe(201);
      salaryRiderId = salaryCreated.body.data.id;
      expect(await prisma.rider.findUnique({ where: { id: salaryRiderId }, select: { payModel: true, variableCompensationEnabled: true } })).toEqual({ payModel: "SALARY", variableCompensationEnabled: true });
      expect(await prisma.userAdminAudit.findFirst({ where: { targetUserId: salaryCreated.body.data.userId, action: "RIDER_VARIABLE_COMPENSATION_ENABLED" } })).toMatchObject({ actorId: "contract-superadmin" });

      const opRules = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({
        ...base, username: `${username}op`, email: `op-${email}`, compensationRules: [],
      });
      expect(opRules.status).toBe(403);
      const opCreated = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("OPERATIONS_MANAGER")}`).send({
        ...base, username: opUsername, email: opEmail,
      });
      expect(opCreated.status).toBe(201);
      opRiderId = opCreated.body.data.id;
      expect(opCreated.body.data.compensationRules).toEqual([]);
      const badFee = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
        ...base, username: badUsername, email: badEmail,
        compensationRules: [{ townshipId: townshipIds[0], method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 4_001, effectiveFrom }],
      });
      expect(badFee.status).toBe(400);
      expect(badFee.body.error.code).toBe("COMPENSATION_EXCEEDS_DELIVERY_FEE");
      expect(await prisma.user.findFirst({ where: { OR: [{ email: badEmail }, { username: badUsername }] } })).toBeNull();
      const badTownship = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
        ...base, username: badUsername, email: badEmail,
        compensationRules: [{ townshipId: `missing-${suffix}`, method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom }],
      });
      expect(badTownship.status).toBe(404);
      expect(await prisma.user.findFirst({ where: { OR: [{ email: badEmail }, { username: badUsername }] } })).toBeNull();
      const duplicateTownship = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
        ...base, username: badUsername, email: badEmail,
        compensationRules: [
          { townshipId: townshipIds[0], method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom },
          { townshipId: townshipIds[0], method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 1_000, effectiveFrom },
        ],
      });
      expect(duplicateTownship.status).toBe(400);
      expect(duplicateTownship.body.error.code).toBe("DUPLICATE_TOWNSHIP_RULE");
      expect(await prisma.user.findFirst({ where: { OR: [{ email: badEmail }, { username: badUsername }] } })).toBeNull();
      const auditFailureUsername = `riderruleaudit${suffix}`;
      const auditFailureEmail = `rider-rule-audit-${suffix}@contract.test`;
      const triggerName = `reject_rule_audit_${suffix}`;
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" BEFORE INSERT ON "RiderCompensationRuleAudit" BEGIN SELECT RAISE(ABORT, 'test audit failure'); END`);
      try {
        const failedAudit = await request(app).post("/api/v1/master-data/riders").set("Authorization", `Bearer ${token("SUPERADMIN")}`).send({
          ...base, username: auditFailureUsername, email: auditFailureEmail,
          compensationRules: [{ townshipId: townshipIds[0], method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom }],
        });
        expect(failedAudit.status).toBe(500);
        expect(failedAudit.body.error.code).toBe("INTERNAL_ERROR");
      } finally {
        await prisma.$executeRawUnsafe(`DROP TRIGGER "${triggerName}"`);
      }
      expect(await prisma.user.findFirst({ where: { OR: [{ email: auditFailureEmail }, { username: auditFailureUsername }] } })).toBeNull();
      expect(await prisma.rider.count({ where: { user: { username: auditFailureUsername } } })).toBe(0);
    } finally {
      if (riderId) {
        const ruleIds = (await prisma.riderCompensationRule.findMany({ where: { riderId }, select: { id: true } })).map((rule) => rule.id);
        await prisma.riderCompensationRuleAudit.deleteMany({ where: { ruleId: { in: ruleIds } } });
        await prisma.riderCompensationRule.deleteMany({ where: { id: { in: ruleIds } } });
        await prisma.rider.delete({ where: { id: riderId } });
        await prisma.user.deleteMany({ where: { username: { in: [username, badUsername] } } });
      }
      if (opRiderId) {
        await prisma.rider.delete({ where: { id: opRiderId } });
        await prisma.user.delete({ where: { username: opUsername } });
      }
      if (salaryRiderId) {
        const salaryRuleIds = (await prisma.riderCompensationRule.findMany({ where: { riderId: salaryRiderId }, select: { id: true } })).map((rule) => rule.id);
        await prisma.riderCompensationRuleAudit.deleteMany({ where: { ruleId: { in: salaryRuleIds } } });
        await prisma.riderCompensationRule.deleteMany({ where: { id: { in: salaryRuleIds } } });
        const salaryRider = await prisma.rider.findUnique({ where: { id: salaryRiderId }, select: { userId: true } });
        if (salaryRider) await prisma.userAdminAudit.deleteMany({ where: { targetUserId: salaryRider.userId } });
        await prisma.rider.delete({ where: { id: salaryRiderId } });
        await prisma.user.delete({ where: { username: salaryUsername } });
      }
      await prisma.township.deleteMany({ where: { id: { in: townshipIds } } });
      await prisma.district.delete({ where: { id: districtId } });
      await prisma.regionState.delete({ where: { id: regionId } });
    }
  });

  test("validates parcel edits before persistence", async () => {
    const response = await request(app)
      .patch("/api/v1/parcels/parcel-1")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ codAmount: -5 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects negative parcel delivery fee before persistence", async () => {
    const response = await request(app)
      .patch("/api/v1/parcels/parcel-1")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({ deliveryFee: -1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("requires at least one editable parcel field on PATCH", async () => {
    const response = await request(app)
      .patch("/api/v1/parcels/parcel-1")
      .set("Authorization", `Bearer ${token("DISPATCHER")}`)
      .send({});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("protects OS manifest PDF preview and rejects non-PDF uploads before extraction", async () => {
    const path = "/api/v1/operations/batches/missing-batch/manifest-preview";
    const unauthenticated = await request(app).post(path).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4"));
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe("AUTH_REQUIRED");

    const rider = await request(app).post(path).set("Authorization", `Bearer ${token("RIDER")}`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4"));
    expect(rider.status).toBe(403);
    expect(rider.body.error.code).toBe("FORBIDDEN");

    const finance = await request(app).post(path).set("Authorization", `Bearer ${token("FINANCE")}`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4"));
    expect(finance.status).toBe(403);
    expect(finance.body.error.code).toBe("FORBIDDEN");

    const invalid = await request(app).post(path).set("Authorization", `Bearer ${token("DISPATCHER")}`).set("Content-Type", "application/pdf").send(Buffer.from("not-a-pdf"));
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_PDF");

    const missing = await request(app).post(path).set("Authorization", `Bearer ${token("DISPATCHER")}`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4"));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("BATCH_NOT_FOUND");
  });
});
