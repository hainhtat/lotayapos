import { CompensationError } from "./errors.js";
import type { CompensationRuleResolution, CompensationRuleResolutionInput, CompensationRuleSnapshot } from "./types.js";

function parseTimestamp(value: Date | string): Date {
  if (typeof value === "string" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new CompensationError("INVALID_EVENT_TIMESTAMP", "Event timestamp must include an explicit UTC offset");
  }
  const result = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(result.getTime())) {
    throw new CompensationError("INVALID_EVENT_TIMESTAMP", "Event timestamp must be a valid date and time");
  }
  return result;
}

function formatLocalDate(value: Date, timeZone: string): string {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    throw new CompensationError("INVALID_TIME_ZONE", "The configured hub timezone is invalid", { timeZone });
  }
  const parts = formatter.formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const year = get("year");
  const month = get("month");
  const day = get("day");
  if (!year || !month || !day) {
    throw new CompensationError("INVALID_EVENT_TIMESTAMP", "Could not derive the hub-local event date");
  }
  return `${year.padStart(4, "0")}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function parseRuleDate(value: Date | string, timeZone: string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
    return "invalid";
  }
  if (typeof value === "string" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return "invalid";
  }
  const parsed = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "invalid";
  return formatLocalDate(parsed, timeZone);
}

/** Resolve a rule from an already-loaded candidate set; this function performs no I/O. */
export function resolveCompensationRule(input: CompensationRuleResolutionInput): CompensationRuleResolution {
  if (!input.riderId) throw new CompensationError("MISSING_RIDER", "A completing rider is required");
  if (!input.townshipId) throw new CompensationError("MISSING_TOWNSHIP", "A township is required for compensation rule resolution");
  const eventAt = parseTimestamp(input.eventAt);
  // Validate timezone even if there are no candidate rules.
  const businessDate = formatLocalDate(eventAt, input.timeZone);
  const candidates = input.candidates.filter((rule) => rule.riderId === input.riderId && rule.townshipId === input.townshipId);
  const normalized = candidates.map((rule) => {
    const from = parseRuleDate(rule.effectiveFrom, input.timeZone);
    const to = rule.effectiveTo == null ? null : parseRuleDate(rule.effectiveTo, input.timeZone);
    if (from === "invalid" || to === "invalid" || (to !== null && to < from)) {
      throw new CompensationError("INVALID_RULE_PERIOD", "A candidate rule has an invalid effective period", { ruleId: rule.id });
    }
    return { rule, from, to };
  });

  const covering = normalized.filter(({ from, to }) => from <= businessDate && (to === null || businessDate <= to));
  const active = covering.filter(({ rule }) => rule.active);
  if (active.length > 1) {
    throw new CompensationError("AMBIGUOUS_RULE", "More than one active compensation rule covers the event date", {
      ruleIds: active.map(({ rule }) => rule.id),
      businessDate,
    });
  }
  if (active.length === 1) {
    return {
      rule: active[0]!.rule,
      businessDate,
      eventAt: eventAt.toISOString(),
      timeZone: input.timeZone,
    };
  }
  if (covering.length > 0) {
    throw new CompensationError("INACTIVE_RULE", "Only inactive compensation rules cover the event date", {
      ruleIds: covering.map(({ rule }) => rule.id),
      businessDate,
    });
  }
  throw new CompensationError("MISSING_RULE", "No active compensation rule covers the event date", {
    riderId: input.riderId,
    townshipId: input.townshipId,
    businessDate,
  });
}
