const { createCanvas, loadImage } = require('@napi-rs/canvas');
const sharp = require('sharp');
const axios = require('axios');

/**
 * Скачивает изображение с URL и возвращает Buffer.
 */
async function downloadImage(url) {
  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 15000,
    headers: { 'User-Agent': 'DiscordBot/1.0' },
  });
  return Buffer.from(response.data);
}

/**
 * Рисует речевой пузырь поверх canvas.
 * 
 * @param {CanvasRenderingContext2D} ctx - Контекст canvas
 * @param {object} opts - Параметры пузыря
 */
function drawSpeechBubble(ctx, {
  x, y, width, height,
  radius = 20,
  tailX, tailY,
  tailDir = 'bottom',
  text = '',
  fontSize = 22,
}) {
  ctx.save();

  // Тень пузыря
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 4;

  ctx.beginPath();

  // Закруглённый прямоугольник пузыря
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
  ctx.fill();

  // Граница пузыря
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Хвостик пузыря
  ctx.beginPath();
  ctx.shadowColor = 'rgba(0,0,0,0.2)';
  ctx.shadowBlur = 6;

  if (tailDir === 'bottom') {
    const tx = tailX ?? x + width * 0.3;
    ctx.moveTo(tx - 14, y + height);
    ctx.lineTo(tx + 14, y + height);
    ctx.lineTo(tx, y + height + 28);
  } else if (tailDir === 'top') {
    const tx = tailX ?? x + width * 0.3;
    ctx.moveTo(tx - 14, y);
    ctx.lineTo(tx + 14, y);
    ctx.lineTo(tx, y - 28);
  } else if (tailDir === 'left') {
    const ty = tailY ?? y + height * 0.7;
    ctx.moveTo(x, ty - 14);
    ctx.lineTo(x, ty + 14);
    ctx.lineTo(x - 28, ty);
  } else if (tailDir === 'right') {
    const ty = tailY ?? y + height * 0.7;
    ctx.moveTo(x + width, ty - 14);
    ctx.lineTo(x + width, ty + 14);
    ctx.lineTo(x + width + 28, ty);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.97)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.stroke();

  // Текст внутри пузыря
  if (text) {
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#1a1a2e';
    ctx.font = `bold ${fontSize}px "Arial", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Перенос длинного текста
    const maxW = width - 24;
    const words = text.split(' ');
    const lines = [];
    let current = '';

    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxW) {
        if (current) lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const lineH = fontSize * 1.4;
    const startY = y + height / 2 - ((lines.length - 1) * lineH) / 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x + width / 2, startY + i * lineH);
    }
  }

  ctx.restore();
}

/**
 * Главная функция: скачивает изображение, рисует speech bubble,
 * конвертирует в GIF и возвращает Buffer.
 *
 * @param {object} opts
 * @param {string} opts.imageUrl - URL изображения
 * @param {string} [opts.text]   - Текст в пузыре
 * @param {string} [opts.position] - 'top' | 'bottom' | 'left' | 'right'
 * @returns {Promise} GIF-буфер
 */
async function applyFunnySpeechBubble({ imageUrl, text = '', position = 'top' }) {
  // 1. Скачиваем изображение
  const imgBuffer = await downloadImage(imageUrl);

  // 2. Приводим к PNG и получаем метаданные через sharp
  const sharpImg = sharp(imgBuffer, { animated: false });
  const meta = await sharpImg.metadata();

  // Максимальный размер — 1024px по большей стороне
  const MAX_DIM = 1024;
  let imgW = meta.width;
  let imgH = meta.pageHeight ?? meta.height;

  let resizeOpts = {};
  if (imgW > MAX_DIM || imgH > MAX_DIM) {
    if (imgW >= imgH) {
      resizeOpts = { width: MAX_DIM, fit: 'inside' };
      imgH = Math.round(imgH * (MAX_DIM / imgW));
      imgW = MAX_DIM;
    } else {
      resizeOpts = { height: MAX_DIM, fit: 'inside' };
      imgW = Math.round(imgW * (MAX_DIM / imgH));
      imgH = MAX_DIM;
    }
  }

  const pngBuffer = await sharpImg
    .resize(resizeOpts.width || undefined, resizeOpts.height || undefined, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();

  // Финальные размеры после ресайза
  const finalMeta = await sharp(pngBuffer).metadata();
  const W = finalMeta.width;
  const H = finalMeta.height;

  // 3. Рассчитываем размеры пузыря
  const bubblePadding = 32; // отступ от края изображения
  const bubbleMargin = 16;  // внутренний отступ текста
  const fontSize = Math.max(16, Math.min(28, Math.floor(W / 16)));
  const tailSize = 30;

  // Горизонтальные: пузырь занимает ~70% ширины по центру
  const bW = Math.round(W * 0.72);
  const bH = Math.max(60, fontSize * 3.2 + bubbleMargin * 2);
  const bX = Math.round((W - bW) / 2);

  let bY, tailDir, canvasH, imgOffsetY;

  if (position === 'top') {
    // Пузырь сверху, хвостик вниз
    canvasH = H + bH + tailSize + bubblePadding;
    bY = bubblePadding / 2;
    imgOffsetY = bH + tailSize + bubblePadding;
    tailDir = 'bottom';
  } else if (position === 'bottom') {
    // Пузырь снизу, хвостик вверх
    canvasH = H + bH + tailSize + bubblePadding;
    imgOffsetY = 0;
    bY = H + tailSize + bubblePadding / 2;
    tailDir = 'top';
  } else if (position === 'left') {
    // Пузырь слева, хвостик вправо
    const sideW = Math.round(W * 0.45);
    const sideH = Math.max(80, H * 0.4);
    return compositeWithSideBubble({
      pngBuffer: pngBuffer, W: W, H: H,
      side: 'left', sideW: sideW, sideH: sideH,
      text: text, fontSize: fontSize, padding: bubblePadding,
    });
  } else {
    // right
    const sideW = Math.round(W * 0.45);
    const sideH = Math.max(80, H * 0.4);
    return compositeWithSideBubble({
      pngBuffer: pngBuffer, W: W, H: H,
      side: 'right', sideW: sideW, sideH: sideH,
      text: text, fontSize: fontSize, padding: bubblePadding,
    });
  }

  // 4. Создаём canvas и рисуем
  const canvas = createCanvas(W, canvasH);
  const ctx = canvas.getContext('2d');

  // Фон
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvasH);

  // Рисуем основное изображение
  const img = await loadImage(pngBuffer);
  ctx.drawImage(img, 0, imgOffsetY, W, H);

  // Рисуем речевой пузырь
  drawSpeechBubble(ctx, {
    x: bX, y: bY,
    width: bW, height: bH,
    radius: 18,
    tailDir: tailDir,
    tailX: bX + bW * 0.28,
    text: text,
    fontSize: fontSize,
  });

  // 5. Конвертируем canvas → PNG-буфер → GIF через sharp
  const outPng = canvas.toBuffer('image/png');

  const gifBuffer = await sharp(outPng)
    .gif({ effort: 7, colours: 256, dither: 1.0 })
    .toBuffer();

  return gifBuffer;
}

/**
 * Вспомогательная функция для боковых пузырей (left/right).
 */
async function compositeWithSideBubble({ pngBuffer, W, H, side, sideW, sideH, text, fontSize, padding }) {
  const canvasW = W + sideW + padding;
  const canvasH = Math.max(H, sideH + padding);
  const canvas = createCanvas(canvasW, canvasH);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const img = await loadImage(pngBuffer);
  const imgX = side === 'left' ? sideW + padding : 0;
  ctx.drawImage(img, imgX, (canvasH - H) / 2, W, H);

  const bX = side === 'left' ? 8 : W + 8;
  const bY = (canvasH - sideH) / 2;

  drawSpeechBubble(ctx, {
    x: bX, y: bY,
    width: sideW, height: sideH,
    radius: 16,
    tailDir: side === 'left' ? 'right' : 'left',
    tailY: bY + sideH * 0.7,
    text: text,
    fontSize: fontSize,
  });

  const outPng = canvas.toBuffer('image/png');
  return sharp(outPng)
    .gif({ effort: 7, colours: 256, dither: 1.0 })
    .toBuffer();
}

module.exports = { applyFunnySpeechBubble };