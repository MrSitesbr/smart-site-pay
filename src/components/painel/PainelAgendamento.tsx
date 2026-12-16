import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { addMonths, eachDayOfInterval, endOfMonth, format, getDay, isBefore, isSameDay, startOfDay, startOfMonth, subMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, CircleHelp, ImageOff, Loader2, LockKeyhole, Plus, Send, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { isBookableDay } from "@/lib/holidays";
import { toast } from "@/hooks/use-toast";
import { STATUS_SOLICITACAO_LABEL, carregarSolicitacoesDoCliente, indexarPorReserva, inicioDaReserva, type SolicitacaoReserva } from "@/lib/reservaSolicitacoes";
import ReservaSolicitacaoDialog from "./ReservaSolicitacaoDialog";
import CoberturaPlanoReserva, { MENSAGEM_SEM_SALDO, type EstadoCobertura } from "@/components/planos/CoberturaPlanoReserva";
import FiltroSalas, { filtrarSalas, useFiltroSalas } from "@/components/agenda/FiltroSalas";
import { RecursosChips, RecursosIcones, useRecursos } from "@/components/agenda/RecursosChips";
import { algumaUnidadeAberta, carregarHorarios, horarioDoDia, type MapaHorarios } from "@/lib/horarios";
import { getPlanoCards, getResumoPlano, type Modalidade } from "@/lib/planosApi";

interface PainelAgendamentoProps {
  cliente: any;
  user: any;
  onRefresh: () => Promise<void>;
}

type SalaPublica = {
  id: string; nome: string; unidade_id: string | null; unidadeNome: string; abertura: number; fechamento: number;
  fotoUrl: string | null; descricao: string | null; tipo: string; capacidade: number | null;
  recursos: string[]; metragem: number | null;
  /** Horário geral da unidade (reserva quando o dia não tem cadastro). */
  abreGeral: string; fechaGeral: string;
  /** Unidade fechada no dia selecionado (domingo, feriado ou fechada pelo admin). */
  fechadoNoDia?: boolean;
};
type Ocupacao = { sala_id: string; data: string; hora_inicio: string; hora_fim: string; color_slot: number; propria?: boolean; status?: string | null };
type Selecao = { salaId: string; inicioIndex: number; fimIndex: number };
type Periodo = { id: string; salaId: string; data: string; inicio: string; fim: string };
type Ambiente = "estacao" | "sala_privativa" | "sala_reuniao";

function ambienteDaSala(tipo: string): Ambiente {
  if (/privativ/i.test(tipo)) return "sala_privativa";
  if (/reuni|consult|audit/i.test(tipo)) return "sala_reuniao";
  return "estacao";
}

const SLOTS = Array.from({ length: 13 }, (_, index) => 8 * 60 + index * 60);
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const CORES = ["bg-primary", "bg-secondary", "bg-destructive", "bg-accent", "bg-foreground", "bg-muted-foreground"];
const MAX_PERIODOS = 20;

const isoDate = (date: Date) => format(date, "yyyy-MM-dd");
const horarioMinutos = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
const minutos = (valor: string) => { const [h, m] = valor.slice(0, 5).split(":").map(Number); return h * 60 + m; };

// Cores para status das reservas do usuário
const STATUS_COLORS: Record<string, string> = {
  pendente: "bg-yellow-500",
  aprovada: "bg-blue-500",
  confirmada: "bg-blue-600",
  paga: "bg-green-500",
  realizada: "bg-emerald-700",
  concluida: "bg-emerald-700",
  cancelada: "bg-red-500",
};

const STATUS_LABELS: Record<string, string> = {
  pendente: "Pendente",
  aprovada: "Aprovada",
  confirmada: "Confirmada",
  paga: "Pago",
  realizada: "Realizada",
  concluida: "Realizada",
  cancelada: "Cancelada",
};

/** Rótulo dinâmico: pendente com horário já encerrado aparece como "sem check-in". */
function rotuloStatus(status: string | null | undefined, data: string, horaFim: string) {
  const encerrada = new Date(`${data}T${horaFim.slice(0, 5)}:00`) <= new Date();
  if (status === "pendente" && encerrada) return "Sem check-in";
  if (status === "confirmada" && encerrada) return "Realizada";
  return STATUS_LABELS[status || ""] || "Reservado";
}

export default function PainelAgendamento({ cliente, user, onRefresh }: PainelAgendamentoProps) {
  // Cadastro vinculado ao login. Busca próprio para não depender do carregamento do painel
  // (ex.: cadastros duplicados fazem o painel receber cliente nulo e travar o agendamento).
  const [vinculo, setVinculo] = useState<{ id: string; status_acesso: string | null } | null>(null);
  const [verificandoVinculo, setVerificandoVinculo] = useState(true);
  const clienteId: string | null = cliente?.id || vinculo?.id || null;
  const [mes, setMes] = useState(startOfMonth(new Date()));
  const [dia, setDia] = useState(startOfDay(new Date()));
  const [salas, setSalas] = useState<SalaPublica[]>([]);
  const [horarios, setHorarios] = useState<MapaHorarios | null>(null);
  const catalogoRecursos = useRecursos();
  const [filtroSalas, setFiltroSalas] = useFiltroSalas();
  const [unidades, setUnidades] = useState<any[]>([]);
  const [unidadeId, setUnidadeId] = useState("todas");
  const [salaId, setSalaId] = useState("todas");
  const [ocupacoes, setOcupacoes] = useState<Ocupacao[]>([]);
  const [reservasDoUsuario, setReservasDoUsuario] = useState<any[]>([]);
  const [linkParams, setLinkParams] = useSearchParams();
  const [solicitacoes, setSolicitacoes] = useState<Record<string, SolicitacaoReserva>>({});
  const [reservaAberta, setReservaAberta] = useState<any | null>(null);

  // Link vindo do extrato de créditos: abre o dia da reserva e o detalhe dela.
  useEffect(() => {
    const reservaId = linkParams.get("reserva");
    const data = linkParams.get("data");
    if (!reservaId && !data) return;
    if (data) {
      setMes(startOfMonth(new Date(`${data}T12:00:00`)));
      setDia(startOfDay(new Date(`${data}T12:00:00`)));
    }
    const limpar = () => setLinkParams((atual) => { const p = new URLSearchParams(atual); p.delete("reserva"); p.delete("data"); return p; }, { replace: true });
    if (!reservaId) { limpar(); return; }
    const encontrada = reservasDoUsuario.find((r: any) => r.id === reservaId);
    if (encontrada) { setReservaAberta(encontrada); limpar(); return; }
    supabase.from("reservations").select("*").eq("id", reservaId).maybeSingle().then(({ data: unica }) => {
      if (unica) setReservaAberta(unica);
      limpar();
    });
  }, [linkParams, reservasDoUsuario, setLinkParams]);
  const [carregandoSalas, setCarregandoSalas] = useState(true);
  const [carregandoAgenda, setCarregandoAgenda] = useState(false);
  const [solicitando, setSolicitando] = useState(false);
  const [selecao, setSelecao] = useState<Selecao | null>(null);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [salaDetalhes, setSalaDetalhes] = useState<SalaPublica | null>(null);
  const [confirmacaoAberta, setConfirmacaoAberta] = useState(false);
  const [criacaoManualAberta, setCriacaoManualAberta] = useState(false);
  const [dataManual, setDataManual] = useState(isoDate(new Date()));
  const [salaManualId, setSalaManualId] = useState("");
  const [inicioManual, setInicioManual] = useState("09:00");
  const [fimManual, setFimManual] = useState("10:00");
  const [modalidade, setModalidade] = useState<Modalidade | null>(null);
  const [estadoCobertura, setEstadoCobertura] = useState<EstadoCobertura | null>(null);
  const faltaEscolherPagamento = !!estadoCobertura && (estadoCobertura.carregando || estadoCobertura.bloqueado || (estadoCobertura.precisaEscolha && !modalidade));
  const arrastandoRef = useRef(false);
  const selecaoRef = useRef<Selecao | null>(null);
  // No celular o toque precisa rolar a grade; a seleção por arraste fica só para o mouse.
  const tipoPonteiroRef = useRef<string>("mouse");

  const atualizarSelecao = (valor: Selecao | null) => { selecaoRef.current = valor; setSelecao(valor); };

  // Carregar salas e unidades
  useEffect(() => {
    let ativo = true;
    async function carregarDados() {
      setCarregandoSalas(true);

      // Carregar salas disponíveis
      const { data: salasData, error: salasError } = await supabase
        .from("salas")
        .select("id, nome, unidade_id, status, foto_url, descricao, tipo, capacidade, recursos, metadata, unidades(nome, horario_abertura, horario_fechamento)")
        .in("status", ["disponivel", "ativa"])
        .order("nome");

      if (!ativo) return;
      if (salasError) {
        toast({ title: "Não foi possível carregar as salas", description: salasError.message, variant: "destructive" });
        setCarregandoSalas(false);
        return;
      }

      const { data: unidadesData, error: unidadesError } = await supabase
        .from("unidades")
        .select("id, nome, horario_abertura, horario_fechamento")
        .ilike("status", "ativ%")
        .order("nome");

      if (unidadesError) {
        toast({ title: "Não foi possível carregar as unidades", description: unidadesError.message, variant: "destructive" });
        setCarregandoSalas(false);
        return;
      }

      const dadosUnidades = new Map<string, any>(unidadesData.map((u: any) => [u.id, u]));
      setUnidades(unidadesData || []);

      const salasProcessadas = (salasData || []).map((sala: any) => {
        const unidade = dadosUnidades.get(String(sala.unidade_id));
        return {
          id: sala.id,
          nome: sala.nome,
          unidade_id: sala.unidade_id,
          unidadeNome: unidade?.nome || "Unidade",
          abertura: minutos(unidade?.horario_abertura || "08:00"),
          fechamento: minutos(unidade?.horario_fechamento || "21:00"),
          fotoUrl: sala.foto_url || null,
          descricao: sala.descricao,
          tipo: sala.tipo,
          capacidade: sala.capacidade,
          recursos: sala.recursos || [],
          metragem: Number(sala.metadata?.metragem) || null,
          abreGeral: String(unidade?.horario_abertura || "08:00").slice(0, 5),
          fechaGeral: String(unidade?.horario_fechamento || "21:00").slice(0, 5),
        };
      }).filter((sala: any) => sala.unidade_id);

      setSalas(salasProcessadas);
      setHorarios(await carregarHorarios());
      setCarregandoSalas(false);
    }

    void carregarDados();
    return () => { ativo = false; };
  }, []);

  useEffect(() => {
    let ativo = true;
    async function verificarVinculo() {
      setVerificandoVinculo(true);
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id || user?.id;
      if (!userId) { if (ativo) { setVinculo(null); setVerificandoVinculo(false); } return; }
      try { await (supabase as any).rpc("vincular_ficha_por_email"); } catch { /* segue sem vínculo */ }
      const { data } = await supabase
        .from("clientes_corp")
        .select("id, status_acesso")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("status_acesso", { ascending: true })
        .limit(5);
      if (!ativo) return;
      const lista = data || [];
      setVinculo(lista.find((item) => item.status_acesso === "aprovado") || lista[0] || null);
      setVerificandoVinculo(false);
    }
    void verificarVinculo();
    return () => { ativo = false; };
  }, [user?.id]);

  // Sem plano ativo e sem créditos extras (vigentes ou futuros): o cliente não pode reservar.
  const [semSaldo, setSemSaldo] = useState(false);
  useEffect(() => {
    if (!clienteId) { setSemSaldo(false); return; }
    let ativo = true;
    Promise.all([getResumoPlano(clienteId), getPlanoCards(clienteId)])
      .then(([resumo, cards]) => {
        if (!ativo) return;
        const temPlano = !!resumo?.plano_nome && ["ativo", "a_revisar", "nao_iniciado"].includes(resumo.status);
        const creditos = (cards || [])
          .filter((c) => (c.tipo === "credito" || c.tipo === "bonus") && (c.status === "vigente" || c.status === "futuro") && !c.cancelado)
          .reduce((acc, c) => acc + Math.max(0, Number(c.horas_total) - Number(c.horas_usadas)), 0);
        setSemSaldo(!temPlano && creditos <= 0);
      })
      .catch(() => { if (ativo) setSemSaldo(false); });
    return () => { ativo = false; };
  }, [clienteId, reservasDoUsuario.length]);

  const statusAcesso = vinculo?.status_acesso ?? cliente?.status_acesso ?? null;
  /** Motivo, em linguagem do cliente, para não poder agendar agora (null = pode agendar). */
  const motivoBloqueio = verificandoVinculo ? null
    : !clienteId ? "Sua conta ainda não está vinculada a um cadastro de cliente. Fale com a equipe pelo WhatsApp (13) 98805-0358 para liberar o agendamento."
    : statusAcesso && statusAcesso !== "aprovado" ? "Seu cadastro ainda aguarda liberação da equipe. Assim que for aprovado, você poderá agendar."
    : semSaldo ? `Você não tem saldo de créditos para reservar. ${MENSAGEM_SEM_SALDO}`
    : null;

  function avisarBloqueio() {
    if (!motivoBloqueio) return false;
    toast({ title: semSaldo ? "Saldo de créditos necessário" : "Não é possível agendar ainda", description: motivoBloqueio, variant: "destructive" });
    return true;
  }

  // Horário de cada sala no dia selecionado (por dia da semana da unidade).
  const salasDoDia = useMemo(() => salas.map((sala) => {
    const h = horarioDoDia(horarios, sala.unidade_id, new Date(`${isoDate(dia)}T12:00:00`), { abre: sala.abreGeral, fecha: sala.fechaGeral });
    return { ...sala, abertura: minutos(h.abre), fechamento: minutos(h.fecha), fechadoNoDia: h.fechado };
  }), [salas, horarios, dia]);

  const salasFiltradas = useMemo(() => {
    if (unidadeId === "todas") return salasDoDia;
    return salasDoDia.filter((sala) => sala.unidade_id === unidadeId);
  }, [salasDoDia, unidadeId]);

  useEffect(() => {
    if (salaId !== "todas" && !salasFiltradas.some((sala) => sala.id === salaId)) setSalaId("todas");
  }, [salaId, salasFiltradas]);

  // Carregar agenda
  const carregarAgenda = useCallback(async () => {
    setCarregandoAgenda(true);

    // Carregar ocupacoes (todas as reservas de todos os usuários)
    const { data: ocupacoesData, error: ocupacoesError } = await supabase.rpc("get_public_room_availability", {
      p_start_date: isoDate(startOfMonth(mes)),
      p_end_date: isoDate(endOfMonth(mes)),
      p_sala_id: salaId === "todas" ? undefined : salaId
    });

    if (ocupacoesError) {
      toast({ title: "Não foi possível consultar a agenda", description: ocupacoesError.message, variant: "destructive" });
      setOcupacoes([]);
    } else {
      setOcupacoes((ocupacoesData || []) as Ocupacao[]);
    }

    // Carregar reservas do usuário logado
    const { data: reservasData, error: reservasError } = clienteId
      ? await supabase
          .from("reservations")
          .select("*")
          .eq("cliente_corp_id", clienteId)
          .gte("data", isoDate(startOfMonth(mes)))
          .lte("data", isoDate(endOfMonth(mes)))
          .order("data", { ascending: true })
      : { data: [], error: null };

    if (reservasError) {
      console.error("Erro ao carregar reservas:", reservasError);
    } else {
      setReservasDoUsuario(reservasData || []);
    }

    if (clienteId) {
      try {
        setSolicitacoes(indexarPorReserva(await carregarSolicitacoesDoCliente(clienteId)));
      } catch (error) {
        console.error("Erro ao carregar solicitações de reserva:", error);
      }
    }

    setCarregandoAgenda(false);
  }, [mes, salaId, clienteId]);

  useEffect(() => { void carregarAgenda(); }, [carregarAgenda]);

  const proximasReservas = useMemo(() => {
    const agora = new Date();
    return reservasDoUsuario
      .filter((reserva) => reserva.id && reserva.status !== "cancelada" && reserva.status !== "realizada" && inicioDaReserva(reserva) > agora)
      .sort((a, b) => inicioDaReserva(a).getTime() - inicioDaReserva(b).getTime())
      .slice(0, 9);
  }, [reservasDoUsuario]);

  const dias = useMemo(() => eachDayOfInterval({ start: startOfMonth(mes), end: endOfMonth(mes) }), [mes]);
  const ocupacoesDoDia = ocupacoes.filter((item) => item.data === isoDate(dia));
  const idsUnidades = Array.from(new Set(salasFiltradas.map((sala) => sala.unidade_id).filter(Boolean))) as string[];
  const diaFechado = (data: Date) => (horarios && idsUnidades.length
    ? !algumaUnidadeAberta(horarios, idsUnidades, new Date(`${isoDate(data)}T12:00:00`))
    : !isBookableDay(new Date(`${isoDate(data)}T12:00:00`)));
  const diaBloqueado = isBefore(dia, startOfDay(new Date())) || diaFechado(dia);
  const salasGantt = filtrarSalas(salaId === "todas" ? salasFiltradas : salasFiltradas.filter((sala) => sala.id === salaId), filtroSalas);
  const slotsVisiveis = useMemo(() => {
    if (!salasGantt.length) return SLOTS;
    const abertura = Math.min(...salasGantt.map((sala) => sala.abertura));
    const fechamento = Math.max(...salasGantt.map((sala) => sala.fechamento));
    return SLOTS.filter((slot) => slot >= abertura && slot < fechamento);
  }, [salasGantt]);

  const foraDoExpediente = (id: string, index: number) => {
    const sala = salasDoDia.find((item) => item.id === id);
    const slot = slotsVisiveis[index];
    return !sala || !!sala.fechadoNoDia || slot < sala.abertura || slot + 60 > sala.fechamento;
  };

  const ocupacaoNoSlot = (id: string, index: number) => {
    const inicio = slotsVisiveis[index], fim = inicio + 60;
    return ocupacoesDoDia.find((item) => item.sala_id === id && inicio < minutos(item.hora_fim) && fim > minutos(item.hora_inicio));
  };

  const reservaDoUsuarioNoSlot = (id: string, index: number) => {
    const inicio = slotsVisiveis[index], fim = inicio + 60;
    return reservasDoUsuario.find((r: any) =>
      r.sala_id === id &&
      r.data === isoDate(dia) &&
      inicio < minutos(r.hora_fim) &&
      fim > minutos(r.hora_inicio)
    );
  };

  const periodoNoSlot = (id: string, index: number) => {
    const inicio = slotsVisiveis[index], fim = inicio + 60;
    return periodos.find((item) => item.salaId === id && item.data === isoDate(dia) && inicio < minutos(item.fim) && fim > minutos(item.inicio));
  };

  const intervaloLivre = (id: string, a: number, b: number) => {
    const inicio = Math.min(a, b), fim = Math.max(a, b);
    return Array.from({ length: fim - inicio + 1 }, (_, offset) => inicio + offset).every((index) =>
      !foraDoExpediente(id, index) &&
      !ocupacaoNoSlot(id, index) &&
      !periodoNoSlot(id, index)
    );
  };

  const slotSelecionado = (id: string, index: number) =>
    Boolean(periodoNoSlot(id, index)) ||
    (selecao?.salaId === id && index >= Math.min(selecao.inicioIndex, selecao.fimIndex) && index <= Math.max(selecao.inicioIndex, selecao.fimIndex));

  const adicionarSelecao = useCallback((atual: Selecao) => {
    const inicio = horarioMinutos(slotsVisiveis[Math.min(atual.inicioIndex, atual.fimIndex)]);
    const fim = horarioMinutos(slotsVisiveis[Math.max(atual.inicioIndex, atual.fimIndex)] + 60);
    const novo: Periodo = { id: `${isoDate(dia)}-${inicio}-${fim}`, salaId: atual.salaId, data: isoDate(dia), inicio, fim };
    setPeriodos((lista) => lista.some((item) => item.id === novo.id) ? lista : [...lista, novo].sort((a, b) => `${a.data}${a.inicio}`.localeCompare(`${b.data}${b.inicio}`)));
    setConfirmacaoAberta(true);
  }, [dia, slotsVisiveis]);

  useEffect(() => {
    const finalizar = () => {
      if (!arrastandoRef.current) return;
      arrastandoRef.current = false;
      const atual = selecaoRef.current;
      if (atual) adicionarSelecao(atual);
    };
    window.addEventListener("pointerup", finalizar);
    window.addEventListener("pointercancel", finalizar);
    return () => {
      window.removeEventListener("pointerup", finalizar);
      window.removeEventListener("pointercancel", finalizar);
    };
  }, [adicionarSelecao]);

  const salaSelecionada = selecao ? salasDoDia.find((sala) => sala.id === selecao.salaId) : null;
  const salaDosPeriodos = periodos.length ? salasDoDia.find((sala) => sala.id === periodos[0].salaId) : salaSelecionada;

  function abrirCriacaoManual() {
    setDataManual(isoDate(dia));
    setSalaManualId(salaId === "todas" ? "" : salaId);
    setInicioManual("09:00");
    setFimManual("10:00");
    setCriacaoManualAberta(true);
  }

  async function solicitarReservaManual() {
    if (avisarBloqueio()) return;
    if (!salaManualId) {
      toast({ title: "Escolha a unidade e a sala", description: "A sala é obrigatória para solicitar a reserva.", variant: "destructive" });
      return;
    }
    if (!dataManual || inicioManual >= fimManual) {
      toast({ title: "Revise data e horário", description: "O horário final deve ser posterior ao inicial.", variant: "destructive" });
      return;
    }
    if (![inicioManual, fimManual].every((value) => ["00", "30"].includes(value.slice(3, 5)))) {
      toast({ title: "Horário inválido", description: "Escolha horários em intervalos de 30 minutos.", variant: "destructive" });
      return;
    }
    if (faltaEscolherPagamento) {
      toast(estadoCobertura?.bloqueado ? { title: "Saldo insuficiente", description: MENSAGEM_SEM_SALDO, variant: "destructive" } : { title: "Escolha como pagar", description: "O saldo do plano não cobre todo o horário. Escolha hora adicional ou avulso.", variant: "destructive" });
      return;
    }
    setSolicitando(true);
    try {
      const { error } = await (supabase.rpc as any)("request_authenticated_reservations", {
        p_sala_id: salaManualId,
        p_periodos: [{ data: dataManual, hora_inicio: inicioManual, hora_fim: fimManual }],
        p_modalidade: modalidade,
      });
      if (error) {
        toast({ title: "Não foi possível solicitar a reserva", description: error.message, variant: "destructive" });
        return;
      }
      toast({ title: "Reserva confirmada", description: "Ela já aparece na sua agenda." });
      setCriacaoManualAberta(false);
      setModalidade(null);
      setMes(startOfMonth(new Date(`${dataManual}T12:00:00`)));
      setDia(startOfDay(new Date(`${dataManual}T12:00:00`)));
      await onRefresh();
    } catch (error) {
      toast({ title: "Não foi possível solicitar a reserva", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSolicitando(false);
    }
  }

  function iniciarSelecao(id: string, index: number) {
    const periodoSelecionado = periodoNoSlot(id, index);
    if (periodoSelecionado) {
      removerPeriodo(periodoSelecionado.id);
      return;
    }
    if (foraDoExpediente(id, index) || ocupacaoNoSlot(id, index)) return;
    if (periodos.length && periodos[0].salaId !== id) {
      toast({ title: "Escolha a mesma sala", description: "Envie esta solicitação ou remova os períodos antes de escolher outra sala." });
      return;
    }
    if (periodos.length >= MAX_PERIODOS) {
      toast({ title: "Limite atingido", description: `Você pode enviar até ${MAX_PERIODOS} períodos por solicitação.` });
      return;
    }
    arrastandoRef.current = true;
    setConfirmacaoAberta(false);
    atualizarSelecao({ salaId: id, inicioIndex: index, fimIndex: index });
  }

  /** Seleção de um único horário (toque ou teclado); a duração é ajustada na confirmação. */
  function selecionarSlotUnico(id: string, index: number) {
    const periodo = periodoNoSlot(id, index);
    if (periodo) { removerPeriodo(periodo.id); return; }
    iniciarSelecao(id, index);
    if (!arrastandoRef.current) return;
    arrastandoRef.current = false;
    adicionarSelecao({ salaId: id, inicioIndex: index, fimIndex: index });
  }

  function alterarPeriodo(id: string, campo: "inicio" | "fim", valor: string) {
    setPeriodos((lista) => lista.map((item) => item.id === id ? { ...item, [campo]: valor } : item));
  }

  function ampliarSelecao(id: string, index: number) {
    const atual = selecaoRef.current;
    if (!arrastandoRef.current || !atual || atual.salaId !== id || !intervaloLivre(id, atual.inicioIndex, index)) return;
    atualizarSelecao({ ...atual, fimIndex: index });
  }

  // Função para solicitar nova reserva
  async function solicitarNovaReserva() {
    if (avisarBloqueio()) return;
    if (!periodos.length || !salaDosPeriodos) {
      toast({ title: "Escolha um horário", description: "Arraste pelos horários livres de uma sala para montar a solicitação.", variant: "destructive" });
      return;
    }
    if (periodos.some((item) => !item.inicio || !item.fim || item.inicio >= item.fim || ![item.inicio, item.fim].every((valor) => ["00", "30"].includes(valor.slice(3, 5))))) {
      toast({ title: "Revise os horários", description: "O término deve ser depois do início, em intervalos de 30 minutos.", variant: "destructive" });
      return;
    }

    if (faltaEscolherPagamento) {
      toast(estadoCobertura?.bloqueado ? { title: "Saldo insuficiente", description: MENSAGEM_SEM_SALDO, variant: "destructive" } : { title: "Escolha como pagar", description: "O saldo do plano não cobre todos os horários. Escolha hora adicional ou avulso.", variant: "destructive" });
      return;
    }

    setSolicitando(true);

    try {
      const { error } = await (supabase.rpc as any)("request_authenticated_reservations", {
        p_sala_id: salaDosPeriodos.id,
        p_periodos: periodos.map(({ data, inicio, fim }) => ({ data, hora_inicio: inicio, hora_fim: fim })),
        p_modalidade: modalidade,
      });
      if (error) {
        toast({ title: "Não foi possível solicitar", description: error.message || "Revise os períodos escolhidos e tente novamente.", variant: "destructive" });
        setSolicitando(false);
        return;
      }

      toast({
        title: periodos.length > 1 ? "Reservas confirmadas" : "Reserva confirmada",
        description: `${periodos.length} período${periodos.length > 1 ? "s confirmados" : " confirmado"}. Já aparece na sua agenda.`
      });
      setConfirmacaoAberta(false);
      atualizarSelecao(null);
      setPeriodos([]);
      setModalidade(null);
      await carregarAgenda();
      if (onRefresh) await onRefresh();

    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    }
    setSolicitando(false);
  }

  function removerPeriodo(id: string) {
    setPeriodos((lista) => {
      const atualizada = lista.filter((item) => item.id !== id);
      if (!atualizada.length) setConfirmacaoAberta(false);
      return atualizada;
    });
  }

  // Contar reservas do usuário por dia para mostrar no calendário mensal
  const reservasPorDia = useMemo(() => {
    const map = new Map<string, any[]>();
    reservasDoUsuario.forEach((r) => {
      const key = r.data;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    });
    return map;
  }, [reservasDoUsuario]);

  return (
    <div className="min-h-screen bg-muted/30 p-4">
      {/* Header da página */}
      <div className="mb-5 flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 font-heading text-xs font-bold uppercase text-primary">Agendamento</p>
          <h1 className="font-heading text-3xl font-black sm:text-4xl">Agenda de salas</h1>
          <p className="mt-2 text-sm text-foreground/70">Escolha uma data e arraste pelos horários livres para reservar.</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={() => {
          if (avisarBloqueio()) return;
          if (!salasFiltradas.length) { toast({ title: "Nenhuma sala disponível", description: "Troque o filtro de unidade para ver as salas.", variant: "destructive" }); return; }
          abrirCriacaoManual();
        }} disabled={carregandoSalas}>
          <Plus className="mr-2 h-4 w-4" /> Criar reserva
        </Button>
      </div>

      {motivoBloqueio && (
        <div role="alert" className="mb-4 flex max-w-5xl items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <p>{motivoBloqueio}</p>
        </div>
      )}

      {/* Controles de filtro e mês */}
      <section className="mb-4 rounded-lg border-2 border-border bg-card p-3 shadow-sm sm:p-4">
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div>
            <label className="mb-2 block text-sm font-semibold">Unidade</label>
            <Select value={unidadeId} onValueChange={setUnidadeId} disabled={carregandoSalas}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as unidades</SelectItem>
                {unidades.map((unidade) => (
                  <SelectItem key={unidade.id} value={unidade.id}>{unidade.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold">Sala</label>
            <Select value={salaId} onValueChange={setSalaId} disabled={carregandoSalas}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as salas</SelectItem>
                {salasFiltradas.map((sala) => (
                  <SelectItem key={sala.id} value={sala.id}>{sala.nome} · {sala.unidadeNome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => setMes((atual) => subMonths(atual, 1))} aria-label="Mês anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <p className="min-w-40 text-center font-heading font-bold capitalize">{format(mes, "MMMM 'de' yyyy", { locale: ptBR })}</p>
            <Button variant="outline" size="icon" onClick={() => setMes((atual) => addMonths(atual, 1))} aria-label="Próximo mês">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Calendário mensal */}
        <div className="grid grid-cols-7 gap-1">
          {DIAS_SEMANA.map((nome) => (
            <div key={nome} className="py-1 text-center text-[11px] font-bold text-foreground/70 sm:text-xs">{nome}</div>
          ))}
          {Array.from({ length: getDay(startOfMonth(mes)) }).map((_, index) => (
            <div key={`empty-${index}`} />
          ))}
          {dias.map((data) => {
            const selecionado = isSameDay(data, dia);
            const bloqueado = isBefore(data, startOfDay(new Date())) || diaFechado(data);
            const key = isoDate(data);
            const info = reservasPorDia.get(key);
            const qtd = info ? info.length : 0;

            return (
              <Button
                key={key}
                variant={selecionado ? "default" : "outline"}
                className="h-11 flex-col gap-0 border-border p-0.5 sm:h-12"
                onClick={() => { setDia(data); atualizarSelecao(null); }}
                disabled={bloqueado}
              >
                <span className="text-sm font-bold">{format(data, "d")}</span>
                <span className="text-[9px] font-semibold sm:text-[10px]">
                  {bloqueado ? "Fechado" : qtd ? `${qtd} reserva${qtd > 1 ? "s" : ""}` : "Livre"}
                </span>
              </Button>
            );
          })}
        </div>
      </section>

      {/* Grade de horários do dia */}
      <section className="overflow-hidden rounded-lg border-2 border-border bg-card shadow-sm" aria-label="Agenda de horários do dia">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border bg-muted/50 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-primary">
              <CalendarDays className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-heading text-base font-bold capitalize text-foreground">
                {format(dia, "EEEE, d 'de' MMMM", { locale: ptBR })}
              </h2>
              <p className="text-xs font-medium text-foreground/70">Clique e arraste para selecionar um período</p>
            </div>
          </div>
          <FiltroSalas salas={salasFiltradas} catalogo={catalogoRecursos} valor={filtroSalas} onChange={setFiltroSalas} />
        </div>

        {carregandoAgenda ? (
          <div className="flex min-h-56 items-center justify-center text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Consultando agenda...
          </div>
        ) : diaBloqueado ? (
          <div className="m-4 rounded-md border-2 border-dashed p-8 text-center text-sm text-muted-foreground">
            Não há atendimento nesta data.
          </div>
        ) : salasGantt.length === 0 ? (
          <div className="m-4 rounded-md border-2 border-dashed p-8 text-center text-sm text-muted-foreground">
            Nenhuma sala encontrada neste filtro.
          </div>
        ) : (
          <div className="max-h-[620px] overflow-auto select-none">
            <div className="min-w-[680px]">
              {/* Header das salas */}
              <div className="sticky top-0 z-20 grid border-b-2 border-border bg-muted" style={{
                gridTemplateColumns: `64px repeat(${salasGantt.length}, minmax(150px, 1fr))`
              }}>
                <div className="flex items-center px-2 py-2 text-xs font-bold text-foreground">Hora</div>
                {salasGantt.map((sala) => (
                  <div key={sala.id} className="border-l-2 border-border px-2 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-9 w-11 shrink-0 overflow-hidden rounded border border-border bg-background">
                        {sala.fotoUrl ? (
                          <img src={sala.fotoUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-muted-foreground">
                            <ImageOff className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 text-left">
                        <p className="truncate text-xs font-bold text-foreground sm:text-sm">{sala.nome}</p>
                        <p className="truncate text-[10px] font-medium text-foreground/70">{sala.unidadeNome}</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        aria-label={`Mais informações sobre ${sala.nome}`}
                        title="Mais informações"
                        onClick={() => setSalaDetalhes(sala)}
                      >
                        <CircleHelp className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-2 text-[10px] font-medium text-foreground/70">
                      <span>{sala.fechadoNoDia ? "Fechado neste dia" : `${horarioMinutos(sala.abertura)}–${horarioMinutos(sala.fechamento)}`}</span>
                      <RecursosIcones ids={sala.recursos} catalogo={catalogoRecursos} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Slots de tempo */}
              {slotsVisiveis.map((slot, index) => (
                <div key={slot} className={`grid border-b border-border ${index % 2 ? "bg-muted/30" : "bg-background"}`} style={{
                  gridTemplateColumns: `64px repeat(${salasGantt.length}, minmax(150px, 1fr))`
                }}>
                  <div className="flex min-h-9 items-center border-r border-border px-2 text-[11px] font-bold text-foreground">
                    {horarioMinutos(slot)}
                  </div>
                  {salasGantt.map((sala) => {
                    const ocupacao = ocupacaoNoSlot(sala.id, index);
                    const reservaUser = reservaDoUsuarioNoSlot(sala.id, index);
                    const selecionado = slotSelecionado(sala.id, index);
                    const fechado = foraDoExpediente(sala.id, index);
                    const indisponivel = Boolean(ocupacao || fechado);

                    // Reserva do próprio cliente: mostra como "Sua reserva" com a cor do status
                    const minhaReserva = (reservaUser && reservaUser.status !== "cancelada") ? reservaUser : ocupacao?.propria ? ocupacao : null;
                    if (minhaReserva) {
                      const statusColor = STATUS_COLORS[minhaReserva.status || ""] || "bg-blue-500";
                      const statusLabel = `Sua reserva · ${rotuloStatus(minhaReserva.status, minhaReserva.data, minhaReserva.hora_fim)}`;
                      const reservaClicavel = reservaUser?.id && reservaUser.status !== "cancelada" ? reservaUser : null;
                      const pedidoPendente = reservaClicavel && solicitacoes[reservaClicavel.id]?.status === "pendente";
                      return (
                        <button
                          key={sala.id}
                          type="button"
                          disabled={!reservaClicavel}
                          onClick={() => reservaClicavel && setReservaAberta(reservaClicavel)}
                          aria-label={`${statusLabel}. Abrir detalhes da reserva`}
                          className={`relative min-h-9 border-l border-border ${statusColor} text-white text-[9px] font-bold ${reservaClicavel ? "cursor-pointer hover:brightness-110" : "cursor-not-allowed"}`}
                        >
                          <div className="flex h-full items-center justify-center px-1">
                            {statusLabel}
                          </div>
                          {pedidoPendente && <span className="absolute right-0.5 top-0.5 rounded bg-amber-400 px-1 text-[8px] text-black">Pedido</span>}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={sala.id}
                        role="button"
                        tabIndex={indisponivel ? -1 : 0}
                          aria-label={indisponivel ? `${sala.nome}, ${horarioMinutos(slot)}, indisponível` : periodoNoSlot(sala.id, index) ? `${sala.nome}, ${horarioMinutos(slot)}, selecionado; pressione Enter para remover` : `${sala.nome}, ${horarioMinutos(slot)}, disponível`}
                        onPointerDown={(event) => {
                          tipoPonteiroRef.current = event.pointerType;
                          if (event.pointerType !== "mouse") return;
                          event.preventDefault();
                          iniciarSelecao(sala.id, index);
                        }}
                        onPointerEnter={() => ampliarSelecao(sala.id, index)}
                        onClick={() => {
                          if (tipoPonteiroRef.current !== "mouse" && !indisponivel) selecionarSlotUnico(sala.id, index);
                        }}
                        onKeyDown={(event) => {
                          if (!indisponivel && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            selecionarSlotUnico(sala.id, index);
                          }
                        }}
                        className={`relative min-h-9 border-l border-border transition-colors ${
                          ocupacao ? `${CORES[ocupacao.color_slot % CORES.length]} cursor-not-allowed text-primary-foreground` :
                          fechado ? "cursor-not-allowed bg-muted text-muted-foreground" :
                          selecionado ? "cursor-grabbing bg-primary/20 ring-2 ring-inset ring-primary" :
                          "cursor-crosshair hover:bg-primary/10"
                        }`}
                      >
                        {ocupacao ? (
                          <div className="flex h-full items-center justify-center px-1 text-[10px] font-bold">
                            <span className="mr-1">🔒</span>Indisponível
                          </div>
                        ) : fechado ? (
                          <div className="flex h-full items-center justify-center text-[9px] font-semibold uppercase">Fechado</div>
                        ) : selecionado ? (
                          <span className="absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-primary" />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {proximasReservas.length > 0 && (
        <section className="rounded-lg border bg-card p-4">
          <h3 className="mb-3 font-heading text-lg font-black">Suas próximas reservas</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {proximasReservas.map((reserva) => {
              const pedido = solicitacoes[reserva.id];
              return (
                <button key={reserva.id} type="button" onClick={() => setReservaAberta(reserva)}
                  className="rounded-md border bg-background p-3 text-left transition-colors hover:border-primary">
                  <p className="font-semibold">{format(new Date(`${reserva.data}T12:00:00`), "dd/MM/yyyy")} · {reserva.hora_inicio?.slice(0, 5)}–{reserva.hora_fim?.slice(0, 5)}</p>
                  <p className="text-xs text-muted-foreground">{salas.find((sala) => sala.id === reserva.sala_id)?.nome || "Sala"} · {rotuloStatus(reserva.status, reserva.data, reserva.hora_fim)}</p>
                  {pedido?.status === "pendente"
                    ? <p className="mt-1 text-xs font-semibold text-amber-600">Pedido de {pedido.tipo === "cancelamento" ? "cancelamento" : "alteração"} · {STATUS_SOLICITACAO_LABEL.pendente}</p>
                    : <p className="mt-1 text-xs font-semibold text-primary">Cancelar ou alterar</p>}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <ReservaSolicitacaoDialog
        reserva={reservaAberta}
        salaNome={salas.find((sala) => sala.id === reservaAberta?.sala_id)?.nome}
        solicitacao={reservaAberta ? solicitacoes[reservaAberta.id] : null}
        onOpenChange={(aberto) => { if (!aberto) setReservaAberta(null); }}
        onEnviada={() => void carregarAgenda()}
      />

      <Dialog open={criacaoManualAberta} onOpenChange={setCriacaoManualAberta}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-black">Nova solicitação de reserva</DialogTitle>
            <DialogDescription>Escolha a data, a sala e o horário que pretende utilizar.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <label className="text-sm font-semibold" htmlFor="manual-booking-room">Unidade e sala *</label>
              <Select value={salaManualId || undefined} onValueChange={setSalaManualId}>
                <SelectTrigger id="manual-booking-room"><SelectValue placeholder="Selecione a sala" /></SelectTrigger>
                <SelectContent>
                  {salasFiltradas.map((sala) => <SelectItem key={sala.id} value={sala.id}>{sala.nome} · {sala.unidadeNome}</SelectItem>)}
                </SelectContent>
              </Select>
              {!salaManualId && <p className="text-xs text-muted-foreground">Escolha a sala para enviar a solicitação.</p>}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <label className="text-sm font-semibold" htmlFor="manual-booking-date">Data</label>
              <Input id="manual-booking-date" type="date" value={dataManual} min={isoDate(new Date())} onChange={(event) => setDataManual(event.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold" htmlFor="manual-booking-start">Início</label>
              <Input id="manual-booking-start" type="time" step="1800" value={inicioManual} onChange={(event) => setInicioManual(event.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold" htmlFor="manual-booking-end">Término</label>
              <Input id="manual-booking-end" type="time" step="1800" value={fimManual} onChange={(event) => setFimManual(event.target.value)} />
            </div>
            {criacaoManualAberta && salaManualId && (
              <div className="sm:col-span-2">
                <CoberturaPlanoReserva
                  clienteId={clienteId}
                  salaId={salaManualId}
                  periodos={[{ data: dataManual, hora_inicio: inicioManual, hora_fim: fimManual }]}
                  modalidade={modalidade}
                  onModalidadeChange={setModalidade}
                  onEstadoChange={setEstadoCobertura}
                aplicarBloqueio
                />
              </div>
            )}
            <p className="text-xs text-muted-foreground sm:col-span-2">As solicitações ficam pendentes até a confirmação da equipe. O sistema valida expediente, feriados e conflitos ao enviar.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCriacaoManualAberta(false)} disabled={solicitando}>Cancelar</Button>
            <Button onClick={() => void solicitarReservaManual()} disabled={solicitando || carregandoAgenda || faltaEscolherPagamento}>
              {solicitando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Enviar solicitação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de confirmação */}
      <Dialog open={confirmacaoAberta} onOpenChange={(aberta) => { setConfirmacaoAberta(aberta); if (!aberta) atualizarSelecao(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl font-black">Confirmar solicitação</DialogTitle>
            <DialogDescription>Confira todos os períodos escolhidos.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
            {salaDosPeriodos && (
              <div className="space-y-3 rounded-md border bg-muted/40 p-4">
                <div>
                  <p className="text-sm font-medium">Sala</p>
                  <p className="mt-1 rounded-md border bg-background px-3 py-2 text-sm">{salaDosPeriodos.nome} · {salaDosPeriodos.unidadeNome}</p>
                </div>
                <div className="space-y-2">
                  {periodos.map((item) => (
                    <div key={item.id} className="flex items-end justify-between gap-3 rounded-md border bg-background p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{format(new Date(`${item.data}T12:00:00`), "dd/MM/yyyy")}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <label className="space-y-1 text-xs font-medium text-muted-foreground">
                            Início
                            <Input type="time" step="1800" value={item.inicio} onChange={(event) => alterarPeriodo(item.id, "inicio", event.target.value)} />
                          </label>
                          <label className="space-y-1 text-xs font-medium text-muted-foreground">
                            Término
                            <Input type="time" step="1800" value={item.fim} onChange={(event) => alterarPeriodo(item.id, "fim", event.target.value)} />
                          </label>
                        </div>
                      </div>
                      <Button variant="ghost" size="icon" aria-label="Remover período" onClick={() => removerPeriodo(item.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {confirmacaoAberta && salaDosPeriodos && (
              <CoberturaPlanoReserva
                clienteId={clienteId}
                salaId={salaDosPeriodos.id}
                periodos={periodos.map(({ data, inicio, fim }) => ({ data, hora_inicio: inicio, hora_fim: fim }))}
                modalidade={modalidade}
                onModalidadeChange={setModalidade}
                onEstadoChange={setEstadoCobertura}
                aplicarBloqueio
              />
            )}
            <Button variant="outline" className="w-full" onClick={() => { setConfirmacaoAberta(false); atualizarSelecao(null); }} disabled={periodos.length >= MAX_PERIODOS}>
              <Plus className="mr-2 h-4 w-4" />Adicionar outra data ou horário
            </Button>
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button onClick={() => void solicitarNovaReserva()} disabled={solicitando || !periodos.length || faltaEscolherPagamento}>
              {solicitando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Solicitar reserva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de detalhes da sala */}
      <Dialog open={Boolean(salaDetalhes)} onOpenChange={(aberta) => { if (!aberta) setSalaDetalhes(null); }}>
        <DialogContent className="max-w-lg">
          {salaDetalhes && (
            <>
              <DialogHeader>
                <DialogTitle className="font-heading text-2xl font-black">{salaDetalhes.nome}</DialogTitle>
                <DialogDescription>{salaDetalhes.unidadeNome}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {salaDetalhes.fotoUrl ? (
                  <img
                    src={salaDetalhes.fotoUrl}
                    alt={salaDetalhes.nome}
                    className="aspect-video w-full rounded-md border border-border object-cover"
                  />
                ) : (
                  <div className="flex aspect-video w-full items-center justify-center rounded-md border border-dashed border-border bg-muted text-muted-foreground">
                    <ImageOff className="mr-2 h-5 w-5" />Sem foto cadastrada
                  </div>
                )}
                <div className="flex flex-wrap gap-2 text-sm">
                  <span className="rounded-md border bg-muted px-3 py-1.5">{salaDetalhes.tipo}</span>
                  {salaDetalhes.capacidade && (
                    <span className="inline-flex items-center rounded-md border bg-muted px-3 py-1.5">
                      <Users className="mr-1.5 h-4 w-4" />Até {salaDetalhes.capacidade} pessoas
                    </span>
                  )}
                  <span className="rounded-md border bg-muted px-3 py-1.5">
                    {salaDetalhes.fechadoNoDia ? "Fechada neste dia" : `${horarioMinutos(salaDetalhes.abertura)}–${horarioMinutos(salaDetalhes.fechamento)}`}
                  </span>
                  {salaDetalhes.metragem ? <span className="rounded-md border bg-muted px-3 py-1.5">{salaDetalhes.metragem} m²</span> : null}
                </div>
                <RecursosChips ids={salaDetalhes.recursos} catalogo={catalogoRecursos} />
                <p className="text-sm leading-relaxed text-foreground/80">
                  {salaDetalhes.descricao || "Nenhuma descrição cadastrada para esta sala."}
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
