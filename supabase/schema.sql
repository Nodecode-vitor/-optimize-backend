-- ============================================================
-- OPTIMIZE AGENTS MVP — Schema Supabase
-- ============================================================

-- Extensões
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- TABELA: contas_google_ads
-- Contas filhas do MCC 446-904-6678
-- ============================================================
CREATE TABLE IF NOT EXISTS contas_google_ads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      TEXT NOT NULL UNIQUE,       -- ex: "123-456-7890"
  nome            TEXT NOT NULL,
  mcc_id          TEXT NOT NULL DEFAULT '446-904-6678',
  moeda           TEXT DEFAULT 'BRL',
  fuso_horario    TEXT DEFAULT 'America/Sao_Paulo',
  ativo           BOOLEAN DEFAULT true,
  ultimo_sync     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TABELA: campanhas
-- Campanhas de cada conta Google Ads
-- ============================================================
CREATE TABLE IF NOT EXISTS campanhas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conta_id        UUID REFERENCES contas_google_ads(id) ON DELETE CASCADE,
  campaign_id     TEXT NOT NULL,              -- Google Ads campaign resource ID
  nome            TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'ENABLED', -- ENABLED | PAUSED | REMOVED
  tipo            TEXT,                       -- SEARCH | DISPLAY | VIDEO | SHOPPING
  orcamento_diario DECIMAL(12,2) DEFAULT 0,
  ultimo_sync     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(conta_id, campaign_id)
);

-- ============================================================
-- TABELA: metricas_diarias
-- Série temporal de performance por campanha
-- ============================================================
CREATE TABLE IF NOT EXISTS metricas_diarias (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campanha_id     UUID REFERENCES campanhas(id) ON DELETE CASCADE,
  data            DATE NOT NULL,
  impressoes      BIGINT DEFAULT 0,
  cliques         BIGINT DEFAULT 0,
  custo           DECIMAL(12,2) DEFAULT 0,    -- em BRL
  conversoes      DECIMAL(10,2) DEFAULT 0,
  valor_conv      DECIMAL(12,2) DEFAULT 0,
  ctr             DECIMAL(8,6) DEFAULT 0,     -- ex: 0.045 = 4.5%
  cpc             DECIMAL(10,4) DEFAULT 0,
  cpl             DECIMAL(10,2) DEFAULT 0,    -- custo por lead
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(campanha_id, data)
);

-- ============================================================
-- TABELA: sugestoes
-- Sugestões geradas pelo Agente Otimizador aguardando aprovação
-- ============================================================
CREATE TABLE IF NOT EXISTS sugestoes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campanha_id     UUID REFERENCES campanhas(id) ON DELETE CASCADE,
  tipo            TEXT NOT NULL,              -- 'orcamento' | 'lance' | 'pausa' | 'reativacao' | 'segmentacao' | 'anuncio'
  titulo          TEXT NOT NULL,
  descricao       TEXT NOT NULL,
  motivo          TEXT,                       -- análise do Agente Analista que motivou
  valor_atual     JSONB,                      -- { campo: valor } situação atual
  valor_proposto  JSONB,                      -- { campo: valor } proposta
  impacto_esperado TEXT,                      -- ex: "Redução de CPL em ~15%"
  prioridade      TEXT DEFAULT 'media',       -- 'alta' | 'media' | 'baixa'
  status          TEXT DEFAULT 'pendente',    -- 'pendente' | 'aprovado' | 'rejeitado' | 'executando' | 'executado' | 'erro'
  gerado_por      TEXT DEFAULT 'otimizador',
  resultado_execucao JSONB,
  erro_execucao   TEXT,
  aprovado_por    TEXT,                       -- email do usuário que aprovou
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  approved_at     TIMESTAMPTZ,
  executed_at     TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TABELA: agent_logs
