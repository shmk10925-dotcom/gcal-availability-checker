import type { Settings, CalendarEvent, DayAvailability, TimeSlot, AvailabilityResult } from "./types";

const API_BASE = "https://www.googleapis.com/calendar/v3";

interface CalendarListEntry {
  id: string;
  primary?: boolean;
  accessRole?: string;
}

interface GoogleEvent {
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  transparency?: string;
}

async function apiFetch<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) {
    throw new Error("TOKEN_EXPIRED");
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API エラー (${res.status}): ${text}`);
  }

  return res.json();
}

async function getOwnCalendarIds(token: string): Promise<string[]> {
  const data = await apiFetch<{ items: CalendarListEntry[] }>(
    `${API_BASE}/users/me/calendarList`,
    token
  );

  // Use only the primary calendar to avoid noise from shared/subscribed calendars
  const primary = data.items.find((c) => c.primary);
  if (primary) return [primary.id];

  // Fallback: use "primary" keyword
  return ["primary"];
}

async function getEvents(
  token: string,
  calendarId: string,
  timeMin: string,
  timeMax: string
): Promise<CalendarEvent[]> {
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "2500",
  });

  const data = await apiFetch<{ items?: GoogleEvent[] }>(
    `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    token
  );

  const events: CalendarEvent[] = [];
  for (const ev of data.items ?? []) {
    // Skip all-day events
    if (!ev.start?.dateTime || !ev.end?.dateTime) continue;
    // Skip transparent events
    if (ev.transparency === "transparent") continue;

    events.push({
      start: ev.start.dateTime,
      end: ev.end.dateTime,
    });
  }
  return events;
}

function mergeIntervals(intervals: [number, number][]): [number, number][] {
  if (intervals.length === 0) return [];
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const last = merged[merged.length - 1];
    if (intervals[i][0] <= last[1]) {
      last[1] = Math.max(last[1], intervals[i][1]);
    } else {
      merged.push(intervals[i]);
    }
  }
  return merged;
}

function formatTime(h: number, m: number): string {
  return `${h}:${m.toString().padStart(2, "0")}`;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function formatDateLabel(date: Date): string {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const w = WEEKDAYS[date.getDay()];
  return `${m}/${d}（${w}）`;
}

export async function fetchAvailability(
  token: string,
  settings: Settings
): Promise<AvailabilityResult> {
  const now = new Date();
  const startDate = new Date(now);
  startDate.setDate(startDate.getDate() + settings.startDaysFromNow);
  startDate.setHours(0, 0, 0, 0);

  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + settings.numberOfDays);

  const timeMin = startDate.toISOString();
  const timeMax = endDate.toISOString();

  // Fetch only the user's own (primary) calendar
  const calendarIds = await getOwnCalendarIds(token);
  const allEventsArrays = await Promise.all(
    calendarIds.map((id) => getEvents(token, id, timeMin, timeMax))
  );
  const allEvents = allEventsArrays.flat();

  // Apply buffer and convert to intervals per day
  const bufferMs = settings.bufferMinutes * 60 * 1000;
  const blocked: [number, number][] = allEvents.map((ev) => [
    new Date(ev.start).getTime() - bufferMs,
    new Date(ev.end).getTime() + bufferMs,
  ]);
  const mergedBlocked = mergeIntervals(blocked);

  const results: DayAvailability[] = [];

  for (let i = 0; i < settings.numberOfDays; i++) {
    const day = new Date(startDate);
    day.setDate(day.getDate() + i);

    const dayStart = new Date(day);
    dayStart.setHours(settings.startHour, settings.startMinute, 0, 0);
    const dayEnd = new Date(day);
    dayEnd.setHours(settings.endHour, settings.endMinute, 0, 0);

    const dayStartMs = dayStart.getTime();
    const dayEndMs = dayEnd.getTime();

    // Find free slots by subtracting blocked intervals from [dayStart, dayEnd]
    const slots: TimeSlot[] = [];
    let cursor = dayStartMs;

    for (const [bStart, bEnd] of mergedBlocked) {
      if (bEnd <= cursor) continue;
      if (bStart >= dayEndMs) break;

      if (bStart > cursor) {
        const freeStart = Math.max(cursor, dayStartMs);
        const freeEnd = Math.min(bStart, dayEndMs);
        if (freeEnd > freeStart) {
          const s = new Date(freeStart);
          const e = new Date(freeEnd);
          slots.push({
            start: formatTime(s.getHours(), s.getMinutes()),
            end: formatTime(e.getHours(), e.getMinutes()),
          });
        }
      }
      cursor = Math.max(cursor, bEnd);
    }

    // Remaining free time after all blocked intervals
    if (cursor < dayEndMs) {
      const freeStart = Math.max(cursor, dayStartMs);
      if (freeStart < dayEndMs) {
        const s = new Date(freeStart);
        const e = new Date(dayEndMs);
        slots.push({
          start: formatTime(s.getHours(), s.getMinutes()),
          end: formatTime(e.getHours(), e.getMinutes()),
        });
      }
    }

    if (slots.length > 0) {
      results.push({
        date: day.toISOString().slice(0, 10),
        label: formatDateLabel(day),
        slots,
      });
    }
  }

  return {
    days: results,
    debug: {
      calendarCount: calendarIds.length,
      eventCount: allEvents.length,
      calendarIds,
    },
  };
}
