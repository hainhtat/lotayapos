import { assertCashbookOpen, lockCashbookDay } from "../src/services/finance/cashbook-policy.js";
import { buildCashbookAdjustmentLines, buildOpeningBalanceLines, buildWalletTransferLines } from "../src/services/finance/cashbook-postings.js";
import { calculateWalletBalances, calculateWalletReconciliationVariance } from "../src/services/finance/cashbook-close.js";
import { calculateOsSettlementNet, isOsSettlementCodCovered, osBatchComponents, returnedAdvanceContribution } from "../src/services/finance/os-settlements.js";
import { addWalletAmounts, combineRiderOutstandingAggregates, cumulativeReceiptPosition, settlementWalletMismatch } from "../src/services/finance/rider-settlements.js";
import { buildRiderSettlementReceivableLines, calculateDailySalaryDeduction, calculateRecognitionTotals, calculateRiderSettlementAmounts, calculateRiderSettlementTotals } from "../src/services/rider-settlement-calculations.js";
import { buildExpenseLines } from "../src/services/finance/expenses.js";
import { buildRiderReceivableRecognitionLines } from "../src/services/parcel.service.js";
import { ApiError } from "../src/utils/api-error.js";
import { acquireBatchMutationLock, batchMutationLockMode, buildManifestFilenameSuffix, buildPickupAdvanceJournalLines, bulkAssignParcels, calculateReturnExtension, hubCalendarDaysAfter, isAssignmentEligible, manifestStatusesLabel, pickupAdvancePostingDisposition, sanitizeManifestFilenamePart, summarizeManifestParcels, yangonBusinessDate } from "../src/services/operations.service.js";
import { businessDateFor, countUnsettledOsAccountBatches } from "../src/services/master-data.service.js";
import { assertParcelAccess, buildParcelListWhere, buildParcelScope, buildRiderCommissionLines, buildUnifiedParcelSearchWhere, calculateCommissionAmount, canOverrideStatus, isAllowedTransition, LINKED_MONEY_POSTED_SOURCE_TYPES, MONEY_POSTED_SOURCE_TYPES, overrideLeavesMoneyBearingStatus, requiresOverrideNote, requirePendingReturnReason, resolveCommissionRateBps, validateConfiguredReason } from "../src/services/parcel.service.js";
import { normalizeReasonCode, normalizeRiderPayFields } from "../src/services/master-data.service.js";
import { assertBalancedLines, buildDeliveryCollectionLines, buildPartialReturnAdjustmentLines, buildPartialReturnCollectionLines, buildReturnDeductionLines, calculatePartialReturnAmounts } from "../src/services/ledger.service.js";
import { recoverableAdvanceAmount, buildOsSettlementReturnDeductionLines, allocateProRata, baseParcelIdFromSourceId } from "../src/services/os-advance.js";
import { fitManifestText, generateDispatchManifestPdf } from "../src/utils/manifest-pdf.js";
import { riderManifestMoney } from "../src/utils/manifest-presentation.js";
import { isDateChangeReason } from "../src/domain/exception-reasons.js";
import { PDFDocument } from "pdf-lib";
import { env } from "../src/config/env.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function extractPdfStrings(pdf: Buffer) {
  const directory = mkdtempSync(join(tmpdir(), "lotaya-pdf-test-"));
  const pdfPath = join(directory, "manifest.pdf");
  writeFileSync(pdfPath, pdf);
  try {
    const script = `
      import { readFileSync } from "node:fs";
      import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
      const doc = await getDocument({ data: new Uint8Array(readFileSync(process.argv[1])), disableWorker: true, isEvalSupported: false, verbosity: 0 }).promise;
      const strings = [];
      for (let page = 1; page <= doc.numPages; page += 1) {
        const content = await (await doc.getPage(page)).getTextContent();
        for (const item of content.items) if ("str" in item && item.str) strings.push(item.str);
      }
      console.log(JSON.stringify(strings));
      await doc.cleanup();
    `;
    return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script, pdfPath], { encoding: "utf8" })) as string[];
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("rider settlement formula", () => {
  test("separates paid-to-OS collections and subtracts commission from the rider payable", () => {
    expect(riderManifestMoney([
      { codAmount: 40_500, deliveryFee: 4_000, collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: true, commissionAmount: 2_000 },
      { codAmount: 25_000, deliveryFee: 4_500, commissionAmount: 2_250 },
    ])).toEqual({
      riderCod: 25_000,
      riderFees: 4_500,
      paidToOs: 44_500,
      commission: 4_250,
      riderPayable: 25_250,
    });
  });

  test("uses only actual COD collected for partial parcels in rider payable", () => {
    expect(riderManifestMoney([
      { status: "PARTIAL", codAmount: 100_000, actualCodCollected: 35_000, deliveryFee: 3_000, commissionAmount: 0 },
      { status: "DELIVERED", codAmount: 20_000, deliveryFee: 2_000, commissionAmount: 800 },
    ])).toMatchObject({ riderCod: 55_000, riderFees: 5_000, commission: 800, riderPayable: 59_200 });
  });

  test("does not charge a linked group fee while any member is partial", () => {
    expect(riderManifestMoney([
      { status: "PARTIAL", codAmount: 100_000, actualCodCollected: 35_000, deliveryFee: 3_000, linkGroup: { id: "incomplete", totalDeliveryFee: 5_000, parcelStatuses: ["PARTIAL", "DELIVERED"] } },
      { status: "DELIVERED", codAmount: 20_000, deliveryFee: 2_000, linkGroup: { id: "incomplete", totalDeliveryFee: 5_000, parcelStatuses: ["PARTIAL", "DELIVERED"] } },
    ])).toMatchObject({ riderCod: 55_000, riderFees: 0, commission: 0, riderPayable: 55_000 });
  });

  test("counts a linked group fee once when calculating rider payable", () => {
    const group = { id: "group-1", totalDeliveryFee: 5_500 };
    expect(riderManifestMoney([
      { codAmount: 40_000, deliveryFee: 4_000, linkGroup: group, commissionAmount: 2_000 },
      { codAmount: 35_000, deliveryFee: 4_000, linkGroup: group, commissionAmount: 1_750 },
    ])).toMatchObject({ riderCod: 75_000, riderFees: 5_500, commission: 3_750, riderPayable: 76_750 });
  });

  test("requires a trimmed three-character Pending Return reason at the service boundary", () => {
    expect(() => requirePendingReturnReason("PENDING_RETURN", "  ")).toThrow(expect.objectContaining({ code: "RETURN_REASON_REQUIRED", status: 400 }));
    expect(() => requirePendingReturnReason("PENDING_RETURN", " ok ")).toThrow(expect.objectContaining({ code: "RETURN_REASON_REQUIRED", status: 400 }));
    expect(() => requirePendingReturnReason("PENDING_RETURN", " Customer asked to return ")).not.toThrow();
    expect(() => requirePendingReturnReason("DELIVERED", null)).not.toThrow();
  });
  test("includes an OS delivery-fee credit only when the OS actually paid that fee", () => {
    const parcel = { id: "returned", status: "RETURNED", codAmount: 10000, actualCodCollected: 0, deliveryFee: 2500, advanceAmount: 0 };
    expect(osBatchComponents({ advancePaid: 0, parcels: [parcel] }, new Map(), new Map()).deliveryFees).toBe(0);
    expect(osBatchComponents({ advancePaid: 0, parcels: [{ ...parcel, paidToOsFeeIncluded: true }] }, new Map(), new Map()).deliveryFees).toBe(2500);
    expect(osBatchComponents({ advancePaid: 0, parcels: [{ ...parcel, status:"DELIVERED" }] }, new Map(), new Map()).deliveryFees).toBe(0);
    expect(osBatchComponents({ advancePaid: 0, parcels: [{ ...parcel, status:"DELIVERED", paidToOsFeeIncluded:true }] }, new Map(), new Map()).deliveryFees).toBe(2500);
  });
  test("recognizes rider debt at delivery without treating it as a wallet receipt", () => {
    expect(buildRiderReceivableRecognitionLines(100000, 3000, 1200)).toEqual({
      receivableAmount: 101800,
      lines: [
        { account: "RIDER_RECEIVABLE", debit: 101800, credit: 0 },
        { account: "RIDER_COMMISSION_PAYABLE", debit: 1200, credit: 0 },
        { account: "CUSTOMER_COD_RECEIVABLE", debit: 0, credit: 100000 },
        { account: "DELIVERY_FEE_REVENUE", debit: 0, credit: 3000 },
      ],
    });
  });
  test("calculates amount owed as COD plus fees less commission", () => {
    expect(calculateRiderSettlementAmounts({ cod: 100000, fees: 5000, commission: 10000, cash: 90000, kbzPay: 5000, wavePay: 0 })).toEqual({
      expectedAmount: 95000,
      actualAmount: 95000,
      variance: 0,
      salaryDeduction: 0,
    });
  });

  test("preserves under-settlement as a negative variance", () => {
    expect(calculateRiderSettlementAmounts({ cod: 100000, fees: 0, commission: 10000, cash: 80000, kbzPay: 0, wavePay: 0 }).variance).toBe(-10000);
  });

  test("reconciles all supported wallets without rounding or dropping zero values", () => {
    expect(calculateRiderSettlementAmounts({ cod: 0, fees: 1250, commission: 250, cash: 500, kbzPay: 500, wavePay: 0 })).toEqual({
      expectedAmount: 1000,
      actualAmount: 1000,
      variance: 0,
      salaryDeduction: 0,
    });
  });

  test("deducts daily salary from expected remittance", () => {
    expect(
      calculateRiderSettlementAmounts({
        cod: 100000,
        fees: 5000,
        commission: 0,
        salaryDeduction: 10000,
        cash: 95000,
        kbzPay: 0,
        wavePay: 0,
      }),
    ).toEqual({ expectedAmount: 95000, actualAmount: 95000, variance: 0, salaryDeduction: 10000 });
  });

  test("posts salary as visible rider-receivable lines inside the settlement journal", () => {
    expect(buildRiderSettlementReceivableLines(95_000, 10_000)).toEqual([
      { account: "RIDER_RECEIVABLE", debit: 0, credit: 105_000 },
      { account: "RIDER_RECEIVABLE", debit: 10_000, credit: 0 },
    ]);
    const lines = [
      { account: "WALLET_CASH", debit: 95_000, credit: 0 },
      ...buildRiderSettlementReceivableLines(95_000, 10_000),
    ];
    expect(lines.reduce((sum, line) => sum + line.debit, 0)).toBe(lines.reduce((sum, line) => sum + line.credit, 0));
    expect(lines.some((line) => line.account === "RIDER_COMMISSION_PAYABLE")).toBe(false);
  });

  test("pro-rates monthly salary by days in the settlement month", () => {
    expect(calculateDailySalaryDeduction(310000, new Date("2026-08-13T00:00:00.000Z"), "SALARY")).toBe(10000);
    expect(calculateDailySalaryDeduction(310000, new Date("2026-08-13T00:00:00.000Z"), "PERCENTAGE")).toBe(0);
    expect(calculateDailySalaryDeduction(0, new Date("2026-08-13T00:00:00.000Z"), "SALARY")).toBe(0);
  });

  test("compares declared and verified remittance per wallet, not only by total", () => {
    expect(settlementWalletMismatch({ cash: 1000, kbzPay: 500, wavePay: 0 }, { cash: 500, kbzPay: 1000, wavePay: 0 })).toBe(true);
    expect(settlementWalletMismatch({ cash: 1000, kbzPay: 500, wavePay: 0 }, { cash: 1000, kbzPay: 500, wavePay: 0 })).toBe(false);
  });

  test("carries prior-day unpaid and partially paid receivables into dashboard outstanding", () => {
    expect(combineRiderOutstandingAggregates(
      ["unpaid-rider", "partial-rider", "settled-rider"],
      [
        { riderId: "unpaid-rider", _sum: { receivableAmount: 100000 } },
        { riderId: "partial-rider", _sum: { receivableAmount: 200000 } },
        { riderId: "settled-rider", _sum: { receivableAmount: 50000 } },
      ],
      [
        { riderId: "partial-rider", _sum: { actualAmount: 75000 } },
        { riderId: "settled-rider", _sum: { actualAmount: 50000 } },
      ],
    )).toEqual({
      outstandingAmount: 225000,
      unsettledRiderCount: 2,
      rows: [
        { riderId: "unpaid-rider", recognizedAmount: 100000, paidAmount: 0, outstandingAmount: 100000 },
        { riderId: "partial-rider", recognizedAmount: 200000, paidAmount: 75000, outstandingAmount: 125000 },
        { riderId: "settled-rider", recognizedAmount: 50000, paidAmount: 50000, outstandingAmount: 0 },
      ],
    });
  });

  test("reconciles multiple receipts cumulatively", () => {
    expect(cumulativeReceiptPosition({ expectedAmount: 400000, previouslyPaid: 0, receiptAmount: 100000 })).toEqual({ paidAmount: 100000, variance: -300000, status: "PARTIAL" });
    expect(cumulativeReceiptPosition({ expectedAmount: 400000, previouslyPaid: 100000, receiptAmount: 300000 })).toEqual({ paidAmount: 400000, variance: 0, status: "SETTLED" });
    expect(addWalletAmounts({ cash: 100000, kbzPay: 0, wavePay: 0 }, { cash: 0, kbzPay: 200000, wavePay: 100000 })).toEqual({ cash: 100000, kbzPay: 200000, wavePay: 100000 });
  });

  test("recognizes linked COD on each delivery date and group fee only on completion date", () => {
    expect(calculateRecognitionTotals([{ codAmount: 100000, deliveryFee: 0, commissionAmount: 0 }])).toEqual({ cod: 100000, fees: 0, commission: 0 });
    expect(calculateRecognitionTotals([
      { codAmount: 200000, deliveryFee: 0, commissionAmount: 0 },
      { codAmount: 0, deliveryFee: 5000, commissionAmount: 2000 },
    ])).toEqual({ cod: 200000, fees: 5000, commission: 2000 });
  });

  test("counts a linked group fee and commission once using adjusted totals", () => {
    expect(calculateRiderSettlementTotals([
      { codAmount: 10000, deliveryFee: 3000, commissionAmount: 1200, linkGroup: { id: "group-1", totalDeliveryFee: 5000, parcelStatuses: ["DELIVERED", "DELIVERED"] } },
      { codAmount: 20000, deliveryFee: 3000, commissionAmount: 1200, linkGroup: { id: "group-1", totalDeliveryFee: 5000, parcelStatuses: ["DELIVERED", "DELIVERED"] } },
    ], 4000)).toEqual({ cod: 30000, fees: 5000, commission: 2000 });
  });

  test("skips fees and commission for incomplete linked groups", () => {
    expect(calculateRiderSettlementTotals([
      { codAmount: 10000, deliveryFee: 3000, commissionAmount: 1200, linkGroup: { id: "group-1", totalDeliveryFee: 5000, parcelStatuses: ["DELIVERED", "FAILED"] } },
    ], 4000)).toEqual({ cod: 10000, fees: 0, commission: 0 });
  });

  test("uses stored way commission for single parcels and zero rate for salary-linked groups", () => {
    expect(calculateRiderSettlementTotals([
      { codAmount: 10000, deliveryFee: 3000, commissionAmount: 1200, linkGroup: null },
    ], 0)).toEqual({ cod: 10000, fees: 3000, commission: 1200 });
    expect(calculateRiderSettlementTotals([
      { codAmount: 10000, deliveryFee: 3000, commissionAmount: 0, linkGroup: { id: "group-1", totalDeliveryFee: 5000, parcelStatuses: ["DELIVERED", "DELIVERED"] } },
    ], 0)).toEqual({ cod: 10000, fees: 5000, commission: 0 });
  });
});

