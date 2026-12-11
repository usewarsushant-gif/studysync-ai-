import 'dotenv/config';
import path from 'path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth } from './server/middleware/auth.ts';
import { rateLimit } from './server/middleware/rateLimit.ts';
import authAndUsersRouter from './server/routes/authAndUsers.ts';
import documentsAndRagRouter from './server/routes/documentsAndRag.ts';
import quizzesAndPlansRouter from './server/routes/quizzesAndPlans.ts';
import tasksAndAnalyticsRouter from './server/routes/tasksAndAnalytics.ts';
import facultyAndAdminRouter from './server/routes/facultyAndAdmin.ts';
import automationRouter from './server/routes/automation.ts';
import codingAndVoiceRouter from './server/routes/codingAndVoice.ts';
import careerAndAttendanceRouter from './server/routes/careerAndAttendance.ts';
import gamificationAndExamRouter from './server/routes/gamificationAndExam.ts';
import learningTwinRouter from './server/routes/learningTwin.ts';
import docsRouter from './server/routes/docs.ts';
import { startBackgroundScheduler } from './server/workers/automationScheduler.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Public endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'StudySync AI API',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', docsRouter);

  // Protected REST API routes (Firebase Auth + PostgreSQL RBAC + Rate Limiting)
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

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  startBackgroundScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudySync AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudySync AI server:', err);
  process.exit(1);
});
