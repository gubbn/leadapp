import { DEFAULT_DIGEST_TIME, type DigestCadence, type DigestTimes } from './userSettings'
import { warrantyToday } from './warrantyImportHelpers'

export type DigestWindow = { date: string; firstTime: string; lastTime: string; monday: boolean }

const londonTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function digestScheduleWindows(now: Date, defaultSlot: boolean): DigestWindow[] {
  const date = warrantyToday(now)
  const time = londonTime.format(now)
  const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1
  if (defaultSlot) {
    if (!time.startsWith('09:')) return []
    return [{ date, firstTime: DEFAULT_DIGEST_TIME, lastTime: DEFAULT_DIGEST_TIME, monday }]
  }

  // Recheck recent send times so a delayed or missed scheduler tick does not lose an email.
  const earlier = new Date(now.getTime() - 14 * 60_000)
  const earlierDate = warrantyToday(earlier)
  const earlierTime = londonTime.format(earlier)
  if (earlierDate !== date) {
    return [
      { date: earlierDate, firstTime: earlierTime, lastTime: '23:59', monday: new Date(`${earlierDate}T00:00:00Z`).getUTCDay() === 1 },
      { date, firstTime: '00:00', lastTime: time, monday },
    ]
  }
  if (earlierTime > time) {
    // When the clocks go back, both parts of the repeated hour can contain due send times.
    return [
      { date, firstTime: earlierTime, lastTime: '01:59', monday },
      { date, firstTime: '01:00', lastTime: time, monday },
    ]
  }
  return [{ date, firstTime: earlierTime, lastTime: time, monday }]
}

export function dueDigestCadences(times: DigestTimes, windows: DigestWindow[]): DigestCadence[] {
  return (['daily', 'weekly'] as const).filter((cadence) => {
    const time = times[cadence]
    return time && windows.some((window) => (cadence === 'daily' || window.monday) && time >= window.firstTime && time <= window.lastTime)
  })
}
