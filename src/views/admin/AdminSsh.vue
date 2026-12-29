<script setup lang="ts">
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Button } from '@/components/ui/button'
import { API_BASE } from '@/lib/api'
import '@xterm/xterm/css/xterm.css'

const route = useRoute()
const isActive = computed(() => route.path === '/admin/ssh')
const container = ref<HTMLDivElement | null>(null)
const status = ref<'connecting' | 'open' | 'closed'>('connecting')

let terminal: Terminal | null = null
let fitAddon: FitAddon | null = null
let socket: WebSocket | null = null
let observer: ResizeObserver | null = null

function send(payload: unknown) {
  if (socket?.readyState === WebSocket.OPEN)
    socket.send(JSON.stringify(payload))
}

function fit() {
  const el = container.value
  if (!el || el.clientWidth === 0 || el.clientHeight === 0)
    return
  try {
    fitAddon?.fit()
    if (terminal)
      send({ type: 'resize', cols: terminal.cols, rows: terminal.rows })
  }
  catch {}
}

function connect() {
  if (!terminal)
    return
  socket?.close()
  // 用 API 源而不是页面源的 /api：pbhh.net 的 nginx /api 块没转发 Upgrade 头，
  // api.pbhh.net 才有（和 AdminBackend 的 /admin/ws 走同一条路）。
  const url = new URL(`${API_BASE.replace(/^http/, 'ws')}/admin/ssh`)
  status.value = 'connecting'

  const ws = new WebSocket(url)
  socket = ws

  ws.onopen = () => {
    status.value = 'open'
    fit()
    terminal?.focus()
  }
  ws.onmessage = (event) => {
    if (typeof event.data === 'string')
      terminal?.write(event.data)
  }
  ws.onerror = () => {
    if (socket === ws)
      status.value = 'closed'
  }
  ws.onclose = () => {
    if (socket === ws) {
      status.value = 'closed'
      terminal?.write('\r\n[disconnected]\r\n')
    }
  }
}

onMounted(() => {
  if (!container.value)
    return

  terminal = new Terminal({
    cursorBlink: true,
    fontSize: 13,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    scrollback: 5000,
    theme: { background: '#0a0a0a', foreground: '#fafafa' },
  })
  fitAddon = new FitAddon()
  terminal.loadAddon(fitAddon)
  terminal.open(container.value)
  terminal.onData(data => send({ type: 'data', data }))

  observer = new ResizeObserver(() => fit())
  observer.observe(container.value)

  connect()
})

onActivated(async () => {
  await nextTick()
  fit()
  if (terminal)
    terminal.refresh(0, terminal.rows - 1)
  terminal?.focus()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  socket?.close()
  socket = null
  terminal?.dispose()
  terminal = null
})
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
    <Teleport v-if="isActive" to="#admin-header-controls">
      <Button
        v-if="status === 'closed'"
        variant="outline"
        size="sm"
        class="h-7 px-2.5 text-xs"
        @click="connect"
      >
        Reconnect
      </Button>
    </Teleport>
    <div ref="container" class="flex-1 min-h-0 w-full overflow-hidden bg-[#0a0a0a] p-2" />
  </div>
</template>
