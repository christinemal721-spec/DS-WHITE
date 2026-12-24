const cities: [string, number, number][] = [
  ['上海', 31.23, 121.47],
  ['北京', 39.9, 116.4],
  ['广州', 23.13, 113.27],
  ['深圳', 22.54, 114.06],
  ['成都', 30.57, 104.07],
  ['杭州', 30.27, 120.15],
  ['乌鲁木齐', 43.82, 87.62],
  ['东京', 35.68, 139.69],
  ['新加坡', 1.29, 103.85],
  ['雷克雅未克', 64.15, -21.94],
  ['开普敦', -33.92, 18.42],
  ['重庆', 29.56, 106.55],
  ['武汉', 30.59, 114.3],
  ['南京', 32.06, 118.8],
  ['西安', 34.26, 108.94],
  ['香港', 22.3, 114.17],
  ['台北', 25.03, 121.56],
  ['伦敦', 51.51, -0.13],
  ['纽约', 40.71, -74],
]
type Line = readonly [string, string]
const day = 86400000
const themes = {
  ocean: [
    ['潮汐如约而至。', 'The tide is right on time.'],
    ['海的那边，还是海。', 'Beyond the sea, more sea.'],
    ['听见海了吗？', 'Can you hear the sea?'],
  ],
  seoul: [
    ['城市刚刚亮起。', 'The city lights come on.'],
    ['今夜，霓虹未眠。', 'Neon stays awake tonight.'],
    ['晚风路过了这里。', 'An evening breeze passed by.'],
  ],
  silver: [
    ['时间正在显影。', 'Time is coming into focus.'],
    ['留住这一帧。', 'Keep this frame.'],
    ['光落在了这里。', 'Light falls here.'],
  ],
  ember: [
    ['光有了停留的地方。', 'Light has found a place to stay.'],
    ['炉火尚温。', 'The hearth is still warm.'],
    ['留一盏橘色的灯。', 'Leave an amber light on.'],
  ],
  nordic: [
    ['森林依然安静。', 'The forest is still quiet.'],
    ['松针上落了雪。', 'Snow rests on pine needles.'],
    ['风穿过了杉林。', 'Wind through the firs.'],
  ],
} as const

export function elapsed(ms: number, en: boolean) {
  const m = Math.floor(ms / 60000),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24)
  if (m < 1) {
    return en ? 'Just now' : '刚刚'
  }
  const parts = d ? [d + 'd', (h % 24) + 'h'] : h ? [h + 'h', (m % 60) + 'm'] : [m + 'm']
  const value = parts.filter((p) => !p.startsWith('0')).join(' ')
  return en
    ? value + ' ago'
    : '距上次对话 ' + value.replace('d', ' 天').replace('h', ' 小时').replace('m', ' 分钟')
}

// Approximate solar longitude at local midnight, and local solar time for known cities.
function sky(now: Date, city: string): Line | undefined {
  const rad = Math.PI / 180
  const days = (now.getTime() - Date.UTC(2000, 0, 1, 12)) / day
  function longitude(n: number) {
    const g = (357.529 + 0.98560028 * n) * rad
    return (280.459 + 0.98564736 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g) + 36000) % 360
  }
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const tomorrow = new Date(midnight)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const a = Math.floor(longitude(days + (midnight - now.getTime()) / day) / 90)
  const b = Math.floor(longitude(days + (tomorrow.getTime() - now.getTime()) / day) / 90)
  const point = cities.find(([name]) => city === name || city === name + '市')
  if (a !== b) {
    if (b % 2 === 0) {
      return ['今日，昼夜平分。', 'Day and night in balance.']
    }
    if (point) {
      return (b === 1) === point[1] > 0
        ? ['愿你的长夏永不凋零。', 'May your eternal summer never fade.']
        : ['从今天起，白昼渐长。', 'The days grow longer from here.']
    }
    return ['今天是至日。', 'Today is the solstice.']
  }
  if (point) {
    const [, lat, lng] = point
    const dec = Math.asin(Math.sin(23.44 * rad) * Math.sin(longitude(days) * rad))
    const cos =
      (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) /
      (Math.cos(lat * rad) * Math.cos(dec))
    const half = (Math.acos(cos) / rad) * 4
    const angle =
      (2 * Math.PI * (Math.floor((midnight - Date.UTC(now.getFullYear(), 0, 1)) / day) + 1 - 81)) /
      364
    const eq = 9.87 * Math.sin(2 * angle) - 7.53 * Math.cos(angle) - 1.5 * Math.sin(angle)
    const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 4 * lng + eq + 1440) % 1440
    if (Math.abs(minutes - 720 + half) < 25) {
      return ['天边有了第一束光。', 'First light on the horizon.']
    }
    if (Math.abs(minutes - 720 - half) < 25) {
      return ['今天的日落是什么颜色？', 'What color is the sunset today?']
    }
  }
  if (now.getHours() >= 19 || now.getHours() < 4) {
    const phase = ((now.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / day / 29.53059 + 10000) % 1
    if (Math.abs(phase - 0.5) < 0.021) {
      return ['今晚，月亮正圆。', 'A round moon tonight.']
    }
    if (Math.min(phase, 1 - phase) < 0.021) {
      return ['今夜，适合看星星。', 'A night for stargazing.']
    }
  }
  return undefined
}

