/**
 * 从模型名判断是否支持图片输入。OpenAI 兼容接口拿不到模型能力元数据，
 * 这里先按常见命名判断；不认识的模型按不支持处理，避免把图片发给纯文本模型被拒。
 */
const VISION_MODEL_PATTERN = new RegExp(
  [
    'vision',
    'internvl',
    'llava',
    'pixtral',
    'omni',
    'ocr',
    'minicpm-v',
    '(?:^|[-_/])vl(?:[-_/]|$)',
    'glm-\\d+(?:\\.\\d+)?v',
    'step-\\d+v',
    'llama-4',
    'mistral-small-3',
    'gemma-3',
    'gpt-4o',
    'gpt-4\\.1',
    'gpt-4-turbo',
    'gpt-5',
    'chatgpt-4o',
    'claude-',
    'gemini-',
    'grok-4',
    'v4\\.1-flash',
  ].join('|'),
  'i'
)

export const supportsVision = (modelId: string): boolean => VISION_MODEL_PATTERN.test(modelId)
