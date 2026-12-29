/**
 * @project AncestorTree
 * @file src/lib/event-reminders.ts
 * @description Automatic Vietnamese lunar/solar giỗ and event reminder computation
 *              and idempotent in-app notification dispatch for Vercel Cron.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { parseLunarString, solarToLunar } from './lunar-calendar';
import { fetchAllRows } from './supabase-pagination';

export interface ReminderEventRow {
  id: string;
  title: string;
  event_date: string | null;
  event_lunar: string | null;
  event_type: string | null;
  person_id: string | null;
  location: string | null;
  recurring: boolean | null;
}

export interface ReminderPersonRow {
  id: string;
  display_name: string;
  death_lunar: string | null;
  is_living: boolean | null;
}

export interface ReminderProfileRow {
  user_id: string;
  role: string | null;
  is_verified: boolean | null;
  is_suspended: boolean | null;
}

export interface ComputedReminder {
  referenceId: string;
  title: string;
  body: string;
  link: string;
  type: 'event_reminder';
}

export interface DateParts {
  year: number;
  month: number;
  day: number;
  isoDate: string;
}

export interface DispatchRemindersResult {
  matched: number;
  recipients: number;
  inserted: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function getVietnamDateParts(now = new Date()): DateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? now.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? now.getUTCDate());
  return {
    year,
    month,
    day,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

export function addCalendarDays(year: number, month: number, day: number, deltaDays: number): DateParts {
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    isoDate: `${y}-${pad2(m)}-${pad2(d)}`,
  };
}

function parseSolarDate(value: string | null): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatOffsetPrefix(offset: number, subject: string): string {
  if (offset === 0) return `Hôm nay là ${subject}`;
  return `Còn ${offset} ngày nữa đến ${subject}`;
}

export function computeUpcomingReminders(input: {
  events: ReminderEventRow[];
  deceasedPeople: ReminderPersonRow[];
  now?: Date;
  leadDays?: number[];
}): ComputedReminder[] {
  const { events, deceasedPeople, now = new Date(), leadDays = [0, 3] } = input;
  const today = getVietnamDateParts(now);
  const reminders: ComputedReminder[] = [];
  const seenRefIds = new Set<string>();

  for (const offset of leadDays) {
    const target = addCalendarDays(today.year, today.month, today.day, offset);
    const targetLunar = solarToLunar(target.day, target.month, target.year, 7);
    const solarLabel = `${pad2(target.day)}/${pad2(target.month)}/${target.year}`;
    const lunarLabel = `${targetLunar.day}/${targetLunar.month} ÂL`;
    const matchedPersonIds = new Set<string>();

    for (const event of events) {
      let matches = false;

      if (event.event_lunar) {
        const parsedLunar = parseLunarString(event.event_lunar.trim());
        if (
          parsedLunar &&
          parsedLunar.day === targetLunar.day &&
          parsedLunar.month === targetLunar.month &&
          !targetLunar.leap
        ) {
          matches = true;
        }
      }

      if (!matches && event.event_date) {
        const parsedSolar = parseSolarDate(event.event_date);
        if (parsedSolar) {
          matches = event.recurring
            ? parsedSolar.month === target.month && parsedSolar.day === target.day
            : parsedSolar.year === target.year &&
              parsedSolar.month === target.month &&
              parsedSolar.day === target.day;
        }
      }

      if (!matches) continue;

      if (event.person_id) {
        matchedPersonIds.add(event.person_id);
      }

      const referenceId = `reminder:event:${event.id}:${target.isoDate}:d${offset}`;
      if (seenRefIds.has(referenceId)) continue;
      seenRefIds.add(referenceId);

      const subject = event.event_type === 'gio' ? `ngày giỗ: ${event.title}` : `sự kiện: ${event.title}`;
      const details = [`Ngày ${solarLabel} (${lunarLabel})`];
      if (event.location?.trim()) {
        details.push(`Địa điểm: ${event.location.trim()}`);
      }

      reminders.push({
        referenceId,
        title: formatOffsetPrefix(offset, subject),
        body: details.join(' • '),
        link: '/events',
        type: 'event_reminder',
      });
    }

    for (const person of deceasedPeople) {
      if (person.is_living !== false || !person.death_lunar) continue;
      if (matchedPersonIds.has(person.id)) continue;

      const parsedLunar = parseLunarString(person.death_lunar.trim());
      if (
        !parsedLunar ||
        parsedLunar.day !== targetLunar.day ||
        parsedLunar.month !== targetLunar.month ||
        targetLunar.leap
      ) {
        continue;
      }

      const referenceId = `reminder:gio:${person.id}:${target.isoDate}:d${offset}`;
      if (seenRefIds.has(referenceId)) continue;
      seenRefIds.add(referenceId);

      reminders.push({
        referenceId,
        title: formatOffsetPrefix(offset, `ngày giỗ ${person.display_name}`),
        body: `Ngày ${solarLabel} (${lunarLabel})`,
        link: '/events',
        type: 'event_reminder',
      });
    }
  }

  return reminders;
}

interface NotificationClient {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: string[]) => PromiseLike<{
        data: { user_id: string; reference_id: string | null }[] | null;
        error: { message: string } | null;
      }>;
    };
    insert: (rows: Record<string, unknown>[]) => PromiseLike<{
      error: { message: string } | null;
    }>;
  };
}

export async function dispatchEventReminders(
  supabase: unknown,
  now = new Date()
): Promise<DispatchRemindersResult> {
  const [events, deceasedPeople, profiles] = await Promise.all([
    fetchAllRows<ReminderEventRow>(
      supabase,
      'events',
      'id, title, event_date, event_lunar, event_type, person_id, location, recurring',
      { orderBy: 'id' }
    ),
    fetchAllRows<ReminderPersonRow>(
      supabase,
      'people',
      'id, display_name, death_lunar, is_living',
      {
        orderBy: 'id',
        filter: (q) => {
          const query = q as { eq?: (c: string, v: unknown) => typeof q };
          return typeof query.eq === 'function' ? query.eq('is_living', false) : q;
        },
      }
    ),
    fetchAllRows<ReminderProfileRow>(
      supabase,
      'profiles',
      'user_id, role, is_verified, is_suspended',
      { orderBy: 'user_id' }
    ),
  ]);

  const reminders = computeUpcomingReminders({ events, deceasedPeople, now, leadDays: [0, 3] });
  const recipients = profiles
    .filter(
      (p) =>
        Boolean(p.user_id) &&
        !p.is_suspended &&
        (p.is_verified === true || p.role === 'admin' || p.role === 'editor')
    )
    .map((p) => p.user_id);

  if (reminders.length === 0 || recipients.length === 0) {
    return { matched: reminders.length, recipients: recipients.length, inserted: 0 };
  }

  const db = supabase as NotificationClient;
  const refIds = reminders.map((r) => r.referenceId);
  const existingKeys = new Set<string>();

  const REF_CHUNK = 100;
  for (let i = 0; i < refIds.length; i += REF_CHUNK) {
    const chunk = refIds.slice(i, i + REF_CHUNK);
    const { data, error } = await db
      .from('notifications')
      .select('user_id, reference_id')
      .in('reference_id', chunk);
    if (error) throw error;
    for (const row of data ?? []) {
      if (row.reference_id) {
        existingKeys.add(`${row.user_id}::${row.reference_id}`);
      }
    }
  }

  const toInsert: Record<string, unknown>[] = [];
  for (const reminder of reminders) {
    for (const userId of recipients) {
      const key = `${userId}::${reminder.referenceId}`;
      if (existingKeys.has(key)) continue;
      toInsert.push({
        user_id: userId,
        type: reminder.type,
        title: reminder.title,
        body: reminder.body,
        link: reminder.link,
        reference_id: reminder.referenceId,
        is_read: false,
      });
    }
  }

  const INSERT_BATCH = 500;
  let inserted = 0;
  for (let i = 0; i < toInsert.length; i += INSERT_BATCH) {
    const batch = toInsert.slice(i, i + INSERT_BATCH);
    const { error } = await db.from('notifications').insert(batch);
    if (error) throw error;
    inserted += batch.length;
  }

  return {
    matched: reminders.length,
    recipients: recipients.length,
    inserted,
  };
}
