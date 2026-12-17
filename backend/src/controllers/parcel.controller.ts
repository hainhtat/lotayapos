import type { RequestHandler } from "express";
import * as service from "../services/parcel.service.js";

export const list: RequestHandler = async (req, res) => {
  const result = await service.listParcels({ id: req.auth!.sub, role: req.auth!.role }, req.query.assignedToMe === "true", {
  queue: req.query.queue as service.ParcelListFilters["queue"],
  excludeVoided: req.query.excludeVoided === "true",
  excludeCompleted: req.query.excludeCompleted === "true",
  sortBy: req.query.sortBy as service.ParcelListFilters["sortBy"],
  sortDirection: req.query.sortDirection as service.ParcelListFilters["sortDirection"],
  batchId: typeof req.query.batchId === "string" ? req.query.batchId : undefined,
  riderId: typeof req.query.riderId === "string" ? req.query.riderId : undefined,
  assignmentStatus: typeof req.query.assignmentStatus === "string" ? req.query.assignmentStatus as "ASSIGNED" | "UNASSIGNED" : undefined,
  zone: typeof req.query.zone === "string" ? req.query.zone : undefined,
  township: typeof req.query.township === "string" ? req.query.township : undefined,
  townshipId: typeof req.query.townshipId === "string" ? req.query.townshipId : undefined,
  townshipIds: typeof req.query.townshipIds === "string" ? req.query.townshipIds.split(",").map((id) => id.trim()) : undefined,
  districtId: typeof req.query.districtId === "string" ? req.query.districtId : undefined,
  regionStateId: typeof req.query.regionStateId === "string" ? req.query.regionStateId : undefined,
  dateFrom: typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined,
  dateTo: typeof req.query.dateTo === "string" ? req.query.dateTo : undefined,
  trackingNumber: typeof req.query.trackingNumber === "string" ? req.query.trackingNumber : undefined,
  orderId: typeof req.query.orderId === "string" ? req.query.orderId : undefined,
  customerName: typeof req.query.customerName === "string" ? req.query.customerName : undefined,
  search: typeof req.query.q === "string" ? req.query.q : undefined,
  shopId: typeof req.query.shopId === "string" ? req.query.shopId : undefined,
  status: typeof req.query.status === "string" ? req.query.status : undefined,
  reasonCode: typeof req.query.reasonCode === "string" ? req.query.reasonCode : undefined,
  page: req.query.page === undefined ? undefined : Number(req.query.page),
  pageSize: req.query.pageSize === undefined ? undefined : Number(req.query.pageSize),
  });
  res.json({ success: true, data: result.items, pagination: { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: Math.ceil(result.total / result.pageSize) } });
};
export const updateStatus: RequestHandler = async (req, res) => res.json({ success: true, data: await service.updateStatus(String(req.params.id), req.body.status, { id: req.auth!.sub, role: req.auth!.role }, req.body.reasonCode, req.body.note, req.body.actualCodCollected, req.body.collectionWallet, req.body.collectionMode, req.body.paidToOsIncludeDeliveryFee, req.body.returnToOs) });
export const reschedule: RequestHandler = async (req, res) => res.json({ success: true, data: await service.rescheduleParcels(req.body, { id: req.auth!.sub, role: req.auth!.role }) });
export const bulkUpdateStatus: RequestHandler = async (req, res) => {
  const parcels = await service.bulkUpdateStatus(
    req.body.parcelIds.map((parcelId: string) => ({
      parcelId,
      status: req.body.status,
      reasonCode: req.body.reasonCode,
      note: req.body.note,
      actualCodCollected: req.body.actualCodCollected,
      collectionWallet: req.body.collectionWallet,
      collectionMode: req.body.collectionMode,
      paidToOsIncludeDeliveryFee: req.body.paidToOsIncludeDeliveryFee,
      returnToOs: req.body.returnToOs,
    })),
    { id: req.auth!.sub, role: req.auth!.role },
  );
  res.json({ success: true, data: { updatedCount: parcels.length, parcels } });
};
export const updateParcel: RequestHandler = async (req, res) => res.json({ success: true, data: await service.updateParcel(String(req.params.id), req.body, { id: req.auth!.sub, role: req.auth!.role }) });
export const history: RequestHandler = async (req, res) => res.json({ success: true, data: await service.getParcelHistory(String(req.params.id), { id: req.auth!.sub, role: req.auth!.role }) });
export const fieldHistory: RequestHandler = async (req, res) => res.json({ success: true, data: await service.getParcelFieldHistory(String(req.params.id), { id: req.auth!.sub, role: req.auth!.role }) });
export const detail: RequestHandler = async (req, res) => res.json({ success: true, data: await service.getParcelDetail(String(req.params.id), { id: req.auth!.sub, role: req.auth!.role }) });
export const voidParcel: RequestHandler = async (req, res) => res.json({ success: true, data: await service.voidParcel(String(req.params.id), req.body, { id: req.auth!.sub, role: req.auth!.role }) });
export const previewParcelVoid: RequestHandler = async (req, res) => res.json({ success: true, data: await service.previewParcelVoid(String(req.params.id), { id: req.auth!.sub, role: req.auth!.role }) });
