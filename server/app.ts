import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { requireAuth } from './middleware/auth.ts';
import { rateLimit } from './middleware/rateLimit.ts';
import authAndUsersRouter from './routes/authAndUsers.ts';
import documentsAndRagRouter from './routes/documentsAndRag.ts';
import quizzesAndPlansRouter from './routes/quizzesAndPlans.ts';
import tasksAndAnalyticsRouter from './routes/tasksAndAnalytics.ts';
import facultyAndAdminRouter from './routes/facultyAndAdmin.ts';
import automationRouter from './routes/automation.ts';
import codingAndVoiceRouter from './routes/codingAndVoice.ts';
import careerAndAttendanceRouter from './routes/careerAndAttendance.ts';
import gamificationAndExamRouter from './routes/gamificationAndExam.ts';
import learningTwinRouter from './routes/learningTwin.ts';
import docsRouter from './routes/docs.ts';
import guestAiRouter from './routes/guestAi.ts';
import { isDatabaseConfigured } from '../src/db/index.ts';

export function createApiApp(): Express {
  const app = express();

  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  // Public endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'StudySync AI API',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      databaseConfigured: isDatabaseConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', docsRouter);
  app.use('/api/guest-ai', guestAiRouter);

  // Guest Workspace & Rate-Limited REST API routes
  app.use('/api', requireAuth, rateLimit(120, 60_000), authAndUsersRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), documentsAndRagRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), quizzesAndPlansRouter);
  app.use('/api', requireAuth, rateLimit(120, 60_000), tasksAndAnalyticsRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), facultyAndAdminRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), automationRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), codingAndVoiceRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), careerAndAttendanceRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), gamificationAndExamRouter);
  app.use('/api', requireAuth, rateLimit(60, 60_000), learningTwinRouter);

  // Unknown API endpoint handler
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // API-scoped error handler (also covers serverless handlers)
  app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API server error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