describe("OS settlement formula", () => {
  test("keeps every reviewed component visible in the net payable", () => {
    expect(calculateOsSettlementNet({ grossCollectedCod: 500000, advanceDeduction: 250000, returnDeduction: 25000, deliveryFeeDeduction: 20000, adjustmentAmount: -5000 })).toBe(200000);
  });

  test("preserves a negative net as an OS receivable", () => {
    expect(calculateOsSettlementNet({ grossCollectedCod: 10000, advanceDeduction: 20000, returnDeduction: 5000, deliveryFeeDeduction: 0, adjustmentAmount: 0 })).toBe(-15000);
  });

  test("blocks OS settlement when advances and returns are not covered by collected COD", () => {
    expect(isOsSettlementCodCovered({ collectedCod: 512000, advancePaid: 2000000, returnedAdvance: 0 })).toBe(false);
    expect(isOsSettlementCodCovered({ collectedCod: 100000, advancePaid: 40000, returnedAdvance: 10000 })).toBe(true);
    expect(isOsSettlementCodCovered({ collectedCod: 50000, advancePaid: 50000, returnedAdvance: 0 })).toBe(false);
  });

  test("requires collected COD to strictly exceed advances, returns, and prior settled returns", () => {
    expect(isOsSettlementCodCovered({ collectedCod: 100000, advancePaid: 40000, returnedAdvance: 10000 })).toBe(true);
    // A return already settled on another batch does not gate this batch.
    expect(isOsSettlementCodCovered({ collectedCod: 100001, advancePaid: 40000, returnedAdvance: 10000 })).toBe(true);
  });

  test("excludes already-credited advance from returnedAdvance settlement contribution", () => {
    expect(returnedAdvanceContribution({ status: "RETURNED", advanceAmount: 8000 }, 0, 0)).toBe(8000);
    expect(returnedAdvanceContribution({ status: "RETURNED", advanceAmount: 8000 }, 4000, 0)).toBe(4000);
    expect(returnedAdvanceContribution({ status: "RETURNED", advanceAmount: 8000 }, 4000, 4000)).toBe(8000);
    expect(returnedAdvanceContribution({ status: "RETURNED", advanceAmount: 8000 }, 8000, 8000)).toBe(8000);
    expect(returnedAdvanceContribution({ status: "RETURNED", advanceAmount: 8000 }, 8000, 0)).toBe(0);
    expect(returnedAdvanceContribution({ status: "CANCELLED", advanceAmount: 5000 }, 5000, 5000)).toBe(5000);
    expect(returnedAdvanceContribution({ status: "FAILED", advanceAmount: 8000 }, 0, 0)).toBe(0);
    expect(returnedAdvanceContribution({ status: "PARTIAL", advanceAmount: 8000 }, 4000, 4000)).toBe(4000);
    expect(returnedAdvanceContribution({ status: "PARTIAL", advanceAmount: 8000 }, 0, 0)).toBe(0);
    expect(baseParcelIdFromSourceId("parcel-1")).toBe("parcel-1");
    expect(baseParcelIdFromSourceId("parcel-1:abc")).toBe("parcel-1");
    expect(allocateProRata(1000, [{ id: "b", weight: 0 }, { id: "a", weight: 8000 }, { id: "c", weight: 2000 }])).toEqual(new Map([["a", 800], ["b", 0], ["c", 200]]));
    expect(allocateProRata(5, [{ id: "z", weight: 2 }, { id: "a", weight: 2 }])).toEqual(new Map([["a", 2], ["z", 3]]));
  });
});

