import fs from 'fs';
import path from 'path';
import { supabase } from '../config/supabase';
import { openai } from '../config/openai';

// Lê o prompt da Lídia do arquivo externo (editável sem redeploy)
function lerPromptLidia(): string {
  const promptPath = path.join(process.cwd(), 'prompts', 'lidia.md');
  try {
    return fs.readFileSync(promptPath, 'utf-8');
  } catch {
    return 'Você é Lídia, assistente especializada em Google Ads do Grupo Optimize. Seja direta e use dados reais.';
  }
}

// ============================================================
// AGENTE 4: Lídia — Orquestradora e Resumo Executivo
// Responsabilidade: visão geral da situação, resumos para o gestor
// e orquestração do ciclo completo dos agentes
// ============================================================

async function log(acao: string, status: 'iniciado' | 'sucesso' | 'erro', detalhes?: object, erro?: string, duracao_ms?: number) {
  await supabase.from('agent_logs').insert({
    agente: 'lidia',
    acao,
    status,
    detalhes: detalhes || null,
    erro: erro || null,
    duracao_ms: duracao_ms || null
  });
}

export async function gerarResumo(): Promise<{
  resumo_id: string;
  resumo_geral: string;
  insights: string[];
  alertas: string[];
}> {
  const inicio = Date.now();
  await log('gerar_resumo', 'iniciado');

  // Buscar KPIs atuais
  const { data: kpis } = await supabase.from('dashboard_kpis').select('*').single();

  // Buscar sugestões pendentes
  const { data: sugestoesPendentes, count: totalPendentes } = await supabase
    .from('sugestoes')
    .select('*, campanhas(nome)', { count: 'exact' })
    .eq('status', 'pendente')
    .order('created_at', { ascending: false })
    .limit(10);

  // Buscar sugestões executadas nos últimos 7 dias
  const { count: totalExecutadas } = await supabase
    .from('sugestoes')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'executado')
    .gte('executed_at', new Date(Date.now() - 7 * 86400000).toISOString());

  // Buscar sugestões aprovadas aguardando execução
  const { count: totalAprovadas } = await supabase
    .from('sugestoes')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'aprovado');

  // Buscar campanhas com problema (CTR < 1% ou sem leads)
  const { data: campanhasProblema } = await supabase
    .from('campanhas_resumo')
    .select('nome, ctr, cpl, leads, status')
    .eq('status', 'ENABLED')
    .or('ctr.lt.1,leads.eq.0');

  const contexto = `
SITUAÇÃO ATUAL DO GRUPO OPTIMIZE (últimos 30 dias):

KPIs GERAIS:
- Campanhas ativas: ${kpis?.campanhas_ativas || 0} de ${kpis?.total_campanhas || 0} total
- Investimento total: R$ ${Number(kpis?.investimento_total || 0).toFixed(2)}
- Total de leads: ${kpis?.total_leads || 0}
- CTR médio: ${Number(kpis?.ctr_medio || 0).toFixed(2)}%
- CPL médio: R$ ${Number(kpis?.cpl_medio || 0).toFixed(2)}

SUGESTÕES DE OTIMIZAÇÃO:
- Pendentes (aguardando aprovação): ${totalPendentes || 0}
- Aprovadas (aguardando execução): ${totalAprovadas || 0}
- Executadas nos últimos 7 dias: ${totalExecutadas || 0}

${sugestoesPendentes?.length ? `SUGESTÕES PENDENTES MAIS RECENTES:
${sugestoesPendentes.slice(0, 5).map(s => `- [${s.prioridade?.toUpperCase()}] ${(s.campanhas as { nome?: string } | null)?.nome}: ${s.titulo}`).join('\n')}` : ''}

${campanhasProblema?.length ? `CAMPANHAS COM ATENÇÃO NECESSÁRIA:
${campanhasProblema.map(c => `- ${c.nome}: CTR ${Number(c.ctr).toFixed(2)}%, ${c.leads} leads`).join('\n')}` : ''}
  `.trim();

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'system',
        content: lerPromptLidia() + '\n\nRetorne JSON com:\n{ "resumo_geral": "resumo executivo em 3-4 frases", "insights": ["insights (máx 4)"], "alertas": ["alertas urgentes (máx 3)"] }'
      },
      { role: 'user', content: contexto }
    ],
    response_format: { type: 'json_object' },
    temperature: 0.4
  });

  const iaResposta = JSON.parse(response.choices[0].message.content || '{}') as {
    resumo_geral?: string;
    insights?: string[];
    alertas?: string[];
  };

  const dataHoje = new Date().toISOString().split('T')[0];
  const dataInicio = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];

  const { data: resumoSalvo } = await supabase
    .from('resumos_lidia')
    .insert({
      periodo_inicio: dataInicio,
      periodo_fim: dataHoje,
      resumo_geral: iaResposta.resumo_geral || '',
      insights: iaResposta.insights || [],
      alertas: iaResposta.alertas || [],
      metricas_snapshot: kpis || {},
      sugestoes_pendentes: totalPendentes || 0,
      sugestoes_executadas: totalExecutadas || 0,
      sugestoes_aprovadas: totalAprovadas || 0
    })
    .select('id')
    .single();

  const duracao = Date.now() - inicio;
  await log('gerar_resumo', 'sucesso', { resumo_id: resumoSalvo?.id }, undefined, duracao);

  return {
    resumo_id: resumoSalvo?.id || '',
    resumo_geral: iaResposta.resumo_geral || '',
    insights: iaResposta.insights || [],
    alertas: iaResposta.alertas || []
  };
}

