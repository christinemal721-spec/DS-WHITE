/**
 * 模型只接受 JPEG / PNG / GIF / WebP 四种图片（按文件内容判断，不看扩展名和 MIME）。
 * 其余格式（BMP、TIFF、AVIF、ICO、SVG、HEIC 等）发出去会被整段请求拒绝：
 * 「You have uploaded an unsupported image」，而且历史里的图每一轮都会随上下文重发，
 * 于是之后无论发什么都报错。上传前先按内容识别，不支持的在浏览器里转成 JPEG；转不了就不发。
 */

export class UnsupportedImageError extends Error {
  constructor() {
    super('unsupported image')
    this.name = 'UnsupportedImageError'
  }
}

const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

/** 按文件头识别模型支持的四种格式；其他一律返回空字符串 */
export const sniffSupportedImage = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  const startsWith = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))
  if (startsWith(0xff, 0xd8, 0xff)) {
    return 'image/jpeg'
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png'
  }
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') {
    return 'image/gif'
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return 'image/webp'
  }
  return ''
}

export const isSupportedImageType = (type: string) => SUPPORTED.has(type)

/**
 * 手机相机常见的 MPO（Multi-Picture Object）文件：外层是 JPEG，但里面带 MPF 段和多张图。
 * 浏览器通常认成 image/jpeg，发出去却被服务端判成「图片格式实际是 mpo，与声明的 image/jpeg 不符」。
 * 这里只解析 JPEG 的段头（到 SOS 为止），遇到 APP2 + "MPF\0" 就认定需要重新编码。
 */
const isMpoJpeg = async (blob: Blob): Promise<boolean> => {
  const bytes = new Uint8Array(await blob.slice(0, 256 * 1024).arrayBuffer())
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return false
  }
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    let marker = bytes[offset + 1]
    while (marker === 0xff) {
      offset += 1
      marker = bytes[offset + 1]
    }
    if (marker === 0xd9 || marker === 0xda) {
      return false
    }
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2) {
      return false
    }
    if (marker === 0xe2 && length >= 6) {
      const data = offset + 4
      if (
        bytes[data] === 0x4d &&
        bytes[data + 1] === 0x50 &&
        bytes[data + 2] === 0x46 &&
        bytes[data + 3] === 0x00
      ) {
        return true
      }
    }
    offset += 2 + length
  }
  return false
}

/** 最长边：模型要求长、宽都不超过 4096 像素；再大也看不出区别，还容易超出 iOS 的画布上限 */
const MAX_SIDE = 4096

/** 复用旧 file_id 前检查本地原图是否超过上传尺寸上限；解不开时返回 undefined，保留原 ID。 */
export const isOversizedImage = async (blob: Blob): Promise<boolean | undefined> => {
  let decoded: Awaited<ReturnType<typeof decode>>
  try {
    decoded = await decode(blob)
  } catch {
    return undefined
  }
  try {
    return Math.max(decoded.width, decoded.height) > MAX_SIDE
  } finally {
    decoded.close()
  }
}

const decode = async (blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> => {
  try {
    const bitmap = await createImageBitmap(blob)
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
  } catch {
    // SVG 等 createImageBitmap 不认的格式，交给 <img> 解码（Safari 还能解 HEIC、TIFF）
    const url = URL.createObjectURL(blob)
    try {
      const image = new Image()
      image.decoding = 'async'
      image.src = url
      await image.decode()
      const width = image.naturalWidth || 1024
      const height = image.naturalHeight || 1024
      return { source: image, width, height, close: () => URL.revokeObjectURL(url) }
    } catch (error) {
      URL.revokeObjectURL(url)
      throw error
    }
  }
}

/** 缩小后的图有没有透明像素：缩到 64×64 抽查，免得在大图上逐像素读 */
const hasAlpha = (source: CanvasImageSource) => {
  const probe = document.createElement('canvas')
  probe.width = 64
  probe.height = 64
  const context = probe.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return false
  }
  context.drawImage(source, 0, 0, 64, 64)
  const data = context.getImageData(0, 0, 64, 64).data
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      return true
    }
  }
  return false
}

const withExt = (name: string, ext: string) => {
  const dot = name.lastIndexOf('.')
  return `${dot > 0 ? name.slice(0, dot) : name || 'image'}.${ext}`
}

/** 画到不超过 MAX_SIDE 的画布上再导出；有透明的导出 PNG，其余 JPEG（透明部分垫白底） */
const reencode = async (
  decoded: Awaited<ReturnType<typeof decode>>,
  name: string,
  keepAlpha: boolean
): Promise<{ blob: Blob; name: string }> => {
  const scale = Math.min(1, MAX_SIDE / Math.max(decoded.width, decoded.height))
  const width = Math.max(1, Math.round(decoded.width * scale))
  const height = Math.max(1, Math.round(decoded.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    throw new UnsupportedImageError()
  }
  const png = keepAlpha && hasAlpha(decoded.source)
  if (!png) {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
  }
  context.drawImage(decoded.source, 0, 0, width, height)
  const type = png ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
  if (!blob || blob.size === 0) {
    throw new UnsupportedImageError()
  }
  return { blob, name: withExt(name, png ? 'png' : 'jpg') }
}

/**
 * 保证图片能被模型接受：
 * - 格式：只认 JPEG / PNG / GIF / WebP，其余转成 JPEG；
 * - 尺寸：长或宽超过 4096 像素会被整段请求拒绝（「its width and height must each be at most 4096 pixels」），
 *   按比例缩到 4096 以内再传。尺寸正常的支持格式原样返回（补上正确的 MIME）。
 * 浏览器解不开的抛出 UnsupportedImageError；支持格式但解不开（极少见）就原样上传。
 */
export const toSupportedImage = async (
  blob: Blob,
  name: string
): Promise<{ blob: Blob; name: string }> => {
  const type = await sniffSupportedImage(blob)
  const mpo = type === 'image/jpeg' ? await isMpoJpeg(blob) : false
  let decoded: Awaited<ReturnType<typeof decode>>
  try {
    decoded = await decode(blob)
  } catch {
    if (type && !mpo) {
      return { blob: blob.type === type ? blob : new Blob([blob], { type }), name }
    }
    throw new UnsupportedImageError()
  }
  try {
    if (type && !mpo && Math.max(decoded.width, decoded.height) <= MAX_SIDE) {
      return { blob: blob.type === type ? blob : new Blob([blob], { type }), name }
    }
    return await reencode(decoded, name, type === 'image/png' || type === 'image/gif' || type === 'image/webp')
  } catch {
    throw new UnsupportedImageError()
  } finally {
    decoded.close()
  }
}
