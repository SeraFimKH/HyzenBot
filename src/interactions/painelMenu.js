import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} from "discord.js";
import { getGuildConfig, updateGuildConfig } from "../database/guildConfig.js";
import { baseEmbed, errorEmbed } from "../utils/embeds.js";
import { buildMainPanel, findCategory } from "../utils/painelView.js";
import { publishTicketPanel, refreshTicketPanel } from "../utils/ticketPanel.js";
import {
  addTicketType,
  describeTicketType,
  editTicketType,
  removeTicketTypes,
  MAX_DESCRIPTION_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_TYPES,
} from "../utils/ticketTypes.js";
import { handleOpenMpTokenModal } from "./pixButtons.js";
import { handleOpenRulesModal } from "./rulesModal.js";
import { publishRules } from "../utils/rulesPanel.js";
import { handleOpenAiKeyModal, handleOpenAiContextModal, buildAiToggleView } from "./aiConfig.js";
import { handleOpenTextModal } from "./textConfig.js";
import { buildStatusModeView } from "./statusConfig.js";
import { refreshServerStatus } from "../services/serverStatus.js";
import { DEFAULT_SERVER_VERSIONS } from "../utils/statusEmbed.js";
import { betaRoleProblem, setBetaRole } from "../services/betaRole.js";
import { publishClockPanel } from "../services/clock.js";
import { openConfigModal as openClockConfigModal } from "./clockAdmin.js";
import { handleOpenSuggestionConfigModal, publishSuggestionPanel } from "./suggestionConfig.js";
import { handleSupportMenu, MENU_PREFIX as SUPPORT_MENU_PREFIX } from "./supportConfig.js";
import { buildAdminGuildView, buildLogChannelView } from "./adminGuildConfig.js";
import { handleBetaMenu, MENU_VALUES as BETA_MENU_VALUES } from "./betaConfig.js";
import { handleMenu as handleServerMaintenanceMenu, MENU_VALUE as SERVER_MAINTENANCE_MENU_VALUE } from "./serverMaintenanceConfig.js";
import { isLogChannelKey } from "../utils/linkedGuilds.js";
import { publishBetaRegistrationPanel } from "../services/betaRegistrationPanel.js";

export const TIPO_TICKET_EDIT_SELECT_ID = "painel_tipoticket_editar";
// painel_tipoticket_edit_modal:<posição do tipo na lista>
export const TIPO_TICKET_EDIT_MODAL_PREFIX = "painel_tipoticket_edit_modal:";

const CHANNEL_TIPO_LABELS = {
  ticket: "🎫 Canal de Ticket",
  feedback: "⭐ Canal de Feedback",
  changelog: "📑 Canal de Changelog",
  sorteio: "🎉 Canal de Sorteio",
  ticketLog: "📋 Canal de Logs de Ticket",
  paymentLog: "💰 Canal de Logs de Pagamento",
  commands: "💬 Canal de Comandos",
  rules: "📜 Canal de Regras",
  categoria: "🗂️ Categoria de Ticket",
  sorteioResultado: "🏆 Canal de Resultado de Sorteio",
  banLog: "🔨 Canal de Logs de Banimento",
  muteLog: "🔇 Canal de Logs de Mute",
  warnLog: "⚠️ Canal de Logs de Advertência",
  reportLog: "🚩 Canal de Denúncias",
  anticheatLog: "🛡️ Canal do Anticheat",
  suspectJoinLog: "🚨 Canal Suspeito entrou",
  ddosLog: "🌩️ Canal de Ataques (DDoS)",
  winLog: "🏆 Canal de Logs de Vitória",
  status: "📊 Canal do Painel de Status",
  sugestoes: "💡 Canal de Sugestões",
  preRegistro: "📝 Canal do Pré-registro",
  clockPanel: "🕒 Canal do Painel de Ponto",
};

