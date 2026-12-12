/**
 * Récurrence Phase 4 (D-P4-3/D-P4-4, étude AVENZA-PHASE4) : règle structurée
 * et expansion déterministe en heure murale du fuseau de la série.
 *
 * Politique DST (verrouillée à l'arbitrage) :
 * - heure locale inexistante (saut avant) ⇒ interprétation avec l'offset
 *   d'après-transition (l'horloge locale affiche l'heure décalée après le saut) ;
 * - heure locale ambiguë (saut arrière) ⇒ première occurrence (offset
 *   d'avant-transition) ;
 * - jamais d'exception ni de doublon silencieux.
 * Expansion bornée : 104 occurrences maximum par série, horizon ≤ 5 ans
 * entre le premier et le dernier départ. Aucun RRULE libre en v1.
 */
import type { RecurrenceRule, SeriesOccurrenceSlot } from "./avanza.model.js";
import { AvanzaValidationError } from "./avanza.errors.js";

export const MAX_SERIES_OCCURRENCES = 104;
const MAX_HORIZON_MS = 5 * 366 * 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

export function assertValidIanaTimezone(timezone: string): void {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
  } catch {
    throw new AvanzaValidationError(`Fuseau horaire IANA invalide : "${timezone}".`);
  }
}

/**
 * Identifiant déterministe d'occurrence (`${seriesId}:${index}`) : unicité
 * garantie par la PK de `avanza_events` (donc unicité (seriesId, index) par
 * construction) et sûr pour le routage HTTP (aucun `/` dans le segment).
 * Le `seriesId` client ne doit contenir ni `/` ni `:` (validé à la création, P4.1).
 */
export function occurrenceIdFor(seriesId: string, index: number): string {
  return `${seriesId}:${index}`;
}

interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIso: number;
}

function wallPartsIn(timeZone: string, utcMs: number): WallParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(utcMs));
  const get = (type: string): number =>
    Number.parseInt(parts.find((p) => p.type === type)?.value ?? "0", 10);
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return {
    year,
    month,
    day,
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
    weekdayIso: jsDay === 0 ? 7 : jsDay,
  };
}

