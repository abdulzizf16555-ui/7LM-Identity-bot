const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
  AttachmentBuilder
} = require("discord.js");

const sharp = require("sharp");

const TOKEN = process.env.TOKEN;

const GUILD_ID = "1578759516210602065";
const APPLY_CHANNEL = "1586744213234782308";
const LOG_CHANNEL = "1586744252254130259";
const NEW_ROLE = "1579191169110245527";
const OLD_ROLE = "1578843888519618630";
const GROUP_ID = "238446209";

if (!TOKEN) {
  throw new Error("TOKEN is missing from environment variables");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers
  ]
});

const command = new SlashCommandBuilder()
  .setName("setupidentity")
  .setDescription("إنشاء لوحة تقديم الهوية");

let queue = Promise.resolve();

async function getRobloxUser(username) {
  const response = await fetch(
    "https://users.roblox.com/v1/usernames/users",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        usernames: [username],
        excludeBannedUsers: false
      })
    }
  );

  if (!response.ok) {
    throw new Error("Roblox API error");
  }

  const data = await response.json();
  return data.data?.[0] || null;
}

async function isInGroup(userId) {
  const response = await fetch(
    `https://groups.roblox.com/v2/users/${userId}/groups/roles`
  );

  if (!response.ok) {
    throw new Error("Could not verify Roblox group");
  }

  const data = await response.json();

  return data.data?.some(
    item => String(item.group.id) === GROUP_ID
  ) || false;
}

async function nextIdentityNumber(channel) {
  let lastId = 1000;
  let before;

  while (true) {
    const messages = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });

    if (!messages.size) break;

    for (const message of messages.values()) {
      for (const field of message.embeds[0]?.fields || []) {
        if (field.name === "رقم الهوية") {
          const number = Number(field.value);
          if (Number.isInteger(number)) {
            lastId = Math.max(lastId, number);
          }
        }
      }
    }

    before = messages.last().id;

    if (messages.size < 100) break;
  }

  return lastId + 1;
}

