// ============================================================
// TIPOS — Optimize Backend
// ============================================================

export interface ContaGoogleAds {
  id: string;
  account_id: string;
  nome: string;
  mcc_id: string;
  moeda: string;
  fuso_horario: string;
  ativo: boolean;
  ultimo_sync?: string;
  created_at: string;
  updated_at: string;
}

export interface Campanha {
  id: string;
  conta_id: string;
  campaign_id: string;
  nome: string;
  status: 'ENABLED' | 'PAUSED' | 'REMOVED';
  tipo?: string;
  orcamento_diario: number;
  ultimo_sync?: string;
  created_at: string;
  updated_at: string;
}

export interface MetricaDiaria {
  id: string;
  campanha_id: string;
  data: string;
  impressoes: number;
  cliques: number;
  custo: number;
  conversoes: number;
  valor_conv: number;
  ctr: number;
  cpc: number;
  cpl: number;
  created_at: string;
}

export interface Sugestao {
  id: string;
  campanha_id: string;
  tipo: 'orcamento' | 'lance' | 'pausa' | 'reativacao' | 'segmentacao' | 'anuncio';
  titulo: string;
  descricao: string;
  motivo?: string;
  valor_atual?: Record<string, unknown>;
  valor_proposto?: Record<string, unknown>;
  impacto_esperado?: string;
  prioridade: 'alta' | 'media' | 'baixa';
  status: 'pendente' | 'aprovado' | 'rejeitado' | 'executando' | 'executado' | 'erro';
  gerado_por: string;
  resultado_execucao?: Record<string, unknown>;
  erro_execucao?: string;
  aprovado_por?: string;
  created_at: string;
  approved_at?: string;
  executed_at?: string;
  updated_at: string;
}

export interface AgentLog {
  id: string;
  agente: 'data_puller' | 'analista' | 'otimizador' | 'lidia';
  acao: string;
  status: 'iniciado' | 'sucesso' | 'erro';
  detalhes?: Record<string, unknown>;
  erro?: string;
  duracao_ms?: number;
  created_at: string;
}

export interface ResumoLidia {
  id: string;
  periodo_inicio?: string;
  periodo_fim?: string;
  resumo_geral: string;
  insights: string[];
  alertas: string[];
  metricas_snapshot?: Record<string, unknown>;
  sugestoes_pendentes: number;
  sugestoes_executadas: number;
  sugestoes_aprovadas: number;
  created_at: string;
}

export interface DashboardKpis {
  total_campanhas: number;
  campanhas_ativas: number;
  investimento_total: number;
  total_cliques: number;
  total_impressoes: number;
  total_leads: number;
  ctr_medio: number;
  cpl_medio: number;
}

export interface CampanhaResumo extends Campanha {
  conta_nome: string;
  investido: number;
  cliques: number;
  impressoes: number;
  leads: number;
  ctr: number;
  cpl: number;
}

// Dados de campanha vindos do Google Ads API
export interface GoogleAdsCampaignData {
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
  date?: string;
}