function tzOffsetMs(timeZone: string, utcMs: number): number {
  const p = wallPartsIn(timeZone, utcMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

function sameWall(a: WallParts, b: Omit<WallParts, "weekdayIso">): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

/** Conversion heure murale → instant UTC avec la politique DST D-P4-4. */
function localToUtcMs(
  timeZone: string,
  wall: Omit<WallParts, "weekdayIso">,
): number {
  const wallMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const offsets = new Set([
    tzOffsetMs(timeZone, wallMs - DAY_MS),
    tzOffsetMs(timeZone, wallMs),
    tzOffsetMs(timeZone, wallMs + DAY_MS),
  ]);
  let refined = wallMs - tzOffsetMs(timeZone, wallMs);
  refined = wallMs - tzOffsetMs(timeZone, refined);
  offsets.add(tzOffsetMs(timeZone, refined));
  const valid = [...offsets]
    .map((offset) => wallMs - offset)
    .filter((candidate) => sameWall(wallPartsIn(timeZone, candidate), wall));
  if (valid.length > 0) {
    // Ambiguë (saut arrière) ⇒ première occurrence ; sinon instant unique.
    return Math.min(...valid);
  }
  // Inexistante (saut avant) ⇒ offset d'après-transition : l'heure locale
  // affichée sera décalée après le saut, jamais d'exception.
  return wallMs - tzOffsetMs(timeZone, wallMs + DAY_MS);
}

function addDays(
  date: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function wallTupleMs(wall: Omit<WallParts, "weekdayIso">): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
}

export function validateRecurrenceRule(
  rule: RecurrenceRule,
  timezone: string,
  firstStartsAtISO: string,
): void {
  assertValidIanaTimezone(timezone);
  const firstMs = new Date(firstStartsAtISO).getTime();
  if (Number.isNaN(firstMs)) {
    throw new AvanzaValidationError("firstStartsAt doit être une date ISO valide.");
  }
  if (rule.freq !== "daily" && rule.freq !== "weekly") {
    throw new AvanzaValidationError(`freq invalide : "${rule.freq}" (attendu daily | weekly).`);
  }
  if (!Number.isInteger(rule.interval) || rule.interval < 1) {
    throw new AvanzaValidationError("interval doit être un entier >= 1.");
  }
  if (rule.byWeekday !== undefined) {
    if (rule.freq === "daily") {
      throw new AvanzaValidationError("byWeekday n'est applicable qu'aux règles weekly.");
    }
    const seen = new Set<number>();
    for (const wd of rule.byWeekday) {
      if (!Number.isInteger(wd) || wd < 1 || wd > 7) {
        throw new AvanzaValidationError(`byWeekday invalide : ${wd} (attendu des entiers 1..7, lun..dim).`);
      }
      if (seen.has(wd)) {
        throw new AvanzaValidationError(`byWeekday contient le jour ${wd} en double.`);
      }
      seen.add(wd);
    }
    if (rule.byWeekday.length > 0) {
      const firstWeekday = wallPartsIn(timezone, firstMs).weekdayIso;
      if (!seen.has(firstWeekday)) {
        throw new AvanzaValidationError(
          "Le jour du premier départ doit figurer dans byWeekday.",
        );
      }
    }
  }
  if (rule.count === undefined && rule.until === undefined) {
    throw new AvanzaValidationError(
      "Règle non bornée : au moins un terminateur (count et/ou until) est requis.",
    );
  }
  if (rule.count !== undefined) {
    if (!Number.isInteger(rule.count) || rule.count < 1) {
      throw new AvanzaValidationError("count doit être un entier >= 1.");
    }
    if (rule.count > MAX_SERIES_OCCURRENCES) {
      throw new AvanzaValidationError(
        `count dépasse le plafond de ${MAX_SERIES_OCCURRENCES} occurrences par série.`,
      );
    }
  }
  if (rule.until !== undefined) {
    const untilMs = new Date(rule.until).getTime();
    if (Number.isNaN(untilMs)) {
      throw new AvanzaValidationError("until doit être une date ISO valide.");
    }
    if (untilMs < firstMs) {
      throw new AvanzaValidationError("until est antérieur au premier départ.");
    }
  }
}

/**
 * Expansion bornée de la règle en créneaux d'occurrences chronologiques.
 * La première occurrence est exactement l'instant template fourni (les
 * suivantes suivent la politique DST). Lève `AvanzaValidationError` si le
 * plafond (104) ou l'horizon (5 ans) serait dépassé — jamais de troncature
 * silencieuse.
 */
export function expandRecurrence(
  rule: RecurrenceRule,
  timezone: string,
  firstStartsAtISO: string,
  durationMinutes: number,
): SeriesOccurrenceSlot[] {
  validateRecurrenceRule(rule, timezone, firstStartsAtISO);
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new AvanzaValidationError("durationMinutes doit être un entier > 0.");
  }
  const firstMs = new Date(firstStartsAtISO).getTime();
  const firstWall = wallPartsIn(timezone, firstMs);
  const firstTuple = wallTupleMs(firstWall);
  const untilMs = rule.until ? new Date(rule.until).getTime() : undefined;
  const durationMs = durationMinutes * 60_000;
  const slots: SeriesOccurrenceSlot[] = [];

  const push = (utcMs: number): void => {
    if (slots.length >= MAX_SERIES_OCCURRENCES) {
      throw new AvanzaValidationError(
        `Expansion au-delà du plafond de ${MAX_SERIES_OCCURRENCES} occurrences par série.`,
      );
    }
    if (utcMs - firstMs > MAX_HORIZON_MS) {
      throw new AvanzaValidationError(
        "Horizon de série dépassé (5 ans maximum entre le premier et le dernier départ).",
      );
    }
    slots.push({
      index: slots.length,
      startsAt: new Date(utcMs).toISOString(),
      endsAt: new Date(utcMs + durationMs).toISOString(),
    });
  };
  const countReached = (): boolean =>
    rule.count !== undefined && slots.length >= rule.count;

  const toUtc = (wall: Omit<WallParts, "weekdayIso">): number =>
    wallTupleMs(wall) === firstTuple ? firstMs : localToUtcMs(timezone, wall);

  let stopped = false;
  if (rule.freq === "daily") {
    for (let k = 0; !stopped; k++) {
      if (countReached()) break;
      const date = addDays(firstWall, k * rule.interval);
      const utcMs = toUtc({ ...date, hour: firstWall.hour, minute: firstWall.minute, second: firstWall.second });
      if (untilMs !== undefined && utcMs > untilMs) break;
      push(utcMs);
    }
  } else {
    const weekdays = [...(rule.byWeekday?.length ? rule.byWeekday : [firstWall.weekdayIso])].sort(
      (a, b) => a - b,
    );
    const monday0 = addDays(firstWall, -(firstWall.weekdayIso - 1));
    for (let w = 0; !stopped; w++) {
      if (countReached()) break;
      for (const wd of weekdays) {
        if (countReached()) break;
        const date = addDays(monday0, w * rule.interval * 7 + (wd - 1));
        const wall = { ...date, hour: firstWall.hour, minute: firstWall.minute, second: firstWall.second };
        if (wallTupleMs(wall) < firstTuple) continue;
        const utcMs = toUtc(wall);
        if (untilMs !== undefined && utcMs > untilMs) {
          stopped = true;
          break;
        }
        push(utcMs);
      }
    }
  }

  if (slots.length === 0) {
    throw new AvanzaValidationError("La règle ne produit aucune occurrence.");
  }
  return slots;
}