async function makeCard(username, shortName, identityNumber) {
  const svg = `
  <svg width="900" height="500" xmlns="http://www.w3.org/2000/svg">
    <rect width="900" height="500" rx="35" fill="#171717"/>
    <rect x="12" y="12" width="876" height="476"
      rx="28" fill="none" stroke="#d8c6a5" stroke-width="3"/>
    <text x="450" y="90" fill="#d8c6a5"
      font-size="42" text-anchor="middle"
      font-family="Arial">7LM COMMUNITY</text>
    <text x="450" y="165" fill="white"
      font-size="34" text-anchor="middle"
      font-family="Arial">IDENTITY CARD</text>
    <text x="80" y="270" fill="#d8c6a5"
      font-size="25" font-family="Arial">ROBLOX USERNAME</text>
    <text x="80" y="315" fill="white"
      font-size="34" font-family="Arial">${username}</text>
    <text x="80" y="375" fill="#d8c6a5"
      font-size="25" font-family="Arial">SHORT NAME</text>
    <text x="350" y="375" fill="white"
      font-size="30" font-family="Arial">${shortName}</text>
    <text x="80" y="445" fill="#d8c6a5"
      font-size="25" font-family="Arial">ID: ${identityNumber}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);

  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    await rest.put(
      Routes.applicationGuildCommands(
        client.user.id,
        GUILD_ID
      ),
      { body: [command.toJSON()] }
    );

    console.log("Commands registered successfully");
  } catch (error) {
    console.error("Command registration error:", error);
  }
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName !== "setupidentity") return;

      if (!interaction.memberPermissions?.has("ManageGuild")) {
        return interaction.reply({
          content: "ليس لديك صلاحية استخدام هذا الأمر.",
          ephemeral: true
        });
      }

      const embed = new EmbedBuilder()
        .setColor("#d8c6a5")
        .setTitle("7LM | تقديم الهوية")
        .setDescription(
          "اضغط الزر بالأسفل لتقديم هويتك في مجتمع حلم."
        );

      const button = new ButtonBuilder()
        .setCustomId("start_identity")
        .setLabel("تقديم هوية")
        .setStyle(ButtonStyle.Primary);

      await interaction.reply({
        embeds: [embed],
        components: [
          new ActionRowBuilder().addComponents(button)
        ]
      });
    }

    if (
      interaction.isButton() &&
      interaction.customId === "start_identity"
    ) {
      const modal = new ModalBuilder()
        .setCustomId("identity_modal")
        .setTitle("تقديم الهوية");

      const username = new TextInputBuilder()
        .setCustomId("roblox_username")
        .setLabel("اسم حساب Roblox")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(20);

      const shortName = new TextInputBuilder()
        .setCustomId("short_name")
        .setLabel("اختصار اسمك")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(15);

      modal.addComponents(
        new ActionRowBuilder().addComponents(username),
        new ActionRowBuilder().addComponents(shortName)
      );

      await interaction.showModal(modal);
    }

    if (
      interaction.isModalSubmit() &&
      interaction.customId === "identity_modal"
    ) {
      await interaction.deferReply({ ephemeral: true });

      const username = interaction.fields
        .getTextInputValue("roblox_username")
        .trim();

      const shortName = interaction.fields
        .getTextInputValue("short_name")
        .trim();

      queue = queue.then(async () => {
        const guild = await client.guilds.fetch(GUILD_ID);
        const member = await guild.members.fetch(interaction.user.id);

        const logChannel = await guild.channels.fetch(LOG_CHANNEL);

        if (!logChannel?.isTextBased()) {
          throw new Error("Log channel is unavailable");
        }

        const robloxUser = await getRobloxUser(username);

        if (!robloxUser) {
          return interaction.editReply(
            "لم يتم العثور على حساب Roblox. تأكد من الاسم."
          );
        }

        const verified = await isInGroup(robloxUser.id);

        if (!verified) {
          return interaction.editReply(
            "يجب أن تكون عضوًا في قروب مجتمع حلم في Roblox."
          );
        }

        if (member.roles.cache.has(NEW_ROLE)) {
          return interaction.editReply(
            "لديك هوية مسجلة بالفعل."
          );
        }

        const identityNumber =
          await nextIdentityNumber(logChannel);

        const image = await makeCard(
          robloxUser.name,
          shortName,
          identityNumber
        );

        const attachment = new AttachmentBuilder(image, {
          name: "identity.png"
        });

        const logEmbed = new EmbedBuilder()
          .setColor("#d8c6a5")
          .setTitle("هوية جديدة | مجتمع حلم")
          .addFields(
            {
              name: "العضو",
              value: `<@${member.id}>`
            },
            {
              name: "Roblox",
              value: robloxUser.name
            },
            {
              name: "الاختصار",
              value: shortName
            },
            {
              name: "رقم الهوية",
              value: String(identityNumber)
            }
          )
          .setImage("attachment://identity.png")
          .setTimestamp();

        await logChannel.send({
          embeds: [logEmbed],
          files: [attachment]
        });

        await member.roles.add(NEW_ROLE);
        await member.roles.remove(OLD_ROLE).catch(() => {});

        const nickname =
          `M7 | ${robloxUser.name} | ${identityNumber}`
            .slice(0, 32);

        await member.setNickname(nickname);

        await interaction.editReply(
          `تم إصدار هويتك بنجاح! رقم هويتك: ${identityNumber}`
        );
      });

      await queue;
    }
  } catch (error) {
    console.error("Interaction error:", error);

    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(
        "حدث خطأ أثناء تقديم الهوية. يرجى المحاولة لاحقًا."
      ).catch(() => {});
    } else {
      await interaction.reply({
        content: "حدث خطأ، حاول مرة أخرى.",
        ephemeral: true
      }).catch(() => {});
    }
  }
});

client.login(TOKEN);
