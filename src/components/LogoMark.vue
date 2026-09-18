<script setup lang="ts">
import mark from '@/assets/logo.svg?raw'

/**
 * The mark is inlined rather than loaded through <img>: only an inline SVG can
 * inherit `color`, which is what lets the glyph follow --foreground instead of
 * being flipped by a `dark:invert` filter. `src/assets/logo.svg` stays the only
 * copy of the glyph -- scripts/generate-icons.ts reads the same file.
 *
 * The asset must keep a single root element (no XML prolog, no doctype), and it
 * must stay the raw glyph: the themed copy for the favicon is generated, never
 * read back.
 */
defineProps<{ label?: string }>()
</script>

<template>
  <span
    class="inline-block text-foreground [&>svg]:block [&>svg]:size-full"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    v-html="mark"
  />
</template>
