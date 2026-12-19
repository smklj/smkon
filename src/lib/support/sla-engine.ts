/**
 * Motor de Horário Comercial, Feriados e SLA da Central de Atendimento (OS-01).
 *
 * Regras padrão:
 * - Horário comercial: Segunda a Sexta, 09:00 às 18:00 (America/Sao_Paulo, UTC-3 fixo no Brasil desde 2019).
 * - Meta de primeira resposta humana: 1 dia útil (9 horas úteis).
 * - Estimativa de resolução: 3 dias úteis (27 horas úteis).
 * - Pausa automática de SLA enquanto status = 'awaiting_customer'.
 */

export type BusinessHoursConfig = {
  /** Dias da semana úteis (0=Dom, 1=Seg, ..., 6=Sáb). Padrão: [1,2,3,4,5]. */
  businessDays: readonly number[];
  /** Hora inicial (0..23) no fuso local. Padrão: 9. */
  startHour: number;
  /** Hora final (1..24) no fuso local. Padrão: 18. */
  endHour: number;
  /** Offset UTC em minutos (America/Sao_Paulo = -180). */
  utcOffsetMinutes: number;
  /** Feriados em formato YYYY-MM-DD. */
  holidays: readonly string[];
  firstResponseBusinessHours: number;
  resolutionBusinessHours: number;
};

export const DEFAULT_BUSINESS_HOURS: BusinessHoursConfig = {
  businessDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  utcOffsetMinutes: -180,
  holidays: [],
  firstResponseBusinessHours: 9,
  resolutionBusinessHours: 27,
};

function toLocalParts(date: Date, offsetMinutes: number) {
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dayOfWeek, hour, minute, isoDate };
}

function fromLocalParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  offsetMinutes: number,
): Date {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - offsetMinutes * 60_000;
  return new Date(utcMs);
}

export function isBusinessDay(date: Date, cfg: BusinessHoursConfig = DEFAULT_BUSINESS_HOURS): boolean {
  const p = toLocalParts(date, cfg.utcOffsetMinutes);
  return cfg.businessDays.includes(p.dayOfWeek) && !cfg.holidays.includes(p.isoDate);
}

export function isWithinBusinessHours(date: Date, cfg: BusinessHoursConfig = DEFAULT_BUSINESS_HOURS): boolean {
  const p = toLocalParts(date, cfg.utcOffsetMinutes);
  if (!cfg.businessDays.includes(p.dayOfWeek) || cfg.holidays.includes(p.isoDate)) return false;
  const mins = p.hour * 60 + p.minute;
  return mins >= cfg.startHour * 60 && mins < cfg.endHour * 60;
}

/** Soma N horas úteis a partir de `start`, pulando noites, fins de semana e feriados. */
export function addBusinessHours(
  start: Date,
  hoursToAdd: number,
  cfg: BusinessHoursConfig = DEFAULT_BUSINESS_HOURS,
): Date {
  let remainingMinutes = Math.max(0, Math.round(hoursToAdd * 60));
  let cursor = new Date(start.getTime());
  let guard = 0;

  while (remainingMinutes > 0 && guard < 4000) {
    guard += 1;
    const p = toLocalParts(cursor, cfg.utcOffsetMinutes);
    const isWorkDay = cfg.businessDays.includes(p.dayOfWeek) && !cfg.holidays.includes(p.isoDate);

    if (!isWorkDay) {
      // Avança para o início do próximo dia às startHour:00
      const nextDay = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, cfg.startHour, 0, 0) - cfg.utcOffsetMinutes * 60_000);
      cursor = nextDay;
      continue;
    }

    const currentMins = p.hour * 60 + p.minute;
    const startMins = cfg.startHour * 60;
    const endMins = cfg.endHour * 60;

    if (currentMins < startMins) {
      cursor = fromLocalParts(p.year, p.month, p.day, cfg.startHour, 0, cfg.utcOffsetMinutes);
      continue;
    }

    if (currentMins >= endMins) {
      const nextDay = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, cfg.startHour, 0, 0) - cfg.utcOffsetMinutes * 60_000);
      cursor = nextDay;
      continue;
    }

    const availableToday = endMins - currentMins;
    if (remainingMinutes <= availableToday) {
      return new Date(cursor.getTime() + remainingMinutes * 60_000);
    }

    remainingMinutes -= availableToday;
    cursor = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, cfg.startHour, 0, 0) - cfg.utcOffsetMinutes * 60_000);
  }

  return cursor;
}

export function computeTicketSlaDeadlines(
  createdAt: Date,
  cfg: BusinessHoursConfig = DEFAULT_BUSINESS_HOURS,
): { firstResponseDueAt: string; resolutionDueAt: string } {
  return {
    firstResponseDueAt: addBusinessHours(createdAt, cfg.firstResponseBusinessHours, cfg).toISOString(),
    resolutionDueAt: addBusinessHours(createdAt, cfg.resolutionBusinessHours, cfg).toISOString(),
  };
}

export type SlaHealth = "on_track" | "at_risk" | "overdue" | "paused" | "completed";

export function evaluateTicketSla(params: {
  status: string;
  firstResponseDueAt: string;
  resolutionDueAt: string;
  firstHumanResponseAt: string | null;
  slaPausedSeconds?: number;
  now?: Date;
}): SlaHealth {
  if (params.status === "resolved" || params.status === "closed") return "completed";
  if (params.status === "awaiting_customer") return "paused";

  const nowMs = (params.now ?? new Date()).getTime();
  const pauseMs = Math.max(0, params.slaPausedSeconds ?? 0) * 1000;
  const targetDueMs =
    (params.firstHumanResponseAt
      ? new Date(params.resolutionDueAt).getTime()
      : new Date(params.firstResponseDueAt).getTime()) + pauseMs;

  if (nowMs > targetDueMs) return "overdue";
  if (targetDueMs - nowMs <= 2 * 60 * 60 * 1000) return "at_risk";
  return "on_track";
}

export function describeSupportAvailability(params: {
  onlineAgentCount: number;
  now?: Date;
  cfg?: BusinessHoursConfig;
  customHoursLabel?: string | null;
}): {
  humanAvailable: boolean;
  withinBusinessHours: boolean;
  headline: string;
  detail: string;
} {
  const cfg = params.cfg ?? DEFAULT_BUSINESS_HOURS;
  const within = isWithinBusinessHours(params.now ?? new Date(), cfg);
  const hoursText =
    params.customHoursLabel?.trim() ||
    `Seg a Sex, ${String(cfg.startHour).padStart(2, "0")}h às ${String(cfg.endHour).padStart(2, "0")}h (horário de Brasília)`;

  if (params.onlineAgentCount > 0 && within) {
    return {
      humanAvailable: true,
      withinBusinessHours: true,
      headline: "Equipe humana disponível agora",
      detail: `Atendimento em ${hoursText}. Resposta humana em até 1 dia útil.`,
    };
  }

  return {
    humanAvailable: false,
    withinBusinessHours: within,
    headline: within ? "Fila humana ocupada — abra um protocolo" : "Fora do horário comercial",
    detail: `Nosso horário de atendimento humano é ${hoursText}. Você pode abrir um ticket agora e acompanhar pelo protocolo (meta de 1ª resposta: 1 dia útil).`,
  };
}
