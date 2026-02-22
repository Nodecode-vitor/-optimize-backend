import { Router, Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { executarSugestao } from '../agents/otimizador';

const router = Router();

// GET /api/sugestoes — lista sugestões com filtro
router.get('/', async (req: Request, res: Response) => {
  try {
    const { status, prioridade } = req.query;

    let query = supabase
      .from('sugestoes')
      .select('*, campanhas(nome, status, conta_id, contas_google_ads(nome, account_id))')
      .order('prioridade', { ascending: true })
      .order('created_at', { ascending: false });

    if (status) query = query.eq('status', status);
    if (prioridade) query = query.eq('prioridade', prioridade);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    res.json({ sugestoes: data || [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sugestoes/:id/aprovar — aprovar uma sugestão
router.post('/:id/aprovar', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { aprovado_por } = req.body as { aprovado_por?: string };

    const { data, error } = await supabase
      .from('sugestoes')
      .update({
        status: 'aprovado',
        aprovado_por: aprovado_por || 'gestor',
        approved_at: new Date().toISOString()
      })
      .eq('id', id)
      .eq('status', 'pendente')
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (!data) {
      res.status(404).json({ error: 'Sugestão não encontrada ou já processada' });
      return;
    }

    res.json({ sugestao: data, mensagem: 'Sugestão aprovada. Pronta para execução.' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sugestoes/:id/rejeitar — rejeitar uma sugestão
router.post('/:id/rejeitar', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('sugestoes')
      .update({ status: 'rejeitado' })
      .eq('id', id)
      .eq('status', 'pendente')
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (!data) {
      res.status(404).json({ error: 'Sugestão não encontrada ou já processada' });
      return;
    }

    res.json({ sugestao: data, mensagem: 'Sugestão rejeitada.' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sugestoes/:id/executar — executar sugestão aprovada via Google Ads
router.post('/:id/executar', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const resultado = await executarSugestao(id);

    if (resultado.sucesso) {
      res.json({ sucesso: true, resultado: resultado.resultado, mensagem: 'Otimização executada com sucesso.' });
    } else {
      res.status(400).json({ sucesso: false, erro: resultado.erro });
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
