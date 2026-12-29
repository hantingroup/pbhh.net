import { RichText } from '@atproto/api'
import { Elysia, t } from 'elysia'
import * as AtprotoOutbox from '../atproto/outbox'
import { optionalAuth, requireAuth } from '../auth/guard'
import * as AuthService from '../auth/service'
import { bus } from '../events/bus'
import { createPostBody, replyBody, SHORT_POST_MAX_BYTES, SHORT_POST_MAX_GRAPHEMES } from './model'
import * as PostService from './service'

export default new Elysia()
  .use(optionalAuth)
  .get('/posts', ({ query, username }) => {
    // `?username=` 大小写自由；归一到存储形式。解析不出来就原样传下去 ——
    // 等值比较自然匹配不到任何行，结果为空的语义保持不变。
    const filter = query.username
      ? (AuthService.resolveUsername(query.username) ?? query.username)
      : undefined
    return PostService.list(username, filter)
  }, {
    query: t.Object({ username: t.Optional(t.String()) }),
  })
  .get('/posts/:id', ({ params, status, username }) => {
    const post = PostService.get(Number(params.id), username)
    if (!post)
      return status(404, { message: 'error.postNotFound' })
    return post
  })
  .get('/posts/:id/thread', ({ params, username }) =>
    PostService.listThread(Number(params.id), username))
  .get('/posts/:id/ancestors', ({ params, username }) =>
    PostService.listAncestors(Number(params.id), username))
  .use(requireAuth)
  .post('/posts', ({ body, status, username }) => {
    // 旧客户端不带 `kind`：有 title 的按文章、没有的按短帖，保持兼容。
    const isArticle = body.kind === 'article' || (body.kind === undefined && !!body.title)
    if (isArticle) {
      if (!body.title?.trim())
        return status(400, { message: 'error.badRequest' })
    }
    else {
      if (body.title)
        return status(400, { message: 'error.badRequest' })
      const rich = new RichText({ text: body.content })
      if (rich.graphemeLength > SHORT_POST_MAX_GRAPHEMES)
        return status(400, { message: 'error.badRequest' })
      if (new TextEncoder().encode(body.content).length > SHORT_POST_MAX_BYTES)
        return status(400, { message: 'error.badRequest' })
    }
    const postId = PostService.create(
      username,
      body.content,
      isArticle ? body.title : undefined,
      undefined,
      isArticle ? 'article' : 'post',
    )
    bus.publish('net.pbhh.post.created', { username, postId })
    // 写路径**显式调用**，不订阅总线 —— 见 outbox.ts 开头的说明。同步函数，
    // 内部自己判断有没有绑定、有没有关掉发布。
    AtprotoOutbox.mirrorLocalPost({ username, postId })
    return status(201, {})
  }, {
    body: createPostBody,
    error({ error, status }) {
      return status(400, { message: 'error.badRequest', detail: error })
    },
  })
  .delete('/posts/:id', ({ params, status, username }) => {
    const result = PostService.remove(Number(params.id), username)
    if (result.status === 'not_found')
      return status(404, { message: 'error.postNotFound' })
    if (result.status === 'forbidden')
      return status(403, { message: 'error.forbidden' })
    // 入队要在响应之前 —— 它只是一次本地写。先返回再入队就留下一个「进程恰好被杀
    // 则 Bluesky 上的副本永远不会被删」的窗口。
    AtprotoOutbox.enqueueDeletes(username, result.outbound)
    return {}
  })
  .post('/posts/:id/like', ({ params, status, username }) => {
    const postId = Number(params.id)
    const result = PostService.toggleLike(postId, username)
    if (result === null)
      return status(404, { message: 'error.postNotFound' })
    // 写路径显式调用，同 `mirrorLocalPost`。注意 `retractUri` 只在取消赞时有意义 ——
    // 点赞时 `toggleLike` 刚插进去的那一行还没有 atproto_uri（`mirrorLocalLike` 自己
    // 负责写它，不变量 L）。
    AtprotoOutbox.mirrorLocalLike({
      username,
      postId,
      liked: result.liked,
      retractUri: result.liked ? null : result.retractedUri,
    })
    bus.publish('net.pbhh.post.liked', {
      postId,
      actorUsername: username,
      liked: result.liked,
    })
    // HTTP 契约不变：仍是一个 boolean。
    return { liked: result.liked }
  })
  .post('/posts/:id/reply', ({ params, body, status, username }) => {
    const parentExists = PostService.get(Number(params.id))
    if (!parentExists)
      return status(404, { message: 'error.postNotFound' })
    const replyId = PostService.create(username, body.content, undefined, Number(params.id))
    bus.publish('net.pbhh.post.replied', {
      parentId: Number(params.id),
      actorUsername: username,
      replyId,
    })
    AtprotoOutbox.mirrorLocalPost({ username, postId: replyId })
    return status(201, {})
  }, {
    body: replyBody,
  })
