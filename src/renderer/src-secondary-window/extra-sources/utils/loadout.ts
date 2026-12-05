import { useComponentName } from '@renderer-shared/composables/useComponentName'
import { useInstance } from '@renderer-shared/shards'
import { LeagueClientRenderer } from '@renderer-shared/shards/league-client'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { SUMMONER_SPELL_FLASH_ID } from '@shared/constants/summoner-spells'
import { OpggChampionBuildResponse } from '@shared/types/opgg-legacy'
import { useTranslation } from 'i18next-vue'
import { useMessage } from 'naive-ui'

import { hasUsefulPickStats, hasVisiblePickRate } from './pick-stats'
import { restoreRecipe } from './recipe-restore'

export function useLoadout() {
  const lc = useInstance(LeagueClientRenderer)
  const log = useInstance(LoggerRenderer)

  const lcs = useLeagueClientStore()
  const message = useMessage()

  const componentName = useComponentName()

  const { t } = useTranslation()
  const recommendationLabel = `[${t('appName', { ns: 'common' })}]`

  // 更新召唤师技能，会考虑到闪现位置的偏好
  const setSummonerSpells = async (ids: number[], flashPosition: 'auto' | 'd' | 'f') => {
    try {
      const selection = (await lc.api.champSelect.getMySelections()).data

      const [oldSpell1Id, oldSpell2Id] = [selection.spell1Id, selection.spell2Id]
      let [newSpell1Id, newSpell2Id] = ids

      // 有闪现的情况且不为 auto 时, 优先按照偏好闪现位置, 否则强制按照 auto
      if (
        flashPosition !== 'auto' &&
        (newSpell1Id === SUMMONER_SPELL_FLASH_ID || newSpell2Id === SUMMONER_SPELL_FLASH_ID)
      ) {
        if (newSpell2Id === SUMMONER_SPELL_FLASH_ID) {
          if (flashPosition === 'd') {
            ;[newSpell1Id, newSpell2Id] = [newSpell2Id, newSpell1Id]
          }
        } else if (newSpell1Id === SUMMONER_SPELL_FLASH_ID) {
          if (flashPosition === 'f') {
            ;[newSpell1Id, newSpell2Id] = [newSpell2Id, newSpell1Id]
          }
        }
      } else {
        if (newSpell1Id === oldSpell2Id || newSpell2Id === oldSpell1Id) {
          ;[newSpell1Id, newSpell2Id] = [newSpell2Id, newSpell1Id]
        }
      }

      await lc.api.champSelect.setSummonerSpells({
        spell1Id: newSpell1Id,
        spell2Id: newSpell2Id
      })

      message.success(() => t('opgg.view.success', { reason: t('opgg.view.summonerSpells') }))

      if (lcs.chat.conversations.championSelect) {
        lc.api.chat
          .chatSend(
            lcs.chat.conversations.championSelect.id,
            t('opgg.view.spellsSet', {
              spell1: lcs.gameData.summonerSpellName(newSpell1Id),
              spell2: lcs.gameData.summonerSpellName(newSpell2Id)
            }),
            'celebration'
          )
          .catch((error) => {
            log.warn(componentName, 'Failed to send summoner spells message', error)
          })
      }
    } catch (error) {
      log.warn(componentName, '	set summoner spells failed', error)
      message.warning(t('opgg.view.setSpellsFailedMessage', { reason: (error as any).message }))
    }
  }

  // 获取符文页名称，如果位置为 none，则只显示英雄名称
  const getRunePageName = (championId: number, position: string) => {
    if (position === 'none') {
      return `${recommendationLabel} ${lcs.gameData.championName(championId)}`
    }

    return `${recommendationLabel} ${lcs.gameData.championName(championId)} - ${t(
      `opgg.filters.positions.${position}`
    )}`
  }

  const setRunes = async (
    runes: {
      primary_page_id: number
      secondary_page_id: number
      primary_rune_ids: number[]
      secondary_rune_ids: number[]
      stat_mod_ids: number[]
    },
    meta: {
      championId: number
      position: string
    }
  ) => {
    const { championId, position } = meta

    try {
      const inventory = (await lc.api.perks.getPerkInventory()).data
      let newRunePageAdded = false

      if (inventory.canAddCustomPage) {
        const { data: added } = await lc.api.perks.postPerkPage({
          name: getRunePageName(championId, position),
          isEditable: true,
          primaryStyleId: runes.primary_page_id.toString()
        })
        await lc.api.perks.putPage({
          id: added.id,
          isRecommendationOverride: false,
          isTemporary: false,
          name: getRunePageName(championId, position),
          primaryStyleId: runes.primary_page_id,
          selectedPerkIds: [
            ...runes.primary_rune_ids,
            ...runes.secondary_rune_ids,
            ...runes.stat_mod_ids
          ],
          subStyleId: runes.secondary_page_id
        })
        await lc.api.perks.putCurrentPage(added.id)
        newRunePageAdded = true
      } else {
        const pages = (await lc.api.perks.getPerkPages()).data
        if (!pages.length) {
          return
        }

        const page1 = pages[0]

        await lc.api.perks.putPage({
          id: page1.id,
          isRecommendationOverride: false,
          isTemporary: false,
          name: getRunePageName(championId, position),
          primaryStyleId: runes.primary_page_id,
          selectedPerkIds: [
            ...runes.primary_rune_ids,
            ...runes.secondary_rune_ids,
            ...runes.stat_mod_ids
          ],
          subStyleId: runes.secondary_page_id
        })

        await lc.api.perks.putCurrentPage(page1.id)
      }

      message.success(() => t('opgg.view.success', { reason: t('opgg.view.runes') }))

      if (lcs.chat.conversations.championSelect) {
        lc.api.chat
          .chatSend(
            lcs.chat.conversations.championSelect.id,
            t('opgg.view.runesSet', {
              name: getRunePageName(championId, position),
              action: newRunePageAdded ? t('opgg.view.create') : t('opgg.view.replace')
            }),
            'celebration'
          )
          .catch((error) => {
            log.warn(componentName, 'Failed to send runes message', error)
          })
      }
    } catch (error) {
      log.warn(componentName, 'set runes failed', error)
      message.warning(t('opgg.view.setRunesFailedMessage', { reason: (error as any).message }))
    }
  }

  const toItemSetsUid = (traits: {
    championId: number
    mode?: string
    region?: string
    tier?: string
    position?: string
    version?: string
  }) => {
    return `akari1-${traits.championId}-${traits.mode || '_'}-${traits.region || '_'}-${traits.tier || '_'}-${traits.position || '_'}-${traits.version || '_'}`
  }

  const getItemSetsTitle = (options: { championId: number; mode: string; position: string }) => {
    const { championId, mode, position } = options

    const championName = lcs.gameData.championName(championId)
    let title = `${recommendationLabel} ${championName}`

    if (mode) {
      const modeName = t(`opgg.filters.modes.${mode}`)
      title += ` - ${modeName || mode}`
    }

    const hasPosition = position && position !== 'none'
    if (hasPosition) {
      const positionName = t(`opgg.filters.positions.${position}`)
      title += ` - ${positionName || position}`
    }

    return title
  }

  const getItemSetsChatName = (options: { championId: number; position: string }) => {
    const { championId, position } = options

    const championName = lcs.gameData.championName(championId)
    let name = `${recommendationLabel} ${championName}`

    const hasPosition = position && position !== 'none'
    if (hasPosition) {
      const positionName = t(`opgg.filters.positions.${position}`)
      name += ` - ${positionName || position}`
    }

    return name
  }

  const indexedBlockTitle = (
    kind: 'starter' | 'core',
    index: number,
    pickRate: number | null | undefined
  ) => {
    if (hasVisiblePickRate(pickRate)) {
      return t(kind === 'starter' ? 'opgg.champion.starterItem' : 'opgg.champion.coreItem', {
        index,
        pickRate: (pickRate! * 100).toFixed(2)
      })
    }
    return t(kind === 'starter' ? 'opgg.champion.starterItemPlain' : 'opgg.champion.coreItemPlain', {
      index
    })
  }

  const writeItemSets = async (
    champion: OpggChampionBuildResponse,
    meta: {
      position: string
      mode: string
      region: string
      tier: string
      source?: string | null
    }
  ) => {
    try {
      const itemGroups: Array<{ title: string; items: number[] }> = []
      const championId = champion.data.summary.id
      const isHexdata = meta.source === 'hexdata'

      const newUid = toItemSetsUid({
        championId,
        mode: meta.mode,
        region: meta.region,
        tier: meta.tier,
        position: meta.position,
        version: champion.meta.version
      })

      const starterItems = (champion.data.starter_items ?? []).filter((s: any) =>
        Array.isArray(s?.ids) && s.ids.length && (isHexdata || hasUsefulPickStats(s))
      )
      const coreItems = (champion.data.core_items ?? []).filter((s: any) =>
        Array.isArray(s?.ids) && s.ids.length && (isHexdata || hasUsefulPickStats(s))
      )
      const bootItems = champion.data.boots ?? []
      // @ts-ignore
      const prismItems = champion.data?.prism_items ?? []
      const lastItems = champion.data.last_items ?? []

      if (!isHexdata && starterItems.length) {
        starterItems.slice(0, 3).forEach((s: any, i: number) => {
          itemGroups.push({
            title: indexedBlockTitle('starter', i + 1, s.pick_rate),
            items: s.ids
          })
        })
      }

      if (bootItems.length) {
        itemGroups.push({
          title: t('opgg.champion.bootsDesc'),
          items: bootItems.reduce((acc: number[], cur: any) => {
            acc.push(...cur.ids)
            return acc
          }, [])
        })
      }

      if (prismItems.length) {
        itemGroups.push({
          title: t('opgg.champion.prismItemsDesc'),
          items: prismItems.reduce((acc: number[], cur: any) => {
            acc.push(...cur.ids)
            return acc
          }, [])
        })
      }

      if (coreItems.length) {
        coreItems.slice(0, 4).forEach((s: any, i: number) => {
          itemGroups.push({
            title: isHexdata
              ? hasVisiblePickRate(s.pick_rate)
                ? t('opgg.champion.coreItem', {
                    index: i + 1,
                    pickRate: (s.pick_rate * 100).toFixed(2)
                  })
                : `${t('opgg.champion.coreItemTextHexdata')} #${i + 1}`
              : indexedBlockTitle('core', i + 1, s.pick_rate),
            items: s.ids
          })
        })
      }

      if (!isHexdata && lastItems.length) {
        const usefulLast = lastItems.filter((s: any) => hasUsefulPickStats(s))
        const rows = usefulLast.length ? usefulLast : lastItems
        itemGroups.push({
          title: t('opgg.champion.itemsDesc'),
          items: rows.reduce((acc: number[], cur: any) => {
            acc.push(...cur.ids)
            return acc
          }, [])
        })
      }

      // Hexdata 精选装备: one last shop row with all featured ids together (not one item per block).
      if (isHexdata && starterItems.length) {
        const featuredIds: number[] = []
        for (const id of starterItems.flatMap((s: any) => s.ids as number[])) {
          if (!featuredIds.includes(id)) featuredIds.push(id)
          if (featuredIds.length >= 5) break
        }
        if (featuredIds.length) {
          itemGroups.push({
            title: t('opgg.champion.starterItemTextHexdata'),
            items: featuredIds
          })
        }
      }

      await lc.writeItemSetsToDisk([
        {
          uid: newUid,
          title: getItemSetsTitle({
            championId,
            mode: meta.mode,
            position: meta.position
          }),
          sortrank: 0,
          type: 'global',
          map: 'any',
          mode: 'any',
          blocks: itemGroups.map((g) => ({
            type: g.title,
            items: g.items.map((i) => ({
              id: restoreRecipe(i).toString(),
              count: 1
            }))
          })),
          associatedChampions: [],
          associatedMaps: [],
          preferredItemSlots: []
        }
      ])

      message.success(t('opgg.champion.writtenToDisk'))

      if (lcs.chat.conversations.championSelect) {
        lc.api.chat
          .chatSend(
            lcs.chat.conversations.championSelect.id,
            t('opgg.champion.writeToDisk', {
              name: getItemSetsChatName({
                championId,
                position: meta.position
              })
            }),
            'celebration'
          )
          .catch((error) => {
            log.warn(componentName, 'Failed to send item sets message', error)
          })
      }
    } catch (error) {
      log.warn(componentName, 'write item sets failed', error)

      message.warning(
        t('opgg.champion.writeFileFailedMessage', {
          error: (error as any).message
        })
      )
    }
  }

  return {
    setSummonerSpells,
    setRunes,
    writeItemSets
  }
}

export function hasItemsSets(champion: OpggChampionBuildResponse) {
  return (
    (champion.data.starter_items && champion.data.starter_items.length) ||
    (champion.data.boots && champion.data.boots.length) ||
    (champion.data.prism_items && champion.data.prism_items.length) ||
    (champion.data.core_items && champion.data.core_items.length) ||
    (champion.data.last_items && champion.data.last_items.length)
  )
}
