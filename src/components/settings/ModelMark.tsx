import type { CSSProperties } from 'react'
const palette: Record<string, string> = {
  deepseek: '#537feb',
  kimi: '#409abc',
  qwen: '#9272ee',
  openai: '#379d89',
  anthropic: '#cf8267',
  google: '#688be6',
  zai: '#668bc1',
  meta: '#478adb',
}
export const modelTint = (key: string) => palette[key] ?? '#8597cd'
export const ModelMark = ({ vendor }: { vendor: string }) => (
  <span className="wm-mark" style={{ '--tint': modelTint(vendor) } as CSSProperties} aria-hidden>
    {vendor === 'deepseek' ? (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path
          d="M2 10Q7 6 13 11Q18 14 19 8Q16 6 17 3Q20 3 21 6L24 4Q24 9 21 10Q19 19 11 19Q4 19 2 10M6 11a1 1 0 1 0 2 0a1 1 0 1 0-2 0"
          fillRule="evenodd"
        />
      </svg>
    ) : vendor === 'qwen' ? (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      >
        <path d="M12 2L22 18H2ZM12 22L2 6H22Z" />
      </svg>
    ) : vendor.startsWith('__') ? (
      '✦'
    ) : (
      vendor.slice(0, 1).toUpperCase()
    )}
  </span>
)
