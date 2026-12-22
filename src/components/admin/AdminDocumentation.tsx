import { useCallback, useEffect, useMemo, useState } from "react";
import DOMPurify from "dompurify";
import { BookOpen, ChevronRight, ExternalLink, FilePlus2, History, Loader2, Pencil, RotateCcw, Save, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { CATEGORIAS, PAGINAS_PADRAO, type WikiPagina } from "./manualWikiConteudo";

const CHAVE = "manual_wiki";
const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const slug = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `pagina-${Date.now()}`;
const dataHora = (iso?: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown mínimo da wiki → HTML (sanitizado depois com DOMPurify). */
function renderizar(md: string, paginas: WikiPagina[]) {
  const porTitulo = new Map(paginas.map((p) => [normalizar(p.titulo), p.id]));
  const inline = (texto: string) => escapar(texto)
    .replace(/\[\[([^\]]+)\]\]/g, (_, t: string) => {
      const id = porTitulo.get(normalizar(t));
      return id ? `<a href="#" data-wiki="${id}" class="wiki-link">${t}</a>` : `<span class="wiki-link-vazio" title="Página ainda não existe">${t}</span>`;
    })
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");

  const html: string[] = [];
  const titulos: { id: string; texto: string; nivel: number }[] = [];
  let lista: "ul" | "ol" | null = null;
  const fecharLista = () => { if (lista) { html.push(`</${lista}>`); lista = null; } };

  md.split(/\r?\n/).forEach((linha) => {
    const l = linha.trimEnd();
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(#{2,3})\s+(.*)$/))) {
      fecharLista();
      const nivel = m[1].length;
      const id = `sec-${slug(m[2])}`;
      titulos.push({ id, texto: m[2], nivel });
      html.push(`<h${nivel} id="${id}">${inline(m[2])}</h${nivel}>`);
    } else if ((m = l.match(/^\s*[-*]\s+(.*)$/))) {
      if (lista !== "ul") { fecharLista(); html.push("<ul>"); lista = "ul"; }
      html.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (lista !== "ol") { fecharLista(); html.push("<ol>"); lista = "ol"; }
      html.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = l.match(/^>\s?(.*)$/))) {
      fecharLista();
      html.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else if (!l.trim()) {
      fecharLista();
    } else {
      fecharLista();
      html.push(`<p>${inline(l)}</p>`);
    }
  });
  fecharLista();
  return { html: DOMPurify.sanitize(html.join(""), { ADD_ATTR: ["data-wiki", "target"] }), titulos };
}

export default function AdminDocumentation({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const [paginas, setPaginas] = useState<WikiPagina[]>(PAGINAS_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [atualId, setAtualId] = useState("inicio");
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<WikiPagina | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [historico, setHistorico] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("app_settings").select("value").eq("key", CHAVE).maybeSingle();
      const salvas = (data?.value as { paginas?: WikiPagina[] } | null)?.paginas;
      if (Array.isArray(salvas) && salvas.length) {
        // Páginas novas do padrão que ainda não existem na versão salva entram automaticamente.
        const ids = new Set(salvas.map((p) => p.id));
        setPaginas([...salvas, ...PAGINAS_PADRAO.filter((p) => !ids.has(p.id))]);
      }
      setCarregando(false);
    })();
  }, []);

  const atual = paginas.find((p) => p.id === atualId) || paginas[0];
  const { html, titulos } = useMemo(() => renderizar(atual?.conteudo || "", paginas), [atual, paginas]);

  const categorias = useMemo(() => {
    const extras = Array.from(new Set(paginas.map((p) => p.categoria))).filter((c) => !CATEGORIAS.includes(c));
    return [...CATEGORIAS, ...extras];
  }, [paginas]);

  const resultados = useMemo(() => {
    const q = normalizar(busca);
    if (!q) return null;
    return paginas.filter((p) => normalizar(`${p.titulo} ${p.resumo} ${p.conteudo}`).includes(q));
  }, [busca, paginas]);

  const linkadoPor = useMemo(() => {
    if (!atual) return [];
    const alvo = normalizar(atual.titulo);
    return paginas.filter((p) => p.id !== atual.id && Array.from(p.conteudo.matchAll(/\[\[([^\]]+)\]\]/g)).some((m) => normalizar(m[1]) === alvo));
  }, [atual, paginas]);

  const abrir = useCallback((id: string) => {
    setHistorico((h) => (atualId && atualId !== id ? [...h.slice(-20), atualId] : h));
    setAtualId(id);
    setEditando(null);
    setBusca("");
    document.getElementById("wiki-artigo")?.scrollIntoView({ block: "start" });
  }, [atualId]);

  const voltar = () => {
    const anterior = historico[historico.length - 1];
    if (!anterior) return;
    setHistorico((h) => h.slice(0, -1));
    setAtualId(anterior);
    setEditando(null);
  };

  const persistir = async (novas: WikiPagina[]) => {
    setSalvando(true);
    const { error } = await (supabase.from("app_settings") as any).upsert(
      { key: CHAVE, value: { paginas: novas }, updated_at: new Date().toISOString() },
      { onConflict: "key" },
    );
    setSalvando(false);
    if (error) { toast.error("Não foi possível salvar a wiki: " + error.message); return false; }
    setPaginas(novas);
    return true;
  };

  const salvar = async () => {
    if (!editando) return;
    const titulo = editando.titulo.trim();
    if (!titulo) return toast.error("Dê um título para a página.");
    if (paginas.some((p) => p.id !== editando.id && normalizar(p.titulo) === normalizar(titulo))) return toast.error("Já existe uma página com esse título.");
    const { data } = await supabase.auth.getUser();
    const pagina: WikiPagina = { ...editando, titulo, atualizado_em: new Date().toISOString(), atualizado_por: data.user?.email || "admin" };
    const existe = paginas.some((p) => p.id === pagina.id);
    const novas = existe ? paginas.map((p) => (p.id === pagina.id ? pagina : p)) : [...paginas, pagina];
    if (await persistir(novas)) { toast.success("Página salva."); setAtualId(pagina.id); setEditando(null); }
  };

  const excluir = async () => {
    if (!atual || atual.id === "inicio") return;
    if (!confirm(`Excluir a página "${atual.titulo}"?`)) return;
    if (await persistir(paginas.filter((p) => p.id !== atual.id))) { toast.success("Página excluída."); setAtualId("inicio"); }
  };

  const original = PAGINAS_PADRAO.find((p) => p.id === atual?.id);
  const restaurar = async () => {
    if (!original || !confirm("Voltar esta página para o texto original? As edições feitas nela serão perdidas.")) return;
    if (await persistir(paginas.map((p) => (p.id === original.id ? original : p)))) toast.success("Página restaurada.");
  };

  const novaPagina = () => {
    setEditando({ id: `pagina-${Date.now().toString(36)}`, titulo: "", categoria: atual?.categoria || CATEGORIAS[0], resumo: "", conteudo: "## Seção\nEscreva aqui. Use [[Início]] para criar link para outra página." });
  };

  const cliqueNoArtigo = (e: React.MouseEvent) => {
    const alvo = (e.target as HTMLElement).closest("a[data-wiki]") as HTMLAnchorElement | null;
    if (alvo) { e.preventDefault(); abrir(alvo.dataset.wiki!); }
  };

  const preview = useMemo(() => (editando ? renderizar(editando.conteudo, paginas).html : ""), [editando, paginas]);

  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_200px]">
      {/* Navegação da wiki */}
      <Card className="h-fit p-2 lg:sticky lg:top-2">
        <div className="mb-2 flex items-center gap-2 px-1 pt-1">
          <BookOpen className="h-4 w-4 text-[#0F6CBD]" />
          <span className="text-sm font-semibold text-[#242424]">Wiki do painel</span>
          {carregando && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </div>
        <div className="relative mb-2">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar na wiki…" className="h-8 pl-7 text-xs" />
        </div>
        <nav className="max-h-[calc(100vh-220px)] space-y-2 overflow-y-auto pr-1 fluent-nav-scroll">
          {resultados ? (
            resultados.length === 0 ? <p className="px-2 py-3 text-xs text-muted-foreground">Nada encontrado.</p> : (
              <ul>
                {resultados.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => abrir(p.id)} className="w-full rounded px-2 py-1.5 text-left hover:bg-black/5">
                      <span className="block truncate text-xs font-semibold text-[#242424]">{p.titulo}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{p.resumo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : categorias.map((cat) => {
            const itens = paginas.filter((p) => p.categoria === cat);
            if (!itens.length) return null;
            return (
              <div key={cat}>
                <p className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{cat}</p>
                <ul>
                  {itens.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => abrir(p.id)}
                        className={`w-full truncate rounded px-2 py-1 text-left text-xs ${p.id === atual?.id ? "bg-[#EBF3FC] font-semibold text-[#0F6CBD] shadow-[inset_3px_0_0_#0F6CBD]" : "text-[#424242] hover:bg-black/5"}`}>
                        {p.titulo}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <Button size="sm" variant="outline" className="mt-2 w-full" onClick={novaPagina}><FilePlus2 className="mr-1.5 h-3.5 w-3.5" />Nova página</Button>
      </Card>

      {/* Artigo */}
      <Card id="wiki-artigo" className="min-w-0 p-4">
        {editando ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#242424]">{paginas.some((p) => p.id === editando.id) ? "Editar página" : "Nova página"}</h2>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditando(null)}><X className="mr-1.5 h-3.5 w-3.5" />Cancelar</Button>
                <Button size="sm" onClick={salvar} disabled={salvando}>{salvando ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}Salvar</Button>
              </div>
            </div>
            <div className="grid gap-2 md:grid-cols-[1fr_200px]">
              <Input value={editando.titulo} onChange={(e) => setEditando({ ...editando, titulo: e.target.value })} placeholder="Título da página" />
              <Select value={editando.categoria} onValueChange={(v) => setEditando({ ...editando, categoria: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{categorias.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Input value={editando.resumo} onChange={(e) => setEditando({ ...editando, resumo: e.target.value })} placeholder="Resumo em uma linha" />
            <div className="grid gap-3 xl:grid-cols-2">
              <div>
                <Textarea value={editando.conteudo} onChange={(e) => setEditando({ ...editando, conteudo: e.target.value })} className="min-h-[420px] font-mono text-xs" />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <code>## Título</code> · <code>- item</code> · <code>1. passo</code> · <code>**negrito**</code> · <code>&gt; dica</code> · <code>[[Nome da página]]</code> para link interno
                </p>
              </div>
              <div className="wiki-conteudo rounded-md border bg-[#FAFAFA] p-3" onClick={(e) => e.preventDefault()} dangerouslySetInnerHTML={{ __html: preview }} />
            </div>
          </div>
        ) : atual ? (
          <article>
            <div className="mb-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              {historico.length > 0 && <button type="button" onClick={voltar} className="mr-1 rounded px-1 text-[#0F6CBD] hover:bg-black/5">← Voltar</button>}
              <button type="button" onClick={() => abrir("inicio")} className="hover:underline">Wiki</button>
              <ChevronRight className="h-3 w-3" /><span>{atual.categoria}</span>
              <ChevronRight className="h-3 w-3" /><span className="text-[#242424]">{atual.titulo}</span>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold text-[#242424]">{atual.titulo}</h1>
                {atual.resumo && <p className="text-sm text-muted-foreground">{atual.resumo}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {atual.tela && onNavigate && <Button size="sm" variant="outline" onClick={() => onNavigate(atual.tela!)}><ExternalLink className="mr-1.5 h-3.5 w-3.5" />Abrir tela</Button>}
                <Button size="sm" variant="outline" onClick={() => setEditando({ ...atual })}><Pencil className="mr-1.5 h-3.5 w-3.5" />Editar</Button>
                {original && atual.atualizado_em && <Button size="sm" variant="ghost" onClick={restaurar} title="Restaurar texto original"><RotateCcw className="h-3.5 w-3.5" /></Button>}
                {!original && <Button size="sm" variant="ghost" onClick={excluir} title="Excluir página"><Trash2 className="h-3.5 w-3.5 text-[#C50F1F]" /></Button>}
              </div>
            </div>
            <div className="wiki-conteudo mt-3" onClick={cliqueNoArtigo} dangerouslySetInnerHTML={{ __html: html }} />
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1"><History className="h-3 w-3" />
                {atual.atualizado_em ? `Editada em ${dataHora(atual.atualizado_em)} por ${atual.atualizado_por}` : "Texto original do manual"}
              </span>
              {linkadoPor.length > 0 && (
                <span>Citada em: {linkadoPor.map((p, i) => (
                  <span key={p.id}>{i > 0 && ", "}<button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => abrir(p.id)}>{p.titulo}</button></span>
                ))}</span>
              )}
            </div>
          </article>
        ) : null}
      </Card>

      {/* Sumário */}
      {!editando && titulos.length > 0 && (
        <Card className="hidden h-fit p-3 xl:sticky xl:top-2 xl:block">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Nesta página</p>
          <ul className="space-y-0.5">
            {titulos.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(t.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                  className={`block truncate rounded px-1.5 py-0.5 text-xs text-[#424242] hover:bg-black/5 ${t.nivel === 3 ? "pl-4" : ""}`}>{t.texto}</a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