describe("OS recoverable advance", () => {
  test("computes recoverable remainder after partial return offset", () => {
    // COD 10000, advance 8000, actualCod 6000 → shortfall/offset 4000 → recoverable 4000
    const partial = calculatePartialReturnAmounts({ codAmount: 10000, advanceAmount: 8000, actualCodCollected: 6000 });
    expect(partial.settlementOffset).toBe(4000);
    expect(recoverableAdvanceAmount(8000, partial.settlementOffset)).toBe(4000);
  });

  test("returns zero when prior credits already cover the full advance", () => {
    expect(recoverableAdvanceAmount(8000, 8000)).toBe(0);
    expect(recoverableAdvanceAmount(8000, 9000)).toBe(0);
  });
});

describe("cashbook close controls", () => {
  test("posts an expense as a balanced category debit and wallet credit", () => {
    expect(buildExpenseLines("RENT", "KBZ_PAY", 25000)).toEqual([
      { account: "EXPENSE:RENT", debit: 25000, credit: 0 },
      { account: "WALLET_KBZ_PAY", debit: 0, credit: 25000 },
    ]);
    expect(() => buildExpenseLines("RENT", "CASH", 0)).toThrow("positive integer");
  });
  test("keeps opening balances as balanced wallet-to-equity journals", () => {
    expect(buildOpeningBalanceLines("CASH", 10000)).toEqual([
      { account: "WALLET_CASH", debit: 10000, credit: 0 },
      { account: "OPENING_BALANCE_EQUITY", debit: 0, credit: 10000 },
    ]);
  });

  test("keeps wallet transfers balanced and rejects same-wallet transfers", () => {
    expect(buildWalletTransferLines("CASH", "KBZ_PAY", 5000)).toEqual([
      { account: "WALLET_KBZ_PAY", debit: 5000, credit: 0 },
      { account: "WALLET_CASH", debit: 0, credit: 5000 },
    ]);
    expect(() => buildWalletTransferLines("CASH", "CASH", 5000)).toThrow("must differ");
  });

  test("represents both directions of cashbook adjustments as balanced journals", () => {
    expect(buildCashbookAdjustmentLines("WAVE_PAY", 2500, "DECREASE")).toEqual([
      { account: "CASHBOOK_ADJUSTMENT", debit: 2500, credit: 0 },
      { account: "WALLET_WAVE_PAY", debit: 0, credit: 2500 },
    ]);
  });

  test("computes signed balances for each supported wallet", () => {
    expect(calculateWalletBalances([
      { account: "WALLET_CASH", debit: 10000, credit: 2500 },
      { account: "WALLET_KBZ_PAY", debit: 5000, credit: 0 },
      { account: "WALLET_CASH", debit: 0, credit: 1000 },
    ])).toEqual([
      { account: "WALLET_CASH", debit: 10000, credit: 3500, balance: 6500 },
      { account: "WALLET_KBZ_PAY", debit: 5000, credit: 0, balance: 5000 },
      { account: "WALLET_WAVE_PAY", debit: 0, credit: 0, balance: 0 },
    ]);
  });

  test("detects a wallet settlement journal mismatch", () => {
    expect(calculateWalletReconciliationVariance([{ wallet: "CASH", journalAmount: 9000, settlementAmount: 10000 }])).toEqual([
      { wallet: "CASH", journalAmount: 9000, settlementAmount: 10000, variance: -1000 },
    ]);
  });

  test("rejects writes for a closed cashbook day", async () => {
    const transaction = {
      cashbookDay: {
        findFirst: jest.fn().mockResolvedValue({ id: "day-1", closedAt: new Date("2026-08-10T12:00:00.000Z") }),
        create: jest.fn(),
        update: jest.fn(),
      },
    };
    await expect(assertCashbookOpen(transaction as never, new Date("2026-08-10T00:00:00.000Z"), "hub-a")).rejects.toThrow("already closed");
    expect(transaction.cashbookDay.findFirst).toHaveBeenCalledWith({ where: { hubId: "hub-a", businessDate: new Date("2026-08-10T00:00:00.000Z") }, select: { id: true, closedAt: true } });
    expect(transaction.cashbookDay.create).not.toHaveBeenCalled();
  });

  test("creates an open cashbook day when none exists", async () => {
    const transaction = {
      cashbookDay: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "day-1", closedAt: null }),
        update: jest.fn(),
      },
    };
    await expect(assertCashbookOpen(transaction as never, new Date("2026-09-20T00:00:00.000Z"), "hub-a")).resolves.toBeUndefined();
    expect(transaction.cashbookDay.create).toHaveBeenCalledWith({
      data: { hubId: "hub-a", businessDate: new Date("2026-09-20T00:00:00.000Z") },
      select: { id: true, closedAt: true },
    });
  });

  test("acquires the PostgreSQL cashbook day lock through executeRaw", async () => {
    const original = env.databaseProvider;
    (env as { databaseProvider: string }).databaseProvider = "postgresql";
    try {
      let sql = "";
      const tx = {
        $executeRaw: jest.fn(async (parts: TemplateStringsArray) => {
          sql = parts.join("");
          return 0;
        }),
        $queryRaw: jest.fn(),
      };
      await lockCashbookDay(tx as never, new Date("2026-09-18T00:00:00.000Z"), "hub-a");
      expect(tx.$executeRaw).toHaveBeenCalled();
      expect(sql).toContain("SELECT pg_advisory_xact_lock(hashtext(");
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    } finally {
      (env as { databaseProvider: string }).databaseProvider = original;
    }
  });
});

