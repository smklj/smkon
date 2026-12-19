/**
 * Cálculo de expediente, feriados e prazos de SLA da Central de Suporte (OS 01).
 * Módulo puro: sem dependências externas, compatível com Cloudflare Workers e Node.
 */
import {
  DEFAULT_BUSINESS_HOURS,
  type BusinessHoursMap,
  type HolidayEntry,
  type TicketStatus,
  type WeekdayKey,
} from "./types.ts";

const WEEKDAY_KEYS: readonly WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

type LocalParts = {
  year: number;
  month: number;
  day: number;
  weekday: WeekdayKey;
  hour: number;
  minute: number;
  dateStr: string;
};

function parseHHMM(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function getLocalParts(date: Date, timeZone = "America/Sao_Paulo"): LocalParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const wdMap: Record<string, WeekdayKey> = {
    Sun: "sun",
    Mon: "mon",
    Tue: "tue",
    Wed: "wed",
    Thu: "thu",
    Fri: "fri",
    Sat: "sat",
  };
  const weekday = wdMap[get("weekday")] ?? WEEKDAY_KEYS[date.getUTCDay()] ?? "mon";
  const dateStr = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, weekday, hour, minute, dateStr };
}

export function isWithinBusinessHours(
  date: Date,
  opts: {
    timezone?: string;
    businessHours?: BusinessHoursMap;
    holidays?: HolidayEntry[];
  } = {},
): boolean {
  const tz = opts.timezone || "America/Sao_Paulo";
  const hours = opts.businessHours || DEFAULT_BUSINESS_HOURS;
  const holidays = opts.holidays || [];
  const local = getLocalParts(date, tz);

  if (holidays.some((h) => h.date === local.dateStr)) {
    return false;
  }

  const schedule = hours[local.weekday];
  if (!schedule || !schedule.enabled) return false;

  const startMin = parseHHMM(schedule.start);
  const endMin = parseHHMM(schedule.end);
  if (endMin <= startMin) return false;

  const nowMin = local.hour * 60 + local.minute;
  return nowMin >= startMin && nowMin < endMin;
}

/**
 * Soma minutos úteis a partir de `startDate`, respeitando expediente, fuso e feriados.
 * Avança por blocos diários/horários com limite de segurança (60 dias corridos).
 */
export function addBusinessMinutes(
  startDate: Date,
  businessMinutes: number,
  opts: {
    timezone?: string;
    businessHours?: BusinessHoursMap;
    holidays?: HolidayEntry[];
  } = {},
): Date {
  if (businessMinutes <= 0) return new Date(startDate.getTime());

  const tz = opts.timezone || "America/Sao_Paulo";
  const hours = opts.businessHours || DEFAULT_BUSINESS_HOURS;
  const holidaySet = new Set((opts.holidays || []).map((h) => h.date));

  let remaining = Math.ceil(businessMinutes);
  let cursorMs = startDate.getTime();
  const maxMs = cursorMs + 60 * 24 * 60 * 60 * 1000;

  while (remaining > 0 && cursorMs < maxMs) {
    const local = getLocalParts(new Date(cursorMs), tz);
    const schedule = hours[local.weekday];
    const isHoliday = holidaySet.has(local.dateStr);
    const startMin = schedule?.enabled && !isHoliday ? parseHHMM(schedule.start) : -1;
    const endMin = schedule?.enabled && !isHoliday ? parseHHMM(schedule.end) : -1;
    const nowMin = local.hour * 60 + local.minute;

    if (startMin >= 0 && endMin > startMin && nowMin < endMin) {
      if (nowMin < startMin) {
        cursorMs += (startMin - nowMin) * 60_000;
        continue;
      }
      const availableToday = endMin - nowMin;
      if (remaining <= availableToday) {
        cursorMs += remaining * 60_000;
        remaining = 0;
        break;
      }
      remaining -= availableToday;
      cursorMs += availableToday * 60_000;
    }

    // Avança para o início do próximo dia (00:00 local aproximado + ajuste no loop)
    const minutesUntilMidnight = 24 * 60 - nowMin;
    cursorMs += Math.max(1, minutesUntilMidnight) * 60_000;
  }

  return new Date(cursorMs);
}

export type SlaState = "on_track" | "at_risk" | "breached" | "paused" | "met" | "missed";

export function evaluateTicketSla(
  ticket: {
    status: TicketStatus;
    created_at: string;
    first_response_due_at: string | null;
    first_responded_at: string | null;
    resolution_due_at: string | null;
    resolved_at: string | null;
  },
  now = new Date(),
): {
  firstResponse: SlaState;
  resolution: SlaState;
  isOverdue: boolean;
} {
  const nowMs = now.getTime();
  const createdMs = new Date(ticket.created_at).getTime();

  // 1. Primeira resposta
  let firstResponse: SlaState = "on_track";
  if (ticket.first_responded_at) {
    if (ticket.first_response_due_at) {
      firstResponse =
        new Date(ticket.first_responded_at).getTime() <= new Date(ticket.first_response_due_at).getTime()
          ? "met"
          : "missed";
    } else {
      firstResponse = "met";
    }
  } else if (ticket.status === "resolved" || ticket.status === "closed") {
    firstResponse = "met";
  } else if (ticket.first_response_due_at) {
    const dueMs = new Date(ticket.first_response_due_at).getTime();
    const totalWindow = Math.max(1, dueMs - createdMs);
    if (nowMs > dueMs) {
      firstResponse = "breached";
    } else if (dueMs - nowMs <= totalWindow * 0.25) {
      firstResponse = "at_risk";
    }
  }

  // 2. Resolução
  let resolution: SlaState = "on_track";
  if (ticket.status === "resolved" || ticket.status === "closed") {
    if (ticket.resolution_due_at && ticket.resolved_at) {
      resolution =
        new Date(ticket.resolved_at).getTime() <= new Date(ticket.resolution_due_at).getTime()
          ? "met"
          : "missed";
    } else {
      resolution = "met";
    }
  } else if (ticket.status === "waiting_customer") {
    resolution = "paused";
  } else if (ticket.resolution_due_at) {
    const dueMs = new Date(ticket.resolution_due_at).getTime();
    const totalWindow = Math.max(1, dueMs - createdMs);
    if (nowMs > dueMs) {
      resolution = "breached";
    } else if (dueMs - nowMs <= totalWindow * 0.25) {
      resolution = "at_risk";
    }
  }

  const isOverdue = firstResponse === "breached" || resolution === "breached";
  return { firstResponse, resolution, isOverdue };
}

