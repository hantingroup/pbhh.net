<script setup lang="ts">
import { Eye, FileText, MessageSquare, Pencil } from 'lucide-vue-next'
import { createPostBody } from 'server/modules/posts/model'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import UserAvatar from '@/components/UserAvatar.vue'
import { useMarkdown } from '@/composables/useMarkdown'
import { validateField } from '@/composables/useValidators'
import { api, user } from '@/lib/api'
import { graphemeLength, SHORT_POST_MAX_BYTES, SHORT_POST_MAX_GRAPHEMES, utf8ByteLength } from '@/lib/text'

type ComposeMode = 'post' | 'article'

const props = defineProps<{
  parentId?: number
  replyTo?: string
  placeholder?: string
}>()

const emit = defineEmits<{
  posted: []
  cancel: []
}>()

const composer = useI18n()
const { t } = composer

const maxLength = createPostBody.properties.content.maxLength!
const titleMaxLength = createPostBody.properties.title.maxLength!
const contentSchema = createPostBody.properties.content
const titleSchema = createPostBody.properties.title

const mode = ref<ComposeMode>('post')
/** 回复只有短帖一种形态，没有标题，也不写 document。 */
const effectiveMode = computed<ComposeMode>(() => props.parentId ? 'post' : mode.value)

const modeOptions = [
  { value: 'post' as const, icon: MessageSquare, label: 'post.compose.post.label' },
  { value: 'article' as const, icon: FileText, label: 'post.compose.article.label' },
]

const title = ref('')
const content = ref('')
const titleTouched = ref(false)
const submitting = ref(false)
const serverError = ref('')
const previewing = ref(false)

const showPreview = computed(() => !props.parentId && effectiveMode.value === 'article' && previewing.value)
const renderedPreview = useMarkdown(() => showPreview.value ? content.value : '')

const graphemes = computed(() => graphemeLength(content.value))
const bytes = computed(() => utf8ByteLength(content.value))

const shortLimitExceeded = computed(() => effectiveMode.value === 'post' && (
  graphemes.value > SHORT_POST_MAX_GRAPHEMES || bytes.value > SHORT_POST_MAX_BYTES
))

const titleError = computed(() => {
  if (!titleTouched.value || effectiveMode.value !== 'article')
    return ''
  return validateField(composer, titleSchema, title.value, 'post.title') || ''
})

const contentError = computed(() => {
  if (!content.value.trim())
    return ''
  const base = validateField(composer, contentSchema, content.value, 'post.content')
  if (base)
    return base
  if (effectiveMode.value === 'post') {
    if (graphemes.value > SHORT_POST_MAX_GRAPHEMES)
      return t('post.compose.post.tooLong', { max: SHORT_POST_MAX_GRAPHEMES })
    if (bytes.value > SHORT_POST_MAX_BYTES)
      return t('post.compose.post.tooLongBytes', { max: SHORT_POST_MAX_BYTES })
  }
  return ''
})

const canSubmit = computed(() => {
  if (submitting.value || !content.value.trim() || contentError.value)
    return false
  if (effectiveMode.value === 'article')
    return !!title.value.trim() && !validateField(composer, titleSchema, title.value, 'post.title')
  return true
})

const textareaPlaceholder = computed(() => {
  if (props.placeholder)
    return props.placeholder
  if (props.parentId)
    return t('post.compose.reply.placeholder')
  return effectiveMode.value === 'article' ? t('post.compose.article.placeholder') : t('post.compose.post.placeholder')
})

const submitLabel = computed(() => {
  if (props.parentId)
    return t('post.compose.reply.submit')
  return effectiveMode.value === 'article' ? t('post.compose.article.submit') : t('post.compose.post.submit')
})

function setMode(next: ComposeMode) {
  if (props.parentId)
    return
  mode.value = next
  if (next !== 'article')
    previewing.value = false
}

function togglePreview() {
  previewing.value = !previewing.value
}

const textareaRef = ref<{ $el: HTMLTextAreaElement } | null>(null)

function autoResize() {
  const el = textareaRef.value?.$el
  if (!el)
    return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

watch(content, async () => {
  if (showPreview.value)
    return
  await nextTick()
  autoResize()
})

watch(showPreview, async (active) => {
  if (active)
    return
  await nextTick()
  autoResize()
})

async function submit() {
  if (!canSubmit.value)
    return
  if (effectiveMode.value === 'article')
    titleTouched.value = true
  submitting.value = true
  serverError.value = ''
  const { error } = props.parentId
    ? await api.posts({ id: props.parentId }).reply.post({ content: content.value.trim() })
    : await api.posts.post(
        effectiveMode.value === 'article'
          ? { kind: 'article' as const, title: title.value.trim(), content: content.value.trim() }
          : { kind: 'post' as const, content: content.value.trim() },
      )
  submitting.value = false
  if (error) {
    serverError.value = t('error.postFailed')
    return
  }
  title.value = ''
  content.value = ''
  titleTouched.value = false
  previewing.value = false
  mode.value = 'post'
  emit('posted')
}

function handleKeydown(e: KeyboardEvent) {
  if (!props.parentId)
    return
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    submit()
  }
  if (e.key === 'Escape')
    emit('cancel')
}

