import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { createServer } from 'http';
import { initSocketIO } from './socket/server';
import { requestLogger } from './middleware/requestLogger';
import authRoutes from './routes/auth';
import examRoutes from './routes/exams';
import sessionRoutes from './routes/sessions';
import telemetryRoutes from './routes/telemetry';
import reportRoutes from './routes/reports';
import evidenceRoutes from './routes/evidence';
import classroomRoutes from './routes/classrooms';
import { logger } from './utils/logger';

const app = express();
const httpServer = createServer(app);

// Initialize Socket.IO
initSocketIO(httpServer);

// Parse allowed origins — always include Electron (file://) and common dev ports
const rawOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
const allowedOrigins = [
  ...rawOrigins,
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
];

// Core Middleware
app.use(
  helmet({
    // Allow Electron / cross-origin clients to load backend resources (e.g. socket.io.js)
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: false, // CSP is handled by the Electron renderer
  })
);
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (Electron, curl, mobile apps)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      // Allow any localhost port in development
      if (process.env.NODE_ENV !== 'production' && origin.startsWith('http://localhost')) {
        return callback(null, true);
      }
      callback(new Error(`CORS policy: origin ${origin} is not allowed`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());
app.use(requestLogger);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/telemetry', telemetryRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/evidence', evidenceRoutes);
app.use('/api/classrooms', classroomRoutes);

// Root and Health check
app.get('/', (_req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>secureVision API</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b0f19; color: #e2e8f0; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 90vh; margin: 0; }
          .card { background: #151d2f; border: 1px solid #1e293b; border-radius: 16px; padding: 36px 48px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); max-width: 480px; }
          h2 { margin: 0 0 12px; color: #38bdf8; font-size: 24px; }
          p { color: #94a3b8; font-size: 15px; line-height: 1.5; margin: 0 0 24px; }
          .badge { display: inline-block; background: #064e3b; color: #34d399; padding: 4px 12px; border-radius: 9999px; font-size: 13px; font-weight: 600; margin-bottom: 20px; }
          .btn { display: inline-block; background: #2563eb; color: #ffffff; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 15px; text-decoration: none; transition: background 0.2s; }
          .btn:hover { background: #1d4ed8; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="badge">● Online</div>
          <h2>🔒 secureVision API Backend</h2>
          <p>The backend service is running and healthy on port 3001. The web interface is hosted on port 5173.</p>
          <a class="btn" href="http://localhost:5173">Open Professor Dashboard (Port 5173) &rarr;</a>
        </div>
      </body>
    </html>
  `);
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Global Error Handler
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    logger.error(`Unhandled error: ${err.message}`, { stack: err.stack });
    res.status(500).json({ error: 'Internal server error' });
  }
);

const PORT = parseInt(process.env.PORT || '3001', 10);
httpServer.listen(PORT, () => {
  logger.info(`🔒 secureVision Backend running at http://localhost:${PORT}`);
});

export default app;
