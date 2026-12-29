/**
 * @project AncestorTree
 * @file src/lib/__tests__/event-reminders.test.ts
 * @description Unit tests for Vietnamese lunar/solar giỗ and event reminder matching
 *              and idempotent notification dispatch.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { describe, it, expect, vi } from 'vitest';
import {
  addCalendarDays,
  computeUpcomingReminders,
  dispatchEventReminders,
  getVietnamDateParts,
} from '@/lib/event-reminders';
import { solarToLunar } from '@/lib/lunar-calendar';

describe('getVietnamDateParts & addCalendarDays', () => {
  it('converts UTC timestamp near midnight to Asia/Ho_Chi_Minh date', () => {
    // 2026-05-10T18:30:00Z is 2026-05-11 01:30 in Vietnam (UTC+7)
    const parts = getVietnamDateParts(new Date('2026-05-10T18:30:00Z'));
    expect(parts.isoDate).toBe('2026-05-11');
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(5);
    expect(parts.day).toBe(11);
  });

  it('adds calendar days across month boundaries', () => {
    expect(addCalendarDays(2026, 1, 30, 3).isoDate).toBe('2026-02-02');
  });
});

describe('computeUpcomingReminders', () => {
  it('matches one-time solar events, recurring solar events, lunar events, and deduplicates death_lunar', () => {
    const now = new Date('2026-05-10T02:00:00Z'); // 2026-05-10 VN time
    const todayLunar = solarToLunar(10, 5, 2026, 7);
    const plus3 = addCalendarDays(2026, 5, 10, 3);
    const plus3Lunar = solarToLunar(plus3.day, plus3.month, plus3.year, 7);

    const reminders = computeUpcomingReminders({
      now,
      leadDays: [0, 3],
      events: [
        {
          id: 'ev-one-time',
          title: 'Họp họ đầu năm',
          event_date: '2026-05-10',
          event_lunar: null,
          event_type: 'hop_ho',
          person_id: null,
          location: 'Nhà thờ họ',
          recurring: false,
        },
        {
          id: 'ev-recurring',
          title: 'Lễ kỷ niệm',
          event_date: '2020-05-13',
          event_lunar: null,
          event_type: 'le_tet',
          person_id: null,
          location: null,
          recurring: true,
        },
        {
          id: 'ev-lunar-gio',
          title: 'Cụ Nguyễn Văn A',
          event_date: null,
          event_lunar: `${todayLunar.day}/${todayLunar.month}`,
          event_type: 'gio',
          person_id: 'person-linked',
          location: 'Từ đường',
          recurring: true,
        },
      ],
      deceasedPeople: [
        {
          id: 'person-linked',
          display_name: 'Cụ Nguyễn Văn A',
          death_lunar: `${todayLunar.day}/${todayLunar.month}`,
          is_living: false,
        },
        {
          id: 'person-unlinked-plus3',
          display_name: 'Cụ Trần Thị B',
          death_lunar: `${plus3Lunar.day}/${plus3Lunar.month}`,
          is_living: false,
        },
        {
          id: 'person-living',
          display_name: 'Anh C',
          death_lunar: `${todayLunar.day}/${todayLunar.month}`,
          is_living: true,
        },
      ],
    });

    const refIds = reminders.map((r) => r.referenceId);
    expect(refIds).toContain('reminder:event:ev-one-time:2026-05-10:d0');
    expect(refIds).toContain('reminder:event:ev-recurring:2026-05-13:d3');
    expect(refIds).toContain('reminder:event:ev-lunar-gio:2026-05-10:d0');
    expect(refIds).toContain(`reminder:gio:person-unlinked-plus3:${plus3.isoDate}:d3`);
    // Deduplicated because ev-lunar-gio already references person-linked
    expect(refIds).not.toContain('reminder:gio:person-linked:2026-05-10:d0');
    // Living person excluded
    expect(refIds).not.toContain('reminder:gio:person-living:2026-05-10:d0');

    const gioPlus3 = reminders.find((r) => r.referenceId.includes('person-unlinked-plus3'));
    expect(gioPlus3?.title).toContain('Còn 3 ngày nữa');
    expect(gioPlus3?.title).toContain('Cụ Trần Thị B');
  });
});

describe('dispatchEventReminders', () => {
  it('skips suspended/unverified users and deduplicates existing notifications', async () => {
    const insertedRows: Record<string, unknown>[] = [];
    const insertSpy = vi.fn(async (rows: Record<string, unknown>[]) => {
      insertedRows.push(...rows);
      return { error: null };
    });

    const fakeSupabase = {
      from: (table: string) => {
        if (table === 'events') {
          return {
            select: () => ({
              order: () => ({
                range: async () => ({
                  data: [
                    {
                      id: 'ev-1',
                      title: 'Giỗ tổ',
                      event_date: '2026-05-10',
                      event_lunar: null,
                      event_type: 'gio',
                      person_id: null,
                      location: null,
                      recurring: false,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'people') {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  range: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: () => ({
              order: () => ({
                range: async () => ({
                  data: [
                    { user_id: 'u-verified', role: 'viewer', is_verified: true, is_suspended: false },
                    { user_id: 'u-admin', role: 'admin', is_verified: false, is_suspended: false },
                    { user_id: 'u-pending', role: 'viewer', is_verified: false, is_suspended: false },
                    { user_id: 'u-suspended', role: 'admin', is_verified: true, is_suspended: true },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'notifications') {
          return {
            select: () => ({
              in: async () => ({
                data: [
                  {
                    user_id: 'u-verified',
                    reference_id: 'reminder:event:ev-1:2026-05-10:d0',
                  },
                ],
                error: null,
              }),
            }),
            insert: insertSpy,
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const result = await dispatchEventReminders(fakeSupabase, new Date('2026-05-10T02:00:00Z'));
    expect(result).toEqual({ matched: 1, recipients: 2, inserted: 1 });
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]?.user_id).toBe('u-admin');
    expect(insertedRows[0]?.reference_id).toBe('reminder:event:ev-1:2026-05-10:d0');
  });
});
