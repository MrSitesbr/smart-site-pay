import { useEffect, useState } from "react";
import { Clock, Gift } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fmtData, type Cobertura } from "@/lib/planosApi";
import { fmtHoras } from "@/lib/planoUso";

/** Barra fina: cor muda conforme o quanto já foi usado. */
function Trilha({ usado, total }: { usado: number; total: number }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (usado / total) * 100)) : 0;
  const cor = pct >= 90 ? "bg-[#C50F1F]" : pct >= 70 ? "bg-[#F7630C]" : "bg-[#0F6CBD]";
  return (
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E0E0E0]" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${cor} transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Linha({ icone: Icone, titulo, usado, total, sub }: { icone: typeof Clock; titulo: string; usado: number; total: number; sub?: string }) {
  const falta = Math.max(total - usado, 0);
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[#242424]">
          <Icone className="h-3.5 w-3.5 shrink-0 text-[#0F6CBD]" />
          <span className="truncate">{titulo}</span>
        </span>
        <span className="shrink-0 text-[#424242]">
          <strong className="text-[#242424]">{fmtHoras(falta)}</strong> restantes
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Trilha usado={usado} total={total} />
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{fmtHoras(usado)} de {fmtHoras(total)} usadas</span>
      </div>
      {sub && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Resumo instantâneo no topo do painel: horas do plano e créditos extras (usado x restante). */
export default function CreditosBarra({ clienteId, resumo, onAbrir }: { clienteId?: string | null; resumo: Cobertura | null; onAbrir?: () => void }) {
  const [creditosTotal, setCreditosTotal] = useState(0);
  const disponiveis = Number(resumo?.creditos_disponiveis || 0);

  useEffect(() => {
    if (!clienteId) return;
    const hoje = new Date().toISOString().slice(0, 10);
    // Total concedido nos créditos válidos hoje; o saldo vem do resumo (já desconta o que foi usado).
    (supabase.from("cliente_creditos" as any) as any)
      .select("horas, data_inicio, data_fim")
      .eq("cliente_corp_id", clienteId)
      .eq("status", "ativo")
      .lte("data_inicio", hoje)
      .then(({ data }: { data: { horas: number; data_fim: string | null }[] | null }) => {
        setCreditosTotal((data || []).filter((c) => !c.data_fim || c.data_fim >= hoje).reduce((s, c) => s + Number(c.horas || 0), 0));
      });
  }, [clienteId, resumo?.creditos_disponiveis]);

  if (!resumo) return null;
  const temPlano = resumo.cota > 0 && resumo.status !== "vencido" && resumo.status !== "sem_plano";
  const totalCreditos = Math.max(creditosTotal, disponiveis);
  const temCreditos = totalCreditos > 0;
  if (!temPlano && !temCreditos) return null;

  const janela = resumo.janela_fim ? `Renova após ${fmtData(resumo.janela_fim)}` : undefined;

  return (
    <button type="button" onClick={onAbrir}
      className="mb-3 flex w-full flex-col gap-3 rounded-lg border bg-white p-3 text-left shadow-[var(--fluent-shadow2)] transition-shadow hover:shadow-md sm:flex-row sm:gap-6"
      title="Ver detalhes do meu plano">
      {temPlano && (
        <Linha icone={Clock} titulo={resumo.plano_nome || "Horas do plano"} usado={Math.min(resumo.usado, resumo.cota)} total={resumo.cota} sub={janela} />
      )}
      {temCreditos && (
        <Linha icone={Gift} titulo="Créditos extras" usado={Math.max(totalCreditos - disponiveis, 0)} total={totalCreditos}
          sub={resumo.creditos_validade ? `Válidos até ${fmtData(resumo.creditos_validade)}` : "Sem data de expiração"} />
      )}
    </button>
  );
}