const CARGO_TIPO_LABELS = {
  admin: "🛡️ Cargos Administradores",
  staff: "🙋 Cargos Staff",
  verificado: "✅ Cargo de Verificado",
  anuncio: "🔔 Cargo de Menção em Anúncios",
  beta: "🧪 Cargo de Beta Tester",
  clockTeam: "👥 Cargos que marcam presença",
  clockAdmin: "🛡️ Cargos que veem o painel do ponto",
};

function backButton() {
  return new ButtonBuilder().setCustomId("painel_back").setLabel("⬅️ Voltar ao painel").setStyle(ButtonStyle.Secondary);
}

function backRow() {
  return new ActionRowBuilder().addComponents(backButton());
}

function buildCategoryView(categoryId) {
  const category = findCategory(categoryId);

  const select = new StringSelectMenuBuilder()
    .setCustomId("painel_menu")
    .setPlaceholder("O que você quer configurar?")
    .addOptions(category.options);

  return {
    embeds: [baseEmbed().setTitle(`${category.emoji} ${category.label}`).setDescription(category.description)],
    components: [new ActionRowBuilder().addComponents(select), backRow()],
  };
}

export async function handleCategorySelect(interaction) {
  return interaction.update(buildCategoryView(interaction.values[0]));
}

function buildChannelSelectView(tipo, cfg) {
  const isCategoria = tipo === "categoria";
  const currentId = isCategoria ? cfg.ticketCategoryId : cfg.channels[tipo];

  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(`painel_channel_${tipo}`)
    .addChannelTypes(isCategoria ? ChannelType.GuildCategory : ChannelType.GuildText)
    .setMinValues(1)
    .setMaxValues(1)
    .setPlaceholder("Selecione um canal...");

  if (currentId) menu.setDefaultChannels(currentId);

  return {
    embeds: [baseEmbed().setTitle(CHANNEL_TIPO_LABELS[tipo]).setDescription("Selecione o canal abaixo. A configuração é salva assim que você escolher.")],
    components: [new ActionRowBuilder().addComponents(menu), backRow()],
  };
}

function buildRoleSelectView(tipo, cfg) {
  const isSingleSelect = tipo === "verificado" || tipo === "anuncio" || tipo === "beta";
  const currentIds =
    tipo === "verificado"
      ? cfg.verifiedRoleId
        ? [cfg.verifiedRoleId]
        : []
      : tipo === "anuncio"
        ? cfg.announcePingRoleId
          ? [cfg.announcePingRoleId]
          : []
        : tipo === "beta"
          ? cfg.betaRoleId
            ? [cfg.betaRoleId]
            : []
          : tipo === "clockTeam"
            ? cfg.clockRoles
            : tipo === "clockAdmin"
              ? cfg.clockAdminRoles
              : tipo === "admin"
                ? cfg.adminRoles
                : cfg.staffRoles;

  const menu = new RoleSelectMenuBuilder()
    .setCustomId(`painel_role_${tipo}`)
    .setMinValues(0)
    .setMaxValues(isSingleSelect ? 1 : 25)
    .setPlaceholder(isSingleSelect ? "Selecione um cargo..." : "Selecione um ou mais cargos...");

  if (currentIds.length) menu.setDefaultRoles(currentIds);

  const descriptions = {
    verificado: 'Selecione o cargo que será dado a quem clicar em "Aceitar" nas regras. Configure as permissões desse cargo no Discord pra liberar os canais que quiser.',
    anuncio: "Selecione o cargo mencionado quando um sorteio, enquete ou aviso é publicado. Escolha o cargo @everyone pra marcar todo mundo. Deixe vazio pra não marcar ninguém.",
    clockTeam: "Selecione os grupos da equipe que precisam marcar presença. Só quem tem um deles usa os botões do ponto e aparece nos relatórios e nos avisos de inatividade.",
    clockAdmin: "Além dos administradores, quem vê a presença da equipe e aprova ou recusa registros manuais. Deixe vazio para ficar só com os administradores.",
    beta: "Selecione o cargo que o bot dá a quem é beta tester no jogo, e tira quando deixa de ser. A pessoa precisa ter vinculado a conta com /verificar, ou ter sido aprovada pelo pré-registro. O cargo do bot precisa estar acima desse na lista de cargos. Deixe vazio pra desligar.",
  };

  return {
    embeds: [
      baseEmbed()
        .setTitle(CARGO_TIPO_LABELS[tipo])
        .setDescription(descriptions[tipo] || "Selecione todos os cargos que devem ter essa permissão (a seleção substitui a lista atual). Deixe vazio para remover todos."),
    ],
    components: [new ActionRowBuilder().addComponents(menu), backRow()],
  };
}