function hourLine(h: number, week: number): Line | undefined {
  if (week === 5 && h >= 18) {
    return ['周末愉快。', 'Have a lovely weekend.']
  }
  if (week === 0 && h >= 19) {
    return ['明天的事，明天再说。', 'Tomorrow can wait.']
  }
  if (h < 3) {
    return ['还没睡呀。', 'Still up?']
  }
  if (h < 5) {
    return ['夜已经很深了。', 'Deep into the night.']
  }
  if (h < 7) {
    return ['清晨好。', 'Good morning.']
  }
  if (h < 10) {
    return ['早安，今天也请多指教。', 'Good morning. Here’s to today.']
  }
  if (h >= 12 && h < 14) {
    return ['午后的时间是你的。', 'The afternoon is yours.']
  }
  if (h >= 17 && h < 19) {
    return ['今天的日落是什么颜色？', 'What color is the sunset today?']
  }
  if (h >= 22) {
    return ['今天辛苦了。', 'You’ve done enough for today.']
  }
  return undefined
}

// Festival dates use the device's local calendar. Leap lunar months (e.g. "6bis")
// deliberately do not match ordinary festival months. No network or location permission.
function festival(now: Date): Line | undefined {
  const month = now.getMonth() + 1
  const date = now.getDate()
  if (month === 12 && date === 24) {
    return ['今晚，愿你平安。', 'May tonight be peaceful.']
  }
  if (month === 12 && date === 25) {
    return ['圣诞快乐，铃儿响叮当。', 'Merry Christmas, jingle bells!']
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric',
    })
    if (formatter.resolvedOptions().calendar !== 'chinese') return undefined
    const lunar = (time: Date) => {
      const parts = formatter.formatToParts(time)
      const lunarMonth = parts.find((part) => part.type === 'month')?.value
      const lunarDay = parts.find((part) => part.type === 'day')?.value
      return `${lunarMonth ?? ''}/${lunarDay ?? ''}`
    }
    switch (lunar(now)) {
      case '1/1':
        return ['新岁安康。', 'Wishing you peace in the new year.']
      case '1/15':
        return ['灯火可亲，岁岁团圆。', 'May every year bring you together.']
      case '5/5':
        return ['端午安康。', 'A peaceful Dragon Boat Festival.']
      case '7/7':
        return ['今夜，星河相逢。', 'Tonight, the stars meet.']
      case '8/15':
        return ['愿此夜，人月两圆。', 'May the moon and those you love be close tonight.']
    }
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), date + 1, 12)
    if (lunar(tomorrow) === '1/1') {
      return ['今夜，万家灯火。', 'Tonight, a thousand homes are lit.']
    }
  } catch {
    // An older browser may not provide this calendar; fall back to ordinary greetings.
  }
  return undefined
}

export function welcomeLine(
  now: Date,
  last: number,
  _first: number,
  count: number,
  palette: keyof typeof themes,
  city: string,
  roll: number
): Line {
  if (!count) {
    return ['你好，世界。', 'Hello, world.']
  }
  const month = now.getMonth() + 1,
    date = now.getDate(),
    h = now.getHours()
  if (month === 1 && date === 1) {
    return ['新年的第一句话。', 'The first words of a new year.']
  }
  if (month === 12 && date === 31) {
    return ['这一年，辛苦了。', 'What a year it’s been.']
  }
  if (month === 2 && date === 29) {
    return ['四年一遇的今天。', 'A leap day.']
  }
  const holiday = festival(now)
  if (holiday) {
    return holiday
  }
  const special = sky(now, city)
  if (special) {
    return special
  }
  const m = (now.getTime() - last) / 60000
  if (m >= 43200) {
    return ['好久不见，近来可好？', 'It’s been a while. How are you?']
  }
  if (m >= 10080) {
    return ['别来无恙。', 'How have you been?']
  }
  if (m >= 1440) {
    return ['好久不见。', 'It’s been a while.']
  }
  if (roll < 0.01) {
    return ['相遇在奇点的嘤咛。', 'A whisper at the singularity.']
  }
  if (m < 5) {
    return ['我在呢。', 'I’m right here.']
  }
  const timed = hourLine(h, now.getDay())
  if (timed && roll < 0.38) {
    return timed
  }
  if (roll >= 0.7) {
    const pool = themes[palette]
    if (palette === 'seoul' && h >= 5 && h < 17) {
      return ['城市的光落在窗边。', 'City light at the window.']
    }
    return pool[Math.min(2, Math.floor((roll - 0.7) * 10))]
  }
  if (m < 60) {
    return ['我在。', 'I’m here.']
  }
  if (m < 360) {
    return ['你回来了。', 'Welcome back.']
  }
  return ['今天过得怎么样？', 'How’s your day going?']
}
