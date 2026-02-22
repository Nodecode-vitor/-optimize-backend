import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import dashboardRoutes from './routes/dashboard';
import campanhasRoutes from './routes/campanhas';
import sugestoesRoutes from './routes/sugestoes';
import agentsRoutes from './routes/agents';
import { iniciarScheduler } from './scheduler';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3200;

// Middlewares
app.use(cors({
  origin: [
    'http://localhost:5173',
    'https://optimize-agents-mvp.netlify.app'
  ],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'Optimize Backend',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Rotas
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/campanhas', campanhasRoutes);
app.use('/api/sugestoes', sugestoesRoutes);
app.use('/api/agents', agentsRoutes);

// 404
app.use((_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Erro não tratado:', err.message);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

app.listen(PORT, () => {
  console.log(`\n🚀 Optimize Backend rodando na porta ${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/health`);
  console.log(`   Dashboard: http://localhost:${PORT}/api/dashboard`);
  console.log(`   Agentes: http://localhost:${PORT}/api/agents`);

  // Iniciar sincronização automática
  iniciarScheduler();
});

export default app;