function buildTipoTicketView(cfg) {
  const embed = baseEmbed()
    .setTitle("🗂️ Tipos de Suporte")
    .setDescription(
      cfg.ticketTypes.length
        ? `No painel de tickets, o membro escolhe um destes tipos (a descrição aparece embaixo do nome):\n\n${cfg.ticketTypes.map((t, i) => `${i + 1}. ${describeTicketType(t)}`).join("\n")}`
        : "Nenhum tipo cadastrado ainda — o ticket é criado direto, sem perguntar o tipo. Use o botão abaixo para adicionar (ex: Compra, Venda, Bug).",
    );

  const components = [];

  if (cfg.ticketTypes.length) {
    const editMenu = new StringSelectMenuBuilder()
      .setCustomId(TIPO_TICKET_EDIT_SELECT_ID)
      .setPlaceholder("✏️ Editar nome, emoji ou descrição de um tipo...")
      .addOptions(cfg.ticketTypes.map((t, i) => ({ label: t.label, value: String(i), emoji: t.emoji || undefined, description: t.description || "Sem descrição" })));
    components.push(new ActionRowBuilder().addComponents(editMenu));

    const removeMenu = new StringSelectMenuBuilder()
      .setCustomId("painel_tipoticket_remover")
      .setPlaceholder("Selecione tipo(s) para remover...")
      .setMinValues(0)
      .setMaxValues(cfg.ticketTypes.length)
      .addOptions(cfg.ticketTypes.map((t) => ({ label: t.label, value: t.label, emoji: t.emoji || undefined })));
    components.push(new ActionRowBuilder().addComponents(removeMenu));
  }

  const addButton = new ButtonBuilder()
    .setCustomId("painel_tipoticket_add")
    .setLabel("➕ Adicionar tipo")
    .setStyle(ButtonStyle.Success)
    .setDisabled(cfg.ticketTypes.length >= MAX_TYPES);

  components.push(new ActionRowBuilder().addComponents(addButton, backButton()));

  return { embeds: [embed], components };
}

function buildPixTestToggleView(cfg) {
  const embed = baseEmbed()
    .setTitle("🧪 Modo Teste do Pix")
    .setDescription(
      `Estado atual: ${cfg.pixTestMode ? "🧪 **Ativado** (cobranças falsas, sem usar o Mercado Pago real)" : "✅ **Desativado** (usa o Mercado Pago real, se o token estiver configurado)"}\n\n` +
        "Enquanto não houver um token do Mercado Pago configurado, o `/pix` já funciona em modo teste automaticamente — esse botão força o modo teste mesmo com o token configurado, útil pra testar sem gerar cobranças reais.",
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("painel_pixtest_on").setLabel("🧪 Ativar Modo Teste").setStyle(ButtonStyle.Secondary).setDisabled(cfg.pixTestMode),
    new ButtonBuilder().setCustomId("painel_pixtest_off").setLabel("✅ Desativar Modo Teste").setStyle(ButtonStyle.Secondary).setDisabled(!cfg.pixTestMode),
  );

  return { embeds: [embed], components: [row, backRow()] };
}

function buildAiToggleFullView(cfg) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("painel_ia_on")
      .setLabel("🤖 Ativar IA")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(cfg.aiEnabled || !cfg.aiApiKey),
    new ButtonBuilder().setCustomId("painel_ia_off").setLabel("⚪ Desativar IA").setStyle(ButtonStyle.Secondary).setDisabled(!cfg.aiEnabled),
  );

  return { embeds: [buildAiToggleView(cfg)], components: [row, backRow()] };
}

