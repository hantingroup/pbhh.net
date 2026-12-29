/**
 * 短帖是纯文本 + facets 的形态（对齐 `app.bsky.feed.post` 在 Bluesky 上的展示），
 * 这里在渲染端把纯文本切成可点击的链接 / mention / 标签，而不是走 Markdown。
 *
 * 切出来的片段交给 Vue 模板用插值渲染（不是 `v-html`），所以天然没有 XSS 面。
 */
export type PostFacetSegment = (
  | { type: 'text', text: string }
  | { type: 'link', text: string, href: string }
  | { type: 'mention', text: string, href: string }
  | { type: 'tag', text: string, href: string }
)

/**
 * 一次扫完三种 facet：URL、`#tag`、`@handle.domain`。
 * URL 只吃 ASCII 的合法 URL 字符——中文句号/逗号/汉字紧贴在链接后面时停在边界上。
 */
const TOKEN_RE = /https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+|#[\p{L}\p{N}_]+|@\w[\w.-]*\.[a-z]{2,}/giu
/** 允许结束 URL 的标点里，只有成对的括号保留，其余剥掉。 */
function trimUrlPunctuation(token: string): string {
  let end = token.length
  while (end > 0) {
    const ch = token[end - 1]!
    if (/[.,;:!?'"\]}]/.test(ch)) {
      end--
      continue
    }
    if (ch === ')') {
      const head = token.slice(0, end)
      const opens = (head.match(/\(/g) ?? []).length
      const closes = (head.match(/\)/g) ?? []).length
      if (closes > opens) {
        end--
        continue
      }
    }
    break
  }
  return token.slice(0, end)
}

export function segmentPlainText(text: string): PostFacetSegment[] {
  const segments: PostFacetSegment[] = []
  const pushText = (value: string) => {
    if (value)
      segments.push({ type: 'text', text: value })
  }

  let cursor = 0
  const re = new RegExp(TOKEN_RE.source, TOKEN_RE.flags)
  for (let match = re.exec(text); match; match = re.exec(text)) {
    let token = match[0]
    const start = match.index

    if (token.startsWith('#') || token.startsWith('@')) {
      const prev = start > 0 ? text[start - 1]! : ''
      // `foo#bar` / `a@b.com` 里的符号不是标签或 mention。
      if (prev && /[\p{L}\p{N}_]/u.test(prev))
        continue
    }

    if (token.startsWith('http'))
      token = trimUrlPunctuation(token)
    else if (token.startsWith('#') && token.length === 1)
      continue

    pushText(text.slice(cursor, start))

    if (token.startsWith('http')) {
      segments.push({ type: 'link', text: token, href: token })
    }
    else if (token.startsWith('#')) {
      segments.push({ type: 'tag', text: token, href: `https://bsky.app/hashtag/${encodeURIComponent(token.slice(1))}` })
    }
    else {
      segments.push({ type: 'mention', text: token, href: `https://bsky.app/profile/${token.slice(1)}` })
    }

    cursor = start + token.length
    re.lastIndex = cursor
  }

  pushText(text.slice(cursor))
  return segments
}
