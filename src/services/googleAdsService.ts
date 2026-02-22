import { GoogleAdsCampaignData } from '../types';

// ============================================================
// Google Ads Service — API v20
// Acesso via MCC 446-904-6678 (login-customer-id)
// ============================================================

const API_VERSION = 'v20';
const MCC_ID = (process.env.GOOGLE_ADS_MCC_ID || '446-904-6678').replace(/-/g, '');
const DEVELOPER_TOKEN = process.env.GOOGLE_ADS_DEVELOPER_TOKEN!;
const CLIENT_ID = process.env.GOOGLE_ADS_CLIENT_ID!;
const CLIENT_SECRET = process.env.GOOGLE_ADS_CLIENT_SECRET!;
const REFRESH_TOKEN = process.env.GOOGLE_ADS_REFRESH_TOKEN!;

interface TokenResponse { access_token: string; expires_in: number; }

let cachedToken: string | null = null;
let tokenExpiresAt = 0;

export async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) return cachedToken;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH_TOKEN,
      grant_type: 'refresh_token'
    }),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  });

  if (!res.ok) throw new Error(`Token OAuth erro: ${await res.text()}`);

  const data = await res.json() as TokenResponse;
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + data.expires_in * 1000;
  return cachedToken;
}

// Faz uma query GAQL em uma conta usando o MCC como login
async function gaqlQuery(customerId: string, query: string): Promise<unknown[]> {
  const token = await getAccessToken();
  const cleanId = customerId.replace(/-/g, '');

  const res = await fetch(
    `https://googleads.googleapis.com/${API_VERSION}/customers/${cleanId}/googleAds:search`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'developer-token': DEVELOPER_TOKEN,
        'login-customer-id': MCC_ID,   // sempre acessa via MCC
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query })
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google Ads API (${res.status}) conta ${customerId}: ${err}`);
  }

  const data = await res.json() as { results?: unknown[] };
  return data.results || [];
}

// ─── LISTAR CONTAS FILHAS DO MCC ────────────────────────────────────────────
export async function listarContasMCC(): Promise<{ accountId: string; nome: string }[]> {
  // Consulta direto no MCC para listar todas as contas filhas ativas
  const results = await gaqlQuery(MCC_ID, `
    SELECT
      customer_client.client_customer,
      customer_client.descriptive_name,
      customer_client.status,
      customer_client.manager
    FROM customer_client
    WHERE customer_client.manager = false
      AND customer_client.status = 'ENABLED'
  `) as Array<{
    customerClient?: {
      clientCustomer?: string;
      descriptiveName?: string;
    };
  }>;

  return results
    .map(r => ({
      accountId: (r.customerClient?.clientCustomer || '').replace('customers/', ''),
      nome: r.customerClient?.descriptiveName || 'Conta sem nome'
    }))
    .filter(r => r.accountId);
}

// ─── BUSCAR CAMPANHAS DE UMA CONTA ──────────────────────────────────────────
export async function buscarCampanhas(
  accountId: string,
  diasAtras = 30
): Promise<GoogleAdsCampaignData[]> {
  const hoje = new Date();
  const dataFim = hoje.toISOString().split('T')[0];
  const dataInicio = new Date(hoje.getTime() - diasAtras * 86400000).toISOString().split('T')[0];

  const results = await gaqlQuery(accountId, `
    SELECT
      campaign.id,
      campaign.name,
      campaign.status,
      campaign.advertising_channel_type,
      campaign_budget.amount_micros,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value
    FROM campaign
    WHERE segments.date BETWEEN '${dataInicio}' AND '${dataFim}'
      AND campaign.status != 'REMOVED'
    ORDER BY metrics.cost_micros DESC
  `) as Array<{
    campaign?: { id?: string; name?: string; status?: string; advertisingChannelType?: string };
    campaignBudget?: { amountMicros?: string };
    metrics?: { impressions?: string; clicks?: string; costMicros?: string; conversions?: string; conversionsValue?: string };
  }>;

  return results.map(r => ({
    campaign_id: r.campaign?.id || '',
    campaign_name: r.campaign?.name || '',
    campaign_status: r.campaign?.status || '',
    campaign_type: r.campaign?.advertisingChannelType || '',
    budget_amount_micros: Number(r.campaignBudget?.amountMicros || 0),
    impressions: Number(r.metrics?.impressions || 0),
    clicks: Number(r.metrics?.clicks || 0),
    cost_micros: Number(r.metrics?.costMicros || 0),
    conversions: Number(r.metrics?.conversions || 0),
    conversion_value: Number(r.metrics?.conversionsValue || 0)
  }));
}

// ─── BUSCAR MÉTRICAS DIÁRIAS ─────────────────────────────────────────────────
export async function buscarMetricasDiarias(
  accountId: string,
  campaignId: string,
  diasAtras = 30
): Promise<GoogleAdsCampaignData[]> {
  const hoje = new Date();
  const dataFim = hoje.toISOString().split('T')[0];
  const dataInicio = new Date(hoje.getTime() - diasAtras * 86400000).toISOString().split('T')[0];

  const results = await gaqlQuery(accountId, `
    SELECT
      campaign.id,
      campaign.name,
      segments.date,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value
    FROM campaign
    WHERE campaign.id = ${campaignId}
      AND segments.date BETWEEN '${dataInicio}' AND '${dataFim}'
    ORDER BY segments.date ASC
  `) as Array<{
    campaign?: { id?: string; name?: string };
    segments?: { date?: string };
    metrics?: { impressions?: string; clicks?: string; costMicros?: string; conversions?: string; conversionsValue?: string };
  }>;

  return results.map(r => ({
    campaign_id: r.campaign?.id || '',
    campaign_name: r.campaign?.name || '',
    campaign_status: '',
    campaign_type: '',
    budget_amount_micros: 0,
    impressions: Number(r.metrics?.impressions || 0),
    clicks: Number(r.metrics?.clicks || 0),
    cost_micros: Number(r.metrics?.costMicros || 0),
    conversions: Number(r.metrics?.conversions || 0),
    conversion_value: Number(r.metrics?.conversionsValue || 0),
    date: r.segments?.date
  }));
}

// ─── EXECUTAR ALTERAÇÃO VIA MCC ──────────────────────────────────────────────
export async function executarAlteracao(
  accountId: string,
  tipo: string,
  payload: Record<string, unknown>
): Promise<{ sucesso: boolean; resultado: unknown }> {
  const token = await getAccessToken();
  const cleanId = accountId.replace(/-/g, '');
  const headers = {
    'Authorization': `Bearer ${token}`,
    'developer-token': DEVELOPER_TOKEN,
    'login-customer-id': MCC_ID,
    'Content-Type': 'application/json'
  };

  if (tipo === 'orcamento') {
    const { campaign_budget_id, novo_orcamento_diario } = payload as { campaign_budget_id: string; novo_orcamento_diario: number };
    const res = await fetch(
      `https://googleads.googleapis.com/${API_VERSION}/customers/${cleanId}/campaignBudgets/${campaign_budget_id}`,
      { method: 'PATCH', headers, body: JSON.stringify({ amountMicros: Math.round(novo_orcamento_diario * 1_000_000), updateMask: 'amountMicros' }) }
    );
    if (!res.ok) throw new Error(`Erro ao ajustar orçamento: ${await res.text()}`);
    return { sucesso: true, resultado: await res.json() };
  }

  if (tipo === 'pausa' || tipo === 'reativacao') {
    const { campaign_id } = payload as { campaign_id: string };
    const res = await fetch(
      `https://googleads.googleapis.com/${API_VERSION}/customers/${cleanId}/campaigns/${campaign_id}`,
      { method: 'PATCH', headers, body: JSON.stringify({ status: tipo === 'pausa' ? 'PAUSED' : 'ENABLED', updateMask: 'status' }) }
    );
    if (!res.ok) throw new Error(`Erro ao alterar status: ${await res.text()}`);
    return { sucesso: true, resultado: await res.json() };
  }

  throw new Error(`Tipo de alteração não suportado: ${tipo}`);
}