export async function handleAiToggle(interaction) {
  const aiEnabled = interaction.customId === "painel_ia_on";
  const cfg = getGuildConfig(interaction.guildId);

  if (aiEnabled && !cfg.aiApiKey) {
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription('❌ Configure a chave de API primeiro ("🔑 Chave de API da IA").')],
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = updateGuildConfig(interaction.guildId, (c) => {
    c.aiEnabled = aiEnabled;
  });
  await interaction.update(buildAiToggleFullView(updated));
}

async function handleOpenSorteioMaxModal(interaction) {
  const cfg = getGuildConfig(interaction.guildId);

  const modal = new ModalBuilder().setCustomId("sorteio_max_modal").setTitle("Máx. de Entradas por Sorteio");

  const quantidadeInput = new TextInputBuilder()
    .setCustomId("quantidade")
    .setLabel("Máximo de entradas por membro (padrão)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(`Atual: ${cfg.raffleDefaultMaxEntries}`)
    .setMaxLength(3)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(quantidadeInput));

  await interaction.showModal(modal);
}

export async function handleSorteioMaxModalSubmit(interaction) {
  const quantidade = Number(interaction.fields.getTextInputValue("quantidade").trim());

  if (!Number.isInteger(quantidade) || quantidade < 1) {
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Informe um número inteiro maior ou igual a 1.")],
      flags: MessageFlags.Ephemeral,
    });
  }

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    c.raffleDefaultMaxEntries = quantidade;
  });

  if (interaction.isFromMessage()) {
    return interaction.update(buildMainPanel(cfg, interaction));
  }

  return interaction.reply({
    embeds: [baseEmbed().setDescription(`✅ Máximo de entradas por membro definido como **${quantidade}**.`)],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleOpenSorteioPrecoModal(interaction) {
  const cfg = getGuildConfig(interaction.guildId);

  const modal = new ModalBuilder().setCustomId("sorteio_preco_modal").setTitle("Preço Padrão do Sorteio");

  const valorInput = new TextInputBuilder()
    .setCustomId("valor")
    .setLabel("Valor da entrada em R$ (0 = gratuito)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(cfg.raffleDefaultEntryPrice > 0 ? `Atual: ${cfg.raffleDefaultEntryPrice}` : "Atual: gratuito (0)")
    .setMaxLength(12)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(valorInput));

  await interaction.showModal(modal);
}

function parseValorSorteio(raw) {
  const trimmed = raw.trim();
  if (trimmed.includes(",")) {
    return Number(trimmed.replace(/\./g, "").replace(",", "."));
  }
  return Number(trimmed);
}

export async function handleSorteioPrecoModalSubmit(interaction) {
  const valor = parseValorSorteio(interaction.fields.getTextInputValue("valor"));

  if (!Number.isFinite(valor) || valor < 0) {
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Valor inválido. Use um número maior ou igual a 0, ex: 9,90.")],
      flags: MessageFlags.Ephemeral,
    });
  }

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    c.raffleDefaultEntryPrice = valor > 0 ? valor : null;
  });

  if (interaction.isFromMessage()) {
    return interaction.update(buildMainPanel(cfg, interaction));
  }

  return interaction.reply({
    embeds: [
      baseEmbed().setDescription(
        valor > 0 ? `✅ Sorteios agora são pagos por padrão (R$ ${valor.toFixed(2).replace(".", ",")}).` : "✅ Sorteios agora são gratuitos por padrão.",
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleOpenBotNomeModal(interaction) {
  const modal = new ModalBuilder().setCustomId("bot_nome_modal").setTitle("Nome do Bot no Servidor");

  const nomeInput = new TextInputBuilder()
    .setCustomId("nome")
    .setLabel("Novo nome (deixe vazio para resetar)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(interaction.guild.members.me.nickname || interaction.client.user.username)
    .setMaxLength(32)
    .setRequired(false);

  modal.addComponents(new ActionRowBuilder().addComponents(nomeInput));

  await interaction.showModal(modal);
}

export async function handleBotNomeModalSubmit(interaction) {
  const nome = interaction.fields.getTextInputValue("nome").trim();

  try {
    await interaction.guild.members.me.setNickname(nome || null);
  } catch (err) {
    console.error("[painelMenu] Falha ao mudar o nome do bot:", err);
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription('❌ Não consegui mudar o nome do bot. Verifique se ele tem a permissão "Alterar apelido".')],
      flags: MessageFlags.Ephemeral,
    });
  }

  const cfg = getGuildConfig(interaction.guildId);
  if (interaction.isFromMessage()) {
    return interaction.update(buildMainPanel(cfg, interaction));
  }

  return interaction.reply({
    embeds: [baseEmbed().setDescription(nome ? `✅ Nome do bot alterado para **${nome}**.` : "✅ Nome do bot resetado para o padrão.")],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleOpenNomeComunidadeModal(interaction) {
  const cfg = getGuildConfig(interaction.guildId);

  const modal = new ModalBuilder().setCustomId("nome_comunidade_modal").setTitle("Nome da Comunidade");

  const nomeInput = new TextInputBuilder()
    .setCustomId("nome")
    .setLabel("Nome usado nos embeds públicos do bot")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(`Atual: ${cfg.communityName}`)
    .setMaxLength(50)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(nomeInput));

  await interaction.showModal(modal);
}

export async function handleNomeComunidadeModalSubmit(interaction) {
  const nome = interaction.fields.getTextInputValue("nome").trim();

  if (!nome) {
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Informe um nome.")],
      flags: MessageFlags.Ephemeral,
    });
  }

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    c.communityName = nome;
  });

  if (interaction.isFromMessage()) {
    return interaction.update(buildMainPanel(cfg, interaction));
  }

  return interaction.reply({
    embeds: [baseEmbed().setDescription(`✅ Nome da comunidade definido como **${nome}**.`)],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleOpenServerIpModal(interaction) {
  const cfg = getGuildConfig(interaction.guildId);

  const modal = new ModalBuilder().setCustomId("server_ip_modal").setTitle("Endereço do Servidor");

  const ipInput = new TextInputBuilder()
    .setCustomId("ip")
    .setLabel("IP usado pelo /ip e detector de chat")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("play.hyzennetwork.com")
    .setMaxLength(100)
    .setRequired(true);
  if (cfg.serverIp) ipInput.setValue(cfg.serverIp);

  const portInput = new TextInputBuilder()
    .setCustomId("porta")
    .setLabel("Porta (deixe vazio para não mostrar)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("19132")
    .setMaxLength(5)
    .setRequired(false);
  if (cfg.serverPort) portInput.setValue(String(cfg.serverPort));

  const versionsInput = new TextInputBuilder()
    .setCustomId("versoes")
    .setLabel("Versões do Minecraft aceitas")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(`Vazio mostra: ${DEFAULT_SERVER_VERSIONS}`)
    .setMaxLength(60)
    .setRequired(false);
  if (cfg.serverVersions) versionsInput.setValue(cfg.serverVersions);

  modal.addComponents(
    new ActionRowBuilder().addComponents(ipInput),
    new ActionRowBuilder().addComponents(portInput),
    new ActionRowBuilder().addComponents(versionsInput),
  );

  await interaction.showModal(modal);
}

export async function handleServerIpModalSubmit(interaction) {
  const ip = interaction.fields.getTextInputValue("ip").trim();
  const portaRaw = interaction.fields.getTextInputValue("porta").trim();
  const versoes = interaction.fields.getTextInputValue("versoes").trim();

  if (!ip) {
    return interaction.reply({
      embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Informe um IP.")],
      flags: MessageFlags.Ephemeral,
    });
  }

  let porta = null;
  if (portaRaw) {
    const parsed = Number(portaRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      return interaction.reply({
        embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Porta inválida — informe um número entre 1 e 65535, ou deixe vazio.")],
        flags: MessageFlags.Ephemeral,
      });
    }
    porta = parsed;
  }

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    c.serverIp = ip;
    c.serverPort = porta;
    c.serverVersions = versoes || null;
  });

  const enderecoTexto = `${porta ? `${ip}:${porta}` : ip}${versoes ? ` (versões ${versoes})` : ""}`;

  if (interaction.isFromMessage()) {
    return interaction.update(buildMainPanel(cfg, interaction));
  }

  return interaction.reply({
    embeds: [baseEmbed().setDescription(`✅ Endereço do servidor definido como **${enderecoTexto}**.`)],
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleMenuSelect(interaction) {
  const value = interaction.values[0];
  const cfg = getGuildConfig(interaction.guildId);

  if (value.startsWith("canal_")) {
    const tipo = value.replace("canal_", "");
    // Os canais de log também podem ser do servidor administrativo.
    return interaction.update(isLogChannelKey(tipo) ? buildLogChannelView(tipo, cfg, interaction.client, interaction.guildId) : buildChannelSelectView(tipo, cfg));
  }

  if (value === "admin_servidor") {
    await interaction.deferUpdate();
    return interaction.editReply(await buildAdminGuildView(interaction));
  }

  if (BETA_MENU_VALUES.includes(value)) {
    return handleBetaMenu(interaction, value);
  }

  if (value === SERVER_MAINTENANCE_MENU_VALUE) {
    return handleServerMaintenanceMenu(interaction);
  }

  if (value === "ponto_config") {
    return openClockConfigModal(interaction);
  }

  if (value === "publicar_ponto") {
    await interaction.deferUpdate();
    const embed = await publishClockPanel(interaction.client, interaction.guildId);
    return interaction.editReply({ embeds: [embed], components: [backRow()] });
  }

  if (value === "publicar_preregistro") {
    await interaction.deferUpdate();
    const embed = await publishBetaRegistrationPanel(interaction.client, interaction.guildId);
    return interaction.editReply({ embeds: [embed], components: [backRow()] });
  }

  if (value === "categoria_ticket") {
    return interaction.update(buildChannelSelectView("categoria", cfg));
  }

  if (value.startsWith("cargo_")) {
    const tipo = value.replace("cargo_", "");
    return interaction.update(buildRoleSelectView(tipo, cfg));
  }

  if (value === "tipos_ticket") {
    return interaction.update(buildTipoTicketView(cfg));
  }

  if (value === "pagamento_mp") {
    return handleOpenMpTokenModal(interaction);
  }

  if (value === "teste_pix_toggle") {
    return interaction.update(buildPixTestToggleView(cfg));
  }

  if (value === "sorteio_max_entradas") {
    return handleOpenSorteioMaxModal(interaction);
  }

  if (value === "sorteio_preco_padrao") {
    return handleOpenSorteioPrecoModal(interaction);
  }

  if (value === "bot_nome") {
    return handleOpenBotNomeModal(interaction);
  }

  if (value === "ia_chave") {
    return handleOpenAiKeyModal(interaction);
  }

  if (value === "ia_contexto") {
    return handleOpenAiContextModal(interaction);
  }

  if (value === "ia_toggle") {
    return interaction.update(buildAiToggleFullView(cfg));
  }

  if (value === "nome_comunidade") {
    return handleOpenNomeComunidadeModal(interaction);
  }

  if (value === "server_ip") {
    return handleOpenServerIpModal(interaction);
  }

  if (value === "status_definir") {
    return interaction.update(await buildStatusModeView(interaction.client));
  }

  if (value.startsWith(SUPPORT_MENU_PREFIX)) {
    return handleSupportMenu(interaction, value);
  }

  if (value === "sugestao_config") {
    return handleOpenSuggestionConfigModal(interaction);
  }

  if (value === "publicar_sugestoes") {
    await interaction.deferUpdate();
    const embed = await publishSuggestionPanel(interaction.client, interaction.guildId);
    return interaction.editReply({ embeds: [embed], components: [backRow()] });
  }

  if (value.startsWith("texto_")) {
    return handleOpenTextModal(interaction, value.replace("texto_", ""));
  }

  if (value === "editar_regras") {
    return handleOpenRulesModal(interaction, "rules");
  }

  if (value === "editar_termos") {
    return handleOpenRulesModal(interaction, "terms");
  }

  if (value === "publicar_painel") {
    const result = await publishTicketPanel(interaction.guild, cfg);
    const embed = result.ok
      ? baseEmbed().setDescription(`✅ Painel de tickets ${result.updated ? "atualizado" : "publicado"} em ${result.channel}.`)
      : baseEmbed().setColor(0xed4245).setDescription(`❌ ${result.reason}`);

    return interaction.update({ embeds: [embed], components: [backRow()] });
  }

  if (value === "publicar_regras") {
    const result = await publishRules(interaction.guild, cfg);
    const embed = result.ok
      ? baseEmbed().setDescription(`✅ Diretrizes publicadas em ${result.channel}.`)
      : baseEmbed().setColor(0xed4245).setDescription(`❌ ${result.reason}`);

    return interaction.update({ embeds: [embed], components: [backRow()] });
  }
}

export async function handleChannelSelect(interaction) {
  const tipo = interaction.customId.replace("painel_channel_", "");
  const channelId = interaction.values[0];

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    if (tipo === "categoria") {
      c.ticketCategoryId = channelId;
    } else {
      c.channels[tipo] = channelId;
    }
  });

  await interaction.update(buildMainPanel(cfg, interaction));

  // O painel de sugestões vai para o canal novo na hora — e a staff vê se faltou alguma permissão.
  if (tipo === "sugestoes") {
    const embed = await publishSuggestionPanel(interaction.client, interaction.guildId);
    await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {});
  }

  // O botão do pré-registro vai para o canal novo na hora (e sai do antigo).
  if (tipo === "preRegistro") {
    const embed = await publishBetaRegistrationPanel(interaction.client, interaction.guildId);
    await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {});
  }

  // O painel de status aparece no canal novo já, sem esperar a próxima verificação.
  if (tipo === "status") {
    refreshServerStatus(interaction.client).catch((err) => console.error("[painelMenu] Falha ao publicar o painel de status:", err));
  }
}

export async function handleRoleSelect(interaction) {
  const tipo = interaction.customId.replace("painel_role_", "");
  const roleIds = interaction.values;

  if (tipo === "beta") setBetaRole(interaction.client, interaction.guildId, roleIds[0] || null);

  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    if (tipo === "admin") {
      c.adminRoles = roleIds;
    } else if (tipo === "staff") {
      c.staffRoles = roleIds;
    } else if (tipo === "verificado") {
      c.verifiedRoleId = roleIds[0] || null;
    } else if (tipo === "anuncio") {
      c.announcePingRoleId = roleIds[0] || null;
    } else if (tipo === "clockTeam") {
      c.clockRoles = roleIds;
    } else if (tipo === "clockAdmin") {
      c.clockAdminRoles = roleIds;
    }
  });

  await interaction.update(buildMainPanel(cfg, interaction));

  const problem = tipo === "beta" && roleIds[0] ? betaRoleProblem(interaction.guild, roleIds[0]) : null;
  if (problem) await interaction.followUp({ embeds: [errorEmbed(problem)], flags: MessageFlags.Ephemeral });
}

