import { ActionRowBuilder, StringSelectMenuBuilder } from "discord.js";
import { buildConfigSummaryEmbed } from "./configEmbed.js";
import { TEXT_FIELDS } from "./textDefaults.js";

// Every log channel, in one place: each can be in this server or in the admin server (utils/linkedGuilds.js).
const LOG_OPTIONS = [
  { key: "ticketLog", label: "Logs de Ticket", emoji: "📋" },
  { key: "paymentLog", label: "Logs de Pagamento", emoji: "💰" },
  { key: "banLog", label: "Logs de Banimento", emoji: "🔨" },
  { key: "muteLog", label: "Logs de Mute", emoji: "🔇" },
  { key: "warnLog", label: "Logs de Advertência", emoji: "⚠️" },
  { key: "reportLog", label: "Denúncias", emoji: "🚩" },
  { key: "anticheatLog", label: "Anticheat", emoji: "🛡️" },
  { key: "suspectJoinLog", label: "Suspeito entrou", emoji: "🚨" },
  { key: "ddosLog", label: "Ataques (DDoS)", emoji: "🌩️" },
  { key: "winLog", label: "Logs de Vitória", emoji: "🏆" },
  { key: "sugestoesLog", label: "Logs de Sugestões", emoji: "🗳️" },
  { key: "preRegistroAprovacao", label: "Aprovação do Pré-registro", emoji: "🛂" },
  { key: "clockLog", label: "Relatórios do Ponto", emoji: "📊" },
];

