/// <reference lib="es2022.intl" />

import { SHORT_POST_MAX_BYTES, SHORT_POST_MAX_GRAPHEMES } from 'server/modules/posts/model'

export { SHORT_POST_MAX_BYTES, SHORT_POST_MAX_GRAPHEMES }

/**
 * 短帖的上限对齐 `app.bsky.feed.post` 的 `text` lexicon：300 字素、3000 UTF-8 字节，
 * 两个上限同时生效。字素不能用 `String.length` 算（emoji / 组合字符会算错）。
 *
 * 不引 `@atproto/api` 的 `RichText`：那会把整个包打进这个前端 chunk（约 800 kB），
 * 只为一次字素计数不值得；服务端仍用 `RichText` 做权威校验。
 */
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const encoder = new TextEncoder()

export function graphemeLength(value: string): number {
  return Array.from(segmenter.segment(value)).length
}

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length
}