export async function handlePixTestToggle(interaction) {
  const pixTestMode = interaction.customId === "painel_pixtest_on";
  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    c.pixTestMode = pixTestMode;
  });
  await interaction.update(buildPixTestToggleView(cfg));
}

export async function handleBack(interaction) {
  const cfg = getGuildConfig(interaction.guildId);
  await interaction.update(buildMainPanel(cfg, interaction));
}

export async function handleTipoTicketRemoveSelect(interaction) {
  const labels = interaction.values;
  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    if (labels.length) removeTicketTypes(c, labels);
  });
  await interaction.update(buildTipoTicketView(cfg));
  refreshTicketPanel(interaction.guild).catch((err) => console.error("[painelMenu] Falha ao atualizar o painel de tickets:", err.message));
}

// Adicionar e editar usam o mesmo formulário; editando, ele já vem preenchido.
function buildTicketTypeModal(customId, title, type = null) {
  const nomeInput = new TextInputBuilder()
    .setCustomId("nome")
    .setLabel("Nome (ex: Compra, Bug, Venda)")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(MAX_LABEL_LENGTH)
    .setRequired(true);
  const emojiInput = new TextInputBuilder()
    .setCustomId("emoji")
    .setLabel("Emoji (opcional)")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(8)
    .setRequired(false);
  const descricaoInput = new TextInputBuilder()
    .setCustomId("descricao")
    .setLabel("Descrição (aparece embaixo do nome no menu)")
    .setPlaceholder("Ex: Suporte para compras na loja!")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(MAX_DESCRIPTION_LENGTH)
    .setRequired(false);
  if (type) {
    nomeInput.setValue(type.label);
    if (type.emoji) emojiInput.setValue(type.emoji);
    if (type.description) descricaoInput.setValue(type.description);
  }

  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addComponents(
      new ActionRowBuilder().addComponents(nomeInput),
      new ActionRowBuilder().addComponents(emojiInput),
      new ActionRowBuilder().addComponents(descricaoInput),
    );
}

