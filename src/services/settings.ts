import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export const palettes = ['ocean', 'seoul', 'silver', 'nordic', 'ember'] as const
export type Palette = (typeof palettes)[number]
export type ThemePreference = 'light' | 'dark' | 'system'

/** 正文字体大小 */
export type FontSize = 'xsmall' | 'small' | 'standard' | 'large' | 'xlarge'

export type ApiProtocol = 'deepseek' | 'openai'
export type ApiSource = 'deepseek' | 'siliconflow' | 'openrouter' | 'ark' | 'dashscope' | 'tencent' | 'custom'

const FONT_SIZES: FontSize[] = ['xsmall', 'small', 'standard', 'large', 'xlarge']

const DEEPSEEK_API_BASE = __API_ORIGIN__
const PROVIDER_BASES = {
  siliconflow: 'https://api.siliconflow.cn/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  dashscope: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  tencent: 'https://tokenhub.tencentmaas.com/v1',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
} as const
const DEFAULT_MODEL = 'deepseek-flash'

export const defaultApiBase = () => DEEPSEEK_API_BASE

/** 本机设置，存 localStorage：API Key、API 来源、模型、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
  apiKey: string | null
  /** API 来源：DeepSeek 官方 / 硅基流动 / 其他（自行填写地址） */
  apiSource: ApiSource
  /** 「其他」来源的自定义地址 */
  apiBaseUrl: string
  /** 当前选用的模型名（来自接口的模型列表） */
  model: string
  locale: Locale
  palette: Palette
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  fontSize: FontSize
  soundEffects: boolean
  autoCollapseThinking: boolean
  autoCompact: boolean
  autoBackup: boolean
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
}

const KEYS = {
  apiKey: 'chat-demo:api-key',
  apiSource: 'chat-demo:api-source',
  apiBaseUrl: 'chat-demo:api-base-url',
  model: 'chat-demo:model',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  palette: 'chat-demo:palette',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  fontSize: 'chat-demo:font-size',
  soundEffects: 'chat-demo:sound-effects',
  autoCollapseThinking: 'chat-demo:auto-collapse-thinking',
  autoCompact: 'chat-demo:auto-compact',
  autoBackup: 'chat-demo:auto-backup',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
} as const

/** 上一版把模型拆成了 Pro/Flash 两个档位；这里读一次迁移成单模型 */
const LEGACY_SLOT_KEY = 'chat-demo:model-slot'
const LEGACY_PRO_KEY = 'chat-demo:model-pro'
const LEGACY_FLASH_KEY = 'chat-demo:model-flash'

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialModel = (): string => {
  const slot = read(LEGACY_SLOT_KEY)
  if (slot === 'pro' || slot === 'flash') {
    const custom = read(slot === 'pro' ? LEGACY_PRO_KEY : LEGACY_FLASH_KEY)?.trim()
    return custom || (slot === 'pro' ? 'deepseek-v4-pro' : DEFAULT_MODEL)
  }
  return read(KEYS.model)?.trim() || DEFAULT_MODEL
}

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

const initialPalette = (): Palette => {
  const saved = read(KEYS.palette)
  return palettes.find(key => key === saved) ?? 'ocean'
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时默认用 tide（暗潮）；手动选过海星的保持不变 */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'stella' ? 'stella' : 'tide')

const initialFontSize = (): FontSize => {
  const saved = read(KEYS.fontSize)
  return FONT_SIZES.includes(saved as FontSize) ? (saved as FontSize) : 'standard'
}

const normalizedBase = (raw: string) => {
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  return (/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).replace(/\/+$/, '')
}

export const manualModel = (source: ApiSource) =>
  source === 'ark' || source === 'dashscope' || source === 'tencent'
const keySlot = (source: ApiSource) => manualModel(source) ? 'chat-demo:' + source + '-api-key' : KEYS.apiKey
const modelSlot = (source: ApiSource) => manualModel(source) ? 'chat-demo:' + source + '-model' : KEYS.model

const initialApiBaseUrl = (): string => read(KEYS.apiBaseUrl) ?? ''

const initialApiSource = (saved: string | null): ApiSource => {
  if (saved === 'deepseek' || saved === 'siliconflow' || saved === 'openrouter' || saved === 'ark' || saved === 'dashscope' || saved === 'tencent' || saved === 'custom') {
    return saved
  }
  const base = normalizedBase(read(KEYS.apiBaseUrl) ?? '')
  if (!base || base === normalizedBase(DEEPSEEK_API_BASE)) {
    return 'deepseek'
  }
  if (base === PROVIDER_BASES.siliconflow) {
    return 'siliconflow'
  }
  return 'custom'
}

