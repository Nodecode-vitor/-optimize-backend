import { supabase } from '../config/supabase';
import { openai } from '../config/openai';

// ============================================================
// AGENTE 2: Analista de Performance
// Responsabilidade: analisar métricas e identificar padrões
// ============================================================

async function log(acao: string, status: 'iniciado' | 'sucesso' | 'erro', detalhes?: object, erro?: string, duracao_ms?: number) {
  await supabase.from('agent_logs').insert({
    agente: 'analista',
    acao,
    status,
    detalhes: detalhes || null,
    erro: erro || null,
    duracao_ms: duracao_ms || null
  });
}

interface AnaliseResultado {
  campanhas_analisadas: number;
  problemas_encontrados: number;
  oportunidades_encontradas: number;
  analises: CampanhaAnalise[];
}

export interface CampanhaAnalise {
  campanha_id: string;
  campaign_id_google: string;
  nome: string;
  status: string;
  metricas_30d: {
    custo: number;
    cliques: number;
    impressoes: number;
    leads: number;
    ctr: number;
    cpl: number;
    cpc: number;
  };
  analise_ia: string;
  problemas: string[];
  oportunidades: string[];
  prioridade_otimizacao: 'alta' | 'media' | 'baixa';
}

export async function executarAnalista(): Promise<AnaliseResultado> {
  const inicio = Date.now();
  await log('analise_performance', 'iniciado');

  const resultado: AnaliseResultado = {
    campanhas_analisadas: 0,
    problemas_encontrados: 0,
    oportunidades_encontradas: 0,
    analises: []
  };

  try {
    // Buscar campanhas com métricas dos últimos 30 dias
    const { data: campanhas, error } = await supabase
      .from('campanhas_resumo')
      .select('*')
      .neq('status', 'REMOVED');

    if (error) throw new Error(`Erro ao buscar campanhas: ${error.message}`);
    if (!campanhas?.length) {
      await log('analise_performance', 'sucesso', { mensagem: 'Nenhuma campanha para analisar' });
      return resultado;
    }

    // Buscar médias gerais para benchmark
    const { data: kpis } = await supabase.from('dashboard_kpis').select('*').single();

    const benchmark = {
      ctr_medio: Number(kpis?.ctr_medio || 0),
      cpl_medio: Number(kpis?.cpl_medio || 0)
    };

    // Analisar cada campanha com IA
    for (const campanha of campanhas) {
      try {
        const metricasTexto = `
Campanha: ${campanha.nome}
Status: ${campanha.status}
Tipo: ${campanha.tipo || 'Não identificado'}
Orçamento diário: R$ ${Number(campanha.orcamento_diario).toFixed(2)}
Período: últimos 30 dias

MÉTRICAS:
- Investido: R$ ${Number(campanha.investido).toFixed(2)}
- Impressões: ${Number(campanha.impressoes).toLocaleString('pt-BR')}
- Cliques: ${Number(campanha.cliques).toLocaleString('pt-BR')}
- Leads/Conversões: ${Number(campanha.leads)}
- CTR: ${(Number(campanha.ctr)).toFixed(2)}%
- CPL (Custo por Lead): R$ ${Number(campanha.cpl).toFixed(2)}

BENCHMARK (média geral das campanhas):
- CTR médio: ${benchmark.ctr_medio.toFixed(2)}%
- CPL médio: R$ ${benchmark.cpl_medio.toFixed(2)}
        `.trim();

        const response = await openai.chat.completions.create({
          model: 'gpt-4o',
          messages: [
            {
              role: 'system',
              content: `Você é um analista especialista em Google Ads. Analise os dados de performance de uma campanha e retorne um JSON com:
{
  "analise": "análise em 2-3 frases objetivas",
  "problemas": ["lista de problemas identificados"],
  "oportunidades": ["lista de oportunidades de melhoria"],
  "prioridade": "alta|media|baixa"
}

Critérios de prioridade:
- ALTA: CTR < 1% ou CPL > 2x a média ou campanha ativa com 0 conversões
- MEDIA: CPL entre 1x e 2x a média ou CTR abaixo da média
- BAIXA: Performance adequada, ajustes finos

Seja direto e específico. Cada problema/oportunidade deve ser acionável.`
            },
            {
              role: 'user',
              content: metricasTexto
            }
          ],
          response_format: { type: 'json_object' },
          temperature: 0.3
        });

        const iaAnalise = JSON.parse(response.choices[0].message.content || '{}') as {
          analise?: string;
          problemas?: string[];
          oportunidades?: string[];
          prioridade?: 'alta' | 'media' | 'baixa';
        };

        const analise: CampanhaAnalise = {
          campanha_id: campanha.id,
          campaign_id_google: campanha.campaign_id,
          nome: campanha.nome,
          status: campanha.status,
          metricas_30d: {
            custo: Number(campanha.investido),
            cliques: Number(campanha.cliques),
            impressoes: Number(campanha.impressoes),
            leads: Number(campanha.leads),
            ctr: Number(campanha.ctr),
            cpl: Number(campanha.cpl),
            cpc: Number(campanha.cliques) > 0
              ? Number(campanha.investido) / Number(campanha.cliques)
              : 0
          },
          analise_ia: iaAnalise.analise || '',
          problemas: iaAnalise.problemas || [],
          oportunidades: iaAnalise.oportunidades || [],
          prioridade_otimizacao: iaAnalise.prioridade || 'media'
        };

        resultado.analises.push(analise);
        resultado.campanhas_analisadas++;
        resultado.problemas_encontrados += analise.problemas.length;
        resultado.oportunidades_encontradas += analise.oportunidades.length;

      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await log('analisar_campanha', 'erro', { campanha: campanha.nome }, msg);
      }
    }

    const duracao = Date.now() - inicio;
    await log('analise_performance', 'sucesso', {
      campanhas_analisadas: resultado.campanhas_analisadas,
      problemas: resultado.problemas_encontrados,
      oportunidades: resultado.oportunidades_encontradas
    }, undefined, duracao);

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await log('analise_performance', 'erro', {}, msg, Date.now() - inicio);
    throw err;
  }

  return resultado;
}
