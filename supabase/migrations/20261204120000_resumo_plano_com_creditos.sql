-- Créditos extras (horas avulsas adicionadas pelo admin) não apareciam no resumo do plano:
-- com o plano vencido ou sem saldo, o painel e o admin mostravam "Vencido / saldo 0h /
-- cobradas como avulso" mesmo com créditos válidos, parecendo que as horas não tinham entrado.
-- A cobertura das reservas já usava os créditos; aqui o resumo passa a informar a validade
-- dos créditos e os avisos deixam de dizer que tudo será cobrado como avulso.

CREATE OR REPLACE FUNCTION public.cliente_plano_resumo(p_cliente_corp_id text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_cov jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_status text;
  v_regra text;
  v_cota numeric;
  v_saldo numeric;
  v_dias integer;
  v_creditos numeric;
  v_cred_validade date;
  v_cred_sem_fim boolean;
  v_cred_txt text;
BEGIN
  v_cov := public.plano_cobertura(p_cliente_corp_id, current_date, 0, NULL, NULL, NULL, '{}'::jsonb);
  v_status := v_cov->>'status';
  v_regra := v_cov->>'regra';
  v_cota := coalesce((v_cov->>'cota')::numeric, 0);
  v_saldo := coalesce((v_cov->>'saldo')::numeric, 0);
  v_dias := (v_cov->>'dias_restantes')::integer;
  v_creditos := coalesce((v_cov->>'creditos_disponiveis')::numeric, 0);

  -- Validade dos créditos ativos que ainda têm saldo (null = algum sem expiração).
  SELECT max(cc.data_fim), bool_or(cc.data_fim IS NULL)
    INTO v_cred_validade, v_cred_sem_fim
    FROM public.cliente_creditos cc
   WHERE cc.cliente_corp_id = p_cliente_corp_id AND cc.status = 'ativo'
     AND (cc.data_fim IS NULL OR cc.data_fim >= current_date)
     AND cc.horas > coalesce((
       SELECT sum(u.horas) FROM public.credito_usos u
       JOIN public.reservations rr ON rr.id = u.reservation_id
       WHERE u.credito_id = cc.id AND public.reserva_consome(rr.status, rr.cancel_consome_creditos)), 0);
  IF coalesce(v_cred_sem_fim, false) THEN v_cred_validade := NULL; END IF;

  v_cred_txt := CASE WHEN v_creditos > 0 THEN
    format(' Você tem %s de créditos extras%s para novas reservas.', public.fmt_horas(v_creditos),
      CASE WHEN v_cred_validade IS NOT NULL THEN ' válidos até ' || to_char(v_cred_validade, 'DD/MM/YYYY') ELSE '' END)
  END;

  IF v_status = 'vencido' THEN
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('tipo', 'plano_vencido',
      'nivel', CASE WHEN v_creditos > 0 THEN 'alerta' ELSE 'erro' END,
      'mensagem', CASE WHEN v_creditos > 0 THEN 'Seu plano venceu.' || v_cred_txt
                       ELSE 'Seu plano venceu. Novas reservas são cobradas como avulso até a renovação.' END));
  ELSIF v_status = 'ativo' THEN
    IF v_dias IS NOT NULL AND v_dias BETWEEN 0 AND 7 THEN
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('tipo', 'contrato_vence_7', 'nivel', 'alerta',
        'mensagem', format('Seu contrato vence em %s dia(s).', v_dias)));
    ELSIF v_dias IS NOT NULL AND v_dias BETWEEN 8 AND 15 THEN
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('tipo', 'contrato_vence_15', 'nivel', 'info',
        'mensagem', format('Seu contrato vence em %s dias.', v_dias)));
    END IF;
    IF v_cota > 0 AND v_saldo = 0 THEN
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('tipo', CASE WHEN v_regra = 'semanal' THEN 'cota_semana_usada' ELSE 'horas_esgotadas' END,
        'nivel', CASE WHEN v_creditos > 0 THEN 'info' ELSE 'alerta' END,
        'mensagem', CASE WHEN v_creditos > 0 THEN
                           CASE WHEN v_regra = 'semanal' THEN 'Você já usou a cota desta semana.'
                                WHEN v_regra = 'pacote' THEN 'As horas do pacote acabaram.'
                                ELSE 'Você já usou as horas de reunião deste mês.' END || v_cred_txt
                         WHEN v_regra = 'semanal' THEN 'Você já usou a cota desta semana. Novas horas: adicional ou avulso.'
                         WHEN v_regra = 'pacote' THEN 'Suas horas do pacote acabaram. Novas horas são cobradas como avulso.'
                         ELSE 'Você já usou as horas de reunião deste mês.' END));
    ELSIF v_cota > 0 AND v_saldo <= v_cota * 0.25 THEN
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('tipo', 'horas_acabando', 'nivel', 'info',
        'mensagem', format('Restam %sh do seu plano neste período.', trim(to_char(v_saldo, 'FM999990.##')))));
    END IF;
  END IF;

  RETURN v_cov || jsonb_build_object('avisos', v_avisos, 'creditos_validade', v_cred_validade);
END $$;

NOTIFY pgrst, 'reload schema';