const CATEGORIES = [
  {
    id: "tickets",
    label: "Tickets",
    emoji: "🎫",
    description: "Canal, categoria, tipos de suporte e painel de abertura",
    options: [
      { label: "Canal de Ticket", description: "Onde o painel de abrir ticket é postado", value: "canal_ticket", emoji: "🎫" },
      { label: "Categoria de Ticket", description: "Onde os canais de ticket são criados", value: "categoria_ticket", emoji: "🗂️" },
      { label: "Canal de Logs de Ticket", description: "Onde a transcrição de tickets fechados é enviada", value: "canal_ticketLog", emoji: "📋" },
      { label: "Tipos de Suporte", description: "Compra, Venda, Bug, etc. — perguntado ao abrir um ticket", value: "tipos_ticket", emoji: "🗂️" },
      { label: "Publicar Painel de Ticket", description: 'Posta o botão "Abrir Ticket" no canal configurado', value: "publicar_painel", emoji: "📌" },
      { label: "Chave/URL/Modelo da IA", description: "Credenciais da IA (qualquer provedor compatível com OpenAI) usada pra responder tickets", value: "ia_chave", emoji: "🔑" },
      { label: "Contexto da IA", description: "Instruções/FAQ que a IA segue ao responder", value: "ia_contexto", emoji: "🧠" },
      { label: "Ativar/Desativar IA", description: "Liga ou desliga a resposta automática por IA nos tickets", value: "ia_toggle", emoji: "🤖" },
    ],
  },
  {
    id: "sorteios",
    label: "Sorteios",
    emoji: "🎉",
    description: "Canais, entradas por membro e preço padrão",
    options: [
      { label: "Canal de Sorteio", description: "Canal padrão usado pelo /sorteio", value: "canal_sorteio", emoji: "🎉" },
      { label: "Canal de Resultado de Sorteio", description: "Onde o resultado do sorteio é anunciado", value: "canal_sorteioResultado", emoji: "🏆" },
      { label: "Máx. de Entradas por Sorteio", description: "Quantas vezes um membro pode entrar no mesmo sorteio (padrão)", value: "sorteio_max_entradas", emoji: "🔁" },
      { label: "Preço Padrão do Sorteio", description: "Se novos sorteios são pagos por padrão", value: "sorteio_preco_padrao", emoji: "💵" },
    ],
  },
  {
    id: "pagamentos",
    label: "Pagamentos (Pix)",
    emoji: "💳",
    description: "Mercado Pago, modo teste e logs de pagamento",
    options: [
      { label: "Mercado Pago (Token)", description: "Access Token usado pelo /pix para cobranças reais", value: "pagamento_mp", emoji: "💳" },
      { label: "Modo Teste do Pix", description: "Ativa/desativa cobranças falsas no /pix", value: "teste_pix_toggle", emoji: "🧪" },
      { label: "Canal de Logs de Pagamento", description: "Confirmações de Pix e os pedidos de saque dos afiliados do site", value: "canal_paymentLog", emoji: "💰" },
    ],
  },
  {
    id: "regras",
    label: "Regras & Verificação",
    emoji: "📜",
    description: "Diretrizes, termo de uso e cargo de verificado",
    options: [
      { label: "Canal de Regras", description: "Onde as diretrizes/termo de uso são publicados", value: "canal_rules", emoji: "📜" },
      { label: "Editar Diretrizes", description: "Edita o texto das regras da comunidade", value: "editar_regras", emoji: "📜" },
      { label: "Editar Termo de Uso", description: "Edita o texto do termo de uso", value: "editar_termos", emoji: "📄" },
      { label: "Publicar Regras", description: "Posta as diretrizes/termo de uso no canal configurado", value: "publicar_regras", emoji: "📢" },
      { label: "Cargo de Verificado", description: 'Dado a quem clicar em "Aceitar" nas regras', value: "cargo_verificado", emoji: "✅" },
    ],
  },
  {
    id: "comunidade",
    label: "Comunidade",
    emoji: "⭐",
    description: "Feedback, changelog e canal de comandos dos membros",
    options: [
      { label: "Canal de Feedback", description: "Onde os feedbacks (/feed) são publicados", value: "canal_feedback", emoji: "⭐" },
      { label: "Canal de Changelog", description: "Onde os avisos (/aviso) são publicados", value: "canal_changelog", emoji: "📑" },
      { label: "Canal de Comandos", description: "Onde membros podem usar /participar e /feed", value: "canal_commands", emoji: "💬" },
      { label: "Cargo de Menção em Anúncios", description: "Cargo (ou @everyone) marcado em sorteio, enquete e aviso", value: "cargo_anuncio", emoji: "🔔" },
      { label: "Canal de Sugestões", description: "Onde as sugestões ficam, com o botão de enviar sempre por último", value: "canal_sugestoes", emoji: "💡" },
      { label: "Canal de Logs de Sugestões", description: "Cada sugestão nova e cada resposta da equipe (pode ser no servidor admin)", value: "canal_sugestoesLog", emoji: "🗳️" },
      { label: "Configurar Sugestões", description: "Quantos dias dura a votação e o intervalo entre sugestões", value: "sugestao_config", emoji: "🗳️" },
      { label: "Publicar Painel de Sugestões", description: "Posta de novo o botão no fim do canal (depois de mudar os textos)", value: "publicar_sugestoes", emoji: "📌" },
    ],
  },
  {
    id: "administracao",
    label: "Administração",
    emoji: "🛡️",
    description: "Cargos com permissão de admin/staff do bot",
    options: [
      { label: "Cargos Administradores", description: "Quem pode usar /config, /sorteio, /enquete, /aviso", value: "cargo_admin", emoji: "🛡️" },
      { label: "Cargos Staff (moderação)", description: "/ban, /mute, /kick, /warn — e os tickets, enquanto o Suporte não tiver cargos", value: "cargo_staff", emoji: "🙋" },
      { label: "Nome do Bot no Servidor", description: "Muda o apelido do bot neste servidor", value: "bot_nome", emoji: "🏷️" },
      { label: "Nome da Comunidade", description: "Nome usado nos embeds públicos (rodapé, títulos, etc)", value: "nome_comunidade", emoji: "🏢" },
      { label: "Endereço do Servidor", description: "IP, porta e versões mostrados pelo /ip e quando alguém pergunta o IP no chat", value: "server_ip", emoji: "🌐" },
    ],
  },
  {
    id: "servidor_admin",
    label: "Servidor Administrativo & Logs",
    emoji: "🔗",
    description: "Outro servidor do Discord (o da equipe) para receber os logs",
    options: [
      { label: "Escolher o servidor administrativo", description: "O servidor da equipe, para onde os logs podem ir", value: "admin_servidor", emoji: "🔗" },
      ...LOG_OPTIONS.map((log) => ({ label: `Canal de ${log.label}`, description: "Neste servidor ou no servidor administrativo", value: `canal_${log.key}`, emoji: log.emoji })),
    ],
  },
  {
    id: "suporte",
    label: "Suporte — Permissões",
    emoji: "🎧",
    description: "Quais cargos atendem os tickets, fecham, geram Pix e a equipe de cada tipo",
    options: [
      { label: "Ver permissões do suporte", description: "Quem pode fazer o quê nos tickets", value: "suporte_resumo", emoji: "📋" },
      { label: "Cargos que atendem os tickets", description: "Veem os tickets, respondem, assumem e criam canal de voz", value: "suporte_atender", emoji: "🙋" },
      { label: "Cargos que podem fechar tickets", description: "Vazio = os mesmos que atendem", value: "suporte_fechar", emoji: "🔒" },
      { label: "Cargos que podem gerar Pix", description: "Botão Gerar Pix e /pix. Vazio = os mesmos que atendem", value: "suporte_pix", emoji: "💳" },
      { label: "Equipe por tipo de ticket", description: "Ex: Compra só para Vendas — só a equipe (e os admins) vê aquele tipo", value: "suporte_tipos", emoji: "🗂️" },
    ],
  },
  {
    id: "servidor",
    label: "Servidor do Jogo",
    emoji: "📊",
    description: "Status do servidor, o painel de status, os beta testers e o pré-registro",
    options: [
      { label: "Definir Status do Servidor", description: "Automático, online, manutenção ou offline", value: "status_definir", emoji: "🚦" },
      { label: "Canal do Painel de Status", description: "Onde o bot mantém o status e os jogadores online sempre atualizados", value: "canal_status", emoji: "📊" },
      { label: "Manutenção por Servidor", description: "Fecha só um servidor (ex: o BedWars) sem fechar a rede inteira", value: "manutencao_servidores", emoji: "🛠️" },
      { label: "Entrada dos Beta Testers", description: "Libera ou bloqueia, na manutenção, quem tem a tag de beta no jogo", value: "beta_acesso", emoji: "🧪" },
      { label: "Ver beta testers", description: "Quem tem a tag, quem foi aprovado e os pedidos aguardando", value: "beta_lista", emoji: "📋" },
      { label: "Cargo de Beta Tester", description: "Dado no Discord a quem é beta tester no jogo", value: "cargo_beta", emoji: "🧪" },
      { label: "Canal do Pré-registro", description: "Onde fica o botão para pedir para ser beta tester", value: "canal_preRegistro", emoji: "📝" },
      { label: "Canal de Aprovação do Pré-registro", description: "Onde a equipe aprova ou recusa os pedidos (pode ser no servidor admin)", value: "canal_preRegistroAprovacao", emoji: "🛂" },
      { label: "Publicar Painel de Pré-registro", description: "Posta o botão de novo no canal (depois de mudar os textos)", value: "publicar_preregistro", emoji: "📌" },
    ],
  },
  {
    id: "ponto",
    label: "Bate-ponto",
    emoji: "🕒",
    description: "Quem marca presença, painel, relatórios e avisos da equipe",
    options: [
      { label: "Cargos que marcam presença", description: "Os grupos da equipe que precisam bater ponto", value: "cargo_clockTeam", emoji: "👥" },
      { label: "Cargos que veem o painel", description: "Além dos admins: quem acompanha a equipe e aprova registros", value: "cargo_clockAdmin", emoji: "🛡️" },
      { label: "Canal do Painel de Ponto", description: "Onde ficam os botões de iniciar e finalizar", value: "canal_clockPanel", emoji: "🕒" },
      { label: "Publicar Painel de Ponto", description: "Posta os botões no canal escolhido", value: "publicar_ponto", emoji: "📌" },
      { label: "Canal de Relatórios e Avisos", description: "Aprovações, relatório semanal e inativos (pode ser no servidor admin)", value: "canal_clockLog", emoji: "📊" },
      { label: "Configurar Avisos", description: "Dias sem presença até avisar e tempo máximo de um ponto", value: "ponto_config", emoji: "⚙️" },
    ],
  },
  {
    id: "moderacao",
    label: "Moderação",
    emoji: "🛡️",
    description: "Canais de log de banimento, mute, advertência, denúncias, anticheat, suspeitos, ataques e vitória",
    options: [
      { label: "Canal de Logs de Banimento", description: "Onde /ban, /tempban e /unban são registrados", value: "canal_banLog", emoji: "🔨" },
      { label: "Canal de Logs de Mute", description: "Onde /mute, /tempmute e /unmute são registrados", value: "canal_muteLog", emoji: "🔇" },
      { label: "Canal de Logs de Advertência", description: "Onde /warn é registrado", value: "canal_warnLog", emoji: "⚠️" },
      { label: "Canal de Denúncias", description: "Onde chegam as denúncias do jogo (/report) e do site, com a prova", value: "canal_reportLog", emoji: "🚩" },
      { label: "Canal do Anticheat", description: "Onde aparecem os suspeitos que o anticheat pegou (suspeita alta ou mais)", value: "canal_anticheatLog", emoji: "🛡️" },
      { label: "Canal Suspeito entrou", description: "Aviso quando entra um jogador marcado como suspeito no site", value: "canal_suspectJoinLog", emoji: "🚨" },
      { label: "Canal de Ataques (DDoS)", description: "Aviso quando a máquina sofre um ataque, com os picos e quantos foram banidos", value: "canal_ddosLog", emoji: "🌩️" },
      { label: "Canal de Logs de Vitória", description: "Onde vitórias de partidas no jogo são anunciadas", value: "canal_winLog", emoji: "🏆" },
    ],
  },
  {
    id: "textos_painel",
    label: "Textos — Títulos",
    emoji: "📝",
    description: "Títulos dos painéis públicos (ticket, sorteio, regras, etc)",
    options: TEXT_FIELDS.filter((f) => f.group === "painel").map((f) => ({
      label: f.label,
      description: "Editar este texto",
      value: `texto_${f.key}`,
      emoji: "📝",
    })),
  },
  {
    id: "textos_mensagem",
    label: "Textos — Mensagens",
    emoji: "💬",
    description: "Mensagens principais enviadas pelo bot aos membros",
    options: TEXT_FIELDS.filter((f) => f.group === "mensagem").map((f) => ({
      label: f.label,
      description: "Editar este texto",
      value: `texto_${f.key}`,
      emoji: "💬",
    })),
  },
];

export function findCategory(id) {
  return CATEGORIES.find((c) => c.id === id);
}

// context: the interaction (its client and server id), for the summary to show what's in the admin server.
export function buildMainPanel(cfg, context) {
  const select = new StringSelectMenuBuilder()
    .setCustomId("painel_categoria")
    .setPlaceholder("Escolha uma categoria...")
    .addOptions(CATEGORIES.map((c) => ({ label: c.label, description: c.description, value: c.id, emoji: c.emoji })));

  return {
    embeds: [buildConfigSummaryEmbed(cfg, context).setDescription("Selecione uma categoria abaixo para configurar. Este painel é visível só para você.")],
    components: [new ActionRowBuilder().addComponents(select)],
  };
}

export { CATEGORIES };
