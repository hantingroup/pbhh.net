import { t } from 'elysia'

/** 短帖上限：对齐 `app.bsky.feed.post` 的 `text`（300 字素 / 3000 UTF-8 字节）。 */
export const SHORT_POST_MAX_GRAPHEMES = 300
export const SHORT_POST_MAX_BYTES = 3000

/** 文章正文上限（UTF-16 长度）。standard.site 的 `textContent` 无上限，这是本站自己的闸。 */
export const ARTICLE_CONTENT_MAX_LENGTH = 10_000
export const POST_TITLE_MAX_LENGTH = 100

export const createPostBody = t.Object({
  /**
   * `article` = 带标题的文章（正文 Markdown，上限 10,000）；`post` = 短帖（纯文本，
   * 300 字素 / 3000 字节）。不传时按旧客户端的语义推断：有 title 视为文章，否则短帖。
   */
  kind: t.Optional(t.Union([t.Literal('post'), t.Literal('article')])),
  title: t.Optional(t.String({ maxLength: POST_TITLE_MAX_LENGTH })),
  content: t.String({ minLength: 1, maxLength: ARTICLE_CONTENT_MAX_LENGTH }),
})
export type CreatePostBody = typeof createPostBody.static

export const replyBody = t.Object({
  content: t.String({ minLength: 1, maxLength: 1000 }),
})
export type ReplyBody = typeof replyBody.static
