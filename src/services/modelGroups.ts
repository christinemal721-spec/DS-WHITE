export type ModelEntry = { id: string; name: string; pro: boolean; recommended: boolean }
export type ModelGroup = { key: string; label: string; models: ModelEntry[] }

/** 新版 DeepSeek-V4.1-Flash（1017 版本）标记为推荐 */
export const isRecommendedModel = (id: string, silicon = false): boolean =>
  /(?:^|\/)deepseek[-_]v4\.1[-_]flash[-_]1017$/i.test(id) ||
  (silicon && /^(?:pro\/)?(?:(?:deepseek-ai|deepseek)\/)?deepseek-v4\.1-flash$/i.test(id))

/**
 * 硅基流动在模型 ID 里用系列名（如 DeepSeek-V4.1-Flash），但模型实际是带发布日期后缀的版本。
 * 展示时补上版本日期，避免 V4.1/V4 与 1017/0731 这类版本混在一起看不出区别。
 */
const MODEL_DISPLAY_ALIASES: Record<string, string> = {
  'deepseek-v4.1-flash': 'DeepSeek-V4.1-Flash-1017',
  'deepseek-v4-flash': 'DeepSeek-V4-Flash-0731',
  'deepseek-v4-pro': 'DeepSeek-V4-Pro-0813',
  'deepseek-v3': 'DeepSeek-V3-0324',
  'deepseek-r1': 'DeepSeek-R1-0528',
}

const displayModelName = (name: string): string => MODEL_DISPLAY_ALIASES[name.toLowerCase()] ?? name

/** 厂商内部 key → 展示名 */
const GROUP_LABELS: Record<string, string> = {
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  qwen: 'Qwen',
  baai: 'BAAI',
  meta: 'Meta',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  mistral: 'Mistral',
  microsoft: 'Microsoft',
  nvidia: 'NVIDIA',
  thudm: 'THUDM',
  zai: 'Z.ai',
  internlm: 'InternLM',
  baichuan: 'Baichuan',
  yi: 'Yi',
  tencent: 'Tencent',
  stepfun: 'StepFun',
}

/** 模型 ID 里的厂商前缀 → 规范厂商 key */
const VENDOR_ALIASES: Record<string, string> = {
  'deepseek-ai': 'deepseek',
  deepseek: 'deepseek',
  moonshotai: 'kimi',
  moonshot: 'kimi',
  kimi: 'kimi',
  qwen: 'qwen',
  baai: 'baai',
  'meta-llama': 'meta',
  meta: 'meta',
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google',
  mistralai: 'mistral',
  mistral: 'mistral',
  microsoft: 'microsoft',
  nvidia: 'nvidia',
  thudm: 'thudm',
  'zai-org': 'zai',
  zai: 'zai',
  internlm: 'internlm',
  baichuan: 'baichuan',
  '01-ai': 'yi',
  tencent: 'tencent',
  'stepfun-ai': 'stepfun',
  stepfun: 'stepfun',
}

/** 厂商展示顺序：DeepSeek、Kimi、Qwen 放最前 */
const GROUP_ORDER = ['deepseek', 'kimi', 'qwen']

export const TOOLS_GROUP_KEY = '__tools__'

/** 这些不是对话模型，日志里它们会混在模型列表中；统一放进「工具模型」折叠组 */
const TOOL_MODEL_TERMS = [
  'bge',
  'rerank',
  'embedding',
  'embed',
  'text2vec',
  'gme-',
  'jina-embed',
  'nomic-embed',
  'whisper',
  'sensevoice',
  'cosyvoice',
  'funasr',
  'paraformer',
  'fish-speech',
  'fishaudio',
  'index-tts',
  'tts',
  'asr',
  'stable-diffusion',
  'flux',
  'kolors',
  'cogview',
  'seedream',
  'seededit',
  'hunyuanvideo',
  'wan2',
  'ltx-video',
]

const isToolModel = (vendor: string, name: string): boolean => {
  const text = `${vendor}/${name}`.toLowerCase()
  return TOOL_MODEL_TERMS.some((term) => text.includes(term))
}

type ParsedModel = { vendor: string; name: string; pro: boolean }

/** 解析模型 ID：去掉 Pro/ 这种档位前缀，再拆出厂商和模型名 */
const parseModelId = (id: string, silicon: boolean): ParsedModel => {
  let rest = id
  let pro = false
  const firstSlash = rest.indexOf('/')
  if (firstSlash > 0 && /^pro$/i.test(rest.slice(0, firstSlash))) {
    pro = true
    rest = rest.slice(firstSlash + 1)
  }
  const slash = rest.indexOf('/')
  if (slash > 0) {
    return {
      vendor: rest.slice(0, slash),
      name: silicon ? displayModelName(rest.slice(slash + 1)) : rest.slice(slash + 1),
      pro,
    }
  }
  return { vendor: '', name: silicon ? displayModelName(rest) : rest, pro }
}

const inferVendor = (name: string): string => {
  if (/^deepseek/i.test(name)) {
    return 'deepseek'
  }
  if (/^kimi/i.test(name)) {
    return 'kimi'
  }
  if (/^qwen/i.test(name)) {
    return 'qwen'
  }
  return ''
}

const infoFor = (id: string, silicon: boolean) => {
  const parsed = parseModelId(id, silicon)
  const recommended = isRecommendedModel(id, silicon)
  if (isToolModel(parsed.vendor, parsed.name)) {
    return {
      key: TOOLS_GROUP_KEY,
      label: '工具模型',
      name: parsed.name,
      pro: parsed.pro,
      recommended,
    }
  }
  let key = parsed.vendor ? VENDOR_ALIASES[parsed.vendor.toLowerCase()] : undefined
  if (!key && parsed.vendor) {
    key = parsed.vendor.toLowerCase()
  }
  if (!key) {
    key = inferVendor(parsed.name) || '__other__'
  }
  const label = key === '__other__' ? '其他' : (GROUP_LABELS[key] ?? (parsed.vendor || key))
  return { key, label, name: parsed.name, pro: parsed.pro, recommended }
}

/** 模型名里 `提供商/模型` 的展示名；带 Pro/ 前缀时附上 Pro 标记 */
export const modelDisplayName = (id: string, silicon = false): string => {
  const parsed = parseModelId(id, silicon)
  return parsed.pro ? `${parsed.name} · Pro` : parsed.name
}

/** 把模型列表按真实厂商分组，并去掉 Pro/ 档位前缀；DeepSeek、Kimi、Qwen 排最前 */
export const groupModels = (ids: readonly string[], silicon = false): ModelGroup[] => {
  const map = new Map<string, { label: string; models: ModelEntry[] }>()
  for (const id of ids) {
    const info = infoFor(id, silicon)
    const group = map.get(info.key) ?? { label: info.label, models: [] }
    group.models.push({
      id,
      name: info.name,
      pro: info.pro,
      recommended: info.recommended,
    })
    map.set(info.key, group)
  }
  const priority = (key: string) => {
    const index = GROUP_ORDER.indexOf(key)
    if (index !== -1) {
      return index
    }
    if (key === TOOLS_GROUP_KEY) {
      return 1000
    }
    return key === '__other__' ? 900 : GROUP_ORDER.length
  }
  return [...map.entries()]
    .map(([key, group]) => ({ key, label: group.label, models: group.models }))
    .sort((a, b) => priority(a.key) - priority(b.key) || a.label.localeCompare(b.label))
}
