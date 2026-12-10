import * as Notifications from 'expo-notifications';
import type { BudgetAlert } from './db/db';
import { inr } from './format';

// Show notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted;
  } catch {
    return false;
  }
}

export function alertText(a: BudgetAlert): { title: string; body: string } {
  const pct = Math.round((a.spent / a.limit) * 100);
  if (a.level === 'over') {
    return {
      title: `${a.name} budget exceeded`,
      body: `Spent ${inr(a.spent)} of ${inr(a.limit)} this month (${pct}%).`,
    };
  }
  return {
    title: `${a.name} budget at ${pct}%`,
    body: `Spent ${inr(a.spent)} of ${inr(a.limit)} this month.`,
  };
}

// Best effort: a missing permission or an unsupported environment never breaks saving.
export async function notifyBudgetAlerts(alerts: BudgetAlert[]): Promise<void> {
  for (const a of alerts) {
    try {
      await Notifications.scheduleNotificationAsync({ content: alertText(a), trigger: null });
    } catch {
      // ignore
    }
  }
}