export const useSettings = create<Settings>(() => {
  const savedSource = read(KEYS.apiSource)
  const legacyBailian = savedSource === 'bailian'
  const apiSource = legacyBailian ? 'custom' : initialApiSource(savedSource)
  const apiBaseUrl = legacyBailian
    ? 'https://dashscope.aliyuncs.com/compatible-mode/v1'
    : initialApiBaseUrl()
  if (legacyBailian) {
    // 保留旧端点和 Key；先保存地址，避免地址写入失败后把 Key 发往默认端点。
    try {
      localStorage.setItem(KEYS.apiBaseUrl, apiBaseUrl)
      localStorage.setItem(KEYS.apiSource, 'custom')
    } catch {
      // 无法写入时，本次仍使用原来的端点。
    }
  }
  return {
    apiKey: read(keySlot(apiSource)),
    apiSource,
    apiBaseUrl,
    model:
      apiSource === 'deepseek'
        ? initialModel() === 'deepseek-v4-pro'
          ? 'deepseek-v4-pro'
          : DEFAULT_MODEL
        : manualModel(apiSource) ? read(modelSlot(apiSource))?.trim() ?? '' : initialModel(),
    locale: initialLocale(),
    location: initialLocation(),
    palette: initialPalette(),
    themePreference: initialThemePreference(),
    ttsVoice: initialTtsVoice(),
    fontSize: initialFontSize(),
    // 未设置过时默认开启
    soundEffects: read(KEYS.soundEffects) !== 'false',
    // 未设置过时默认关闭
    autoCollapseThinking: read(KEYS.autoCollapseThinking) === 'true',
    autoCompact: read(KEYS.autoCompact) === 'true',
    autoBackup: read(KEYS.autoBackup) === 'true',
    thinking: read(KEYS.thinking) === 'true',
    search: read(KEYS.search) === 'true',
    siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  }
})

/** 预设来源的接口地址；「其他」返回空字符串 */
export const presetApiBase = (source: ApiSource): string => {
  if (source === 'deepseek') {
    return DEEPSEEK_API_BASE
  }
  return source === 'custom' ? '' : PROVIDER_BASES[source]
}

/** 当前生效的 API 地址（补全协议头、去掉末尾斜杠） */
export const resolveApiBase = (
  state: Pick<Settings, 'apiSource' | 'apiBaseUrl'> = useSettings.getState()
): string => {
  if (state.apiSource !== 'custom') {
    return normalizedBase(presetApiBase(state.apiSource))
  }
  return normalizedBase(state.apiBaseUrl) || normalizedBase(DEEPSEEK_API_BASE)
}

/**
 * DeepSeek 官方来源走它专属的 Anthropic 兼容扩展接口；
 * 第三方预设和自定义地址统一按 OpenAI 兼容的 /chat/completions 调用。
 */
export const resolveApiProtocol = (
  state: Pick<Settings, 'apiSource' | 'apiBaseUrl'> = useSettings.getState()
): ApiProtocol => {
  if (state.apiSource === 'deepseek') {
    return 'deepseek'
  }
  if (state.apiSource !== 'custom') {
    return 'openai'
  }
  try {
    const base = new URL(resolveApiBase(state))
    const official = new URL(DEEPSEEK_API_BASE)
    const basePath = base.pathname.replace(/\/+$/, '')
    const officialPath = official.pathname.replace(/\/+$/, '')
    return base.hostname === official.hostname && basePath === officialPath ? 'deepseek' : 'openai'
  } catch {
    return 'openai'
  }
}

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setPalette = (palette: Palette) => {
  write(KEYS.palette, palette)
  useSettings.setState({ palette })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setFontSize = (fontSize: FontSize) => {
  write(KEYS.fontSize, fontSize)
  useSettings.setState({ fontSize })
}

export const setSoundEffects = (soundEffects: boolean) => {
  write(KEYS.soundEffects, String(soundEffects))
  useSettings.setState({ soundEffects })
}

export const setAutoCompact = (autoCompact: boolean) => {
  write(KEYS.autoCompact, String(autoCompact))
  useSettings.setState({ autoCompact })
}

export const setAutoBackup = (autoBackup: boolean) => {
  write(KEYS.autoBackup, String(autoBackup))
  useSettings.setState({ autoBackup })
}

export const setAutoCollapseThinking = (autoCollapseThinking: boolean) => {
  write(KEYS.autoCollapseThinking, String(autoCollapseThinking))
  useSettings.setState({ autoCollapseThinking })
}

export const setApiKey = (apiKey: string | null) => {
  write(keySlot(useSettings.getState().apiSource), apiKey)
  useSettings.setState({ apiKey })
}

export const setApiSource = (apiSource: ApiSource) => {
  const previous = useSettings.getState()
  if (previous.apiSource === apiSource) return
  const model = manualModel(apiSource)
    ? read(modelSlot(apiSource))?.trim() ?? ''
    : manualModel(previous.apiSource) ? initialModel() : previous.model
  // Clear the old credential and never apply it to a different endpoint.
  setApiKey(null)
  write(KEYS.apiSource, apiSource)
  useSettings.setState({ apiSource, model })
  if (apiSource === 'deepseek' && model !== 'deepseek-v4-pro' && model !== DEFAULT_MODEL) {
    setModel(DEFAULT_MODEL)
  }
}

export const setApiBaseUrl = (apiBaseUrl: string) => {
  write(KEYS.apiBaseUrl, apiBaseUrl)
  useSettings.setState({ apiBaseUrl })
}

export const setModel = (model: string) => {
  write(modelSlot(useSettings.getState().apiSource), model)
  useSettings.setState({ model })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
