import type { RequestHandler } from "express";
import * as service from "../services/parcel-manifest-draft.service.js";
const actor = (req: Parameters<RequestHandler>[0]) => ({ id: req.auth!.sub, role: req.auth!.role });
export const createDraft: RequestHandler = async (req, res) => res.status(201).json({ success: true, data: await service.createManifestDraft(String(req.params.id), req.body, actor(req)) });
export const listDrafts: RequestHandler = async (req, res) => res.json({ success: true, data: await service.listManifestDrafts(String(req.params.id), actor(req)) });
export const getDraft: RequestHandler = async (req, res) => res.json({ success: true, data: await service.getManifestDraft(String(req.params.id), String(req.params.draftId), actor(req)) });
export const editDraft: RequestHandler = async (req, res) => res.json({ success: true, data: await service.editManifestDraft(String(req.params.id), String(req.params.draftId), String(req.params.rowId), req.body, actor(req)) });
export const amountKind: RequestHandler = async (req, res) => res.json({ success: true, data: await service.setManifestAmountKind(String(req.params.id), String(req.params.draftId), req.body.kind, actor(req)) });
export const confirmDraft: RequestHandler = async (req, res) => res.json({ success: true, data: await service.confirmManifestDraft(String(req.params.id), String(req.params.draftId), req.body.rowIds, actor(req)) });
