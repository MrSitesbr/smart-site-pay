import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, format, subDays, subMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Users, Calendar, TrendingUp, AlertCircle, Clock, CheckCircle2, RefreshCw, Loader2, UserPlus, XCircle, DoorOpen, Wallet, Radio } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { reservaEncerrada, statusExibido } from "@/lib/checkin";
import { AdminPlanosAlertas } from "./AdminUsoPlanos";

type SalaInfo = { nome: string; minutosAbertos: number; abre: number; fecha: number };
type ClientePendente = { id: string; nome: string; created_at: string };

// Cores Fluent 2: azul da marca para a série; tom escuro só para destacar "hoje/agora".
const COR_SERIE = "#0F6CBD";
const COR_DESTAQUE = "#0F548C";
const COR_FUTURO = "#B4D6FA";
const COR_TEXTO = "#616161";
const COR_GRADE = "#EBEBEB";

const minutos = (valor?: string | null) => {
  if (!valor) return 0;
  const [h, m] = valor.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
const duracaoH = (r: any) => Math.max(minutos(r.hora_fim) - minutos(r.hora_inicio), 0) / 60;
const dataBR = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const horas = (h: number) => `${h.toFixed(1).replace(".", ",").replace(",0", "")}h`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const ATUALIZAR_A_CADA_MS = 30_000;

const ORIGEM_LABEL: Record<string, string> = {
  site: "Site", woba: "Woba", admin: "Admin", painel: "Painel do cliente", whatsapp: "WhatsApp", instagram: "Instagram", indicacao: "Indicação",
};

function corDoStatus(status: string) {
  if (status.startsWith("realizada")) return "bg-emerald-100 text-emerald-700";
  if (status === "confirmada") return "bg-blue-100 text-blue-700";
  if (status === "cancelada") return "bg-red-100 text-red-700";
  if (status.includes("sem check-in")) return "bg-red-100 text-red-700";
  return "bg-amber-100 text-amber-700";
}

function DicaGrafico({ active, payload, label, formatar }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-white px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-semibold text-[#242424]">{payload[0].payload.dica || label}</p>
      <p className="text-[#616161]">{formatar(payload[0].value, payload[0].payload)}</p>
    </div>
  );
}

function Painel({ titulo, sub, acao, children, className = "" }: { titulo: string; sub?: string; acao?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={`p-3 ${className}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-[#242424]">{titulo}</h3>
          {sub && <p className="truncate text-[11px] text-muted-foreground">{sub}</p>}
        </div>
        {acao}
      </div>
      {children}
    </Card>
  );
}

const eixo = { tick: { fontSize: 11, fill: COR_TEXTO }, axisLine: false, tickLine: false } as const;

export default function AdminDashboard({ reservas, onRefresh, onNavigate }: {
  reservas: any[];
  contratos?: any[];
  onRefresh?: () => Promise<void> | void;
  onNavigate?: (tab: string) => void;
}) {
  const [clientesAtivos, setClientesAtivos] = useState(0);
  const [clientesPendentes, setClientesPendentes] = useState<ClientePendente[]>([]);
  const [salas, setSalas] = useState<Record<string, SalaInfo>>({});
  const [carregando, setCarregando] = useState(true);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [agora, setAgora] = useState(new Date());
  const [aoVivo, setAoVivo] = useState(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const carregar = useCallback(async (recarregarReservas = false) => {
    setCarregando(true);
    const [clientesResult, salasResult] = await Promise.all([
      supabase.from("clientes_corp").select("id, razao_social, responsavel_nome, status_acesso, created_at").is("deleted_at", null),
      supabase.from("salas").select("id, nome, status, unidades(horario_abertura, horario_fechamento, status)"),
      recarregarReservas ? onRefreshRef.current?.() : null,
    ]);

    const clientes = clientesResult.data || [];
    setClientesAtivos(clientes.filter((c) => c.status_acesso === "aprovado").length);
    setClientesPendentes(clientes
      .filter((c) => c.status_acesso === "pendente")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((c) => ({ id: c.id, nome: c.razao_social || c.responsavel_nome || "Sem nome", created_at: c.created_at })));

    const mapa: Record<string, SalaInfo> = {};
    (salasResult.data || []).forEach((sala: any) => {
      const ativa = ["disponivel", "ativa"].includes(sala.status) && /^ativ/i.test(sala.unidades?.status || "ativa");
      const abre = minutos(sala.unidades?.horario_abertura || "08:00");
      const fecha = minutos(sala.unidades?.horario_fechamento || "21:00");
      mapa[sala.id] = { nome: sala.nome, minutosAbertos: ativa ? Math.max(fecha - abre, 0) : 0, abre, fecha };
    });
    setSalas(mapa);
    setAtualizadoEm(new Date());
    setAgora(new Date());
    setCarregando(false);
  }, []);

  useEffect(() => {
    void carregar();
    const id = window.setInterval(() => void carregar(true), ATUALIZAR_A_CADA_MS);
    // Tempo real: qualquer reserva criada, alterada ou cancelada atualiza o painel na hora.
    let debounce: number | undefined;
    const canal = supabase
      .channel("dashboard-reservas")
      .on("postgres_changes", { event: "*", schema: "public", table: "reservations" }, () => {
        window.clearTimeout(debounce);
        debounce = window.setTimeout(() => void carregar(true), 800);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "clientes_corp" }, () => {
        window.clearTimeout(debounce);
        debounce = window.setTimeout(() => void carregar(false), 800);
      })
      .subscribe((status) => setAoVivo(status === "SUBSCRIBED"));
    const relogio = window.setInterval(() => setAgora(new Date()), 15_000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(relogio);
      window.clearTimeout(debounce);
      void supabase.removeChannel(canal);
    };
  }, [carregar]);

  const hoje = format(agora, "yyyy-MM-dd");
  const minutoAgora = agora.getHours() * 60 + agora.getMinutes();
  const ativas = useMemo(() => reservas.filter((r) => r.status !== "cancelada"), [reservas]);
  const nomeSala = (id: string) => salas[id]?.nome || "Sala não definida";

  const reservasHoje = useMemo(
    () => ativas.filter((r) => r.data === hoje).sort((a, b) => (a.hora_inicio || "").localeCompare(b.hora_inicio || "")),
    [ativas, hoje],
  );
  const confirmadasHoje = reservasHoje.filter((r) => r.status === "confirmada" || r.status === "realizada").length;
  const aguardandoCheckinHoje = reservasHoje.filter((r) => r.status === "pendente" && !reservaEncerrada(r, agora)).length;

  const emUso = reservasHoje.filter((r) => minutos(r.hora_inicio) <= minutoAgora && minutoAgora < minutos(r.hora_fim));
  const proximas = reservasHoje.filter((r) => minutos(r.hora_inicio) > minutoAgora).slice(0, 4);
  const salasAtivas = Object.values(salas).filter((s) => s.minutosAbertos > 0).length;
  const salasEmUso = new Set(emUso.map((r) => r.sala_id)).size;

  const minutosDisponiveis = Object.values(salas).reduce((total, sala) => total + sala.minutosAbertos, 0);
  const minutosReservados = reservasHoje
    .filter((r) => salas[r.sala_id]?.minutosAbertos)
    .reduce((total, r) => total + duracaoH(r) * 60, 0);
  const ocupacao = minutosDisponiveis ? Math.min(100, Math.round((minutosReservados / minutosDisponiveis) * 100)) : 0;

  const pendentesFuturas = ativas.filter((r) => r.status === "pendente" && r.data >= hoje && !reservaEncerrada(r, agora)).length;
  const semCheckin = ativas.filter((r) => r.status === "pendente" && reservaEncerrada(r, agora)).length;

  const mesAtual = hoje.slice(0, 7);
  const mesPassado = format(subMonths(agora, 1), "yyyy-MM");
  const faturamento = (mes: string) => ativas.filter((r) => (r.data || "").startsWith(mes)).reduce((s, r) => s + (Number(r.valor) || 0), 0);
  const fatMes = faturamento(mesAtual);
  const fatAnterior = faturamento(mesPassado);
  const variacaoFat = fatAnterior ? Math.round(((fatMes - fatAnterior) / fatAnterior) * 100) : null;

  // Horas reservadas por dia: 14 dias para trás e 7 para frente.
  const porDia = useMemo(() => {
    const totais: Record<string, number> = {};
    ativas.forEach((r) => { if (r.data) totais[r.data] = (totais[r.data] || 0) + duracaoH(r); });
    return Array.from({ length: 21 }, (_, i) => {
      const d = addDays(subDays(agora, 13), i);
      const chave = format(d, "yyyy-MM-dd");
      return { chave, dia: format(d, "dd/MM"), dica: format(d, "EEEE, dd/MM", { locale: ptBR }), horas: Number((totais[chave] || 0).toFixed(1)) };
    });
  }, [ativas, agora]);

  // Salas ocupadas em cada hora de hoje.
  const porHora = useMemo(() => {
    const valores = Object.values(salas).filter((s) => s.minutosAbertos > 0);
    const abre = valores.length ? Math.min(...valores.map((s) => s.abre)) : 480;
    const fecha = valores.length ? Math.max(...valores.map((s) => s.fecha)) : 1260;
    const lista = [];
    for (let h = Math.floor(abre / 60); h < Math.ceil(fecha / 60); h++) {
      const ini = h * 60;
      const ocupadas = new Set(reservasHoje.filter((r) => minutos(r.hora_inicio) < ini + 60 && minutos(r.hora_fim) > ini).map((r) => r.sala_id)).size;
      lista.push({ hora: `${String(h).padStart(2, "0")}h`, salas: ocupadas, atual: h === agora.getHours(), dica: `${String(h).padStart(2, "0")}:00 – ${String(h + 1).padStart(2, "0")}:00` });
    }
    return lista;
  }, [salas, reservasHoje, agora]);

  const inicio30 = format(subDays(agora, 29), "yyyy-MM-dd");
  const ultimos30 = useMemo(() => reservas.filter((r) => r.data >= inicio30 && r.data <= hoje), [reservas, inicio30, hoje]);

  const porSala = useMemo(() => {
    const totais: Record<string, number> = {};
    ultimos30.filter((r) => r.status !== "cancelada").forEach((r) => { const nome = salas[r.sala_id]?.nome || "Sem sala"; totais[nome] = (totais[nome] || 0) + duracaoH(r); });
    return Object.entries(totais)
      .map(([sala, h]) => ({ sala, horas: Number(h.toFixed(1)) }))
      .sort((a, b) => b.horas - a.horas)
      .slice(0, 8);
  }, [ultimos30, salas]);

  const porOrigem = useMemo(() => {
    const totais: Record<string, number> = {};
    ultimos30.filter((r) => r.status !== "cancelada").forEach((r) => {
      const chave = (r.origem || "").toLowerCase().trim();
      const label = ORIGEM_LABEL[chave] || (chave ? chave[0].toUpperCase() + chave.slice(1) : "Não informado");
      totais[label] = (totais[label] || 0) + 1;
    });
    return Object.entries(totais).map(([origem, qtd]) => ({ origem, qtd })).sort((a, b) => b.qtd - a.qtd).slice(0, 6);
  }, [ultimos30]);

  const porMes = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const d = subMonths(agora, 5 - i);
    const mes = format(d, "yyyy-MM");
    return { mes: format(d, "MMM", { locale: ptBR }), dica: format(d, "MMMM 'de' yyyy", { locale: ptBR }), valor: Math.round(faturamento(mes)), atual: mes === mesAtual };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ativas, agora]);

  const canceladas30 = ultimos30.filter((r) => r.status === "cancelada").length;
  const taxaCancelamento = ultimos30.length ? Math.round((canceladas30 / ultimos30.length) * 100) : 0;
  const horas30 = ultimos30.filter((r) => r.status !== "cancelada").reduce((s, r) => s + duracaoH(r), 0);

  const recentes = useMemo(
    () => [...reservas].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || "")).slice(0, 8),
    [reservas],
  );

  const stats = [
    { label: "Em uso agora", value: `${salasEmUso}/${salasAtivas}`, detalhe: `${emUso.length} reserva(s) acontecendo`, icon: DoorOpen, color: "text-[#0F6CBD]", tab: "calendario" },
    { label: "Reservas hoje", value: reservasHoje.length, detalhe: `${confirmadasHoje} confirmadas · ${aguardandoCheckinHoje} sem check-in`, icon: Calendar, color: "text-[#0F6CBD]", tab: "calendario" },
    { label: "Ocupação hoje", value: `${ocupacao}%`, detalhe: `${horas(minutosReservados / 60)} de ${horas(minutosDisponiveis / 60)}`, icon: TrendingUp, color: "text-[#107C10]", tab: "calendario" },
    { label: "Faturamento do mês", value: brl(fatMes), detalhe: variacaoFat === null ? "sem dados do mês anterior" : `${variacaoFat >= 0 ? "+" : ""}${variacaoFat}% vs. ${brl(fatAnterior)}`, icon: Wallet, color: "text-[#107C10]", tab: "financeiro" },
    { label: "Clientes ativos", value: clientesAtivos, detalhe: `${clientesPendentes.length} aguardando liberação`, icon: Users, color: "text-[#0F6CBD]", tab: "clientes_corp" },
    { label: "Pendentes", value: pendentesFuturas, detalhe: `${semCheckin} sem check-in (encerradas)`, icon: AlertCircle, color: "text-[#BC4B09]", tab: "reservas" },
  ];

  return (
    <div className="space-y-3">
      <AdminPlanosAlertas onAbrir={() => onNavigate?.("uso_planos")} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Radio className={`h-3.5 w-3.5 ${aoVivo ? "text-[#107C10]" : "text-muted-foreground"}`} />
          {aoVivo ? "Ao vivo" : "Atualização automática"}
          {atualizadoEm ? ` · atualizado às ${format(atualizadoEm, "HH:mm:ss")}` : " · carregando…"}
        </p>
        <Button size="sm" variant="outline" onClick={() => void carregar(true)} disabled={carregando}>
          {carregando ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => (
          <Card key={stat.label} role={onNavigate ? "button" : undefined} tabIndex={onNavigate ? 0 : undefined}
            onClick={() => onNavigate?.(stat.tab)}
            onKeyDown={(e) => { if (onNavigate && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onNavigate(stat.tab); } }}
            className={`p-3 transition-shadow hover:shadow-md ${onNavigate ? "cursor-pointer" : ""}`}>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <stat.icon className={`h-3.5 w-3.5 ${stat.color}`} />
              <span className="truncate">{stat.label}</span>
            </div>
            <p className="mt-1 truncate text-xl font-semibold leading-tight text-[#242424]">{stat.value}</p>
            <p className="truncate text-[11px] text-muted-foreground">{stat.detalhe}</p>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Painel titulo="Acontecendo agora" sub={format(agora, "EEEE, dd/MM · HH:mm", { locale: ptBR })}
          acao={onNavigate && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onNavigate("calendario")}>Calendário</Button>}>
          {emUso.length === 0 ? (
            <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Nenhuma sala em uso neste momento.</p>
          ) : (
            <ul className="space-y-1">
              {emUso.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded-md bg-[#EBF3FC] px-2 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#242424]">{r.nome}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{nomeSala(r.sala_id)}</p>
                  </div>
                  <span className="shrink-0 text-[11px] font-semibold text-[#0F6CBD]">até {r.hora_fim?.slice(0, 5)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mb-1 mt-3 text-[11px] font-semibold uppercase text-muted-foreground">Próximas</p>
          {proximas.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sem mais reservas hoje.</p>
          ) : (
            <ul className="divide-y">
              {proximas.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#242424]">{r.nome}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{nomeSala(r.sala_id)}</p>
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{r.hora_inicio?.slice(0, 5)}–{r.hora_fim?.slice(0, 5)}</span>
                </li>
              ))}
            </ul>
          )}
        </Painel>

        <Painel titulo="Salas ocupadas por hora — hoje" sub={`${salasAtivas} salas ativas · barra escura = hora atual`} className="lg:col-span-2">
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porHora} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COR_GRADE} />
                <XAxis dataKey="hora" {...eixo} interval={0} />
                <YAxis allowDecimals={false} {...eixo} domain={[0, Math.max(salasAtivas, 1)]} />
                <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={<DicaGrafico formatar={(v: number) => `${v} de ${salasAtivas} salas ocupadas`} />} />
                <Bar dataKey="salas" radius={[4, 4, 0, 0]} maxBarSize={28}>
                  {porHora.map((p) => <Cell key={p.hora} fill={p.atual ? COR_DESTAQUE : COR_SERIE} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Painel>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Painel titulo="Horas reservadas por dia" sub="Últimos 14 dias e próximos 7 · claro = agendado" className="lg:col-span-2">
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porDia} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COR_GRADE} />
                <XAxis dataKey="dia" {...eixo} interval={2} />
                <YAxis allowDecimals={false} {...eixo} />
                <ReferenceLine x={format(agora, "dd/MM")} stroke={COR_DESTAQUE} strokeDasharray="3 3" />
                <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={<DicaGrafico formatar={(v: number) => horas(v) + " reservadas"} />} />
                <Bar dataKey="horas" radius={[4, 4, 0, 0]} maxBarSize={22}>
                  {porDia.map((p) => <Cell key={p.chave} fill={p.chave === hoje ? COR_DESTAQUE : p.chave > hoje ? COR_FUTURO : COR_SERIE} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Painel>

        <Painel titulo="Últimos 30 dias" sub={`${ultimos30.length} reservas registradas`}>
          <dl className="grid grid-cols-2 gap-2">
            {[
              { k: "Horas usadas", v: horas(horas30) },
              { k: "Média por dia", v: horas(horas30 / 30) },
              { k: "Cancelamentos", v: `${canceladas30} (${taxaCancelamento}%)` },
              { k: "Sem check-in", v: String(semCheckin) },
            ].map((i) => (
              <div key={i.k} className="rounded-md bg-[#F5F5F5] px-2 py-1.5">
                <dt className="text-[11px] text-muted-foreground">{i.k}</dt>
                <dd className="text-sm font-semibold text-[#242424]">{i.v}</dd>
              </div>
            ))}
          </dl>
          <p className="mb-1 mt-3 text-[11px] font-semibold uppercase text-muted-foreground">Origem das reservas</p>
          {porOrigem.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados.</p> : (
            <ul className="space-y-1">
              {porOrigem.map((o) => {
                const max = porOrigem[0].qtd || 1;
                return (
                  <li key={o.origem} className="grid grid-cols-[88px_1fr_28px] items-center gap-2 text-[11px]">
                    <span className="truncate text-[#424242]">{o.origem}</span>
                    <span className="h-2 rounded-full bg-[#F0F0F0]"><span className="block h-2 rounded-full" style={{ width: `${(o.qtd / max) * 100}%`, background: COR_SERIE }} /></span>
                    <span className="text-right tabular-nums text-[#424242]">{o.qtd}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Painel>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Painel titulo="Horas por sala" sub="Últimos 30 dias · salas mais usadas">
          {porSala.length === 0 ? <p className="text-xs text-muted-foreground">Sem reservas no período.</p> : (
            <div style={{ height: Math.max(porSala.length * 26 + 10, 80) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={porSala} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="sala" width={130} {...eixo} />
                  <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={<DicaGrafico formatar={(v: number) => horas(v)} />} />
                  <Bar dataKey="horas" fill={COR_SERIE} radius={[0, 4, 4, 0]} maxBarSize={16}
                    label={{ position: "right", fontSize: 11, fill: COR_TEXTO, formatter: (v: number) => horas(v) }} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Painel>

        <Painel titulo="Faturamento de reservas" sub="Últimos 6 meses · soma do valor das reservas não canceladas"
          acao={onNavigate && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onNavigate("financeiro")}>Financeiro</Button>}>
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porMes} margin={{ top: 16, right: 4, left: 4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COR_GRADE} />
                <XAxis dataKey="mes" {...eixo} />
                <YAxis hide />
                <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={<DicaGrafico formatar={(v: number) => brl(v)} />} />
                <Bar dataKey="valor" radius={[4, 4, 0, 0]} maxBarSize={36}
                  label={{ position: "top", fontSize: 11, fill: COR_TEXTO, formatter: (v: number) => (v ? brl(v) : "") }}>
                  {porMes.map((p) => <Cell key={p.mes} fill={p.atual ? COR_DESTAQUE : COR_SERIE} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Painel>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Painel titulo="Agenda de hoje" sub={`${reservasHoje.length} reservas`} className="lg:col-span-2"
          acao={onNavigate && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onNavigate("calendario")}>Ver calendário</Button>}>
          {reservasHoje.length === 0 ? (
            <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Nenhuma reserva para hoje.</p>
          ) : (
            <div className="max-h-[260px] divide-y overflow-y-auto">
              {reservasHoje.map((r) => {
                const status = statusExibido(r);
                return (
                  <div key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-[74px] shrink-0 text-[11px] tabular-nums text-muted-foreground">{r.hora_inicio?.slice(0, 5)}–{r.hora_fim?.slice(0, 5)}</span>
                      <p className="truncate text-xs font-semibold text-[#242424]">{r.nome}</p>
                      <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">· {nomeSala(r.sala_id)}</span>
                    </div>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${corDoStatus(status)}`}>{status}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Painel>

        <Painel titulo="Cadastros aguardando" acao={<Badge variant="outline" className="h-5 px-1.5 text-[11px]">{clientesPendentes.length}</Badge>}>
          {clientesPendentes.length === 0 ? (
            <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Nenhum cadastro aguardando liberação.</p>
          ) : (
            <div className="space-y-1.5">
              {clientesPendentes.slice(0, 6).map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"><UserPlus className="h-3 w-3" /></div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#242424]">{c.nome}</p>
                    <p className="text-[11px] text-muted-foreground">Cadastrado em {dataBR(c.created_at)}</p>
                  </div>
                </div>
              ))}
              {onNavigate && <Button size="sm" variant="outline" className="mt-1 w-full" onClick={() => onNavigate("clientes_corp")}>Liberar cadastros</Button>}
            </div>
          )}
        </Painel>
      </div>

      <Painel titulo="Atividades recentes" sub="Últimas reservas registradas">
        {recentes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhuma reserva registrada.</p>
        ) : (
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
            {recentes.map((r) => {
              const status = statusExibido(r);
              const Icone = r.status === "cancelada" ? XCircle : r.status === "pendente" ? Clock : CheckCircle2;
              return (
                <div key={r.id} className="flex items-start gap-2">
                  <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${corDoStatus(status)}`}><Icone className="h-3 w-3" /></div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#242424]">{r.status === "cancelada" ? "Cancelada" : "Nova reserva"}: {r.nome}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{dataBR(r.data)} {r.hora_inicio?.slice(0, 5)} · {nomeSala(r.sala_id)}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {r.created_at ? `Registrada ${format(new Date(r.created_at), "dd/MM HH:mm")}` : ""}{r.origem ? ` · ${r.origem}` : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Painel>
    </div>
  );
}
