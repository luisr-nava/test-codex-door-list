export const initialEventTimeZone = "America/Argentina/Buenos_Aires";

export function formatEventDateTime(
  value: string,
  timeZone: string,
  dateStyle: "full" | "medium" = "full",
) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle,
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

export function createEventTimeFormatter(timeZone: string) {
  if (timeZone !== "UTC" && !/^[a-z][\w.+-]*(\/[\w.+-]+)+$/i.test(timeZone)) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
}

function formatWallTime(timestamp: number, formatter: Intl.DateTimeFormat) {
  const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function toLocalDateTime(value: string | null, formatter: Intl.DateTimeFormat) {
  return value ? formatWallTime(Date.parse(value), formatter) : "";
}

export function getEventTimeChoices(value: string, formatter: Intl.DateTimeFormat) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const wallTime = Date.parse(`${value}Z`);
  if (!Number.isFinite(wallTime)) return [];

  // Collect offsets on both sides of nearby transitions and round-trip each candidate.
  const hour = 3_600_000;
  const candidates = new Set<number>();
  for (let offsetHours = -36; offsetHours <= 36; offsetHours += 6) {
    const sample = wallTime + offsetHours * hour;
    const offset = Date.parse(`${formatWallTime(sample, formatter)}Z`) - sample;
    const candidate = wallTime - offset;
    if (formatWallTime(candidate, formatter) === value) candidates.add(candidate);
  }
  return [...candidates].sort((a, b) => a - b).map((candidate) => new Date(candidate).toISOString());
}
