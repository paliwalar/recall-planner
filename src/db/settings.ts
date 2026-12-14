import type { SQLiteDatabase } from 'expo-sqlite';

import { isValidDate, localDateString } from '@/scheduler/dates';

export type SettingKey = 'daily_minutes_cap' | 'reminder_time' | 'dev_today_override';

export const DEFAULT_DAILY_MINUTES_CAP = 45;

export async function getSetting(db: SQLiteDatabase, key: SettingKey): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? '';
}

export async function setSetting(db: SQLiteDatabase, key: SettingKey, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value
  );
}

/**
 * The ONE place the app gets "today" from: the developer override if one is
 * set (Settings → Developer), otherwise the device's local calendar date.
 */
export async function getToday(db: SQLiteDatabase): Promise<string> {
  const override = await getSetting(db, 'dev_today_override');
  return isValidDate(override) ? override : localDateString(new Date());
}

export async function getDailyMinutesCap(db: SQLiteDatabase): Promise<number> {
  const minutes = Number(await getSetting(db, 'daily_minutes_cap'));
  return Number.isInteger(minutes) && minutes > 0 ? minutes : DEFAULT_DAILY_MINUTES_CAP;
}
