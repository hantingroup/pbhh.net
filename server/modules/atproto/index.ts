import type { OAuthSession } from '@atproto/oauth-client-node'
import { Agent } from '@atproto/api'
import { Elysia, t } from 'elysia'
import { requireAuth, usernameFromCredentials } from '../auth/guard'
import { jwtPlugin } from '../jwt'
import { backfillFromPds } from './backfill'
import { getOAuthClient, isAtprotoConfigured, revokeSession, sweepExpiredStates } from './client'
import { HANDLE_DOMAIN, SITE_ORIGIN } from './config'
import { getJetstreamStatus, scheduleJetstreamReconnect, startJetstream } from './jetstream'
import { backfillLocalPosts, getOutboxStatus, startOutbox } from './outbox'
import * as AtprotoService from './service'

const SWEEP_INTERVAL_MS = 15 * 60 * 1000

/**
 * 授权请求与回调之间的待办绑定，`state` 是键。
 *
 * 凭据**不在这里**：过去登录态靠 `?token=` 带过来，现在走 cookie（顶层跳转带得上，
 * 见 `auth/cookie.ts`），所以这张表只存业务状态，不需要防泄漏。
 */
const pendingStates = new Map<string, { mode: 'bind', username: string, expiresAt: number }>()

setInterval(sweepExpiredStates, SWEEP_INTERVAL_MS).unref?.()

// 读路径（JetStream 入站）。放在模块加载处：没有已绑定身份时它自己就返回，
// 所以本地开发不会真去连生产 JetStream。
startJetstream()

// 写路径（outbox 出站）。空队列时每个 tick 只是一次带索引的查询，本地开发没有代价。
startOutbox()

async function resolveHandle(session: OAuthSession): Promise<string | undefined> {
  try {
    const agent = new Agent(session)
    const { data } = await agent.com.atproto.server.getSession()
    return data.handle
  }
  catch (err) {
    console.error('[atproto] failed to resolve handle for session:', err)
    return undefined
  }
}

function backToSettings(params: Record<string, string>) {
  const query = new URLSearchParams({ tab: 'atproto', ...params })
  return `${SITE_ORIGIN}/settings?${query}`
}