export async function handleTipoTicketAddButton(interaction) {
  await interaction.showModal(buildTicketTypeModal("painel_tipoticket_add_modal", "Adicionar Tipo de Suporte"));
}

// O menu "Editar": abre o formulário do tipo escolhido, preenchido.
export async function handleTipoTicketEditSelect(interaction) {
  const index = Number(interaction.values[0]);
  const type = getGuildConfig(interaction.guildId).ticketTypes[index];
  if (!type) {
    return interaction.reply({ embeds: [baseEmbed().setColor(0xed4245).setDescription("❌ Esse tipo de suporte não existe mais. Abra o `/painel` de novo.")], flags: MessageFlags.Ephemeral });
  }
  await interaction.showModal(buildTicketTypeModal(`${TIPO_TICKET_EDIT_MODAL_PREFIX}${index}`, `Editar ${type.label}`.slice(0, 45), type));
}

export async function handleTipoTicketEditModal(interaction) {
  const index = Number(interaction.customId.slice(TIPO_TICKET_EDIT_MODAL_PREFIX.length));
  let result;
  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    result = editTicketType(c, index, {
      label: interaction.fields.getTextInputValue("nome"),
      emoji: interaction.fields.getTextInputValue("emoji"),
      description: interaction.fields.getTextInputValue("descricao"),
    });
  });
  if (!result.ok) {
    return interaction.reply({ embeds: [baseEmbed().setColor(0xed4245).setDescription(`❌ ${result.reason}`)], flags: MessageFlags.Ephemeral });
  }
  await interaction.update(buildTipoTicketView(cfg));
  refreshTicketPanel(interaction.guild).catch((err) => console.error("[painelMenu] Falha ao atualizar o painel de tickets:", err.message));
}

export async function handleTipoTicketAddModal(interaction) {
  const nome = interaction.fields.getTextInputValue("nome").trim();
  const emoji = interaction.fields.getTextInputValue("emoji").trim();
  const descricao = interaction.fields.getTextInputValue("descricao").trim();

  let result;
  const cfg = updateGuildConfig(interaction.guildId, (c) => {
    result = addTicketType(c, nome, emoji, descricao);
  });

  if (!interaction.isFromMessage()) {
    return interaction.reply({ embeds: [baseEmbed().setDescription(result.ok ? "✅ Tipo adicionado! Abra `/painel` de novo para ver a lista." : `❌ ${result.reason}`)], flags: MessageFlags.Ephemeral });
  }

  if (!result.ok) {
    return interaction.reply({ embeds: [baseEmbed().setColor(0xed4245).setDescription(`❌ ${result.reason}`)], flags: MessageFlags.Ephemeral });
  }

  await interaction.update(buildTipoTicketView(cfg));
  refreshTicketPanel(interaction.guild).catch((err) => console.error("[painelMenu] Falha ao atualizar o painel de tickets:", err.message));
}
