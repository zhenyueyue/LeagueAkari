<template>
  <OpggView class="h-0 min-h-0 flex-1" />
</template>

<script setup lang="ts">
import type { ChampionDataSourceId } from '@shared/data-adapter/champion-data'

import { provideOpgg } from './context'
import OpggView from './OpggView.vue'

const props = defineProps<{
  source: ChampionDataSourceId
}>()

provideOpgg(props.source)
</script>