export default new Elysia()
  .use(jwtPlugin)
  // ── 无需鉴权：授权服务器与 handle 校验都要能直接抓到 ──────────────────────
  .get('/oauth-client-metadata.json', async ({ status }) => {
    if (!isAtprotoConfigured())
      return status(503, { message: 'atproto.notConfigured' })
    const client = await getOAuthClient()
    return client.clientMetadata
  })
  .get('/.well-known/atproto-did', ({ headers, status }) => {
    const did = AtprotoService.getDidForHost(headers.host)
    // 不存在的子域必须是 404 + 纯文本，绝不能落到 SPA 兜底返回 HTML ——
    // 否则授权服务器会把 HTML 当成 DID 读。
    if (!did)
      return status(404, 'not found')
    return new Response(did, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        // 短缓存：用户改名/解绑后要能较快失效。
        'Cache-Control': 'max-age=60',
      },
    })
  })
  .get('/atproto/oauth/login', async ({ query, jwt, headers, cookie, status, redirect }) => {
    if (!isAtprotoConfigured())
      return status(503, { message: 'atproto.notConfigured' })

    // 先只做绑定：自动建号（mode=login）要不要支持还没定，留出口但不实现。
    if (query.mode && query.mode !== 'bind')
      return status(400, { message: 'atproto.loginNotEnabled' })

    // 凭据从 cookie 来。这里过去是 `?token=` —— 顶层跳转设不了请求头，只能那么带，
    // 代价是这把凭据会经 `Referer` 和对方 access log 漏给 atproto 的授权服务器。
    const username = await usernameFromCredentials(jwt, { headers, cookie })
    if (!username)
      return status(401, { message: 'error.unauthorized' })

    const client = await getOAuthClient()
    const state = crypto.randomUUID()
    pendingStates.set(state, {
      mode: 'bind',
      username,
      expiresAt: Date.now() + 60 * 60 * 1000,
    })

    try {
      return redirect((await client.authorize(query.handle, { state })).toString())
    }
    catch (err) {
      pendingStates.delete(state)
      console.error(`[atproto] authorize failed for ${query.handle}:`, err)
      return redirect(backToSettings({ atproto: 'error', reason: 'authorizeFailed' }))
    }
  }, {
    query: t.Object({
      handle: t.String({ minLength: 1 }),
      mode: t.Optional(t.String()),
    }),
  })
  .get('/atproto/oauth/callback', async ({ query, request, status, redirect }) => {
    if (!isAtprotoConfigured())
      return status(503, { message: 'atproto.notConfigured' })

    // 授权服务器拒绝时不会带 code，带的是 error/error_description。
    // `access_denied`（用户在授权页点「拒绝」）是最常见的一种，归一成具名 reason，
    // 否则这个原始英文 token 会被原样显示给用户。
    if (query.error) {
      return redirect(backToSettings({
        atproto: 'error',
        reason: query.error === 'access_denied' ? 'accessDenied' : query.error,
      }))
    }

    const client = await getOAuthClient()
    let session: OAuthSession
    let state: string | null
    try {
      // 直接用原始查询串，避免被上面的 schema 过滤掉 `iss` 之类库需要的参数。
      const params = new URL(request.url).searchParams
      ;({ session, state } = await client.callback(params))
    }
    catch (err) {
      console.error('[atproto] callback failed:', err)
      return redirect(backToSettings({ atproto: 'error', reason: 'callbackFailed' }))
    }

    const pending = state ? pendingStates.get(state) : undefined
    if (state)
      pendingStates.delete(state)
    if (!pending || pending.expiresAt < Date.now())
      return redirect(backToSettings({ atproto: 'error', reason: 'stateExpired' }))

    const handle = await resolveHandle(session)
    if (!handle) {
      await revokeSession(session.did)
      return redirect(backToSettings({ atproto: 'error', reason: 'handleUnresolved' }))
    }

    const result = AtprotoService.bindIdentity({
      username: pending.username,
      did: session.did,
      handle,
      pdsUrl: session.serverMetadata.issuer,
    })
    if (!result.ok) {
      await revokeSession(session.did)
      return redirect(backToSettings({ atproto: 'error', reason: result.reason }))
    }

    // 新绑定的 repo 要进 `dids` 订阅列表。**刻意不通过 `bus` 广播这件事** ——
    // `bus.on('event')` 会把事件投给所有 webhook 与已认证的 WS/SSE 订阅者，等于把
    // 「谁绑定了/谁解绑了」泄露给所有人。
    scheduleJetstreamReconnect()

    // 回填历史帖。**刻意不 await** —— 用户拿到的应该是一张已经跳回去的设置页，
    // 而不是等 50 条记录写完；失败也只记日志（见 backfill.ts）。不 await 也意味着
    // 它可能与 JetStream 的实时流抢同一条 URI，靠 `posts.atproto_uri` 的唯一索引
    // 加 `on conflict do nothing` 吸收。
    void backfillFromPds(session.did)

    // 反方向：把用户**绑定之前**写在这里、还没发到 Bluesky 的帖补发过去。
    //
    // 出站写路径从建立起就是坏的（scope → rkey 两个 bug，见 outbox.ts 与 client.ts），
    // 所以这段历史一条都没过去过；新绑定与重绑都走这里，于是「重绑后自动补」是免费的。
    //
    // **同步函数，不需要 await**：它只查库、只入队，一次网络调用都没有（投递归 worker）。
    // 与上面那句 `backfillFromPds` 也不抢：入站镜像进来的行自带 uri，永远不是回填的候选。
    //
    // 有意的取舍是把绑定成功摆在第一位：它自己的失败只记日志、绝不往上抛，所以这里的
    // 任何问题都不会让用户看到「授权成功但绑定失败」。
    backfillLocalPosts(pending.username)

    return redirect(backToSettings({ atproto: 'bound' }))
  }, {
    query: t.Object({
      code: t.Optional(t.String()),
      state: t.Optional(t.String()),
      error: t.Optional(t.String()),
      error_description: t.Optional(t.String()),
    }, { additionalProperties: true }),
  })
  // ── 需要鉴权 ───────────────────────────────────────────────────────────────
  .use(requireAuth)
  .get('/me/bindings/atproto', ({ username }) => {
    const identity = AtprotoService.getIdentity(username)
    return {
      // 绑定是顶层浏览器跳转，缺 ATPROTO_PRIVATE_KEY 时用户会停在裸 JSON 的 503 上。
      // 把这个状态暴露出来，前端才能提前把按钮禁掉。
      configured: isAtprotoConfigured(),
      did: identity?.did ?? null,
      handle: identity?.handle ?? null,
      // 没绑定时也给 true（schema 默认值），前端只在绑定分支里读它。
      publishEnabled: identity?.publishEnabled ?? true,
      // 入站方向**只盖住点赞**，不盖住入站帖子 —— 帖子的镜像至今没有开关。设置页的
      // 文案必须把这个不对称写清楚，否则用户会以为关掉它能停掉整条读路径。
      syncLikesEnabled: identity?.syncLikesEnabled ?? true,
      // 子域标签就是用户名（降为小写），注册时就定了，没有单独的认领步骤。
      domainHandle: `${username.toLowerCase()}.${HANDLE_DOMAIN}`,
      handleDomain: HANDLE_DOMAIN,
    }
  })
  /**
   * 两个开关**都是可选的，各自「给了才写」**。
   *
   * `publishEnabled` 曾经是必填的，再加一个必填字段会让现有前端调用当场 400 —— 而
   * 「没给」的语义是「这个调用方不关心它」，不是「把它设成 false」。所以判空必须写在
   * 写入之前，且不能拿某个默认值去补。
   */
  .patch('/me/bindings/atproto', ({ body, username, status }) => {
    if (body.publishEnabled !== undefined) {
      if (!AtprotoService.setPublishEnabled(username, body.publishEnabled))
        return status(404, { message: 'atproto.notBound' })
    }
    if (body.syncLikesEnabled !== undefined) {
      if (!AtprotoService.setSyncLikesEnabled(username, body.syncLikesEnabled))
        return status(404, { message: 'atproto.notBound' })
    }
    // 回写后的实际状态。两个字段都没给时这是一次无操作的 200，也顺带覆盖了「没绑定」
    // 那条分支（上面两个 `if` 都不会触发）。
    const identity = AtprotoService.getIdentity(username)
    if (!identity)
      return status(404, { message: 'atproto.notBound' })
    return {
      publishEnabled: identity.publishEnabled,
      syncLikesEnabled: identity.syncLikesEnabled,
    }
  }, {
    body: t.Object({
      publishEnabled: t.Optional(t.Boolean()),
      syncLikesEnabled: t.Optional(t.Boolean()),
    }),
  })
  .delete('/me/bindings/atproto', async ({ username, status }) => {
    const did = AtprotoService.unbindIdentity(username)
    if (did)
      await revokeSession(did)
    scheduleJetstreamReconnect()
    return status(204, null)
  })
  /**
   * 读路径的可观测性。`console.*` 已被 `admin/logger.ts` 全量捕获（`/admin/log` 可看），
   * 但连接状态是「看一眼」的需求，翻日志太慢。
   *
   * **不回传 `dids` 原文** —— DID 本身是公开信息，但没必要把它们一次性交给任意已认证
   * 用户；个数足以判断「该不该连着」。
   */
  .get('/me/bindings/atproto/jetstream', () => getJetstreamStatus())
  /**
   * 写路径的可观测性。**只回计数，不回 URL/DID** —— 看的是「队列堵了没有」。
   *
   * `dead` 是唯一一个需要人去看一眼的数字：行还在库里，`select * from atproto_outbox
   * where status = 'dead'` 能拿到 uri、attempts 和 last_error。
   */
  .get('/me/bindings/atproto/outbox', () => getOutboxStatus())
  /**
   * 手动触发「把本站已有的帖补发到 Bluesky」。
   *
   * 绑定/重绑时已经自动跑过一次，这个端点给的是**再试一次**的入口：用户当时关着发布
   * 开关、或者那一次因为别的原因没补上，后来想补。
   *
   * 与自动那一条**走同一个函数、同一套闸**（未绑定 / 关掉发布都不补），所以它也可能
   * 什么都不做；`status` 就是要让前端把「没绑」和「开关关着」分开讲给用户听。
   *
   * **处理器保持同步**（`backfillLocalPosts` 全程无 await），这既是它不需要任何锁的原因，
   * 也是一条要守住的约束 —— 见那个函数的说明。
   */
  .post('/me/bindings/atproto/backfill', ({ username, status }) => {
    const result = backfillLocalPosts(username)
    if (result.status === 'notBound')
      return status(404, { message: 'atproto.notBound' })
    // 补发就是「往 Bluesky 发新东西」，所以它受 `publishEnabled` 管。用 409 而不是静默
    // 什么都不做：用户点了一下没反应，与「你得先去把开关打开」是两件事，后者要能说出口。
    if (result.status === 'publishDisabled')
      return status(409, { message: 'atproto.publishDisabled' })
    if (result.status === 'error')
      return status(500, { message: 'settings.atproto.sync.backfill.failed' })
    return result
  })
