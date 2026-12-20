import { manualModel } from './settings.js'
import { create } from 'zustand'
import { translate } from '../i18n/index.js'
import { request } from './api/client.js'
import { groupModels, TOOLS_GROUP_KEY } from './modelGroups.js'
import { resolveApiBase, setModel, useSettings } from './settings.js'

type ModelListState = {
  ids: string[]
  loading: boolean
  error: string | null
  loadedKey: string
  load: (force?: boolean) => Promise<void>
}

const currentKey = () => {
  const settings = useSettings.getState()
  return `${resolveApiBase(settings)}|${settings.apiKey ?? ''}`
}

const asIds = (body: unknown): string[] => {
  const list: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object'
      ? Array.isArray((body as { data?: unknown }).data)
        ? (body as { data: unknown[] }).data
        : Array.isArray((body as { models?: unknown }).models)
          ? (body as { models: unknown[] }).models
          : []
      : []
  const ids = list.flatMap((item) => {
    if (typeof item === 'string') {
      return item ? [item] : []
    }
    if (item && typeof item === 'object') {
      const entry = item as { id?: unknown; name?: unknown }
      if (typeof entry.id === 'string' && entry.id) {
        return [entry.id]
      }
      if (typeof entry.name === 'string' && entry.name) {
        return [entry.name]
      }
    }
    return []
  })
  return [...new Set(ids)]
}

/** 从当前 API 地址的 /models 获取模型列表；接口地址和 Key 变化后会按新配置重新获取 */
export const useModels = create<ModelListState>((set, get) => ({
  ids: [],
  loading: false,
  error: null,
  loadedKey: '',
  load: async (force = false) => {
    const settings = useSettings.getState()
    const apiKey = settings.apiKey
    if (!apiKey || manualModel(settings.apiSource)) {
      set({ ids: [], loading: false, error: null, loadedKey: '' })
      return
    }
    const key = currentKey()
    if (get().loading) {
      return
    }
    if (!force && get().loadedKey === key && get().ids.length > 0) {
      return
    }
    set({ loading: true, error: null })
    try {
      const response = await request(`${resolveApiBase(settings)}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      const ids = asIds(await response.json())
      // 来源或 Key 在请求途中变了：旧结果不再写回
      if (currentKey() !== key) {
        return
      }
      if (ids.length === 0) {
        set({ ids, loading: false, error: translate('modelListEmpty'), loadedKey: key })
        return
      }
      set({ ids, loading: false, error: null, loadedKey: key })
      // 当前模型不在这个接口的列表里（或是工具/非对话模型）时，先选第一个对话模型
      const chatGroups = groupModels(ids).filter((group) => group.key !== TOOLS_GROUP_KEY)
      const fallback = chatGroups[0]?.models[0]?.id
      const current = useSettings.getState().model
      const currentIsChat = chatGroups.some((group) =>
        group.models.some((entry) => entry.id === current)
      )
      if (fallback && !currentIsChat) {
        setModel(fallback)
      }
    } catch (error) {
      if (currentKey() !== key) {
        return
      }
      set({
        ids: [],
        loading: false,
        loadedKey: '',
        error: error instanceof Error ? error.message : translate('modelListLoadFailed'),
      })
    }
  },
}))