// Chat com Lídia — responde perguntas sobre campanhas
export async function chatLidia(mensagem: string, historicoMensagens: Array<{ role: 'user' | 'assistant'; content: string }>): Promise<string> {
  // Buscar contexto atual do banco
  const { data: kpis } = await supabase.from('dashboard_kpis').select('*').single();
  const { data: campanhas } = await supabase
    .from('campanhas_resumo')
    .select('nome, status, investido, leads, ctr, cpl')
    .neq('status', 'REMOVED')
    .limit(20);

  const { data: sugestoesPendentes } = await supabase
    .from('sugestoes')
    .select('titulo, prioridade, campanhas(nome)')
    .eq('status', 'pendente')
    .order('created_at', { ascending: false })
    .limit(5);

  const contextoSistema = lerPromptLidia() + `\n\nDADOS ATUAIS (últimos 30 dias):
- Campanhas ativas: ${kpis?.campanhas_ativas || 0}
- Investimento total: R$ ${Number(kpis?.investimento_total || 0).toFixed(2)}
- Total leads: ${kpis?.total_leads || 0}
- CTR médio: ${Number(kpis?.ctr_medio || 0).toFixed(2)}%
- CPL médio: R$ ${Number(kpis?.cpl_medio || 0).toFixed(2)}

CAMPANHAS:
${campanhas?.map(c => `- ${c.nome}: R$ ${Number(c.investido).toFixed(2)} investido, ${c.leads} leads, CTR ${Number(c.ctr).toFixed(2)}%, CPL R$ ${Number(c.cpl).toFixed(2)}`).join('\n') || 'Sem dados disponíveis'}

SUGESTÕES PENDENTES DE APROVAÇÃO:
${sugestoesPendentes?.map(s => `- [${s.prioridade}] ${(s.campanhas as { nome?: string } | null)?.nome}: ${s.titulo}`).join('\n') || 'Nenhuma sugestão pendente'}

Seja direta, objetiva e use os dados reais. Se não souber algo, diga claramente.`;

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      { role: 'system', content: contextoSistema },
      ...historicoMensagens,
      { role: 'user', content: mensagem }
    ],
    temperature: 0.5,
    max_tokens: 600
  });

  return response.choices[0].message.content || 'Desculpe, não consegui processar sua mensagem.';
}