-- Log de todas as execuções dos agentes
-- ============================================================
CREATE TABLE IF NOT EXISTS agent_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agente          TEXT NOT NULL,              -- 'data_puller' | 'analista' | 'otimizador' | 'lidia'
  acao            TEXT NOT NULL,              -- descrição da ação executada
  status          TEXT NOT NULL,              -- 'iniciado' | 'sucesso' | 'erro'
  detalhes        JSONB,                      -- payload livre com contexto
  erro            TEXT,                       -- mensagem de erro se houver
  duracao_ms      INTEGER,                    -- tempo de execução
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TABELA: resumos_lidia
-- Resumos gerados pela Lídia sobre o estado das campanhas
-- ============================================================
CREATE TABLE IF NOT EXISTS resumos_lidia (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo_inicio  DATE,
  periodo_fim     DATE,
  resumo_geral    TEXT NOT NULL,              -- texto gerado pela Lídia
  insights        JSONB DEFAULT '[]'::jsonb,  -- array de insights identificados
  alertas         JSONB DEFAULT '[]'::jsonb,  -- array de alertas
  metricas_snapshot JSONB,                    -- snapshot dos KPIs no momento
  sugestoes_pendentes INTEGER DEFAULT 0,
  sugestoes_executadas INTEGER DEFAULT 0,
  sugestoes_aprovadas INTEGER DEFAULT 0,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TABELA: usuarios
-- Usuários da plataforma (futuro auth)
-- ============================================================
CREATE TABLE IF NOT EXISTS usuarios (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT UNIQUE NOT NULL,
  nome            TEXT,
  role            TEXT DEFAULT 'viewer',      -- 'admin' | 'gestor' | 'viewer'
  ativo           BOOLEAN DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ÍNDICES para performance
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_campanhas_conta_id ON campanhas(conta_id);
CREATE INDEX IF NOT EXISTS idx_campanhas_status ON campanhas(status);
CREATE INDEX IF NOT EXISTS idx_metricas_campanha_data ON metricas_diarias(campanha_id, data DESC);
CREATE INDEX IF NOT EXISTS idx_metricas_data ON metricas_diarias(data DESC);
CREATE INDEX IF NOT EXISTS idx_sugestoes_status ON sugestoes(status);
CREATE INDEX IF NOT EXISTS idx_sugestoes_campanha ON sugestoes(campanha_id);
CREATE INDEX IF NOT EXISTS idx_sugestoes_created ON sugestoes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_logs_agente ON agent_logs(agente);
CREATE INDEX IF NOT EXISTS idx_agent_logs_created ON agent_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_resumos_created ON resumos_lidia(created_at DESC);

-- ============================================================
-- FUNÇÕES AUXILIARES
-- ============================================================

-- Atualiza updated_at automaticamente
CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers de updated_at
CREATE TRIGGER set_updated_at_contas
  BEFORE UPDATE ON contas_google_ads
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

CREATE TRIGGER set_updated_at_campanhas
  BEFORE UPDATE ON campanhas
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

CREATE TRIGGER set_updated_at_sugestoes
  BEFORE UPDATE ON sugestoes
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- ============================================================
-- VIEW: dashboard_kpis
-- KPIs agregados dos últimos 30 dias para o dashboard
-- ============================================================
CREATE OR REPLACE VIEW dashboard_kpis AS
SELECT
  COUNT(DISTINCT c.id)                              AS total_campanhas,
  COUNT(DISTINCT CASE WHEN c.status = 'ENABLED' THEN c.id END) AS campanhas_ativas,
  COALESCE(SUM(m.custo), 0)                         AS investimento_total,
  COALESCE(SUM(m.cliques), 0)                       AS total_cliques,
  COALESCE(SUM(m.impressoes), 0)                    AS total_impressoes,
  COALESCE(SUM(m.conversoes), 0)                    AS total_leads,
  CASE
    WHEN SUM(m.impressoes) > 0
    THEN ROUND((SUM(m.cliques)::DECIMAL / SUM(m.impressoes)) * 100, 2)
    ELSE 0
  END AS ctr_medio,
  CASE
    WHEN SUM(m.conversoes) > 0
    THEN ROUND(SUM(m.custo) / SUM(m.conversoes), 2)
    ELSE 0
  END AS cpl_medio
FROM campanhas c
LEFT JOIN metricas_diarias m ON m.campanha_id = c.id
  AND m.data >= CURRENT_DATE - INTERVAL '30 days';

-- ============================================================
-- VIEW: campanhas_resumo
-- Campanhas com métricas dos últimos 30 dias
-- ============================================================
CREATE OR REPLACE VIEW campanhas_resumo AS
SELECT
  c.id,
  c.campaign_id,
  c.nome,
  c.status,
  c.tipo,
  c.orcamento_diario,
  cg.nome AS conta_nome,
  cg.account_id,
  COALESCE(SUM(m.custo), 0)       AS investido,
  COALESCE(SUM(m.cliques), 0)     AS cliques,
  COALESCE(SUM(m.impressoes), 0)  AS impressoes,
  COALESCE(SUM(m.conversoes), 0)  AS leads,
  CASE
    WHEN SUM(m.impressoes) > 0
    THEN ROUND((SUM(m.cliques)::DECIMAL / SUM(m.impressoes)) * 100, 2)
    ELSE 0
  END AS ctr,
  CASE
    WHEN SUM(m.conversoes) > 0
    THEN ROUND(SUM(m.custo) / SUM(m.conversoes), 2)
    ELSE 0
  END AS cpl,
  c.updated_at
FROM campanhas c
JOIN contas_google_ads cg ON cg.id = c.conta_id
LEFT JOIN metricas_diarias m ON m.campanha_id = c.id
  AND m.data >= CURRENT_DATE - INTERVAL '30 days'
GROUP BY c.id, c.campaign_id, c.nome, c.status, c.tipo, c.orcamento_diario,
         cg.nome, cg.account_id, c.updated_at;

-- ============================================================
-- RLS (Row Level Security) — desabilitado inicialmente para MVP
-- Habilitar quando tiver autenticação
-- ============================================================
ALTER TABLE contas_google_ads DISABLE ROW LEVEL SECURITY;
ALTER TABLE campanhas DISABLE ROW LEVEL SECURITY;
ALTER TABLE metricas_diarias DISABLE ROW LEVEL SECURITY;
ALTER TABLE sugestoes DISABLE ROW LEVEL SECURITY;
ALTER TABLE agent_logs DISABLE ROW LEVEL SECURITY;
ALTER TABLE resumos_lidia DISABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios DISABLE ROW LEVEL SECURITY;
