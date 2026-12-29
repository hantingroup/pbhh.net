<script setup lang="ts">
import type { Component } from 'vue'
import { RouterLink } from 'vue-router'

export interface PillSwitchItem {
  key: string
  label: string
  icon?: Component
  to?: string
}

const props = defineProps<{
  items: PillSwitchItem[]
  modelValue: string
  ariaLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [key: string]
}>()

function itemClass(key: string): string {
  return [
    'inline-flex items-center gap-1 px-3 py-1 text-xs font-medium transition-colors cursor-pointer first:rounded-l-full last:rounded-r-full',
    props.modelValue === key
      ? 'bg-primary text-primary-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  ].join(' ')
}
</script>

<template>
  <div
    class="inline-flex items-stretch divide-x divide-border rounded-full border bg-muted/40"
    role="tablist"
    :aria-label="ariaLabel"
  >
    <template v-for="item in items" :key="item.key">
      <RouterLink
        v-if="item.to"
        :to="item.to"
        role="tab"
        :aria-selected="modelValue === item.key"
        :class="itemClass(item.key)"
      >
        <component :is="item.icon" v-if="item.icon" class="size-3.5" />
        {{ item.label }}
      </RouterLink>
      <button
        v-else
        type="button"
        role="tab"
        :aria-selected="modelValue === item.key"
        :class="itemClass(item.key)"
        @click="emit('update:modelValue', item.key)"
      >
        <component :is="item.icon" v-if="item.icon" class="size-3.5" />
        {{ item.label }}
      </button>
    </template>
  </div>
</template>
