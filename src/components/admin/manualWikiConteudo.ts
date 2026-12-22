// Conteúdo inicial da wiki do Manual do Painel. As páginas editadas pelo admin ficam salvas em
// app_settings (chave "manual_wiki") e substituem estas versões; as originais podem ser restauradas.

export type WikiPagina = {
  id: string;
  titulo: string;
  categoria: string;
  resumo: string;
  conteudo: string; // Markdown simples: ## títulos, listas, **negrito**, `código`, > dica, [[Outra página]]
  tela?: string; // aba do admin relacionada (botão "Abrir tela")
  atualizado_em?: string;
  atualizado_por?: string;
};

export const CATEGORIAS = ["Primeiros passos", "Operação", "Clientes e planos", "Financeiro", "Site e marketing", "Configurações", "Painel do cliente"];

export const PAGINAS_PADRAO: WikiPagina[] = [
  {
    id: "inicio",
    titulo: "Início",
    categoria: "Primeiros passos",
    resumo: "Como usar esta wiki e por onde começar.",
    conteudo: `Bem-vindo ao manual do painel do Coworking 013. Cada área do admin tem uma página aqui explicando **para que serve**, **como usar** e **o que observar**.

## Como navegar
- Use a busca no topo do menu da wiki para achar qualquer assunto.
- Clique nos links azuis como [[Dashboard]] para ir de uma página a outra.
- O botão **Abrir tela** leva direto para a área do painel descrita.
- Qualquer admin pode clicar em **Editar** para corrigir ou complementar uma página. O nome de quem editou e a data ficam registrados.

## Por onde começar
1. [[Rotina diária]]: o checklist de abertura e fechamento.
2. [[Dashboard]]: os números do coworking em tempo real.
3. [[Calendário e reservas]]: a agenda do dia.
4. [[Empresas clientes]]: cadastros, liberação de acesso e contratos.

> Regra de ouro: cancele e arquive em vez de apagar. Assim o histórico financeiro e de relacionamento é preservado.`,
  },
  {
    id: "rotina",
    titulo: "Rotina diária",
    categoria: "Primeiros passos",
    resumo: "Checklist de abertura e fechamento do coworking.",
    conteudo: `## Abertura
1. Abra o [[Dashboard]] e confira **Acontecendo agora** e a **Agenda de hoje**.
2. Veja se há **Cadastros aguardando** liberação e libere em [[Empresas clientes]].
3. Confira as [[Pendências]] abertas e assuma as suas.
4. Verifique os visitantes esperados em [[Visitantes]].

## Durante o dia
- Registre o check-in quando o cliente chegar. Reservas sem check-in aparecem como **sem check-in** depois do horário.
- Novas reservas e cancelamentos aparecem no Dashboard sozinhos.

## Fechamento
1. Revise reservas do dia que ficaram sem check-in.
2. Atualize o status de cobranças pagas em [[Mensalidades e cobranças]].
3. Responda os chamados em [[Suporte]].`,
  },
  {
    id: "dashboard",
    titulo: "Dashboard",
    categoria: "Primeiros passos",
    resumo: "Visão do coworking em tempo real: ocupação, agenda, faturamento e alertas.",
    tela: "dashboard",
    conteudo: `O Dashboard mostra o que está acontecendo no coworking agora e nos últimos dias. Ele se atualiza sozinho quando uma reserva ou cadastro muda e, por segurança, a cada 30 segundos.

## Indicadores do topo
- **Em uso agora**: salas ocupadas neste momento / salas ativas.
- **Reservas hoje** e **Ocupação hoje**: horas reservadas sobre as horas de funcionamento das salas ativas.
- **Faturamento do mês**: soma do valor das reservas não canceladas, comparada ao mês anterior.
- **Clientes ativos** e **Pendentes**: cadastros aprovados e reservas aguardando confirmação.

Clique em qualquer indicador para abrir a tela correspondente.

## Gráficos
- **Salas ocupadas por hora**: picos do dia; a barra escura é a hora atual.
- **Horas reservadas por dia**: 14 dias para trás e 7 para frente (barras claras = já agendado).
- **Horas por sala** e **Origem das reservas**: o que mais vende e de onde vêm os clientes.
- **Faturamento de reservas**: últimos 6 meses.

> Se aparecer o aviso de planos no topo, abra [[Uso dos planos]]: há clientes perto de estourar ou com plano vencido.`,
  },
  {
    id: "calendario",
    titulo: "Calendário e reservas",
    categoria: "Operação",
    resumo: "Agenda geral, criação, edição, check-in e cancelamento de reservas.",
    tela: "calendario",
    conteudo: `## Calendário Geral
Mostra todas as reservas, visitas e eventos por sala. Filtre por unidade, sala, status ou cliente.

## Criar uma reserva
1. Clique em **Nova reserva**.
2. Escolha o cliente já cadastrado. O sistema procura pelo e-mail, telefone e nome para não criar cadastro duplicado.
3. Selecione sala, data e horário. O sistema mostra se as horas entram no plano do cliente ou serão cobradas como excedente.
4. Salve. A reserva aparece no calendário e no painel do cliente.

## Status
- **Pendente**: aguardando confirmação ou check-in.
- **Confirmada**: aprovada pela equipe.
- **Realizada**: o cliente fez check-in.
- **Cancelada**: retirada da agenda, mas mantida no histórico.

## Recorrência
Reservas recorrentes formam uma série. Para cancelar várias de uma vez use **Cancelar recorrência** e escolha a partir de qual data.

> Use o contato do cliente, nunca o telefone ou e-mail do coworking, ao criar reservas pelo admin.`,
  },
  {
    id: "visitantes",
    titulo: "Visitantes",
    categoria: "Operação",
    resumo: "Cadastro de visitantes e convidados das empresas clientes.",
    tela: "visitantes",
    conteudo: `Registre quem vai visitar um cliente: nome, documento, empresa anfitriã, sala e horário.

- Os clientes também podem cadastrar visitantes pelo [[Painel do cliente]].
- Confira a lista no início do dia para preparar a recepção.`,
  },
  {
    id: "pendencias",
    titulo: "Pendências",
    categoria: "Operação",
    resumo: "Tarefas internas da equipe.",
    tela: "pendencias",
    conteudo: `Lista de tarefas da equipe (manutenção, retorno a clientes, compras…).

1. Crie a pendência com título e responsável.
2. Ao resolver, marque como concluída. O registro continua no histórico.`,
  },
  {
    id: "unidades",
    titulo: "Unidades e salas",
    categoria: "Operação",
    resumo: "Estrutura física que alimenta as reservas e o site.",
    tela: "unidades",
    conteudo: `## Unidades
Cada unidade tem endereço, horário de abertura e fechamento e status. O horário de funcionamento define a **ocupação** no [[Dashboard]].

## Salas
1. Cadastre a unidade primeiro, depois as salas.
2. Informe tipo, capacidade, preços, fotos e recursos.
3. Defina quais planos podem usar a sala. Isso controla o que entra no plano em [[Planos de horas]].

> Salas inativas não aparecem para reserva nem entram no cálculo de ocupação.`,
  },
  {
    id: "erp",
    titulo: "Contratações e ERP",
    categoria: "Operação",
    resumo: "Pedidos de contratação e ocupação por período.",
    tela: "contratos",
    conteudo: `- **Contratações**: pedidos de contratação vindos do site e do painel. Aprove, ajuste o valor e acompanhe o status.
- **ERP Ocupação**: ocupação por sala e por período para planejar preço e capacidade.

Pedidos de contratação também alimentam o [[CRM e leads]].`,
  },
  {
    id: "crm",
    titulo: "CRM e leads",
    categoria: "Clientes e planos",
    resumo: "Funil de vendas em kanban.",
    tela: "clientes",
    conteudo: `O funil tem as etapas **Prospecção → Contato inicial → Proposta enviada → Negociação → Fechado**.

## Usando o kanban
- Arraste o card para outra coluna para mudar a etapa.
- Clique no card para ver os dados, o valor do negócio e mudar a etapa pela lista.
- O número no canto do card (ex.: **2×**) é a quantidade de solicitações do lead.
- O ícone de arquivo **arquiva** o lead: ele sai do funil, mas o histórico fica.

Quando o lead fecha, cadastre ou libere a empresa em [[Empresas clientes]].`,
  },
  {
    id: "clientes",
    titulo: "Empresas clientes",
    categoria: "Clientes e planos",
    resumo: "Fichas dos clientes, liberação de acesso, contrato e créditos.",
    tela: "clientes_corp",
    conteudo: `Cada cliente tem uma ficha com número de cadastro, responsável, e-mail, telefone, documentos, colaboradores e contrato.

## Liberar acesso
Quem se cadastra pelo site fica **pendente**. Abra a ficha e aprove para que a pessoa consiga reservar pelo [[Painel do cliente]].

## Vínculo com o login
A ficha é ligada ao login pelo **e-mail**. Se o cliente entrar com o mesmo e-mail da ficha, o vínculo é feito sozinho.

## Contrato e plano
Na ficha, em **Contrato**, escolha o plano, a data de início e o vencimento.
- Plano mensal sem prazo: deixe o **vencimento vazio**.
- O vencimento precisa ser depois do início.

## Créditos avulsos
Use **Adicionar créditos** para dar horas extras com validade. Os créditos valem mesmo fora do período do plano e aparecem para o cliente como **Créditos extras**.

> Evite fichas duplicadas: antes de criar, busque pelo e-mail e pelo telefone.`,
  },
  {
    id: "planos",
    titulo: "Planos de horas",
    categoria: "Clientes e planos",
    resumo: "Criação de planos e regras de cobertura.",
    tela: "planos_horas",
    conteudo: `Cada plano define as horas incluídas, o período (semanal, mensal ou pacote) e as salas permitidas.

## Como as horas são contadas
1. Primeiro usa as horas do plano no período.
2. Depois usa os créditos avulsos válidos.
3. O que sobrar vira **excedente** e é cobrado à parte.

Acompanhe o consumo em [[Uso dos planos]].`,
  },
  {
    id: "uso-planos",
    titulo: "Uso dos planos",
    categoria: "Clientes e planos",
    resumo: "Consumo de horas por cliente e alertas.",
    tela: "uso_planos",
    conteudo: `Mostra quanto cada cliente já usou do plano, o saldo, os créditos e os excedentes.

- Clientes perto do limite ou com plano vencido aparecem em destaque e geram aviso no [[Dashboard]].
- Para renovar, ajuste o contrato em [[Empresas clientes]].`,
  },
  {
    id: "locacao-fixa",
    titulo: "Locação fixa",
    categoria: "Clientes e planos",
    resumo: "Salas alugadas de forma contínua.",
    tela: "locacao_fixa",
    conteudo: `Controle das salas alugadas por mês para um único cliente (sala privativa / endereço fiscal). A cobrança mensal aparece em [[Mensalidades e cobranças]].`,
  },
  {
    id: "financeiro",
    titulo: "Financeiro geral",
    categoria: "Financeiro",
    resumo: "Receita de reservas, contratos e descontos.",
    tela: "financeiro",
    conteudo: `Resume a receita por período: reservas, contratos e locações.

- Confira **valor cobrado** e **valor original** quando houver desconto. O motivo do desconto fica registrado.
- Reservas canceladas não entram no faturamento.`,
  },
  {
    id: "cobrancas",
    titulo: "Mensalidades e cobranças",
    categoria: "Financeiro",
    resumo: "Cobranças mensais e excedentes.",
    tela: "cobrancas",
    conteudo: `Gere e acompanhe as cobranças dos clientes: mensalidade do plano, locação fixa e horas excedentes.

1. Confira as cobranças do mês.
2. Marque como paga quando o pagamento entrar.
3. Cobranças em atraso ficam destacadas.`,
  },
  {
    id: "woba",
    titulo: "Repasses Woba",
    categoria: "Financeiro",
    resumo: "Fechamento das reservas vindas da Woba.",
    tela: "woba",
    conteudo: `Reservas com origem **Woba** são fechadas separadamente do caixa interno.

1. Escolha o período.
2. Confira as reservas e os valores.
3. Feche o repasse para registrar o período como conciliado.`,
  },
  {
    id: "site",
    titulo: "Páginas, menus e conteúdo",
    categoria: "Site e marketing",
    resumo: "Tudo o que o visitante vê no site.",
    tela: "paginas",
    conteudo: `- **Informações globais**: cabeçalho, rodapé, contatos e redes sociais.
- **Páginas do site**: editor visual de páginas.
- **Menus de navegação**: itens do menu superior e do rodapé.
- **Serviços** e **Mídias**: catálogo de serviços e biblioteca de imagens.

Veja também [[Blog e SEO]].`,
  },
  {
    id: "blog-seo",
    titulo: "Blog e SEO",
    categoria: "Site e marketing",
    resumo: "Artigos, metadados e scripts.",
    tela: "artigos",
    conteudo: `## Artigos
Todo artigo publicado precisa de título, resumo, imagem, slug único e metadados de SEO.

## SEO & Scripts
Título e descrição das páginas, tags de rastreamento e integrações (Google, Meta…).`,
  },
  {
    id: "configuracoes",
    titulo: "Configurações gerais",
    categoria: "Configurações",
    resumo: "Aprovação automática, Google Calendar e outras opções.",
    tela: "configuracoes",
    conteudo: `- **Aprovar cadastros automaticamente**: quando ligado, novos clientes já entram aprovados.
- **Google Calendar**: informe o ID da agenda para sincronizar as reservas.
- **Chatbot / Assistentes**: configura o assistente virtual do site.`,
  },
  {
    id: "suporte",
    titulo: "Suporte",
    categoria: "Configurações",
    resumo: "Chamados abertos pelos clientes.",
    tela: "suporte",
    conteudo: `Chamados abertos pelos clientes no [[Painel do cliente]]. Responda pela conversa do chamado e encerre quando resolver.`,
  },
  {
    id: "painel-cliente",
    titulo: "Painel do cliente",
    categoria: "Painel do cliente",
    resumo: "O que o cliente vê e consegue fazer.",
    conteudo: `O cliente acessa pelo login do site. Depois que o cadastro é aprovado, ele consegue:

- **Agendar** salas incluídas no plano e ver antes se as horas entram no plano ou serão cobradas.
- Ver **Meu plano**: horas usadas, saldo, créditos extras e vencimento.
- Cadastrar **colaboradores** e **visitantes**.
- Enviar **documentos**, abrir chamados de **suporte** e acompanhar solicitações e cancelamentos.

## Problemas comuns
- **"Sua conta ainda não está vinculada"**: o e-mail do login é diferente do e-mail da ficha. Corrija o e-mail em [[Empresas clientes]].
- **Não consegue agendar**: confira se o cadastro está aprovado e se o plano está vigente ou se há créditos.`,
  },
];
