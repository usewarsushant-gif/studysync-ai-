import cron from 'node-cron';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { users } from '../../src/db/schema.ts';
import { runScheduledAutomationCycleForUser } from '../services/automationEngine.ts';

export async function runAutomationForUser(userId: number): Promise<{ createdCount: number }> {
  const result = await runScheduledAutomationCycleForUser(userId);
  return { createdCount: result.completed };
}

let schedulerStarted = false;

export function startBackgroundScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Run every 6 hours automatically in the background
  cron.schedule('0 */6 * * *', async () => {
    try {
      const activeUsers = await db.select({ id: users.id }).from(users).where(eq(users.isActive, true));
      for (const u of activeUsers) {
        await runScheduledAutomationCycleForUser(u.id);
      }
    } catch (err) {
      console.error('Background automation scheduler error:', err);
    }
  });
}
