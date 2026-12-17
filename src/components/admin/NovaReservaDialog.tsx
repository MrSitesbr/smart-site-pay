import { useMemo, useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogScrollContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Loader2, UserPlus, User, DollarSign, Plus, AlertTriangle, Building, Layout } from "lucide-react";
import { linkCobrancaWhatsApp, fmtBRL } from "@/lib/cobranca";
import { verificarConflitos, ConflitoReserva } from "@/lib/disponibilidade";
import { invokeGoogleSync } from "@/lib/googleSync";
import { horasDaReserva } from "@/lib/planoUso";
import { getCobertura, type Cobertura, type Modalidade } from "@/lib/planosApi";
import CoberturaPlanoReserva, { type EstadoCobertura } from "@/components/planos/CoberturaPlanoReserva";
import { friendlyError } from "@/lib/appErrors";

type Cliente = { id?: string; nome: string; email: string; telefone: string; plano_id?: string | null };
type CalculoPlano = { plano: any; horas: number; cobertas: number; excedentes: number; saldoDepois: number; valor: number | null; justificativa: string };

type Props = {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  date: Date | null;
  reservas: any[];
  contratos: any[];
  onCreated?: () => void;
};

function dateISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export default function NovaReservaDialog({ open, onOpenChange, date, reservas, contratos, onCreated }: Props) {
  const [crmClientes, setCrmClientes] = useState<any[]>([]);

  useEffect(() => {
    let mounted = true;
    supabase.from("clientes_corp").select("id, razao_social, responsavel_nome, responsavel_email, responsavel_telefone, plano_id").then(({ data }) => {
      if (mounted) setCrmClientes(data || []);
    });
    return () => { mounted = false; };
  }, []);

  const clientes = useMemo<Cliente[]>(() => {
    const map = new Map<string, Cliente>();
    const add = (c: any) => {
      const key = (c.email || c.telefone || c.nome || "").toLowerCase().trim();
      if (!key || map.has(key)) return;
      map.set(key, { id: c.id, nome: c.nome || "", email: c.email || "", telefone: c.telefone || "", plano_id: c.plano_id });
    };
    crmClientes.forEach((c) => {
      const nomeCliente = c.razao_social || c.responsavel_nome || "";
      const emailCliente = c.responsavel_email || "";
      const telefoneCliente = c.responsavel_telefone || "";
      add({ id: c.id, nome: nomeCliente, email: emailCliente, telefone: telefoneCliente, plano_id: c.plano_id });
    });
    reservas.forEach(add); contratos.forEach(add);
    return Array.from(map.values()).filter((c) => c.nome).sort((a,b) => a.nome.localeCompare(b.nome));
  }, [reservas, contratos, crmClientes]);

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [selected, setSelected] = useState<Cliente | null>(null);
  const [showList, setShowList] = useState(false);
  const [highlight, setHighlight] = useState(0);
  
  const [unidades, setUnidades] = useState<any[]>([]);
  const [selectedUnidade, setSelectedUnidade] = useState<string>("");
  const [salas, setSalas] = useState<any[]>([]);
  const [selectedSala, setSelectedSala] = useState<string>("");
  const [conflitos, setConflitos] = useState<ConflitoReserva[]>([]);
  const [checkingConflitos, setCheckingConflitos] = useState(false);

  const [ambiente, setAmbiente] = useState<string>("estacao");
  const [tipo, setTipo] = useState<string>("hora");
  const [horaInicio, setHoraInicio] = useState("09:00");
  const [horaFim, setHoraFim] = useState("10:00");
  const [status, setStatus] = useState<string>("pendente");
  const [origem, setOrigem] = useState<string>("direto");
  const [observacoes, setObservacoes] = useState("");
  const [saving, setSaving] = useState(false);
  const [valorManual, setValorManual] = useState<string>("");
  const [descontoMotivo, setDescontoMotivo] = useState("");
  const [calculoPlano, setCalculoPlano] = useState<CalculoPlano | null>(null);
  const [calculandoPlano, setCalculandoPlano] = useState(false);
  const [modalidade, setModalidade] = useState<Modalidade | null>(null);
  const [estadoCobertura, setEstadoCobertura] = useState<EstadoCobertura | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Data digitável (integrada ao calendário: inicia na data clicada)
  const [dataStr, setDataStr] = useState("");
  // Recorrência
  const [recorrente, setRecorrente] = useState(false);
  const [recFreq, setRecFreq] = useState<"semanal" | "quinzenal" | "mensal">("semanal");
  const [recAte, setRecAte] = useState("");

  useEffect(() => {
    if (open) {
      setNome(""); setEmail(""); setTelefone(""); setSelected(null); setShowList(false);
      setAmbiente("estacao"); setTipo("hora");
      setHoraInicio("09:00"); setHoraFim("10:00");
      setStatus("pendente"); setOrigem("direto"); setObservacoes("");
      setSelectedUnidade(""); setSelectedSala(""); setConflitos([]);
      setDataStr(date ? dateISO(date) : dateISO(new Date()));
      setRecorrente(false); setRecFreq("semanal"); setRecAte("");
      setValorManual(""); setDescontoMotivo(""); setModalidade(null); setEstadoCobertura(null);

      supabase.from("unidades").select("id, nome, horario_abertura, horario_fechamento").then(({ data }) => setUnidades(data || []));
    }
  }, [open, date]);

  useEffect(() => {
    if (selectedUnidade) {
      supabase.from("salas").select("id, nome, tipo, modalidades_locacao, preco_hora_avulsa, preco_diaria").eq("unidade_id", selectedUnidade).then(({ data }) => {
        setSalas(data || []);
        setSelectedSala("");
      });
    } else {
      setSalas([]);
    }
  }, [selectedUnidade]);

  // Checar conflitos sempre que mudar sala, data ou horário
  useEffect(() => {
    if (!selectedSala || !dataStr || !horaInicio || !horaFim) {
      setConflitos([]);
      return;
    }

    const timer = setTimeout(async () => {
      setCheckingConflitos(true);
      const results = await verificarConflitos(selectedSala, dataStr, horaInicio, horaFim);
      setConflitos(results);
      setCheckingConflitos(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [selectedSala, dataStr, horaInicio, horaFim]);

  useEffect(() => {
    if (tipo === "diaria") { setHoraInicio("09:00"); setHoraFim("17:00"); }
  }, [tipo]);

  const suggestions = useMemo(() => {
    const q = nome.trim().toLowerCase();
    if (!q) return clientes.slice(0, 6);
    return clientes.filter(c => c.nome.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)).slice(0, 8);
  }, [clientes, nome]);

  useEffect(() => { setHighlight(0); }, [nome, showList]);

  useEffect(() => {
    if (!showList) return;
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setShowList(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [showList]);

  function pickCliente(c: Cliente) {
    setSelected(c); setNome(c.nome); setEmail(c.email); setTelefone(c.telefone); setShowList(false);
  }

  function onNomeChange(v: string) {
    setNome(v);
    if (selected && v !== selected.nome) setSelected(null);
    setShowList(true);
  }

  function onKeyDownNome(e: React.KeyboardEvent) {
    if (!showList || suggestions.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHighlight(h => Math.min(h+1, suggestions.length-1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight(h => Math.max(h-1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const c = suggestions[highlight];
      if (c) pickCliente(c);
    } else if (e.key === "Escape") { setShowList(false); }
  }

  const isNovo = !selected && nome.trim().length > 0;

  // Gera todas as datas (ISO) da recorrência
  function gerarDatas(): string[] {
    if (!dataStr) return [];
    if (!recorrente || !recAte || recAte < dataStr) return [dataStr];
    const out: string[] = [];
    const [y, m, d] = dataStr.split("-").map(Number);
    const cur = new Date(y, m - 1, d);
    const limite = new Date(Number(recAte.slice(0, 4)), Number(recAte.slice(5, 7)) - 1, Number(recAte.slice(8, 10)));
    let guard = 0;
    while (cur <= limite && guard < 120) {
      out.push(dateISO(cur));
      if (recFreq === "semanal") cur.setDate(cur.getDate() + 7);
      else if (recFreq === "quinzenal") cur.setDate(cur.getDate() + 14);
      else cur.setMonth(cur.getMonth() + 1);
      guard++;
    }
    return out;
  }

  const datasPrevistas = useMemo(() => gerarDatas(), [dataStr, recorrente, recFreq, recAte]);

  const precoTabela = useMemo(() => {
    const sala = salas.find((item) => item.id === selectedSala);
    if (tipo === "diaria") return sala?.preco_diaria == null ? null : Number(sala.preco_diaria);
    if (!horaInicio || !horaFim || horaFim <= horaInicio) return null;
    const [h1, m1] = horaInicio.split(":").map(Number);
    const [h2, m2] = horaFim.split(":").map(Number);
    const horas = (h2 * 60 + m2 - h1 * 60 - m1) / 60;
    return sala?.preco_hora_avulsa == null ? null : horas * Number(sala.preco_hora_avulsa);
  }, [salas, selectedSala, tipo, horaInicio, horaFim]);

  // Cobertura do plano calculada no banco (mesmas regras do painel do cliente).
  const clientePlanoId = selected?.id && crmClientes.some((c) => c.id === selected.id) ? selected.id : null;
  const periodosCobertura = useMemo(
    () => (clientePlanoId && selectedSala && horaFim > horaInicio ? datasPrevistas.map((data) => ({ data, hora_inicio: horaInicio, hora_fim: horaFim })) : []),
    [clientePlanoId, selectedSala, datasPrevistas, horaInicio, horaFim],
  );

  /** Valor de uma ocorrência a partir da cobertura: plano cobre, o restante é adicional ou avulso. */
  function valorDaCobertura(cov: Cobertura, mod: Modalidade | null) {
    const sala = salas.find((item) => item.id === selectedSala);
    const excedentes = Number(cov.excedentes || 0);
    if (excedentes <= 0) return { valor: 0, tipoCobranca: cov.estacao ? "estacao" : "plano" };
    const usarAdicional = cov.permite_adicional && mod === "adicional";
    if (usarAdicional) return { valor: excedentes * Number(cov.preco_adicional || 0), tipoCobranca: "adicional" };
    if (tipo === "diaria" && Number(cov.cobertas || 0) === 0) return { valor: sala?.preco_diaria == null ? null : Number(sala.preco_diaria), tipoCobranca: "avulso" };
    const precoHora = sala?.preco_hora_avulsa == null ? Number(cov.preco_avulso || 0) : Number(sala.preco_hora_avulsa);
    return { valor: excedentes * precoHora, tipoCobranca: "avulso" };
  }

  useEffect(() => {
    const itens = estadoCobertura?.itens || [];
    setCalculandoPlano(!!estadoCobertura?.carregando);
    const primeiro = itens[0];
    if (!primeiro || (primeiro.status === "sem_plano" && Number(primeiro.cobertas_credito || 0) <= 0)) { setCalculoPlano(null); return; }
    const { valor } = valorDaCobertura(primeiro, modalidade);
    setCalculoPlano({
      plano: { id: primeiro.plano_id, nome: primeiro.plano_nome },
      horas: Number(primeiro.horas), cobertas: Number(primeiro.cobertas), excedentes: Number(primeiro.excedentes),
      saldoDepois: Math.max(0, Number(primeiro.saldo) - Number(primeiro.cobertas)), valor,
      justificativa: `${primeiro.cobertas}h cobertas pelo plano ${primeiro.plano_nome}${Number(primeiro.excedentes) ? `; ${primeiro.excedentes}h excedentes` : ""}.`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estadoCobertura, modalidade, tipo, selectedSala, salas]);

  const valorBase = calculoPlano?.valor ?? precoTabela;
  const valorFinal = valorManual.trim() !== "" ? Number(valorManual.replace(",", ".")) || 0 : valorBase;
  const temDesconto = valorFinal != null && valorBase != null && valorFinal < valorBase;

  const temBloqueio = conflitos.some(c => c.tipo === 'bloqueio');
  const temConflitoSala = conflitos.some(c => c.tipo !== 'bloqueio');
  const bloqueiaSalvar = !recorrente && (temBloqueio || temConflitoSala);

  /** Garante o cliente no CRM e devolve o id de clientes_corp para vincular a reserva. */
  async function syncClienteComCRM(): Promise<string | null> {
    const nomeCliente = nome.trim();
    const emailCliente = email.trim();
    const telefoneCliente = telefone.trim();
    if (!nomeCliente) return null;

    const { data: clientesCorp, error: loadErr } = await (supabase.from("clientes_corp") as any)
      .select("id, razao_social, responsavel_nome, responsavel_email, responsavel_telefone")
      .is("deleted_at", null);
    if (loadErr) {
      console.error("Erro ao buscar clientes do CRM:", loadErr);
      return null;
    }

    // Contato da própria recepção não identifica cliente (é usado quando o cliente não informa o dele).
    const contatoDaCasa = (valor: string) => /coworking013/i.test(valor) || valor.replace(/\D/g, "").endsWith("988050358");
    const norm = (v?: string | null) => (v || "").trim().toLowerCase().replace(/\s+/g, " ");
    const nomeNorm = norm(nomeCliente);
    const emailValido = Boolean(emailCliente) && !contatoDaCasa(emailCliente);
    const telValido = telefoneCliente.replace(/\D/g, "").length >= 10 && !contatoDaCasa(telefoneCliente);
    type ClienteCrm = { id: string; razao_social: string | null; responsavel_nome: string | null; responsavel_email: string | null; responsavel_telefone: string | null };
    const lista = (clientesCorp || []) as ClienteCrm[];

    const clienteSelecionado = selected?.id ? lista.find((c) => c.id === selected.id) : null;
    const match = clienteSelecionado
      || lista.find((c) => emailValido && norm(c.responsavel_email) === emailCliente.toLowerCase())
      || lista.find((c) => telValido && (c.responsavel_telefone || "").replace(/\D/g, "") === telefoneCliente.replace(/\D/g, ""))
      || lista.find((c) => norm(c.razao_social) === nomeNorm || norm(c.responsavel_nome) === nomeNorm)
      // Nome digitado com sobrenome a mais ou a menos (ex.: "Guilherme Alves" × "Guilherme Alves Rezende").
      || lista.find((c) => [norm(c.razao_social), norm(c.responsavel_nome)].some((n) => n.length >= 6 && (nomeNorm.startsWith(n + " ") || n.startsWith(nomeNorm + " "))));

    if (match) {
      // Nunca renomeia a ficha existente: só completa contato que esteja vazio.
      const payload: Record<string, any> = {};
      if (!match.responsavel_email && emailValido) payload.responsavel_email = emailCliente;
      if (!match.responsavel_telefone && telValido) payload.responsavel_telefone = telefoneCliente;
      if (Object.keys(payload).length) {
        const { error } = await (supabase.from("clientes_corp") as any).update(payload).eq("id", match.id);
        if (error) console.error("Erro ao atualizar cliente do CRM:", error);
      }
      return match.id;
    }

    const payload: Record<string, any> = {
      razao_social: nomeCliente,
      responsavel_nome: nomeCliente,
      responsavel_email: emailValido ? emailCliente : null,
      responsavel_telefone: telValido ? telefoneCliente : null,
    };

    const { data: criado, error } = await supabase.from("clientes_corp").insert(payload as any).select("id").single();
    if (error) {
      console.error("Erro ao criar cliente do CRM:", error);
      return null;
    }
    return criado?.id ?? null;
  }

  async function save() {
    if (!dataStr) {
      toast({ title: "Informe a data da reserva", variant: "destructive" });
      return;
    }
    if (!nome.trim() || !email.trim() || !telefone.trim()) {
      toast({ title: "Preencha nome, email e telefone", variant: "destructive" });
      return;
    }
    if (!selectedUnidade || !selectedSala) {
      toast({ title: "Escolha a unidade e a sala", description: "A reserva precisa de uma sala definida.", variant: "destructive" });
      return;
    }
    if (estadoCobertura?.precisaEscolha && !modalidade) {
      toast({ title: "Escolha como cobrar", description: "O saldo do plano não cobre todo o horário. Escolha hora adicional ou avulso.", variant: "destructive" });
      return;
    }
    if (horaFim <= horaInicio) {
      toast({ title: "Horário de fim deve ser após o início", variant: "destructive" });
      return;
    }
    setSaving(true);

    const serieId = recorrente && datasPrevistas.length > 1
      ? (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()))
      : null;
    const clienteSelecionadoId = selected?.id && crmClientes.some((c) => c.id === selected.id) ? selected.id : null;
    const clienteCorpId = (await syncClienteComCRM()) || clienteSelecionadoId;

    const datas = datasPrevistas;
    const criadas: string[] = [];
    const puladas: string[] = [];

    for (const dt of datas) {
      // Revalida cada data no servidor antes de inserir
      if (selectedSala) {
        const cfs = await verificarConflitos(selectedSala, dt, horaInicio, horaFim);
        if (cfs.length > 0) {
          puladas.push(dt.split("-").reverse().join("/"));
          continue;
        }
      }
      const horas = horasDaReserva({ hora_inicio: horaInicio, hora_fim: horaFim });
      // Recalcula no banco antes de cada data: as reservas anteriores desta série já contam no saldo.
      let cov: Cobertura | null = null;
      if (clienteCorpId) {
        try { cov = await getCobertura(clienteCorpId, dt, horas, selectedSala, horaInicio); } catch { cov = null; }
      }
      const comPlano = !!cov && (cov.status !== "sem_plano" || Number(cov.cobertas_credito || 0) > 0);
      const calc = comPlano ? valorDaCobertura(cov!, modalidade) : null;
      const ocorrencia = comPlano ? { cobertas: Number(cov!.cobertas), excedentes: Number(cov!.excedentes), valor: calc!.valor } : null;
      const tipoCobranca = calc?.tipoCobranca ?? (clienteCorpId ? "avulso" : null);
      const valorOcorrenciaBase = ocorrencia ? ocorrencia.valor : precoTabela;
      const valorOcorrencia = valorManual.trim() !== "" ? Number(valorManual.replace(",", ".")) || 0 : valorOcorrenciaBase;
      const descontoOcorrencia = valorOcorrencia != null && valorOcorrenciaBase != null && valorOcorrencia < valorOcorrenciaBase;
      const payload: any = {
        nome: nome.trim(), email: email.trim(), telefone: telefone.trim(),
        cliente_corp_id: clienteCorpId,
        ambiente, tipo, data: dt,
        hora_inicio: horaInicio + ":00", hora_fim: horaFim + ":00",
        status, origem, observacoes: observacoes.trim() || null,
        unidade_id: selectedUnidade,
        sala_id: selectedSala,
        valor: valorOcorrencia,
        valor_original: valorOcorrenciaBase,
        plano_id: ocorrencia && (ocorrencia.cobertas > 0 || tipoCobranca === "adicional") ? cov!.plano_id : null,
        tipo_cobranca: tipoCobranca,
        horas_reservadas: horas,
        horas_cobertas_plano: ocorrencia?.cobertas || 0,
        horas_excedentes: ocorrencia ? ocorrencia.excedentes : (clienteCorpId ? horas : 0),
        calculo_justificativa: ocorrencia
          ? `${ocorrencia.cobertas}h cobertas pelo plano ${cov!.plano_nome}${ocorrencia.excedentes ? `; ${ocorrencia.excedentes}h ${tipoCobranca === "adicional" ? "adicionais" : "avulsas"}` : ""}.`
          : "Reserva avulsa conforme o preço configurado para a sala.",
        desconto_motivo: descontoOcorrencia ? (descontoMotivo.trim() || "Desconto concedido pelo gestor") : null,
        desconto_por: descontoOcorrencia ? "admin" : null,
        serie_id: serieId,
      };
      const { data: ins, error } = await (supabase.from("reservations") as any).insert(payload).select("id").single();
      // Horário ocupado (validado no banco): numa recorrência pula a data e segue com as próximas.
      if (error?.code === "23P01" && datas.length > 1) {
        puladas.push(dt.split("-").reverse().join("/"));
        continue;
      }
      if (error) {
        toast({ title: "Erro ao criar reserva", description: friendlyError(error, "Não foi possível criar a reserva."), variant: "destructive" });
        setSaving(false);
        onCreated?.();
        return;
      }
      criadas.push(ins.id);
      try {
        await invokeGoogleSync({ action: "upsert", type: "reserva", id: ins.id });
      } catch {}
    }

    setSaving(false);

    if (criadas.length === 0) {
      toast({
        title: "Nenhuma reserva criada",
        description: `Sala indisponível nas datas: ${puladas.join(", ")}`,
        variant: "destructive",
      });
      return;
    }

    toast({
      title: criadas.length > 1 ? `${criadas.length} reservas criadas` : "Reserva criada",
      description: puladas.length ? `Ignoradas por indisponibilidade: ${puladas.join(", ")}` : undefined,
    });
    onOpenChange(false);
    onCreated?.();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogScrollContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading">
            Nova reserva {date && (
              <span className="text-muted-foreground font-normal text-sm">
                — {date.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "long" })}
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-2">
          <div ref={wrapRef} className="relative">
            <Label className="text-xs flex items-center gap-1">
              Nome do cliente
              {selected ? <span className="text-[10px] text-green-700">• existente</span>
                : isNovo ? <span className="text-[10px] text-blue-700 inline-flex items-center gap-0.5"><UserPlus className="w-3 h-3" /> cadastro rápido</span>
                : null}
            </Label>
            <Input
              value={nome}
              onChange={(e) => onNomeChange(e.target.value)}
              onFocus={() => setShowList(true)}
              onKeyDown={onKeyDownNome}
              placeholder="Digite para buscar ou cadastrar…"
              autoComplete="off"
            />
            {showList && suggestions.length > 0 && (
              <div className="absolute z-50 left-0 right-0 mt-1 bg-popover border rounded-lg shadow-lg max-h-56 overflow-y-auto">
                {suggestions.map((c, i) => (
                  <button
                    key={c.email + c.telefone}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); pickCliente(c); }}
                    onMouseEnter={() => setHighlight(i)}
                    className={`w-full text-left px-3 py-2 flex items-center gap-2 ${i===highlight ? "bg-primary/10" : "hover:bg-muted/50"}`}
                  >
                    <User className="w-3.5 h-3.5 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{c.nome}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{c.email} · {c.telefone}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
            {showList && suggestions.length === 0 && nome.trim() && (
              <div className="absolute z-50 left-0 right-0 mt-1 bg-popover border rounded-lg shadow-lg p-3 flex flex-col gap-2">
                <div className="text-xs text-muted-foreground inline-flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-blue-600" /> Nenhum cliente encontrado.
                </div>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="w-full text-xs h-8 bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100 hover:text-blue-800"
                  onClick={(e) => {
                    e.preventDefault();
                    // Just filling the fields is enough for "Quick Create" as it uses 'nome', 'email', 'telefone' directly in save()
                    setShowList(false);
                    toast({ title: "Modo Cadastro Rápido", description: "Preencha email e telefone abaixo para cadastrar." });
                  }}
                >
                  <Plus className="w-3 h-3 mr-1" /> Usar "{nome}" como novo cliente
                </Button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">Email</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@exemplo.com" />
            </div>
            <div>
              <Label className="text-xs">Telefone</Label>
              <Input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(11) 99999-9999" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2 border-t mt-2">
          <div>
            <Label className="text-xs">Unidade *</Label>
            <Select value={selectedUnidade} onValueChange={setSelectedUnidade}>
              <SelectTrigger><SelectValue placeholder="Escolha a unidade" /></SelectTrigger>
              <SelectContent>
                {unidades.map(u => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Sala *</Label>
            <Select 
              value={selectedSala} 
              onValueChange={setSelectedSala}
              disabled={!selectedUnidade}
            >
              <SelectTrigger><SelectValue placeholder={selectedUnidade ? "Escolha a sala" : "Selecione unidade primeiro"} /></SelectTrigger>
              <SelectContent>
                {salas.map(s => <SelectItem key={s.id} value={s.id}>{s.nome} ({s.tipo})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="hidden">
            <Label className="text-xs">Ambiente (Legacy)</Label>
            <Select value={ambiente} onValueChange={setAmbiente}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="estacao">Estação</SelectItem>
                <SelectItem value="sala_privativa">Sala Privativa</SelectItem>
                <SelectItem value="sala_reuniao">Sala Reunião</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Data</Label>
            <Input type="date" value={dataStr} onChange={(e) => setDataStr(e.target.value)} />
            <p className="text-[10px] text-muted-foreground mt-0.5">Digite ou escolha a data — a reserva aparece no calendário nesse dia.</p>
          </div>
          <div>
            <Label className="text-xs">Tipo</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="hora">Por Hora</SelectItem>
                <SelectItem value="diaria">Diária</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Início</Label>
            <Input type="time" value={horaInicio} onChange={(e) => setHoraInicio(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Fim</Label>
            <Input type="time" value={horaFim} onChange={(e) => setHoraFim(e.target.value)} />
          </div>

          {/* Aviso compacto de disponibilidade abaixo dos campos de horário */}
          <div className="col-span-2 -mt-1">
            {checkingConflitos ? (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Verificando disponibilidade da sala…
              </p>
            ) : temBloqueio ? (
              <p className="text-[11px] text-red-700 flex items-start gap-1">
                <AlertTriangle className="w-3 h-3 mt-[2px] shrink-0" />
                Data bloqueada ({conflitos.filter(c => c.tipo === 'bloqueio').map(c => c.nome).join(", ")}) — escolha outro dia.
              </p>
            ) : temConflitoSala ? (
              <p className="text-[11px] text-red-700 flex items-start gap-1">
                <AlertTriangle className="w-3 h-3 mt-[2px] shrink-0" />
                Sala já ocupada neste horário ({conflitos.filter(c => c.tipo !== 'bloqueio').map(c => `${c.nome} ${c.hora_inicio}-${c.hora_fim}`).join(", ")}). Outros horários do mesmo dia estão livres.
              </p>
            ) : selectedSala ? (
              <p className="text-[11px] text-green-700">Sala disponível neste horário.</p>
            ) : null}
          </div>

          {/* Recorrência */}
          <div className="col-span-2 rounded-lg border p-2 space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={recorrente} onChange={(e) => setRecorrente(e.target.checked)} />
              Repetir reserva (recorrência)
            </label>
            {recorrente && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Frequência</Label>
                  <Select value={recFreq} onValueChange={(v: any) => setRecFreq(v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="semanal">Toda semana (mesmo dia)</SelectItem>
                      <SelectItem value="quinzenal">A cada 15 dias</SelectItem>
                      <SelectItem value="mensal">Todo mês</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Repetir até</Label>
                  <Input type="date" value={recAte} min={dataStr} onChange={(e) => setRecAte(e.target.value)} />
                </div>
                <p className="col-span-2 text-[10px] text-muted-foreground">
                  {recAte
                    ? `Serão criadas ${datasPrevistas.length} reservas. Datas com a sala ocupada, domingos e feriados são automaticamente ignoradas.`
                    : "Informe a data final da recorrência."}
                </p>
              </div>
            )}
          </div>

          <div>
            <Label className="text-xs">Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pendente">Pendente</SelectItem>
                <SelectItem value="confirmada">Confirmada</SelectItem>
                <SelectItem value="realizada">Realizada</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Origem</Label>
            <Select value={origem} onValueChange={setOrigem}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="direto">Direto</SelectItem>
                <SelectItem value="woba">Woba</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label className="text-xs">Observações</Label>
            <Textarea rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} placeholder="Notas internas ou pedido do cliente…" />
          </div>
        </div>

        {periodosCobertura.length > 0 && (
          <div className="mt-3">
            <CoberturaPlanoReserva
              clienteId={clientePlanoId}
              salaId={selectedSala}
              periodos={periodosCobertura}
              modalidade={modalidade}
              onModalidadeChange={setModalidade}
              onEstadoChange={setEstadoCobertura}
            />
          </div>
        )}

        {(() => {
          let horas = 0;
          if (horaInicio && horaFim && horaFim > horaInicio) {
            const [h1, m1] = horaInicio.split(":").map(Number);
            const [h2, m2] = horaFim.split(":").map(Number);
            horas = (h2 * 60 + m2 - h1 * 60 - m1) / 60;
          }
           const preco = valorFinal;
          const detalhe = calculandoPlano ? "Calculando uso do plano…" : calculoPlano
            ? `${calculoPlano.plano.nome} · ${Number(calculoPlano.cobertas ?? 0).toFixed(1)}h cobertas · saldo após: ${Number(calculoPlano.saldoDepois ?? 0).toFixed(1)}h`
             : precoTabela != null ? `Avulso · ${fmtBRL(precoTabela)}` : "Valor sob consulta";
          const AMB_LBL: Record<string,string> = { estacao:"Estação de Trabalho", sala_privativa:"Sala Privativa", sala_reuniao:"Sala de Reunião" };
          const dataTxt = dataStr ? dataStr.split("-").reverse().join("/") : "";
          const hiTxt = tipo === "diaria" ? "09:00" : horaInicio;
          const hfTxt = tipo === "diaria" ? "17:00" : horaFim;
          const desc = `Reserva ${AMB_LBL[ambiente]} (${tipo==="diaria"?"Diaria":"Por Hora"}) - ${dataTxt} ${hiTxt}-${hfTxt}`;
           const cobrarHref = linkCobrancaWhatsApp({ nome, telefone, valor: preco || 0, descricao: desc });
           const cobrarDisabled = !nome.trim() || !telefone.trim() || preco == null || preco <= 0;
          return (
            <div className="mt-3 p-3 rounded-lg border-2 border-primary/30 bg-primary/5 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider">Valor estimado</div>
                  <div className="text-[11px] text-muted-foreground">{detalhe}</div>
                </div>
                <div className="text-right">
                  {temDesconto && precoTabela != null && (
                    <div className="text-[11px] line-through text-muted-foreground">R$ {Number(precoTabela).toFixed(2).replace(".", ",")}</div>
                  )}
                  <div className="font-heading font-black text-2xl text-primary">
                     {preco == null || calculoPlano?.valor === null ? "Sob consulta" : `R$ ${Number(preco).toFixed(2).replace(".", ",")}`}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Valor final (desconto manual)</Label>
                  <Input
                    inputMode="decimal"
                    value={valorManual}
                    onChange={(e) => setValorManual(e.target.value)}
                     placeholder={Number(valorBase ?? 0).toFixed(2).replace(".", ",")}
                  />
                </div>
                <div>
                  <Label className="text-xs">Motivo do desconto</Label>
                  <Input value={descontoMotivo} onChange={(e) => setDescontoMotivo(e.target.value)} placeholder="Ex: cliente parceiro" />
                </div>
              </div>
                {preco > 0 && <Button
                type="button"
                size="sm"
                className="w-full bg-[#25D366] hover:bg-[#1ebe57] text-white"
                disabled={cobrarDisabled}
                onClick={() => { if (!cobrarDisabled) window.open(cobrarHref, "_blank"); }}
                title={cobrarDisabled ? "Preencha nome, telefone e horário" : "Enviar cobrança PIX via WhatsApp"}
              >
                <DollarSign className="w-4 h-4 mr-1" /> Enviar cobrança PIX ({fmtBRL(preco)}) via WhatsApp
                </Button>}
            </div>
          );
        })()}

        <DialogFooter className="mt-3">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving || bloqueiaSalvar || !selectedUnidade || !selectedSala || (!!estadoCobertura && (estadoCobertura.carregando || (estadoCobertura.precisaEscolha && !modalidade)))}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            Criar reserva
          </Button>
        </DialogFooter>
      </DialogScrollContent>
    </Dialog>
  );
}