describe("parcel transitions", () => {
  test("calculates a persisted commission from delivery fee and basis-point policy", () => {
    expect(calculateCommissionAmount(12500, 1000)).toBe(1250);
    expect(buildRiderCommissionLines(1250)).toEqual([
      { account: "RIDER_COMMISSION_EXPENSE", debit: 1250, credit: 0 },
      { account: "RIDER_COMMISSION_PAYABLE", debit: 0, credit: 1250 },
    ]);
  });

  test("resolves commission bps from rider pay model and rate", () => {
    expect(resolveCommissionRateBps({ payModel: "SALARY", commissionRateBps: 0 })).toBe(0);
    expect(resolveCommissionRateBps({ payModel: "SALARY", commissionRateBps: 4000 })).toBe(0);
    expect(resolveCommissionRateBps({ payModel: "PERCENTAGE", commissionRateBps: 4000 })).toBe(4000);
    expect(resolveCommissionRateBps({ payModel: "SALARY_PLUS_PERCENTAGE", commissionRateBps: 2500 })).toBe(2500);
    expect(resolveCommissionRateBps(null)).toBe(env.riderCommissionRateBps);
    expect(resolveCommissionRateBps({ payModel: "PERCENTAGE", commissionRateBps: 0 })).toBe(env.riderCommissionRateBps);
    expect(resolveCommissionRateBps({ payModel: "PERCENTAGE", commissionRateBps: null })).toBe(env.riderCommissionRateBps);
  });

  test("blocks ERP overrides that leave money-bearing statuses until finance reverses", () => {
    expect(overrideLeavesMoneyBearingStatus("DELIVERED", "FAILED", true)).toBe(true);
    expect(overrideLeavesMoneyBearingStatus("PARTIAL", "OUT_FOR_DELIVERY", true)).toBe(true);
    expect(overrideLeavesMoneyBearingStatus("DELIVERED", "DELIVERED", true)).toBe(false);
    expect(overrideLeavesMoneyBearingStatus("OUT_FOR_DELIVERY", "DELIVERED", false)).toBe(false);
    expect(overrideLeavesMoneyBearingStatus("ASSIGNED", "FAILED", true)).toBe(false);
  });

  test("treats delivery and partial journals as money-posted sources that require reversal", () => {
    expect([...MONEY_POSTED_SOURCE_TYPES]).toEqual([
      "RIDER_COMMISSION",
      "RIDER_RECEIVABLE_RECOGNITION",
      "OS_PAID_TO_OS_FEE_RECEIVABLE",
      "OS_PAID_TO_OS_COMMISSION_OFFSET",
      "PARTIAL_RETURN_COLLECTION",
      "OS_PARTIAL_RETURN_ADJUSTMENT",
      "DELIVERY_COLLECTION",
      "OS_PAID_TO_OS_CREDIT",
    ]);
    expect([...LINKED_MONEY_POSTED_SOURCE_TYPES]).toEqual([
      "LINKED_RIDER_RECEIVABLE_RECOGNITION",
      "LINKED_RIDER_RECEIVABLE_COD",
      "LINKED_RIDER_RECEIVABLE_FEE",
      "LINKED_DELIVERY_COLLECTION",
      "LINKED_RIDER_COMMISSION",
      "LINKED_OS_SHORTFALL",
    ]);
  });

  test("allows delivery outcomes from out-for-delivery", () => {
    expect(isAllowedTransition("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);
    expect(isAllowedTransition("OUT_FOR_DELIVERY", "FAILED")).toBe(true);
  });

  test("does not allow skipping operational states or reopening returned parcels", () => {
    expect(isAllowedTransition("CREATED", "DELIVERED")).toBe(false);
    expect(isAllowedTransition("RETURNED", "OUT_FOR_DELIVERY")).toBe(false);
  });

  test("allows each rider outcome only from out-for-delivery", () => {
    expect(isAllowedTransition("OUT_FOR_DELIVERY", "PARTIAL")).toBe(true);
    expect(isAllowedTransition("OUT_FOR_DELIVERY", "REJECTED")).toBe(true);
    expect(isAllowedTransition("DELIVERED", "FAILED")).toBe(false);
    expect(isAllowedTransition("FAILED", "DELIVERED")).toBe(false);
  });

  test("ERP roles may override status; riders may not", () => {
    expect(canOverrideStatus("SUPERADMIN")).toBe(true);
    expect(canOverrideStatus("OPERATIONS_MANAGER")).toBe(true);
    expect(canOverrideStatus("DISPATCHER")).toBe(true);
    expect(canOverrideStatus("RIDER")).toBe(false);
    expect(canOverrideStatus("FINANCE")).toBe(false);
  });

  test("override note is required only for non-lifecycle transitions", () => {
    expect(requiresOverrideNote("CREATED", "DELIVERED")).toBe(true);
    expect(requiresOverrideNote("OUT_FOR_DELIVERY", "DELIVERED")).toBe(false);
    expect(requiresOverrideNote("FAILED", "DELIVERED")).toBe(true);
  });
});

describe("rider pay model", () => {
  test("rejects percentage pay model with zero commission bps", () => {
    expect(() => normalizeRiderPayFields({ payModel: "PERCENTAGE", commissionRateBps: 0, monthlySalary: 0 })).toThrow("Commission rate");
  });

  test("rejects salary pay model with zero monthly salary", () => {
    expect(() => normalizeRiderPayFields({ payModel: "SALARY", commissionRateBps: 0, monthlySalary: 0 })).toThrow("Monthly salary");
  });

  test("rejects salary-plus-percentage missing either component", () => {
    expect(() => normalizeRiderPayFields({ payModel: "SALARY_PLUS_PERCENTAGE", commissionRateBps: 0, monthlySalary: 200000 })).toThrow("Commission rate");
    expect(() => normalizeRiderPayFields({ payModel: "SALARY_PLUS_PERCENTAGE", commissionRateBps: 4000, monthlySalary: 0 })).toThrow("Monthly salary");
  });

  test("normalizes valid pay model combinations", () => {
    expect(normalizeRiderPayFields({ payModel: "PERCENTAGE", commissionRateBps: 4000, monthlySalary: 0 })).toEqual({
      payModel: "PERCENTAGE",
      commissionRateBps: 4000,
      monthlySalary: 0,
    });
    expect(normalizeRiderPayFields({ payModel: "SALARY", commissionRateBps: 0, monthlySalary: 250000 })).toEqual({
      payModel: "SALARY",
      commissionRateBps: 0,
      monthlySalary: 250000,
    });
  });
});

describe("parcel authorization scope", () => {
  test("limits operational parcel queries to the actor hub", () => {
    expect(buildParcelScope({ role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null })).toEqual({ batch: { hubId: "hub-a" } });
    expect(buildParcelScope({ role: "SUPERADMIN", hubId: null, riderId: null })).toBeUndefined();
  });

  test("limits riders to their own assignments and rejects assigned queries for non-riders", () => {
    expect(buildParcelScope({ role: "RIDER", hubId: "hub-a", riderId: "rider-a" }, true)).toEqual({
      riderId: "rider-a",
      status: { notIn: ["CREATED", "PICKED_UP", "ASSIGNED", "VOIDED"] },
    });
    expect(() => buildParcelScope({ role: "DISPATCHER", hubId: "hub-a", riderId: null }, true)).toThrow("Only riders");
  });

  test("rejects cross-hub status changes before transition logic", () => {
    expect(() => assertParcelAccess({ id: "manager-a", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null }, { batchHubId: "hub-b", riderUserId: null })).toThrow("outside your hub");
    expect(() => assertParcelAccess({ id: "rider-a", role: "RIDER", hubId: "hub-a", riderId: "rider-a" }, { batchHubId: "hub-a", riderUserId: "rider-b" })).toThrow("assigned parcels");
  });

  test("filters parcels through district and region identifiers", () => {
    expect(buildParcelListWhere({ id: "admin", role: "SUPERADMIN", hubId: null, riderId: null }, false, { districtId: "district-a", regionStateId: "region-a" })).toEqual({
      AND: [
        { townshipRelation: { districtId: "district-a" } },
        { townshipRelation: { district: { regionStateId: "region-a" } } },
      ],
    });
  });
});

describe("pickup advance funding wallet", () => {
  test("selects the shared batch mutation lock strategy by database provider", () => {
    expect(batchMutationLockMode("postgresql://db.example/lotaya")).toBe("POSTGRES_ADVISORY");
    expect(batchMutationLockMode("file:./dev.db")).toBe("SQLITE_WRITE");
  });

  test("acquires the PostgreSQL batch mutation lock through executeRaw", async () => {
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://db.example/lotaya";
    try {
      let sql = "";
      const tx = {
        $executeRaw: jest.fn(async (parts: TemplateStringsArray) => {
          sql = parts.join("");
          return 0;
        }),
        $queryRaw: jest.fn(),
        batch: { updateMany: jest.fn() },
      };
      await acquireBatchMutationLock(tx as never, "batch-1");
      expect(tx.$executeRaw).toHaveBeenCalled();
      expect(sql).toContain("SELECT pg_advisory_xact_lock(hashtext(");
      expect(tx.$queryRaw).not.toHaveBeenCalled();
      expect(tx.batch.updateMany).not.toHaveBeenCalled();
    } finally {
      if (original === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = original;
    }
  });

  test("credits the selected KBZ Pay wallet while keeping the entry balanced", () => {
    expect(buildPickupAdvanceJournalLines(25000, "KBZ_PAY")).toEqual([
      { account: "OS_COD_PAYABLE", debit: 25000, credit: 0 },
      { account: "WALLET_KBZ_PAY", debit: 0, credit: 25000 },
    ]);
  });

  test("rejects unsupported funding wallets", () => {
    expect(() => buildPickupAdvanceJournalLines(25000, "UNKNOWN")).toThrow("Funding wallet");
  });

  test("treats a complete retry as idempotent and rejects partial historical posting", () => {
    expect(pickupAdvancePostingDisposition(3, 3)).toBe("ALREADY_POSTED");
    expect(pickupAdvancePostingDisposition(3, 0)).toBe("UNPOSTED");
    expect(pickupAdvancePostingDisposition(3, 1)).toBe("PARTIAL");
  });
});

describe("double-entry ledger rules", () => {
  test("clears batch COD and recognizes delivery fees without duplicating OS payable", () => {
    const result = buildDeliveryCollectionLines({ collectedCod: 80000, collectedDeliveryFee: 5000, advanceAmount: 100000, wallet: "KBZ_PAY" });
    expect(result.shortfall).toBe(0);
    expect(result.lines).toEqual([
      { account: "WALLET_KBZ_PAY", debit: 85000, credit: 0 },
      { account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 80000 },
      { account: "DELIVERY_FEE_REVENUE", debit: 0, credit: 5000 },
    ]);
    expect(assertBalancedLines(result.lines)).toEqual({ debit: 85000, credit: 85000 });
  });

  test("clears the batch COD position independently from the pickup advance", () => {
    const result = buildDeliveryCollectionLines({ collectedCod: 120000, collectedDeliveryFee: 0, advanceAmount: 100000, wallet: "CASH" });
    expect(result.lines).toEqual([
      { account: "WALLET_CASH", debit: 120000, credit: 0 },
      { account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 120000 },
    ]);
  });

  test("reclassifies a returned parcel advance into a future OS settlement offset", () => {
    const lines = buildReturnDeductionLines(25000);
    expect(lines).toEqual([
      { account: "OS_SETTLEMENT_OFFSET", debit: 25000, credit: 0 },
      { account: "OS_ADVANCE_RECEIVABLE", debit: 0, credit: 25000 },
    ]);
  });

  test("splits settlement return deduction between staged offset clearance and legacy deduction", () => {
    expect(buildOsSettlementReturnDeductionLines(8000, 8000)).toEqual([
      { account: "OS_SETTLEMENT_OFFSET", debit: 0, credit: 8000 },
    ]);
    expect(buildOsSettlementReturnDeductionLines(8000, 3000)).toEqual([
      { account: "OS_SETTLEMENT_OFFSET", debit: 0, credit: 3000 },
      { account: "OS_RETURN_DEDUCTION", debit: 0, credit: 5000 },
    ]);
  });

  test("rejects unbalanced journal lines", () => {
    expect(() => assertBalancedLines([{ account: "WALLET_CASH", debit: 1, credit: 0 }, { account: "REVENUE", debit: 0, credit: 2 }])).toThrow("equal credits");
  });
});

describe("partial return COD adjustments", () => {
  test("calculates the original-vs-collected shortfall and caps the settlement offset at the advanced COD", () => {
    expect(calculatePartialReturnAmounts({ codAmount: 100000, advanceAmount: 75000, actualCodCollected: 60000 })).toEqual({
      originalCod: 100000,
      actualCodCollected: 60000,
      shortfall: 40000,
      settlementOffset: 40000,
    });
    expect(calculatePartialReturnAmounts({ codAmount: 100000, advanceAmount: 25000, actualCodCollected: 0 }).settlementOffset).toBe(25000);
  });

  test("rejects actual COD outside the original COD bounds", () => {
    expect(() => calculatePartialReturnAmounts({ codAmount: 100000, advanceAmount: 75000, actualCodCollected: -1 })).toThrow("non-negative");
    expect(() => calculatePartialReturnAmounts({ codAmount: 100000, advanceAmount: 75000, actualCodCollected: 100001 })).toThrow("original COD");
  });

  test("posts a balanced OS settlement offset for the advanced portion of the shortfall", () => {
    const lines = buildPartialReturnAdjustmentLines(40000);
    expect(lines).toEqual([
      { account: "OS_SETTLEMENT_OFFSET", debit: 40000, credit: 0 },
      { account: "OS_ADVANCE_RECEIVABLE", debit: 0, credit: 40000 },
    ]);
    expect(assertBalancedLines(lines)).toEqual({ debit: 40000, credit: 40000 });
  });

  test("posts actual partial COD collection to the selected wallet", () => {
    const lines = buildPartialReturnCollectionLines(60000);
    expect(lines).toEqual([
      { account: "RIDER_RECEIVABLE", debit: 60000, credit: 0 },
      { account: "CUSTOMER_COD_RECEIVABLE", debit: 0, credit: 60000 },
    ]);
    expect(assertBalancedLines(lines)).toEqual({ debit: 60000, credit: 60000 });
    expect(buildPartialReturnCollectionLines(0)).toEqual([]);
  });
});

describe("bulk dispatch and manifest rules", () => {
  test("labels filtered PDF statuses and keeps the default dispatch set", () => {
    expect(manifestStatusesLabel()).toBe("Assigned, Out for delivery, Picked up");
    expect(manifestStatusesLabel(["DELIVERED", "FAILED"])).toBe("Delivered, Failed");
    expect(manifestStatusesLabel(["CREATED", "PICKED_UP", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "PARTIAL", "FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"])).toBe("All statuses");
  });
  test("summarizes delivery outcomes for hub settlement review", () => {
    expect(
      summarizeManifestParcels([
        { status: "DELIVERED", codAmount: 10000, deliveryFee: 1500 },
        { status: "FAILED", codAmount: 8000, deliveryFee: 1500 },
        { status: "ASSIGNED", codAmount: 5000, deliveryFee: 1000 },
        { status: "PARTIAL", codAmount: 7000, deliveryFee: 1000 },
      ]),
    ).toEqual({
      parcelCount: 4,
      delivered: 1,
      partial: 1,
      failed: 1,
      rejected: 0,
      pendingReturn: 0,
      toDeliver: 1,
      totalCod: 30000,
      totalFees: 5000,
      totalAmount: 35000,
      riderCod: 23000,
      riderFees: 5000,
      paidToOs: 0,
      commission: 0,
      riderPayable: 28000,
    });
  });
  test("only unassigned created or picked-up parcels are dispatchable", () => {
    expect(isAssignmentEligible({ riderId: null, status: "CREATED" })).toBe(true);
    expect(isAssignmentEligible({ riderId: null, status: "PICKED_UP" })).toBe(true);
    expect(isAssignmentEligible({ riderId: "rider-a", status: "PICKED_UP" })).toBe(false);
    expect(isAssignmentEligible({ riderId: null, status: "DELIVERED" })).toBe(false);
  });

  test("rejects dispatch selections larger than 500 parcels before persistence", async () => {
    const parcelIds = Array.from({ length: 501 }, (_, index) => `parcel-${index}`);
    await expect(
      bulkAssignParcels({ parcelIds, riderId: "rider-1" }, { id: "user-1", role: "DISPATCHER" }),
    ).rejects.toEqual(expect.any(ApiError));
    await expect(
      bulkAssignParcels({ parcelIds, riderId: "rider-1" }, { id: "user-1", role: "DISPATCHER" }),
    ).rejects.toMatchObject({ status: 400, code: "BATCH_TOO_LARGE" });
  });

  test("combines assignment, location, batch, and date filters", () => {
    const where = buildParcelListWhere({ id: "manager", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null }, false, {
      batchId: "batch-a",
      assignmentStatus: "UNASSIGNED",
      zone: "Downtown",
      township: "Yangon",
      dateFrom: "2026-08-10",
      dateTo: "2026-08-11",
    });
    expect(where).toEqual({
      AND: [
        { batch: { hubId: "hub-a" } },
        { batchId: "batch-a" },
        { riderId: null },
        { zone: "Downtown" },
        expect.objectContaining({ OR: expect.arrayContaining([{ township: { contains: "Yangon" } }]) }),
        { batch: { pickupDate: { gte: new Date("2026-08-10"), lt: new Date("2026-08-12") } } },
      ],
    });
  });

  test("uses case-insensitive customer and township filters", () => {
    const where = buildParcelListWhere({ id: "manager", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null }, false, {
      customerName: "maung",
      township: "hlaing",
    });
    expect(where).toEqual({
      AND: [
        { batch: { hubId: "hub-a" } },
        expect.objectContaining({ OR: expect.arrayContaining([{ township: { contains: "hlaing" } }]) }),
        expect.objectContaining({ OR: expect.arrayContaining([{ customerName: { contains: "maung" } }]) }),
      ],
    });
  });

  test("combines scoped identifier, shop, status, and reason searches", () => {
    expect(buildParcelListWhere({ id: "manager", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null }, false, {
      trackingNumber: "PKG-10",
      orderId: "OS-22",
      shopId: "shop-a",
      status: "FAILED",
      reasonCode: "NO_ANSWER",
    })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      expect.objectContaining({ OR: expect.arrayContaining([{ trackingNumber: { contains: "PKG-10" } }]) }),
      expect.objectContaining({ OR: expect.arrayContaining([{ orderId: { contains: "OS-22" } }]) }),
      { batch: { shopId: "shop-a" } },
      { status: "FAILED" },
      { reasonCode: "NO_ANSWER" },
    ] });
  });

  test("unified search spans parcel identity, contact, location, and address fields", () => {
    const where = buildUnifiedParcelSearchWhere("  Mg   Mg ");
    expect(JSON.stringify(where)).toContain('"trackingNumber"');
    expect(JSON.stringify(where)).toContain('"orderId"');
    expect(JSON.stringify(where)).toContain('"customerName"');
    expect(JSON.stringify(where)).toContain('"township"');
    expect(JSON.stringify(where)).toContain('"address"');
    expect(JSON.stringify(where)).toContain('"contains":"Mg"');
    const phone = buildUnifiedParcelSearchWhere("၀၉ ၁၂၃၄၅၆၇၈၉");
    expect(phone).toEqual(expect.objectContaining({ OR: expect.arrayContaining([
      { customerPhone: { contains: "09123456789" } },
      { customerPhone: { contains: "09123456789" } },
    ]) }));
    expect(buildParcelListWhere({ id: "manager", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null }, false, {
      search: "116", shopId: "shop-a", status: "OUT_FOR_DELIVERY", batchId: "batch-a",
    })).toEqual(expect.objectContaining({ AND: expect.arrayContaining([
      { batch: { hubId: "hub-a" } },
      expect.objectContaining({ OR: expect.arrayContaining([expect.objectContaining({ trackingNumber: expect.anything() })]) }),
      { batch: { shopId: "shop-a" } },
      { status: "OUT_FOR_DELIVERY" },
      { batchId: "batch-a" },
    ]) }));
  });

  test("generates a PDF manifest containing the assigned rider and parcel identifiers", async () => {
    const pdf = await generateDispatchManifestPdf({
      riderName: "Aung Aung",
      batchLabels: ["snmd 15.06.2026"],
      generatedAt: new Date("2026-08-10T00:00:00.000Z"),
      parcels: [{ trackingNumber: "PKG-001", orderId: "130", customerName: "Ma Ma", customerPhone: "0912345678", address: "No. 1 Main Road", codAmount: 25000, deliveryFee: 1500, zone: "Downtown", township: "Yangon", batchLabel: "snmd 15.06.2026", shopName: "snmd", status: "ASSIGNED", note: null }],
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(0);
  });

  test("rider manifests keep linked deliveries adjacent, count their fee once, and print rescheduled dates", async () => {
    const group = { id: "linked-a", totalDeliveryFee: 5500 };
    const base = { customerName: "Customer", customerPhone: "0912345678", address: "Main Road", zone: null, township: "Kamayut", status: "ASSIGNED" };
    const parcels = [
      { ...base, trackingNumber: "LTY-1", orderId: "1", codAmount: 40000, deliveryFee: 4500, linkGroup: group, dateChange: { nextDeliveryDate: "2026-10-12", reason: "DATE_CHANGE" } },
      { ...base, trackingNumber: "LTY-2", orderId: "2", codAmount: 10000, deliveryFee: 4000 },
      { ...base, trackingNumber: "LTY-3", orderId: "3", codAmount: 30000, deliveryFee: 4500, linkGroup: group },
    ];
    const pdf = await generateDispatchManifestPdf({ sections: [{ riderName: "Rider", parcels }] });
    const text = extractPdfStrings(pdf).join(" ");
    expect(text.indexOf("LTY-1")).toBeLessThan(text.indexOf("LTY-3"));
    expect(text.indexOf("LTY-3")).toBeLessThan(text.indexOf("LTY-2"));
    expect(text).toContain("2026-10-12");
    expect(text).toContain("5,500 ks");
    expect(text).toContain("9,500 ks");
    expect(summarizeManifestParcels(parcels)).toMatchObject({ totalCod: 80000, totalFees: 9500, totalAmount: 89500 });
  });

  test("rider manifests label paid-to-OS money and show a linked group's rider payable once", async () => {
    const group = { id: "linked-paid", totalDeliveryFee: 5_500 };
    const base = { customerName: "Customer", customerPhone: "0912345678", address: "Address", zone: null, township: "Kamayut", status: "DELIVERED" };
    const pdf = await generateDispatchManifestPdf({ sections: [{ riderName: "Rider", parcels: [
      { ...base, trackingNumber: "LTY-OS", orderId: "1", codAmount: 0, deliveryFee: 4_000, collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: true, commissionAmount: 2_000 },
      { ...base, trackingNumber: "LTY-LINK-1", orderId: "2", codAmount: 40_000, deliveryFee: 4_000, linkGroup: group, linkGroupTotal: 75_750, commissionAmount: 2_000 },
      { ...base, trackingNumber: "LTY-LINK-2", orderId: "3", codAmount: 35_000, deliveryFee: 4_000, linkGroup: group, linkGroupTotal: 75_750, commissionAmount: 1_750 },
    ] }] });
    const text = extractPdfStrings(pdf).join(" ");
    expect(text).toContain("Paid to OS");
    expect(text).toContain("commission -2,000");
    expect(text).toContain("75,750");
  });

  test("PDF rider manifest uses actual partial COD for the payable", async () => {
    const pdf = await generateDispatchManifestPdf({ sections: [{ riderName: "Rider", parcels: [{
      trackingNumber: "LTY-PARTIAL", orderId: "PART-1", customerName: "Customer", customerPhone: null,
      address: "Address", codAmount: 100_000, actualCodCollected: 35_000, deliveryFee: 3_000,
      zone: null, township: "Yangon", status: "PARTIAL",
    }] }] });
    const text = extractPdfStrings(pdf).join(" ");
    expect(text).toContain("35,000");
    expect(text).toContain("38,000");
    expect(text).not.toContain("103,000");
  });

  test("uses landscape, wrapped return handover rows that retain customer, address, and reason text", async () => {
    const pdf=await generateDispatchManifestPdf({documentTitle:"Return to OS Handover",noteLabel:"Reason/note",sections:[{riderName:"Return to OS",parcels:[{trackingNumber:"LTY-1193",orderId:"001",customerName:"Khaing Zaw Win",customerPhone:"0912345678",address:"No 24 Thiri Street near the market",codAmount:36000,deliveryFee:4000,zone:null,township:"Kamayut",status:"PENDING_RETURN",note:"Customer requested date change"}]}]});
    const page=(await PDFDocument.load(pdf)).getPage(0);
    expect(page.getWidth()).toBeGreaterThan(page.getHeight());
    const text=extractPdfStrings(pdf).join(" ");
    expect(text).toContain("Khaing Zaw Win");
    expect(text).toContain("No 24 Thiri Street near the market");
    expect(text).toContain("Customer requested date change");
  });

  test("keeps ordinary rider manifests in portrait while return handovers use landscape", async () => {
    const input={sections:[{riderName:"Rider",parcels:[{trackingNumber:"LTY-ORIENT",customerName:"Customer",customerPhone:null,address:"Address",codAmount:1000,deliveryFee:100,zone:null,township:"Yangon"}]}]};
    const riderPdf=await generateDispatchManifestPdf(input);
    const returnPdf=await generateDispatchManifestPdf({...input,documentTitle:"Return to OS Handover"});
    const riderPage=(await PDFDocument.load(riderPdf)).getPage(0);
    const returnPage=(await PDFDocument.load(returnPdf)).getPage(0);
    expect(riderPage.getHeight()).toBeGreaterThan(riderPage.getWidth());
    expect(returnPage.getWidth()).toBeGreaterThan(returnPage.getHeight());
  });

  test("return handover totals include a fee only when the persisted OS-paid decision includes it", async () => {
    const parcel={trackingNumber:"LTY-FEE",orderId:"001",customerName:"Customer",customerPhone:"0912345678",address:"Address",codAmount:36000,deliveryFee:4000,zone:null,township:"Kamayut",status:"PENDING_RETURN",note:"Return requested"};
    const excluded=await generateDispatchManifestPdf({documentTitle:"Return to OS Handover",sections:[{riderName:"Return to OS",parcels:[{...parcel,paidToOsFeeIncluded:false}]}]});
    const included=await generateDispatchManifestPdf({documentTitle:"Return to OS Handover",sections:[{riderName:"Return to OS",parcels:[{...parcel,paidToOsFeeIncluded:true}]}]});
    const excludedText=extractPdfStrings(excluded).join(" ");
    const includedText=extractPdfStrings(included).join(" ");
    expect(excludedText).toContain("36,000");
    expect(excludedText).not.toContain("40,000");
    expect(includedText).toContain("40,000");
  });

  test("paid-to-OS handover PDF uses landscape title and fee-inclusion totals", async () => {
    const parcel={trackingNumber:"LTY-PAID",orderId:"002",customerName:"Paid Customer",customerPhone:"0911111111",address:"Paid Address",codAmount:50000,deliveryFee:3000,zone:null,township:"Hlaing",status:"DELIVERED",note:"Fee with rider"};
    const pdf=await generateDispatchManifestPdf({documentTitle:"Paid to OS Handover",noteLabel:"Fee note",sections:[{riderName:"Rider One",parcels:[{...parcel,paidToOsFeeIncluded:false}]}]});
    const page=(await PDFDocument.load(pdf)).getPage(0);
    expect(page.getWidth()).toBeGreaterThan(page.getHeight());
    const text=extractPdfStrings(pdf).join(" ");
    expect(text).toContain("Paid to OS Handover");
    expect(text).toContain("50,000");
    expect(text).not.toContain("53,000");
  });

  test("combined OS handover PDF stays landscape and labels both report-back sections", async () => {
    const base={customerName:"Customer",customerPhone:null,address:"Address",codAmount:50000,deliveryFee:3000,zone:null,township:"Hlaing"};
    const pdf=await generateDispatchManifestPdf({documentTitle:"OS Handover Report",sections:[
      {riderName:"Physical returns",parcels:[{...base,trackingNumber:"LTY-RETURN",status:"PENDING_RETURN",note:"Return requested",paidToOsFeeIncluded:false}]},
      {riderName:"Paid to OS - Rider One",parcels:[{...base,trackingNumber:"LTY-PAID",status:"DELIVERED",note:"Fee included in OS credit",paidToOsFeeIncluded:true}]},
    ]});
    const document=await PDFDocument.load(pdf);
    expect(document.getPage(0).getWidth()).toBeGreaterThan(document.getPage(0).getHeight());
    const text=extractPdfStrings(pdf).join(" ");
    expect(text).toContain("OS Handover Report");
    expect(text).toContain("Physical returns");
    expect(text).toContain("Paid to OS - Rider One");
  });

  test("supports multi-rider sections as separate active rider sheets", async () => {
    const pdf = await generateDispatchManifestPdf({
      generatedAt: new Date("2026-08-10T00:00:00.000Z"),
      sections: [
        {
          riderName: "Aung Aung",
          parcels: [{ trackingNumber: "PKG-001", customerName: "Ma Ma", customerPhone: "0912345678", address: "No. 1 Main Road", codAmount: 25000, deliveryFee: 1500, zone: "Downtown", township: "Yangon", status: "OUT_FOR_DELIVERY", note: null }],
        },
        {
          riderName: "Ko Ko",
          parcels: [{ trackingNumber: "PKG-002", customerName: "Su Su", customerPhone: null, address: "No. 2 Side Road", codAmount: 10000, deliveryFee: 2000, zone: null, township: "Hlaing", status: "FAILED", note: "No answer" }],
        },
      ],
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
  });

  test("generates an out-for-delivery rider PDF when parcel text contains unsupported Unicode", async () => {
    const pdf = await generateDispatchManifestPdf({
      statusesLabel: "Out for delivery",
      sections: [{
        riderName: "Thaw Zin Tun",
        parcels: [{
          trackingNumber: "LTY-UNICODE",
          customerName: "Customer 😊",
          customerPhone: "09-1234-5678",
          address: "No. 12, Flower Street — near market",
          codAmount: 20000,
          deliveryFee: 4000,
          zone: null,
          township: "Sanchaung",
          shopName: "Shop ‘One’",
          status: "OUT_FOR_DELIVERY",
        }],
      }],
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    expect(extractPdfStrings(pdf).join(" ")).toContain("Flower Street - near market");
  });

  test("renders shaped Myanmar script in PDF without throwing", async () => {
    const latinOnly = await generateDispatchManifestPdf({
      generatedAt: new Date("2026-08-10T00:00:00.000Z"),
      sections: [{
        riderName: "Aung Aung",
        parcels: [{
          trackingNumber: "PKG-000",
          customerName: "Maung Maung",
          customerPhone: "0912345678",
          address: "Insein Main Road",
          codAmount: 25000,
          deliveryFee: 1500,
          zone: null,
          township: "Insein",
          status: "ASSIGNED",
          note: null,
        }],
      }],
    });

    const myanmar = await generateDispatchManifestPdf({
      generatedAt: new Date("2026-08-10T00:00:00.000Z"),
      sections: [{
        riderName: "Aung Aung",
        parcels: [{
          trackingNumber: "PKG-001",
          customerName: "မောင်မောင်",
          customerPhone: "0912345678",
          address: "အင်းစိန်မြို့နယ် လမ်းမကြီး",
          codAmount: 25000,
          deliveryFee: 1500,
          zone: null,
          township: "အင်းစိန်",
          status: "ASSIGNED",
          note: null,
        }],
      }],
    });
    expect(myanmar.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const doc = await PDFDocument.load(myanmar);
    expect(doc.getPageCount()).toBeGreaterThan(0);
    expect(myanmar.length).toBeGreaterThan(latinOnly.length);
    expect(myanmar.length).toBeGreaterThan(5000);
  });

  test("keeps mixed Latin/Myanmar headers searchable and round-trips exact Myanmar words", async () => {
    const pdf = await generateDispatchManifestPdf({
      generatedAt: new Date("2026-08-10T00:00:00.000Z"),
      sections: [{
        riderName: "Rider ကိုအောင်",
        parcels: [{
          trackingNumber: "PKG-MM-001",
          customerName: "မောင်မောင်",
          customerPhone: "0912345678",
          address: "အင်းစိန် လမ်းမကြီး",
          codAmount: 25000,
          deliveryFee: 1500,
          zone: null,
          township: "အင်းစိန်",
          status: "FAILED",
          note: "ဖုန်းမကိုင်",
        }],
      }],
    });

    const strings = extractPdfStrings(pdf);
    const text = strings.join(" ");
    expect(text).toContain("All Active Deliveries - Rider: Rider");
    expect(text).toContain("ကိုအောင်");
    expect(text).toContain("မောင်မောင်");
    expect(text).toContain("အင်းစိန်");
    expect(text).toContain("ဖုန်းမကိုင်");
    expect(strings).not.toEqual(expect.arrayContaining(["ီ", "း"]));
  });

  test("does not truncate text in the middle of a Myanmar combining sequence", async () => {
    const customerName = "Xကိကိကိကိကိကိ";
    const pdf = await generateDispatchManifestPdf({
      sections: [{
        riderName: "Ko Ko",
        parcels: [{
          trackingNumber: "PKG-MM-002",
          customerName,
          customerPhone: null,
          address: "Yangon",
          codAmount: 1000,
          zone: null,
          township: null,
        }],
      }],
    });
    expect(extractPdfStrings(pdf).join(" ")).toContain("ကိကိကိကိကိကိ");
  });

  test("keeps Myanmar join controls in the Myanmar font run", async () => {
    const withZwj = "က\u200Dိ";
    const withZwnj = "က\u200Cိ";
    const pdf = await generateDispatchManifestPdf({
      sections: [{
        riderName: `${withZwj} ${withZwnj}`,
        parcels: [{ trackingNumber: "PKG-JOIN", customerName: withZwj, customerPhone: null, address: withZwnj, codAmount: 1000, zone: null, township: null }],
      }],
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(extractPdfStrings(pdf).join(" ")).toContain("က");
  });

  test("truncates emoji ZWJ families and regional-indicator flags only at grapheme boundaries", () => {
    expect(fitManifestText("123456789👨‍👩‍👧‍👦XYZUV", 14)).toBe("123456789👨‍👩‍👧‍👦X...");
    expect(fitManifestText("123456789🇲🇲XYZUV", 14)).toBe("123456789🇲🇲X...");
  });

  test("builds human-readable manifest filename suffixes", () => {
    expect(sanitizeManifestFilenamePart("Khin Su Su San")).toBe("khin-su-su-san");
    expect(sanitizeManifestFilenamePart("  Foo!!!Bar  ")).toBe("foo-bar");
    expect(sanitizeManifestFilenamePart("!!!")).toBe("rider");
    expect(sanitizeManifestFilenamePart("မောင်မောင်")).toBe("rider");
    expect(sanitizeManifestFilenamePart("a".repeat(80))).toHaveLength(60);
    expect(sanitizeManifestFilenamePart("alpha--beta--gamma-", 12)).toBe("alpha-beta-g");
    expect(buildManifestFilenameSuffix({ riderCount: 0, at: new Date("2026-08-15T06:00:00.000Z") })).toBe(
      `lotaya-manifest-empty-${yangonBusinessDate(new Date("2026-08-15T06:00:00.000Z"))}`,
    );
    expect(buildManifestFilenameSuffix({ riderCount: 1, riderName: "Khin Su Su San", at: new Date("2026-08-15T06:00:00.000Z") })).toBe(
      `lotaya-manifest-khin-su-su-san-${yangonBusinessDate(new Date("2026-08-15T06:00:00.000Z"))}`,
    );
    expect(buildManifestFilenameSuffix({ riderCount: 1, riderName: null, at: new Date("2026-08-15T06:00:00.000Z") })).toBe(
      `lotaya-manifest-rider-${yangonBusinessDate(new Date("2026-08-15T06:00:00.000Z"))}`,
    );
    expect(buildManifestFilenameSuffix({ riderCount: 3, at: new Date("2026-08-15T06:00:00.000Z") })).toBe(
      `lotaya-manifest-3-riders-${yangonBusinessDate(new Date("2026-08-15T06:00:00.000Z"))}`,
    );
  });
});

describe("configured exception reasons", () => {
  test("detects date-change failure reasons", () => {
    expect(isDateChangeReason("DATE_CHANGE")).toBe(true);
    expect(isDateChangeReason("DELIVERY_DATE_CHANGE")).toBe(true);
    expect(isDateChangeReason(" rescheduled ")).toBe(false);
    expect(isDateChangeReason("reschedule")).toBe(true);
    expect(isDateChangeReason("NO_ANSWER")).toBe(false);
    expect(isDateChangeReason(null)).toBe(false);
    expect(isDateChangeReason(undefined)).toBe(false);
    expect(isDateChangeReason("")).toBe(false);
  });

  test("normalizes stable codes and enforces outcome and note policy", () => {
    expect(normalizeReasonCode(" no_answer ")).toBe("NO_ANSWER");
    expect(validateConfiguredReason({ code: "NO_ANSWER", outcome: "FAILED", noteRequired: false, active: true }, "FAILED")).toBe("NO_ANSWER");
    expect(() => validateConfiguredReason({ code: "DAMAGED", outcome: "REJECTED", noteRequired: true, active: true }, "REJECTED")).toThrow("note is required");
    expect(() => validateConfiguredReason({ code: "NO_ANSWER", outcome: "FAILED", noteRequired: false, active: false }, "FAILED")).toThrow("not active");
  });
});

describe("hub business dates and pending returns", () => {
  test("counts only OS account balances that remain payable", () => {
    expect(countUnsettledOsAccountBatches([
      { outstanding: 0 }, // historically settled or already paid
      { outstanding: 348_500 },
      { outstanding: 0 },
      { outstanding: 1 },
    ])).toBe(2);
  });

  test("uses the configured hub timezone to select the dashboard business date", () => {
    expect(businessDateFor(new Date("2026-08-10T18:30:00.000Z"), "Asia/Yangon").toISOString()).toBe("2026-08-11T00:00:00.000Z");
  });

  test("extends an existing return deadline by bounded calendar days", () => {
    expect(calculateReturnExtension(new Date("2026-08-14T06:30:00.000Z"), 3).toISOString()).toBe("2026-08-17T06:30:00.000Z");
    expect(() => calculateReturnExtension(new Date("2026-08-14T06:30:00.000Z"), 31)).toThrow("between 1 and 30 days");
    expect(hubCalendarDaysAfter("2026-02-26", 4)).toBe("2026-03-02");
  });
});
