// Notifications on the web: there are none. Metro loads this file for the web build and
// notifications.ts for iOS and Android, so expo-notifications (which only warns on the
// web) isn't loaded there at all. Same functions, doing nothing, as the phone version
// already did on the web.

import type * as Phone from './notifications';

export const ensurePermission: typeof Phone.ensurePermission = async () => false;
export const rescheduleNudges: typeof Phone.rescheduleNudges = async () => {};
export const reschedulePlanReminder: typeof Phone.reschedulePlanReminder = async () => {};
export const rescheduleCookReminders: typeof Phone.rescheduleCookReminders = async () => {};
export const useNotificationTaps: typeof Phone.useNotificationTaps = () => {};
