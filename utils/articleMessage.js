// utils/articleMessage.js
// Общий сборщик «карточки статьи» из Create Components (v2):
//
//   Text Display (заголовок)
//   Section { Text Display (текст) + Thumbnail (картинка) }   ← Thumbnail в новом
//                                                               API работает только
//                                                               внутри Section
//   Media Gallery (изображения, если есть)
//   Separator
//   Text Display (нижний блок: ссылки, подсказки)
//
// Используется командой /wiki и модулем автопубликации фактов.

const {
  TextDisplayBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  MediaGalleryBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize
} = require('discord.js');

/**
 * Собирает массив билдеров components для карточки статьи.
 * @param {Object} options
 * @param {string} options.header - заголовок (первый Text Display)
 * @param {string} options.text - основной текст карточки
 * @param {Object} options.article - { title, url, thumbnail }
 * @param {Array}  [options.images=[]] - [{ url, description? }]
 * @param {string} options.footer - нижний текст (после Separator)
 * @param {Object} [options.opts={}] - { withGallery, withThumbnail }
 * @returns {Array} билдеры компонентов
 */
function buildArticleComponents({ header, text, article, images = [], footer, opts = {} }) {
  const { withGallery = true, withThumbnail = true } = opts;
  const list = [];

  // 1) Заголовок
  list.push(new TextDisplayBuilder({ content: header }));

  // 2) Текст + обложка статьи (Thumbnail только внутри Section)
  const textDisplay = new TextDisplayBuilder({ content: text });
  if (withThumbnail && article.thumbnail) {
    list.push(
      new SectionBuilder()
        .addTextDisplayComponents(textDisplay)
        .setThumbnailAccessory(
          new ThumbnailBuilder({ media: { url: article.thumbnail } })
            .setDescription(`Изображение: ${article.title}`)
        )
    );
  } else {
    list.push(textDisplay);
  }

  // 3) Галерея изображений (элементы — простые объекты: MediaGalleryBuilder
  //    сам оборачивает их в MediaGalleryItemBuilder)
  if (withGallery && images.length > 0) {
    list.push(
      new MediaGalleryBuilder({
        items: images.map(img => ({
          media: { url: img.url },
          ...(img.description ? { description: img.description } : {})
        }))
      })
    );
  }

  // 4) Разделитель
  list.push(new SeparatorBuilder({ divider: true, spacing: SeparatorSpacingSize.Large }));

  // 5) Нижний блок
  list.push(new TextDisplayBuilder({ content: footer }));

  return list;
}

module.exports = { buildArticleComponents };
