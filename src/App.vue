<script setup lang="ts">
import { Database, ScrollText, Terminal } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NavBrand from '@/components/NavBrand.vue'
import NavUser from '@/components/NavUser.vue'
import PillSwitch from '@/components/PillSwitch.vue'
import { ScrollArea } from '@/components/ui/scroll-area'
import { API_BASE, unreadCount, user } from '@/lib/api'
import { hasCapability } from '@/lib/capabilities'

let sse: EventSource | null = null

onMounted(() => {
  if (!user.value)
    return
  // 这里只订阅通知话题，而服务端的匿名白名单里**没有** `net.pbhh.notify.*`，
  // 所以凭据是必需的 —— 而 EventSource 设不了请求头，过去只能把 token 塞进 query。
  // 现在它跟着 cookie 走：跨源必须显式 `withCredentials`，否则服务端回了 Set-Cookie
  // 也会被丢掉，这条流会一直 401（而 401 对 EventSource 是致命的，不会重连）。
  sse = new EventSource(`${API_BASE}/events/sse?topics=net.pbhh.notify.*`, { withCredentials: true })
  sse.onmessage = (e) => {
    const event = JSON.parse(e.data) as { topic: string, payload: { recipientUsername?: string } }
    if (event.topic.startsWith('net.pbhh.notify.') && event.payload.recipientUsername === user.value?.username)
      unreadCount.value++
  }
})

onUnmounted(() => {
  sse?.close()
  sse = null
})

function getViewport(): HTMLElement | null {
  return document.querySelector('[data-reka-scroll-area-viewport]')
}

const scrollPositions = new Map<string, number>()
const router = useRouter()
const route = useRoute()

const isAdminRoute = computed(() => route.path === '/admin' || route.path.startsWith('/admin/'))
const canViewAdmin = computed(() => hasCapability(user.value?.capabilities, 'admin:view'))
const canSsh = computed(() => hasCapability(user.value?.capabilities, 'admin'))

const adminTabs = computed(() => [
  { key: 'log', label: 'Log', icon: ScrollText, to: '/admin/log' },
  { key: 'database', label: 'Database', icon: Database, to: '/admin/database' },
  ...(canSsh.value ? [{ key: 'ssh', label: 'SSH', icon: Terminal, to: '/admin/ssh' }] : []),
])

const currentAdminTab = computed(() => {
  if (route.path === '/admin/database')
    return 'database'
  if (route.path === '/admin/ssh')
    return 'ssh'
  return 'log'
})

const keepAlivePatterns = [/^\/post$/, /^\/@/]
const keepAliveIncludes = ['PostPage', 'UserPage']

function isKeepAlive(path: string) {
  return keepAlivePatterns.some(pattern => pattern.test(path))
}

router.beforeEach((_, from) => {
  if (isKeepAlive(from.path))
    return
  const el = getViewport()
  if (el)
    scrollPositions.set(from.path, el.scrollTop)
})

router.afterEach((to) => {
  if (isKeepAlive(to.path))
    return
  const saved = scrollPositions.get(to.path)
  requestAnimationFrame(() => {
    const el = getViewport()
    if (el)
      el.scrollTop = saved ?? 0
  })
})
</script>

<template>
  <div class="flex flex-col min-h-screen">
    <header class="h-16 px-8 border-b w-full flex items-center gap-3 select-none">
      <NavBrand />
      <template v-if="isAdminRoute && canViewAdmin">
        <span class="text-2xl font-bold shrink-0">Admin</span>
        <PillSwitch
          :items="adminTabs"
          :model-value="currentAdminTab"
          aria-label="Admin"
          class="shrink-0"
        />
      </template>
      <div id="admin-header-controls" class="ml-auto flex items-center gap-3 min-w-0" />
      <div v-if="user" class="shrink-0">
        <NavUser v-bind="user" />
      </div>
    </header>
    <ScrollArea class="h-[calc(100vh-4rem)] w-full">
      <main class="flex flex-col items-center min-h-[calc(100vh-4rem)]">
        <RouterView v-slot="{ Component }">
          <KeepAlive :include="keepAliveIncludes">
            <component :is="Component" />
          </KeepAlive>
        </RouterView>
      </main>
    </ScrollArea>
  </div>
</template>
