<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { user } from '@/lib/api'
import { hasCapability } from '@/lib/capabilities'

const router = useRouter()
const canViewAdmin = computed(() => hasCapability(user.value?.capabilities, 'admin:view'))

onMounted(() => {
  if (!canViewAdmin.value)
    router.replace('/')
})
</script>

<template>
  <!-- A definite viewport height, not h-full: the parent main only has min-height, so a
       percentage height resolves to auto and the flex-1 iframe falls back to ~150px.
       Same workaround as RoomChat.vue. -->
  <div class="w-full h-[calc(100vh-4rem)] min-h-0 flex flex-col overflow-hidden">
    <RouterView v-slot="{ Component }">
      <KeepAlive>
        <component :is="Component" />
      </KeepAlive>
    </RouterView>
  </div>
</template>
