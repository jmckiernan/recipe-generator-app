// The nightly "use it up" nudge (feature #4).
//
// Local notifications are fixed when scheduled, so instead of one repeating
// notification with stale text, we schedule the next 7 days individually,
// each listing what will be inside the user's X-day window on that day.
// We re-run this whenever the inventory or settings change.
//
// Also the weekly "plan next week" reminder (feature 9), scheduled the same way:
// the next one carries this week's numbers, the few after it a general message,
// and all of them are rescheduled whenever the app opens or the food or plan changes.

import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import type { InventoryItem, Profile } from './domain/types';
import { expiringItems } from './domain/matcher';
import { GENERIC_REMINDER, nextReminderTimes, type PlanReminderSettings } from './domain/planReminder';
import { COOK_REMINDER_PREFIX, diffCookReminders, type CookReminder } from './domain/mealCooks';
import { t } from './i18n';

/** Weekly plan reminders have ids starting with this; the nightly nudges never do. */
const PLAN_ID = 'plan-reminder-';
/** How many weeks ahead to schedule, in case the app isn't opened for a while. */
const PLAN_WEEKS = 6;

async function cancelWhere(match: (id: string) => boolean): Promise<void> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(all.filter((n) => match(n.identifier)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

/** Text for one day's nudge, or null if nothing is in the window. */
export function nudgeText(
  inventory: InventoryItem[],
  warnDays: number,
  on: Date,
): { title: string; body: string } | null {
  const items = expiringItems(inventory, warnDays, on);
  if (!items.length) return null;
  const names = items.slice(0, 4).map((i) => i.name).join(', ');
  const all = items.length > 4 ? t('plan.nudge.andMore', { names, count: items.length - 4 }) : names;
  return {
    title: items.length === 1 ? t('plan.nudge.titleOne') : t('plan.nudge.titleMany', { count: items.length }),
    body: t('plan.nudge.body', { names: all, count: items.length }),
  };
}

export async function rescheduleNudges(inventory: InventoryItem[], profile: Profile): Promise<void> {
  if (Platform.OS === 'web') return;
  // Only our own: the weekly plan reminder and cook reminders are scheduled separately.
  await cancelWhere((id) => !id.startsWith(PLAN_ID) && !id.startsWith(COOK_REMINDER_PREFIX));
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('nudges', {
      name: t('plan.nudge.channel'),
      importance: AndroidImportance.DEFAULT,
    });
  }

  const now = new Date();
  for (let d = 0; d < 7; d++) {
    const at = new Date(now);
    at.setDate(now.getDate() + d);
    at.setHours(profile.notifyHour, profile.notifyMinute, 0, 0);
    if (at <= now) continue;
    const text = nudgeText(inventory, profile.expiryWarnDays, at);
    if (!text) continue;
    await Notifications.scheduleNotificationAsync({
      content: { ...text, data: { url: '/' } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        channelId: 'nudges',
      },
    });
  }
}

/**
 * Weekly "plan next week" reminders. `textFor(at)` gives the text for the next one,
 * worked out from the food you have now (null = use the general message).
 */
export async function reschedulePlanReminder(
  settings: PlanReminderSettings,
  textFor: (at: Date) => { title: string; body: string } | null,
): Promise<void> {
  if (Platform.OS === 'web') return;
  await cancelWhere((id) => id.startsWith(PLAN_ID));
  if (!settings.on) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('plan', {
      name: t('plan.reminder.settingsTitle'),
      importance: AndroidImportance.DEFAULT,
    });
  }

  const times = nextReminderTimes(settings, new Date(), PLAN_WEEKS);
  for (const [i, at] of times.entries()) {
    const text = (i === 0 ? textFor(at) : null) ?? GENERIC_REMINDER;
    await Notifications.scheduleNotificationAsync({
      identifier: `${PLAN_ID}${i}`,
      content: { ...text, data: { url: '/plan' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'plan' },
    });
  }
}

/**
 * "You're cooking … tomorrow" reminders (ids start with cook-reminder-). Only those
 * ids are touched: unchanged ones stay, changed or no-longer-wanted ones are cancelled.
 */
export async function rescheduleCookReminders(desired: CookReminder[]): Promise<void> {
  if (Platform.OS === 'web') return;
  const all = await Notifications.getAllScheduledNotificationsAsync();
  const perm = await Notifications.getPermissionsAsync();
  const { cancel, schedule } = diffCookReminders(
    all.map((n) => ({
      id: n.identifier,
      title: n.content.title,
      body: n.content.body,
      at: typeof n.content.data?.at === 'string' ? n.content.data.at : null,
    })),
    perm.granted ? desired : [],
  );
  await Promise.all(cancel.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
  if (!schedule.length) return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('cook', {
      name: t('plan.cookReminder.title'),
      importance: AndroidImportance.DEFAULT,
    });
  }
  for (const r of schedule) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, data: { url: '/plan', at: r.at.toISOString(), date: r.date } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: 'cook' },
    });
  }
}

const useLastResponse: () => Notifications.NotificationResponse | null | undefined =
  Platform.OS === 'web' ? () => null : Notifications.useLastNotificationResponse;

/** Tapping a reminder opens the screen it's about (data.url). Phones only. */
export function useNotificationTaps(): void {
  const last = useLastResponse();
  useEffect(() => {
    if (!last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = last.notification.request.content.data?.url;
    if (typeof url !== 'string') return;
    Notifications.clearLastNotificationResponse();
    // Let the navigator mount before navigating on a cold start.
    setTimeout(() => router.push(url as Href), 0);
  }, [last]);
}
