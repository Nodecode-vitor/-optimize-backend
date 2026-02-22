import { Router, Request, Response } from 'express';
import { supabase } from '../config/supabase';

const router = Router();

// GET /api/dashboard — KPIs + gráfico + últimas sugestões + logs
router.get('/', async (_req: Request, res: Response) => {
  try {
    const [kpisRes, chartRes, sugestoesRes, logsRes, resumoRes] = await Promise.all([
      // KPIs gerais
      supabase.from('dashboard_kpis').select('*').single(),

      // Dados do gráfico (últimos 14 dias agregados)
      supabase
        .from('metricas_diarias')
        .select('data, custo, conversoes')
        .gte('data', new Date(Date.now() - 14 * 86400000).toISOString().split('T')[0])
        .order('data', { ascending: true }),

      // Sugestões pendentes (4 para a Lídia)
      supabase
        .from('sugestoes')
        .select('*, campanhas(nome)')
        .eq('status', 'pendente')
        .order('prioridade', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(4),

      // Últimas ações dos agentes
      supabase
        .from('agent_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10),

      // Último resumo da Lídia
      supabase
        .from('resumos_lidia')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .single()
    ]);

    // Agregar gráfico por data
    const chartData: Record<string, { data: string; investimento: number; leads: number }> = {};
    for (const m of (chartRes.data || [])) {
      const d = m.data;
      if (!chartData[d]) chartData[d] = { data: d, investimento: 0, leads: 0 };
      chartData[d].investimento += Number(m.custo);
      chartData[d].leads += Number(m.conversoes);
    }

    res.json({
      kpis: kpisRes.data || {},
      chart: Object.values(chartData),
      sugestoes_pendentes: sugestoesRes.data || [],
      agent_logs: logsRes.data || [],
      ultimo_resumo_lidia: resumoRes.data || null
    });

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

export default router;