function focus() {
  textareaRef.value?.$el?.focus()
}

defineExpose({ focus })
</script>

<template>
  <div class="px-4 pt-3 pb-3 border rounded-xl bg-card">
    <div class="flex items-center gap-2 mb-2">
      <UserAvatar
        v-if="user"
        :username="user.username"
        :nickname="user.nickname"
        :avatar="user.avatar"
        size="size-7"
      />
      <span v-if="user" class="font-bold text-sm shrink-0">{{ user.nickname }}</span>
      <span v-if="replyTo" class="text-xs text-muted-foreground">
        {{ t('post.replyTo', { nickname: replyTo }) }}
      </span>

      <Input
        v-if="!parentId && effectiveMode === 'article'"
        v-model="title"
        :placeholder="t('post.compose.article.titlePlaceholder')"
        :maxlength="titleMaxLength"
        class="h-7 min-w-0 flex-1 border-none px-0 py-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 text-center font-bold text-base bg-transparent"
        :aria-invalid="!!titleError"
        @blur="titleTouched = true"
      />

      <div v-if="!parentId" class="ml-auto flex items-center gap-1.5 shrink-0">
        <div
          class="inline-flex items-stretch divide-x divide-border rounded-full border bg-muted/40"
          role="tablist"
          :aria-label="t('post.compose.typeLabel')"
        >
          <button
            v-for="option in modeOptions"
            :key="option.value"
            type="button"
            role="tab"
            :aria-selected="mode === option.value"
            class="inline-flex items-center gap-1 py-1 pl-2.5 pr-1.5 text-xs font-medium transition-colors cursor-pointer first:rounded-l-full last:rounded-r-full"
            :class="mode === option.value
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
            @click="setMode(option.value)"
          >
            <component :is="option.icon" class="size-3.5" />
            {{ t(option.label) }}
          </button>
        </div>
      </div>
    </div>

    <div class="min-w-0">
      <p v-if="titleError" class="text-xs text-destructive mb-1">
        {{ titleError }}
      </p>

      <Textarea
        v-show="!showPreview"
        ref="textareaRef"
        v-model="content"
        :placeholder="textareaPlaceholder"
        :maxlength="maxLength"
        class="border-none px-0 resize-none shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 text-base mt-1 overflow-hidden bg-transparent"
        style="min-height: 4.5rem"
        @keydown="handleKeydown"
      />

      <div
        v-if="showPreview"
        class="mt-1 min-h-[4.5rem] pt-1"
      >
        <div
          v-if="content.trim()"
          class="prose prose-sm max-w-none wrap-break-word"
          v-html="renderedPreview"
        />
        <p v-else class="text-base text-muted-foreground">
          {{ textareaPlaceholder }}
        </p>
      </div>

      <div
        v-if="!parentId && effectiveMode === 'post' && shortLimitExceeded"
        class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs"
      >
        <span class="text-destructive">{{ contentError }}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="h-7 rounded-full px-3 text-xs"
          @click="setMode('article')"
        >
          {{ t('post.compose.switchToArticle') }}
        </Button>
      </div>
      <p v-else-if="contentError" class="text-sm text-destructive mt-2">
        {{ contentError }}
      </p>

      <div class="flex items-center justify-between pt-3 border-t mt-1">
        <div class="flex items-center gap-2">
          <span
            class="text-sm text-muted-foreground select-none tabular-nums"
            :class="{ 'text-destructive': !!contentError || shortLimitExceeded }"
          >
            <template v-if="effectiveMode === 'post'">
              {{ graphemes }}/{{ SHORT_POST_MAX_GRAPHEMES }}
            </template>
            <template v-else>
              {{ content.length }}/{{ maxLength }}
            </template>
          </span>
          <Button
            v-if="effectiveMode === 'article'"
            type="button"
            variant="ghost"
            size="sm"
            class="h-7 gap-1 rounded-full px-2.5 text-xs text-muted-foreground"
            @click="togglePreview"
          >
            <Pencil v-if="previewing" class="size-3.5" />
            <Eye v-else class="size-3.5" />
            {{ previewing ? t('post.compose.article.edit') : t('post.compose.article.preview') }}
          </Button>
        </div>
        <div class="flex items-center gap-2">
          <Button
            v-if="parentId"
            variant="ghost"
            size="sm"
            class="rounded-full"
            @click="emit('cancel')"
          >
            {{ t('common.cancel') }}
          </Button>
          <Button
            class="rounded-full font-bold px-5"
            size="sm"
            :disabled="!canSubmit"
            @click="submit"
          >
            <Spinner v-if="submitting" data-icon="inline-start" />
            {{ submitLabel }}
          </Button>
        </div>
      </div>
      <p v-if="serverError" class="text-sm text-destructive mt-2">
        {{ serverError }}
      </p>
    </div>
  </div>
</template>
