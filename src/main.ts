/* eslint-disable antfu/no-top-level-await */
import type { Capability } from 'server/modules/auth/model'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import { i18n } from './i18n'
import { fetchUnreadCount, fetchUser, user } from './lib/api'
import { applyTheme, getInitialTheme } from './lib/appearance'
import { hasCapability } from './lib/capabilities'
import './style.css'

if ('scrollRestoration' in history)
  history.scrollRestoration = 'manual'

applyTheme(getInitialTheme())

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('@/views/home/Home.vue') },
    { path: '/login', component: () => import('@/views/auth/Login.vue'), meta: { guestOnly: true } },
    { path: '/signup', component: () => import('@/views/auth/Signup.vue'), meta: { guestOnly: true } },
    { path: '/settings', component: () => import('@/views/settings/Settings.vue'), meta: { authRequired: true } },
    {
      path: '/admin',
      component: () => import('@/views/admin/Admin.vue'),
      meta: { capabilityRequired: 'admin:view' },
      redirect: '/admin/log',
      children: [
        { path: 'log', component: () => import('@/views/admin/AdminBackend.vue') },
        { path: 'database', component: () => import('@/views/admin/AdminDatabase.vue') },
        { path: 'ssh', component: () => import('@/views/admin/AdminSsh.vue'), meta: { capabilityRequired: 'admin' } },
      ],
    },
    { path: '/inbox', component: () => import('@/views/mail/Inbox.vue'), meta: { authRequired: true } },
    { path: '/mail/compose', component: () => import('@/views/mail/MailCompose.vue'), meta: { authRequired: true } },
    { path: '/mail/:id', component: () => import('@/views/mail/MailDetail.vue'), props: route => ({ id: Number(route.params.id) }), meta: { authRequired: true } },
    { path: '/rooms', component: () => import('@/views/rooms/RoomList.vue') },
    { path: '/rooms/:id', component: () => import('@/views/rooms/RoomChat.vue'), props: route => ({ id: Number(route.params.id) }) },
    { path: '/post', component: () => import('@/views/post/PostPage.vue') },
    { path: '/post/:id', component: () => import('@/views/post/PostDetail.vue'), props: route => ({ id: Number(route.params.id) }) },
    { path: '/hanting', component: () => import('@/views/hanting/Hanting.vue') },
    { path: '/hanting/:key', component: () => import('@/views/hanting/Hanting.vue'), props: (route) => {
      const key = String(route.params.key)
      const match = key.match(/^(\d+)([a-z])?$/)
      return { wordId: Number(match?.[1]), variant: match?.[2] ? match?.[2].charCodeAt(0) - 97 : 0 }
    } },
    { path: '/@:username', component: () => import('@/views/user/UserPage.vue') },
    { path: '/:pathMatch(.*)*', component: () => import('@/views/NotFound.vue') },
  ],
})

router.beforeEach((to) => {
  if (to.meta.guestOnly && user.value)
    return '/'
  if (to.meta.authRequired && !user.value)
    return '/login'
  const requiredCapability = to.meta.capabilityRequired as Capability | undefined
  if (requiredCapability && !hasCapability(user.value?.capabilities, requiredCapability))
    return '/'
})

// 凭据是 httpOnly cookie，前端读不到，所以「有没有登录」只能问服务端 ——
// 不能再拿本地有没有 token 来给这次请求设闸。无事可做的代价是一次 401。
// 有 `guestOnly` / `authRequired` 路由，必须等它落定再 mount，否则首屏会误判成未登录。
localStorage.removeItem('token') // 一次性清掉旧版本留在这里的凭据
await fetchUser()
await fetchUnreadCount()

createApp(App).use(router).use(i18n).mount('#app')
