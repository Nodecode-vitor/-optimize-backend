import { supabase } from '../config/supabase';
import { openai } from '../config/openai';
import { CampanhaAnalise } from './analista';
import { executarAlteracao } from '../services/googleAdsService';

// ============================================================
// AGENTE 3: Otimizador de Campanhas
// Responsabilidade: gerar sugestões baseadas na análise e executar aprovações
// ============================================================

async function log(acao: string, status: 'iniciado' | 'sucesso' | 'erro', detalhes?: object, erro?: string, duracao_ms?: number) {
  await supabase.from('agent_logs').insert({
    agente: 'otimizador',
    acao,
    status,
    detalhes: detalhes || null,
    erro: erro || null,
    duracao_ms: duracao_ms || null
  });
}

interface SugestaoGerada {
  tipo: string;
  titulo: string;
  descricao: string;
  motivo: string;
  valor_atual: Record<string, unknown>;
  valor_proposto: Record<string, unknown>;
  impacto_esperado: string;
  prioridade: 'alta' | 'media' | 'baixa';
}

export async function gerarSugestoes(analises: CampanhaAnalise[]): Promise<number> {
  const inicio = Date.now();
  await log('gerar_sugestoes', 'iniciado', { campanhas: analises.length });

  let totalSugestoes = 0;

  for (const analise of analises) {
    if (!analise.problemas.length && !analise.oportunidades.length) continue;

    try {
      const prompt = `
Você é um otimizador de campanhas Google Ads. Com base na análise abaixo, gere sugestões de otimização concretas.

CAMPANHA: ${analise.nome}
STATUS: ${analise.status}

MÉTRICAS (30 dias):
- Investido: R$ ${analise.metricas_30d.custo.toFixed(2)}
- Leads: ${analise.metricas_30d.leads}
- CTR: ${analise.metricas_30d.ctr.toFixed(2)}%
- CPL: R$ ${analise.metricas_30d.cpl.toFixed(2)}

PROBLEMAS IDENTIFICADOS:
${analise.problemas.map(p => `- ${p}`).join('\n')}

OPORTUNIDADES:
${analise.oportunidades.map(o => `- ${o}`).join('\n')}

Retorne um JSON com array de sugestões:
{
  "sugestoes": [
    {
      "tipo": "orcamento|lance|pausa|reativacao|segmentacao|anuncio",
      "titulo": "título curto da sugestão",
      "descricao": "descrição detalhada do que fazer",
      "motivo": "por que essa otimização é necessária",
      "valor_atual": {"campo": "valor atual"},
      "valor_proposto": {"campo": "novo valor proposto"},
      "impacto_esperado": "ex: Redução de CPL em ~20%",
      "prioridade": "alta|media|baixa"
    }
  ]
}

Máximo 3 sugestões por campanha. Foque nas mais impactantes.
      `.trim();

      const response = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.2
      });

      const resultado = JSON.parse(response.choices[0].message.content || '{"sugestoes":[]}') as {
        sugestoes?: SugestaoGerada[];
      };

      const sugestoes = resultado.sugestoes || [];

      // Salvar sugestões no banco com status "pendente"
      for (const sug of sugestoes) {
        await supabase.from('sugestoes').insert({
          campanha_id: analise.campanha_id,
          tipo: sug.tipo,
          titulo: sug.titulo,
          descricao: sug.descricao,
          motivo: sug.motivo,
          valor_atual: sug.valor_atual,
          valor_proposto: sug.valor_proposto,
          impacto_esperado: sug.impacto_esperado,
          prioridade: sug.prioridade,
          status: 'pendente',
          gerado_por: 'otimizador'
        });

        totalSugestoes++;
      }

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await log('gerar_sugestao', 'erro', { campanha: analise.nome }, msg);
    }
  }

  await log('gerar_sugestoes', 'sucesso', { total_sugestoes: totalSugestoes }, undefined, Date.now() - inicio);

  return totalSugestoes;
}

// Executar sugestão aprovada via Google Ads API
export async function executarSugestao(sugestaoId: string): Promise<{
  sucesso: boolean;
  resultado?: unknown;
  erro?: string;
}> {
  const inicio = Date.now();

  // Buscar sugestão com dados da campanha
  const { data: sugestao, error } = await supabase
    .from('sugestoes')
    .select(`*, campanhas(campaign_id, conta_id, contas_google_ads(account_id))`)
    .eq('id', sugestaoId)
    .single();

  if (error || !sugestao) {
    return { sucesso: false, erro: `Sugestão não encontrada: ${error?.message}` };
  }

  if (sugestao.status !== 'aprovado') {
    return { sucesso: false, erro: `Sugestão não está aprovada (status: ${sugestao.status})` };
  }

  // Marcar como executando
  await supabase
    .from('sugestoes')
    .update({ status: 'executando' })
    .eq('id', sugestaoId);

  await log('executar_sugestao', 'iniciado', {
    sugestao_id: sugestaoId,
    tipo: sugestao.tipo,
    campanha: sugestao.campanha_id
  });

  try {
    const conta = sugestao.campanhas?.contas_google_ads as { account_id?: string } | undefined;
    const accountId = conta?.account_id;

    if (!accountId) throw new Error('account_id não encontrado');

    const resultado = await executarAlteracao(
      accountId,
      sugestao.tipo,
      {
        campaign_id: sugestao.campanhas?.campaign_id,
        ...sugestao.valor_proposto
      }
    );

    // Marcar como executado com sucesso
    await supabase
      .from('sugestoes')
      .update({
        status: 'executado',
        resultado_execucao: resultado,
        executed_at: new Date().toISOString()
      })
      .eq('id', sugestaoId);

    await log('executar_sugestao', 'sucesso', {
      sugestao_id: sugestaoId,
      resultado
    }, undefined, Date.now() - inicio);

    return { sucesso: true, resultado };

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);

    await supabase
      .from('sugestoes')
      .update({ status: 'erro', erro_execucao: msg })
      .eq('id', sugestaoId);

    await log('executar_sugestao', 'erro', { sugestao_id: sugestaoId }, msg, Date.now() - inicio);

    return { sucesso: false, erro: msg };
  }
}
