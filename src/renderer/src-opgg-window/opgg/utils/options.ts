import {
  CHAMPION_DATA_CAPABILITIES,
  type ChampionDataMode,
  type ChampionDataSourceId,
  getChampionDataCapability
} from '@shared/data-adapter/champion-data'
import { useTranslation } from 'i18next-vue'
import { MaybeRefOrGetter, computed, toValue } from 'vue'

export function useModeOptions(source: MaybeRefOrGetter<ChampionDataSourceId>) {
  const { t } = useTranslation()

  const modeOptions = computed(() =>
    CHAMPION_DATA_CAPABILITIES[toValue(source)].map(({ mode }) => ({
      label: t(`opgg.filters.modes.${mode}`),
      value: mode
    }))
  )

  return { modeOptions }
}

export function usePositionOptions() {
  const { t } = useTranslation()

  const positionOptions = computed(() => [
    { label: t('opgg.filters.positions.top'), value: 'top' },
    { label: t('opgg.filters.positions.jungle'), value: 'jungle' },
    { label: t('opgg.filters.positions.mid'), value: 'mid' },
    { label: t('opgg.filters.positions.adc'), value: 'adc' },
    { label: t('opgg.filters.positions.support'), value: 'support' }
  ])

  return { positionOptions }
}

const CHAMPION_DATA_SOURCE_HOME: Record<ChampionDataSourceId, string> = {
  opgg: 'https://op.gg',
  qq101: 'https://101.qq.com',
  aramkit: 'https://aramkit.cn/zh-CN',
  arammayhem: 'https://arammayhem.com/zh-cn/',
  arammeta: 'https://arammeta.com/zh-cn/',
  haidoubang: 'https://haidoubang.com'
}

export function championDataSourceHome(source: ChampionDataSourceId) {
  return CHAMPION_DATA_SOURCE_HOME[source]
}

export function useTierOptions(
  source: MaybeRefOrGetter<ChampionDataSourceId>,
  mode: MaybeRefOrGetter<string>
) {
  const { t } = useTranslation()

  const tierOptions = computed(() => {
    const tierValues = getChampionDataCapability(
      toValue(source),
      toValue(mode) as ChampionDataMode
    )?.tierValues
    const values = tierValues ?? [
      'all',
      'ibsg',
      'gold_plus',
      'platinum_plus',
      'emerald_plus',
      'diamond_plus',
      'master',
      'master_plus',
      'grandmaster',
      'challenger'
    ]
    return values.map((value) => ({ label: t(`opgg.filters.tiers.${value}`), value }))
  })

  return { tierOptions }
}

export function useRegionOptions() {
  const { t } = useTranslation()

  const regionOptions = computed(() => [
    { label: t('opgg.filters.regions.global'), value: 'global' },
    { label: t('opgg.filters.regions.na'), value: 'na' },
    { label: t('opgg.filters.regions.euw'), value: 'euw' },
    { label: t('opgg.filters.regions.kr'), value: 'kr' },
    { label: t('opgg.filters.regions.br'), value: 'br' },
    { label: t('opgg.filters.regions.eune'), value: 'eune' },
    { label: t('opgg.filters.regions.jp'), value: 'jp' },
    { label: t('opgg.filters.regions.lan'), value: 'lan' },
    { label: t('opgg.filters.regions.las'), value: 'las' },
    { label: t('opgg.filters.regions.oce'), value: 'oce' },
    { label: t('opgg.filters.regions.tr'), value: 'tr' },
    { label: t('opgg.filters.regions.ru'), value: 'ru' },
    { label: t('opgg.filters.regions.sg'), value: 'sg' },
    { label: t('opgg.filters.regions.vn'), value: 'vn' },
    { label: t('opgg.filters.regions.tw'), value: 'tw' },
    { label: t('opgg.filters.regions.me'), value: 'me' }
  ])

  return { regionOptions }
}
