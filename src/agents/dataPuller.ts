import { supabase } from '../config/supabase';
import { listarContasMCC, buscarCampanhas, buscarMetricasDiarias } from '../services/googleAdsService';

// ============================================================
// AGENTE 1: Data Puller
// Responsabilidade: puxar dados do MCC e salvar no Supabase
// ============================================================

const MCC_ID = (process.env.GOOGLE_ADS_MCC_ID || '446-904-6678').replace(/-/g, '');

async function log(acao: string, status: 'iniciado' | 'sucesso' | 'erro', detalhes?: object, erro?: string, duracao_ms?: number) {
  await supabase.from('agent_logs').insert({
    agente: 'data_puller',
    acao,
    status,
    detalhes: detalhes || null,
    erro: erro || null,
    duracao_ms: duracao_ms || null
  });
}

// Garante que todas as contas filhas do MCC estejam no banco
async function sincronizarContasMCC(): Promise<string[]> {
  const contasFilhas = await listarContasMCC();
  const accountIds: string[] = [];

  for (const filha of contasFilhas) {
    await supabase
      .from('contas_google_ads')
      .upsert({
        account_id: filha.accountId,
        nome: filha.nome,
        mcc_id: MCC_ID,
        ativo: true
      }, {
        onConflict: 'account_id',
        ignoreDuplicates: false
      });
    accountIds.push(filha.accountId);
  }

  await log('descobrir_contas_mcc', 'sucesso', {
    mcc: MCC_ID,
    contas_descobertas: contasFilhas.length
  });

  // Retorna os account_ids descobertos para processar em seguida
  return accountIds;
}

export async function executarDataPuller(): Promise<{
  contas_processadas: number;
  campanhas_sincronizadas: number;
  metricas_salvas: number;
  erros: string[];
}> {
  const inicio = Date.now();
  await log('sincronizacao_completa', 'iniciado');

  const resultado = {
    contas_processadas: 0,
    campanhas_sincronizadas: 0,
    metricas_salvas: 0,
    erros: [] as string[]
  };

  try {
    // 1. Buscar contas ativas no banco
    const { data: contas, error } = await supabase
      .from('contas_google_ads')
      .select('*')
      .eq('ativo', true);

    if (error) throw new Error(`Erro ao buscar contas: ${error.message}`);
    if (!contas?.length) {
      await log('sincronizacao_completa', 'sucesso', { mensagem: 'Nenhuma conta ativa' });
      return resultado;
    }

    // 2. Se houver conta MCC no banco, descobrir contas filhas primeiro
    for (const conta of contas) {
      const cleanId = conta.account_id.replace(/-/g, '');
      if (cleanId === MCC_ID) {
        try {
          await sincronizarContasMCC();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          resultado.erros.push(`Auto-discovery MCC: ${msg}`);
          await log('descobrir_contas_mcc', 'erro', {}, msg);
        }
        // MCC em si não tem campanhas — pular para a próxima conta
        continue;
      }
    }

    // 3. Recarregar lista (pode ter novas contas filhas descobertas)
    const { data: todasContas } = await supabase
      .from('contas_google_ads')
      .select('*')
      .eq('ativo', true);

    // 4. Para cada conta filha (não-MCC), buscar campanhas do Google Ads
    for (const conta of (todasContas || [])) {
      const cleanId = conta.account_id.replace(/-/g, '');
      // Pular o MCC — ele não tem campanhas próprias
      if (cleanId === MCC_ID) continue;

      try {
        await log('sincronizar_conta', 'iniciado', { conta: conta.account_id });

        const campanhasGA = await buscarCampanhas(conta.account_id, 30);

        for (const campGA of campanhasGA) {
          // Upsert campanha
          const { data: campSalva, error: errCamp } = await supabase
            .from('campanhas')
            .upsert({
              conta_id: conta.id,
              campaign_id: campGA.campaign_id,
              nome: campGA.campaign_name,
              status: campGA.campaign_status,
              tipo: campGA.campaign_type,
              orcamento_diario: campGA.budget_amount_micros / 1_000_000,
              ultimo_sync: new Date().toISOString()
            }, {
              onConflict: 'conta_id,campaign_id',
              ignoreDuplicates: false
            })
            .select('id')
            .single();

          if (errCamp || !campSalva) {
            resultado.erros.push(`Erro ao salvar campanha ${campGA.campaign_name}: ${errCamp?.message}`);
            continue;
          }

          resultado.campanhas_sincronizadas++;

          // Buscar métricas diárias da campanha
          const metricasDiarias = await buscarMetricasDiarias(conta.account_id, campGA.campaign_id, 30);

          for (const m of metricasDiarias) {
            if (!m.date) continue;

            const custo = m.cost_micros / 1_000_000;
            const ctr = m.impressions > 0 ? m.clicks / m.impressions : 0;
            const cpc = m.clicks > 0 ? custo / m.clicks : 0;
            const cpl = m.conversions > 0 ? custo / m.conversions : 0;

            await supabase
              .from('metricas_diarias')
              .upsert({
                campanha_id: campSalva.id,
                data: m.date,
                impressoes: m.impressions,
                cliques: m.clicks,
                custo,
                conversoes: m.conversions,
                valor_conv: m.conversion_value,
                ctr,
                cpc,
                cpl
              }, {
                onConflict: 'campanha_id,data',
                ignoreDuplicates: false
              });

            resultado.metricas_salvas++;
          }
        }

        // Atualizar ultimo_sync da conta
        await supabase
          .from('contas_google_ads')
          .update({ ultimo_sync: new Date().toISOString() })
          .eq('id', conta.id);

        resultado.contas_processadas++;
        await log('sincronizar_conta', 'sucesso', {
          conta: conta.account_id,
          campanhas: campanhasGA.length
        });

      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resultado.erros.push(`Conta ${conta.account_id}: ${msg}`);
        await log('sincronizar_conta', 'erro', { conta: conta.account_id }, msg);
      }
    }

    const duracao = Date.now() - inicio;
    await log('sincronizacao_completa', 'sucesso', resultado, undefined, duracao);

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await log('sincronizacao_completa', 'erro', {}, msg, Date.now() - inicio);
    throw err;
  }

  return resultado;
}
