const {
  SlashCommandBuilder,
  AttachmentBuilder,
  EmbedBuilder,
} = require("discord.js");
const sharp = require("sharp");
const GIF = require("sharp-gif2");
const https = require("https");
const http = require("http");
const { URL } = require("url");

// ─────────────────────────────────────────────
// Допустимые MIME-типы изображений
// ─────────────────────────────────────────────
const ALLOWED_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/bmp",
  "image/tiff",
];

const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8 МБ (лимит Discord без Nitro)

// ─────────────────────────────────────────────
// Загружаем изображение по URL в Buffer
// ─────────────────────────────────────────────
function downloadImage(url) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const protocol = parsedUrl.protocol === "https:" ? https : http;

    protocol
      .get(url, (res) => {
        // Проверяем Content-Type
        const contentType = res.headers["content-type"] || "";
        if (!ALLOWED_CONTENT_TYPES.some((t) => contentType.includes(t))) {
          return reject(
            new Error(
              `Неподдерживаемый тип файла: ${contentType}. Разрешены: PNG, JPEG, WEBP, BMP, TIFF.`
            )
          );
        }

        const chunks = [];
        let totalSize = 0;

        res.on("data", (chunk) => {
          totalSize += chunk.length;
          if (totalSize > MAX_FILE_SIZE) {
            res.destroy();
            return reject(
              new Error(
                `Файл слишком большой (>${MAX_FILE_SIZE / 1024 / 1024} МБ).`
              )
            );
          }
          chunks.push(chunk);
        });

        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

// ─────────────────────────────────────────────
// Создаём GIF из одного статического изображения
// с разными эффектами анимации
// ─────────────────────────────────────────────
async function convertToGif(imageBuffer, options = {}) {
  const {
    frameCount = 12,   // количество кадров
    delay = 80,        // задержка между кадрами (мс)
    effect = "pulse",  // эффект анимации
    maxSize = 256,     // максимальный размер по большой стороне
  } = options;

  // Получаем метаданные оригинала
  const meta = await sharp(imageBuffer).metadata();
  const origW = meta.width;
  const origH = meta.height;

  // Масштабируем до maxSize, сохраняя пропорции
  const scale = Math.min(maxSize / origW, maxSize / origH, 1);
  const baseW = Math.round(origW * scale);
  const baseH = Math.round(origH * scale);

  const frames = [];

  for (let i = 0; i < frameCount; i++) {
    const t = i / frameCount; // 0..1

    let frameBuf;

    if (effect === "pulse") {
      // Пульсация: масштаб от 1.0 до 1.08 и обратно
      const zoom = 1 + 0.08 * Math.sin(t * Math.PI * 2);
      const fw = Math.round(baseW * zoom);
      const fh = Math.round(baseH * zoom);

      frameBuf = await sharp(imageBuffer)
        .resize(fw, fh, { fit: "fill" })
        .extract({
          left: Math.round((fw - baseW) / 2),
          top: Math.round((fh - baseH) / 2),
          width: baseW,
          height: baseH,
        })
        .png()
        .toBuffer();

    } else if (effect === "spin") {
      // Вращение на 360°
      const angle = Math.round(t * 360);
      frameBuf = await sharp(imageBuffer)
        .resize(baseW, baseH, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .resize(baseW, baseH, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toBuffer();

    } else if (effect === "shake") {
      // Тряска: случайное смещение
      const maxShift = Math.round(baseW * 0.03);
      const dx = Math.round((Math.random() * 2 - 1) * maxShift);
      const dy = Math.round((Math.random() * 2 - 1) * maxShift);
      frameBuf = await sharp(imageBuffer)
        .resize(baseW + maxShift * 2, baseH + maxShift * 2, { fit: "fill" })
        .extract({
          left: maxShift + dx,
          top: maxShift + dy,
          width: baseW,
          height: baseH,
        })
        .png()
        .toBuffer();

    } else {
      // static — без эффекта
      frameBuf = await sharp(imageBuffer)
        .resize(baseW, baseH, { fit: "inside" })
        .png()
        .toBuffer();
    }

    frames.push(sharp(frameBuf));
  }

  // Собираем GIF через sharp-gif2
  const gif = GIF.createGif({
    delay,
    repeat: 0, // бесконечный цикл
    maxColors: 256,
  });

  gif.addFrame(frames);

  const resultSharp = await gif.toSharp();
  return await resultSharp.toBuffer();
}

// ─────────────────────────────────────────────
// Slash-команда
// ─────────────────────────────────────────────
module.exports = {
  data: new SlashCommandBuilder()
    .setName("togif")
    .setDescription("🎬 Превращает прикреплённое изображение в анимированный GIF.")
    .addAttachmentOption((option) =>
      option
        .setName("image")
        .setDescription("Изображение для конвертации (PNG, JPG, WEBP, BMP)")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("effect")
        .setDescription("Эффект анимации (по умолчанию: pulse)")
        .setRequired(false)
        .addChoices(
          { name: "💓 Pulse — пульсация", value: "pulse" },
          { name: "🌀 Spin — вращение", value: "spin" },
          { name: "📳 Shake — тряска", value: "shake" },
          { name: "🖼️ Static — без эффекта", value: "static" }
        )
    )
    .addIntegerOption((option) =>
      option
        .setName("speed")
        .setDescription("Скорость анимации: 1 (медленно) — 10 (быстро). По умолчанию: 5")
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(10)
    )
    .addIntegerOption((option) =>
      option
        .setName("size")
        .setDescription("Максимальный размер GIF в пикселях (64–512). По умолчанию: 256")
        .setRequired(false)
        .setMinValue(64)
        .setMaxValue(512)
    ),

  async execute(interaction) {
    // Откладываем ответ — конвертация может занять несколько секунд
    await interaction.deferReply();

    const attachment = interaction.options.getAttachment("image");
    const effect    = interaction.options.getString("effect")   ?? "pulse";
    const speed     = interaction.options.getInteger("speed")   ?? 5;
    const size      = interaction.options.getInteger("size")    ?? 256;

    // Проверяем тип файла
    if (
      !attachment.contentType ||
      !ALLOWED_CONTENT_TYPES.some((t) => attachment.contentType.includes(t))
    ) {
      return interaction.editReply({
        content:
          "`❌` Прикрепите изображение! Поддерживаемые форматы: **PNG, JPG, WEBP, BMP, TIFF**.",
      });
    }

    // speed 1 → delay 150мс, speed 10 → delay 30мс
    const delay = Math.round(150 - (speed - 1) * (120 / 9));
    // Меньше кадров при быстрой скорости — файл легче
    const frameCount = effect === "static" ? 1 : Math.max(6, 20 - speed);

    try {
      // 1. Скачиваем изображение
      const imageBuffer = await downloadImage(attachment.url);

      // 2. Конвертируем в GIF
      const gifBuffer = await convertToGif(imageBuffer, {
        frameCount,
        delay,
        effect,
        maxSize: size,
      });

      // 3. Проверяем итоговый размер
      if (gifBuffer.length > MAX_FILE_SIZE) {
        return interaction.editReply({
          content: "`❌` " + `GIF получился слишком большим (${(gifBuffer.length / 1024 / 1024).toFixed(1)} МБ). Уменьшите параметр \`size\`.`,
        });
      }

      // 4. Формируем имя файла
      const baseName = attachment.name.replace(/\.[^/.]+$/, "");
      const gifAttachment = new AttachmentBuilder(gifBuffer, {
        name: `${baseName}_animated.gif`,
      });

      // 5. Формируем embed с результатом
      const embed = new EmbedBuilder()
        .setTitle("`✅` GIF готов!")
        .setDescription(
          [
            "`🎨`" + ` Эффект: ${effect}`,
            "`⚡`" + ` Скорость: ${speed}/10  |  ⏱️ ${delay}мс/кадр`,
            "`📐`" + ` Размер: до ${size}px  |  🎞️ ${frameCount} кадров`,
            "`💾`" + ` Вес файла: ${(gifBuffer.length / 1024).toFixed(1)} КБ`,
          ].join("\n")
        )
        .setImage(`attachment://${baseName}_animated.gif`)
        .setColor(0x5865f2)
        .setFooter({
          text: `Запросил: ${interaction.user.tag}`,
          iconURL: interaction.user.displayAvatarURL(),
        })
        .setTimestamp();

      await interaction.editReply({
        embeds: [embed],
        files: [gifAttachment],
      });

    } catch (error) {
      console.error("Ошибка /togif:", error);
      await interaction.editReply({
        content: "`❌` " + `Не удалось конвертировать изображение: ${error.message}`,
      });
    }
  },
};