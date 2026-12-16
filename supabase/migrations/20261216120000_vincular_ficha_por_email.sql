-- Login sem ficha de cliente: o painel ficava vazio ("Empresa vinculada" com "-") e o agendamento
-- dizia "Sua conta ainda não está vinculada a um cadastro de cliente", mesmo existindo ficha com o
-- mesmo e-mail (ex.: cadastro 001, cuja ficha apontava para um usuário que foi apagado).
-- Agora o próprio cliente, ao entrar, é ligado à ficha com o mesmo e-mail confirmado quando ela está
-- sem usuário ou com usuário inexistente. Fichas ligadas a outro usuário válido não são tocadas.

CREATE OR REPLACE FUNCTION public.vincular_ficha_por_email()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_id text;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;

  SELECT id INTO v_id FROM public.clientes_corp
   WHERE user_id = v_uid::text AND deleted_at IS NULL
   ORDER BY (status_acesso = 'aprovado') DESC, created_at
   LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  SELECT lower(email) INTO v_email FROM auth.users
   WHERE id = v_uid AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RETURN NULL; END IF;

  SELECT c.id INTO v_id FROM public.clientes_corp c
   WHERE lower(btrim(c.responsavel_email)) = v_email
     AND c.deleted_at IS NULL
     AND (c.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id::text = c.user_id))
   ORDER BY (c.status_acesso = 'aprovado') DESC, c.numero_cadastro NULLS LAST, c.created_at
   LIMIT 1
   FOR UPDATE;
  IF v_id IS NULL THEN RETURN NULL; END IF;

  UPDATE public.clientes_corp SET user_id = v_uid::text WHERE id = v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.vincular_ficha_por_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vincular_ficha_por_email() TO authenticated;

-- Fichas já órfãs (usuário apagado) com login existente pelo mesmo e-mail: liga agora.
UPDATE public.clientes_corp c
   SET user_id = u.id::text
  FROM auth.users u
 WHERE c.deleted_at IS NULL
   AND c.user_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM auth.users x WHERE x.id::text = c.user_id)
   AND lower(btrim(c.responsavel_email)) = lower(u.email)
   AND u.email_confirmed_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.clientes_corp o WHERE o.user_id = u.id::text AND o.deleted_at IS NULL);

-- Cadastro 001 (Mr.Sites): Endereço Fiscal Plus é mensal e sem prazo; o vencimento foi salvo
-- por engano no mesmo dia do início (15/12/2026), o que zerava as 5h mensais de sala de reunião.
UPDATE public.cliente_planos
   SET data_fim = NULL
 WHERE id = 'ab0860e0-0c8d-4ea5-986e-521975664664'
   AND status = 'ativo' AND data_fim = data_inicio;

NOTIFY pgrst, 'reload schema';
