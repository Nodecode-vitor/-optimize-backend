import cron from 'node-cron';
import { executarDataPuller } from './agents/dataPuller';
import { executarAnalista } from './agents/analista';
import { gerarSugestoes } from './agents/otimizador';
import { gerarResumo } from './agents/lidia';
import { supabase } from './config/supabase';

// ============================================================
// SCHEDULER — Sincronização automática de dados
// ============================================================
//
// Agenda:
//   • Data Puller   → a cada 2h  (puxa Google Ads → Supabase)
//   • Analista      → a cada 4h  (analisa campanhas com IA)
//   • Otimizador    → a cada 4h  (gera sugestões pendentes)
//   • Lídia Resumo  → diário 08h (resumo executivo do dia)
//
// ============================================================

async function logScheduler(acao: string, status: 'iniciado' | 'sucesso' | 'erro', detalhes?: object, erro?: string) {
  await supabase.from('agent_logs').insert({
    agente: 'data_puller',
    acao: `[SCHEDULER] ${acao}`,
    status,
    detalhes: detalhes || null,
    erro: erro || null
  });
}

async function rodarDataPuller() {
  console.log(`[${new Date().toISOString()}] SCHEDULER → Data Puller iniciado`);
  try {
    const resultado = await executarDataPuller();
    console.log(`[${new Date().toISOString()}] SCHEDULER → Data Puller OK:`, resultado);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${new Date().toISOString()}] SCHEDULER → Data Puller ERRO:`, msg);
    await logScheduler('data_puller_auto', 'erro', {}, msg);
  }
}

async function rodarCicloAnalise() {
  console.log(`[${new Date().toISOString()}] SCHEDULER → Ciclo Análise iniciado`);
  try {
    const analises = await executarAnalista();
    const sugestoes = await gerarSugestoes(analises.analises);
    console.log(`[${new Date().toISOString()}] SCHEDULER → Ciclo Análise OK: ${analises.campanhas_analisadas} campanhas, ${sugestoes} sugestões`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${new Date().toISOString()}] SCHEDULER → Ciclo Análise ERRO:`, msg);
    await logScheduler('ciclo_analise_auto', 'erro', {}, msg);
  }
}

async function rodarResumoLidia() {
  console.log(`[${new Date().toISOString()}] SCHEDULER → Resumo Lídia iniciado`);
  try {
    const resumo = await gerarResumo();
    console.log(`[${new Date().toISOString()}] SCHEDULER → Resumo Lídia OK:`, resumo.resumo_id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${new Date().toISOString()}] SCHEDULER → Resumo Lídia ERRO:`, msg);
    await logScheduler('resumo_lidia_auto', 'erro', {}, msg);
  }
}

export function iniciarScheduler() {
  // ── Data Puller: a cada 2 horas ─────────────────────────
  // 0 */2 * * * = minuto 0 de cada 2 horas (00h, 02h, 04h, ...)
  cron.schedule('0 */2 * * *', rodarDataPuller, {
    timezone: 'America/Sao_Paulo'
  });

  // ── Analista + Otimizador: a cada 4 horas ───────────────
  // 30 */4 * * * = minuto 30 de cada 4 horas (00:30, 04:30, 08:30, ...)
  cron.schedule('30 */4 * * *', rodarCicloAnalise, {
    timezone: 'America/Sao_Paulo'
  });

  // ── Resumo da Lídia: todo dia às 08:00 ──────────────────
  cron.schedule('0 8 * * *', rodarResumoLidia, {
    timezone: 'America/Sao_Paulo'
  });

  console.log('✅ Scheduler iniciado:');
  console.log('   • Data Puller    → a cada 2h');
  console.log('   • Analista+Otim  → a cada 4h (meia hora)');
  console.log('   • Resumo Lídia   → todo dia às 08:00');

  // ── Rodar Data Puller imediatamente ao iniciar ───────────
  setTimeout(() => {
    console.log(`[${new Date().toISOString()}] SCHEDULER → Primeira sincronização ao iniciar...`);
    rodarDataPuller();
  }, 5000); // aguarda 5s para o servidor estar pronto
}
