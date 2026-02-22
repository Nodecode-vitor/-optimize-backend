import { Router, Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { executarDataPuller } from '../agents/dataPuller';
import { executarAnalista } from '../agents/analista';
import { gerarSugestoes } from '../agents/otimizador';
import { gerarResumo, chatLidia } from '../agents/lidia';

const router = Router();

// POST /api/agents/data-puller/run — sincronizar dados do Google Ads
router.post('/data-puller/run', async (_req: Request, res: Response) => {
  try {
    const resultado = await executarDataPuller();
    res.json({ sucesso: true, resultado });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/data-puller/push — receber dados do Google Ads vindos de máquina local
// Usado quando o IP da VPS é bloqueado pelo Google (datacenter IP restriction)
router.post('/data-puller/push', async (req: Request, res: Response) => {
  try {
    const { contas } = req.body as {
      contas: Array<{
        account_id: string;
        nome: string;
        campanhas: Array<{
          campaign_id: string;
          campaign_name: string;
          campaign_status: string;
          campaign_type: string;
          budget_amount_micros: number;
          impressions: number;
          clicks: number;
          cost_micros: number;
          conversions: number;
          conversion_value: number;
          metricas_diarias?: Array<{
            date: string;
            impressions: number;
            clicks: number;
            cost_micros: number;
            conversions: number;
            conversion_value: number;
          }>;
        }>;
      }>;
    };

    if (!contas?.length) {
      res.status(400).json({ erro: 'Campo "contas" é obrigatório e deve ter ao menos uma conta' });
      return;
    }

    let campanhas_salvas = 0;
    let metricas_salvas = 0;
    const erros: string[] = [];

    for (const conta of contas) {
      // Upsert da conta
      const { data: contaSalva, error: errConta } = await supabase
        .from('contas_google_ads')
        .upsert({ account_id: conta.account_id, nome: conta.nome, mcc_id: '446-904-6678', ativo: true }, { onConflict: 'account_id' })
        .select('id').single();

      if (errConta || !contaSalva) { erros.push(`Conta ${conta.account_id}: ${errConta?.message}`); continue; }

      for (const camp of (conta.campanhas || [])) {
        const { data: campSalva, error: errCamp } = await supabase
          .from('campanhas')
          .upsert({
            conta_id: contaSalva.id,
            campaign_id: camp.campaign_id,
            nome: camp.campaign_name,
            status: camp.campaign_status,
            tipo: camp.campaign_type,
            orcamento_diario: camp.budget_amount_micros / 1_000_000,
            ultimo_sync: new Date().toISOString()
          }, { onConflict: 'conta_id,campaign_id' })
          .select('id').single();

        if (errCamp || !campSalva) { erros.push(`Campanha ${camp.campaign_name}: ${errCamp?.message}`); continue; }
        campanhas_salvas++;

        for (const m of (camp.metricas_diarias || [])) {
          if (!m.date) continue;
          const custo = m.cost_micros / 1_000_000;
          await supabase.from('metricas_diarias').upsert({
            campanha_id: campSalva.id,
            data: m.date,
            impressoes: m.impressions,
            cliques: m.clicks,
            custo,
            conversoes: m.conversions,
            valor_conv: m.conversion_value,
            ctr: m.impressions > 0 ? m.clicks / m.impressions : 0,
            cpc: m.clicks > 0 ? custo / m.clicks : 0,
            cpl: m.conversions > 0 ? custo / m.conversions : 0
          }, { onConflict: 'campanha_id,data' });
          metricas_salvas++;
        }
      }

      await supabase.from('contas_google_ads').update({ ultimo_sync: new Date().toISOString() }).eq('id', contaSalva.id);
    }

    await supabase.from('agent_logs').insert({
      agente: 'data_puller', acao: 'push_local', status: erros.length ? 'erro' : 'sucesso',
      detalhes: { contas: contas.length, campanhas_salvas, metricas_salvas, erros }
    });

    res.json({ sucesso: true, resultado: { contas_processadas: contas.length, campanhas_salvas, metricas_salvas, erros } });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/analista/run — executar análise de performance
router.post('/analista/run', async (_req: Request, res: Response) => {
  try {
    const resultado = await executarAnalista();
    res.json({ sucesso: true, resultado });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/otimizador/run — gerar sugestões baseadas na análise
router.post('/otimizador/run', async (_req: Request, res: Response) => {
  try {
    // Roda analista primeiro para ter análises frescas
    const analises = await executarAnalista();
    const totalSugestoes = await gerarSugestoes(analises.analises);
    res.json({ sucesso: true, resultado: { campanhas_analisadas: analises.campanhas_analisadas, sugestoes_geradas: totalSugestoes } });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/lidia/resumo — gerar resumo executivo
router.post('/lidia/resumo', async (_req: Request, res: Response) => {
  try {
    const resumo = await gerarResumo();
    res.json({ sucesso: true, resumo });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/lidia/chat — chat com Lídia
router.post('/lidia/chat', async (req: Request, res: Response) => {
  try {
    const { mensagem, historico } = req.body as {
      mensagem?: string;
      historico?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!mensagem) {
      res.status(400).json({ error: 'mensagem é obrigatória' });
      return;
    }

    const resposta = await chatLidia(mensagem, historico || []);
    res.json({ resposta });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/agents/ciclo-completo — roda tudo em sequência
router.post('/ciclo-completo', async (_req: Request, res: Response) => {
  try {
    const log: string[] = [];

    log.push('1. Iniciando Data Puller...');
    const dataPullerResult = await executarDataPuller();
    log.push(`   ✓ ${dataPullerResult.campanhas_sincronizadas} campanhas sincronizadas`);

    log.push('2. Executando Analista...');
    const analistaResult = await executarAnalista();
    log.push(`   ✓ ${analistaResult.campanhas_analisadas} campanhas analisadas`);

    log.push('3. Gerando Sugestões (Otimizador)...');
    const totalSugestoes = await gerarSugestoes(analistaResult.analises);
    log.push(`   ✓ ${totalSugestoes} sugestões geradas`);

    log.push('4. Gerando Resumo da Lídia...');
    const resumo = await gerarResumo();
    log.push(`   ✓ Resumo gerado`);

    res.json({
      sucesso: true,
      log,
      resultado: {
        data_puller: dataPullerResult,
        analista: { campanhas_analisadas: analistaResult.campanhas_analisadas },
        otimizador: { sugestoes_geradas: totalSugestoes },
        lidia: { resumo_id: resumo.resumo_id }
      }
    });
  } catch (err) {
    res.status(500).json({ sucesso: false, erro: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/agents/logs — histórico de logs dos agentes
router.get('/logs', async (req: Request, res: Response) => {
  try {
    const agente = req.query.agente as string | undefined;
    const limit = Number(req.query.limit || 50);

    let query = supabase
      .from('agent_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (agente) query = query.eq('agente', agente);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    res.json({ logs: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
