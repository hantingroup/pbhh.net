<script setup lang="ts">
import LogoMark from '@/components/LogoMark.vue'
</script>

<template>
  <RouterLink to="/">
    <div class="flex items-center">
      <LogoMark class="size-8" />
      <h1 class="text-2xl font-bold">
        {{ $t('brand.name') }}
      </h1>
    </div>
  </RouterLink>
</template>
