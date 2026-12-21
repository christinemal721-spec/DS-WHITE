import type { CreateMessageRequest } from './types.js'

// 方舟文档明确这些模型始终思考；不要发送会被拒绝的 disabled。
const ALWAYS_THINKING = new Set(['glm-5-4-261123', 'glm-5-3-flash-260828', 'kimi-k3-1-pro-261024'])

export const arkAlwaysThinks = (model: string) => ALWAYS_THINKING.has(model.trim().toLowerCase())

export const arkThinkingFields = (model: string, thinking: CreateMessageRequest['thinking']) =>
  arkAlwaysThinks(model) ? {} : { thinking }
