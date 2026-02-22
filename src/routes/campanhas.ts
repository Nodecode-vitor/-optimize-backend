import { Router, Request, Response } from 'express';
import { supabase } from '../config/supabase';

const router = Router();

// GET /api/campanhas — lista campanhas com métricas
router.get('/', async (req: Request, res: Response) => {
  try {
    const { status, conta_id } = req.query;

    let query = supabase
      .from('campanhas_resumo')
      .select('*')
      .order('investido', { ascending: false });

    if (status) query = query.eq('status', status);
    if (conta_id) query = query.eq('conta_id', conta_id);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    res.json({ campanhas: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/campanhas/:id/metricas — série temporal de uma campanha
router.get('/:id/metricas', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const dias = Number(req.query.dias || 30);

    const { data, error } = await supabase
      .from('metricas_diarias')
      .select('*')
      .eq('campanha_id', id)
      .gte('data', new Date(Date.now() - dias * 86400000).toISOString().split('T')[0])
      .order('data', { ascending: true });

    if (error) throw new Error(error.message);

    res.json({ metricas: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/campanhas/:id/sugestoes — sugestões de uma campanha
router.get('/:id/sugestoes', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('sugestoes')
      .select('*')
      .eq('campanha_id', id)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    res.json({ sugestoes: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/contas — lista contas do MCC
router.get('/contas', async (_req: Request, res: Response) => {
  try {
    const { data, error } = await supabase
      .from('contas_google_ads')
      .select('*')
      .eq('ativo', true)
      .order('nome');

    if (error) throw new Error(error.message);

    res.json({ contas: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/contas — adicionar conta ao banco
router.post('/contas', async (req: Request, res: Response) => {
  try {
    const { account_id, nome } = req.body as { account_id?: string; nome?: string };
    if (!account_id || !nome) {
      res.status(400).json({ error: 'account_id e nome são obrigatórios' });
      return;
    }

    const { data, error } = await supabase
      .from('contas_google_ads')
      .insert({ account_id, nome })
      .select()
      .single();

    if (error) throw new Error(error.message);

    res.status(201).json({ conta: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
