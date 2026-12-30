import path from 'path'
import fs from 'fs'

/**
 * @param {number} t Delay in milliseconds.
 * @return {Promise<void>} Resolves after the delay.
 */
export const sleep = t => new Promise(resolve => setTimeout(resolve, t).unref?.())

/**
 * @param {Date} episodeDate The date to compare and correct
 * @param {number} weeks The number of weeks past the episodeDate
 * @param {boolean} skip Add the specified number of weeks regardless of the episodeDate having past
 * @returns {String} The corrected Date as an ISOString
 */
export function past(episodeDate, weeks = 0, skip) {
    if (episodeDate < new Date() || skip) return new Date(episodeDate.getTime() + ((7 * 24 * 60 * 60 * 1_000) * weeks)).toISOString().slice(0, -5) + 'Z'
    return episodeDate.toISOString().slice(0, -5) + 'Z'
}

/**
 * @param {string|number|Date|null|undefined} value Any value accepted by the Date constructor.
 * @return {number|null} Whole seconds since the Unix epoch, or null if the value is missing or invalid.
 */
export function toSeconds(value) {
    if (value === null || value === undefined) return null
    const milliseconds = new Date(value).getTime()
    return Number.isFinite(milliseconds) ? Math.floor(milliseconds / 1_000) : null
}

/**
 * Estimates the typical time between episodes using the median interval.
 * @param {Array<{airingAt: number, episode: number}>} nodes Airing entries sorted by episode, with airingAt in seconds.
 * @return {number} Median seconds per episode, or one week (604800) if no valid intervals exist.
 */
export function cadence(nodes) {
    const intervals = []
    for (let index = 1; index < nodes.length; index++) {
        const current = nodes[index]
        const previous = nodes[index - 1]
        const elapsed = current.airingAt - previous.airingAt
        if (elapsed > 0 && current.episode > previous.episode) intervals.push(elapsed / (current.episode - previous.episode))
    }
    if (!intervals.length) return 7 * 24 * 60 * 60
    intervals.sort((a, b) => a - b)
    return Math.round(intervals[Math.floor((intervals.length - 1) / 2)])
}

// /**
//  * @param {Date} date1 The first date to compare
//  * @param {Date} date2 The second date to compare
//  * @returns {boolean} True if the day and time match, (day of the week aka Monday, exact hours and minutes)
//  */
// export function dayTimeMatch(date1, date2) {
//     return date1.getUTCDay() === date2.getUTCDay() && date1.getUTCHours() === date2.getUTCHours() && date1.getUTCMinutes() === date2.getUTCMinutes()
// }

// /**
//  * @param {string|Date} dateA
//  * @param {string|Date} dateB
//  * @returns {boolean} Whether the two dates fall on the same UTC day
//  */
// export function isSameUTCDay(dateA, dateB) {
//     const a = new Date(dateA)
//     const b = new Date(dateB)
//     return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate()
// }

/**
 * @param {String} date1 The first date to compare
 * @param {String} date2 The second date to compare
 * @returns {number} The number of weeks difference between the two dates rounded to the nearest integer.
 */
export function weeksDifference(date1, date2) {
    return Math.round((new Date(date2) - new Date(date1)) / (1_000 * 60 * 60 * 24 * 7))
}

export function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

export const durationMap = { // guesstimate durations based off format type.
    TV: 25,
    TV_SHORT: 5,
    MOVIE: 90,
    SPECIAL: 45,
    OVA: 25,
    ONA: 25,
    MUSIC: 5,
    undefined: 5,
    null: 5,
}

// AniList keeps these episodes in one entry, but MAL lists them under a separate one.
const splitMalEpisodes = [
    { id: 153406, idMal: 59989, from: 14, to: 26 } // Tower of God Season 2, second half.
]

export function splitMalId(id, episode) {
    return splitMalEpisodes.find(split => split.id === id && episode >= split.from && episode <= split.to)?.idMal
}

export function mediaTypeMap(mediaType) {
    if (!mediaType) return null
    switch (mediaType.toUpperCase()?.replace('-', '_')?.replace('_CHINESE', '')) {
        case 'TV': return 'TV'
        case 'TV_SHORT': return 'TV_SHORT'
        case 'MOVIE': return 'MOVIE'
        case 'SPECIAL': return 'SPECIAL'
        case 'OVA': return 'OVA'
        case 'ONA': return 'ONA'
        case 'MUSIC': return 'MUSIC'
        default: return null
    }
}

export function getCurrentYearAndWeek() {
    const now = new Date()
    const target = new Date(now.valueOf())
    const dayNumber = (now.getDay() + 6) % 7
    target.setDate(target.getDate() - dayNumber + 3)
    const year = target.getFullYear()

    const firstThursday = new Date(year, 0, 4)
    const week = Math.ceil((target - (firstThursday.getTime() - ((firstThursday.getDay() + 6) % 7) * 24 * 60 * 60 * 1_000)) / (7 * 24 * 60 * 60 * 1_000))
    const year_weeks = (new Date(year, 11, 31).getDay() === 4 || new Date(year, 0, 1).getDay() === 4) ? 53 : 52
    return { year, week, year_weeks }
}

// gets too many weeks, usually returns 53 when its actually 52 weeks in a year.
/*export function getWeeksInYear(year) {
    const lastDayOfYear = new Date(year, 11, 31)
    return Math.ceil((Math.floor((lastDayOfYear - new Date(year, 0, 1)) / (24 * 60 * 60 * 1_000)) + lastDayOfYear.getDay() + 1) / 7)
}*/

export function getWeeksInYear(year) {
    return ((new Date(year, 0, 1).getDay() === 4) || (new Date(year, 11, 31).getDay() === 4)) ? 53 : 52
}

// Works great but the API only allows for about a month of future data.
// export function calculateWeeksToFetch() {
//     const { year, week} = getCurrentYearAndWeek()
//     const weeksInCurrentYear = getWeeksInYear(year)
//     const remainingWeeksThisYear = weeksInCurrentYear - week
//
//     if (remainingWeeksThisYear >= 26) {
//         return { startYear: year, startWeek: week, endYear: year, endWeek: weeksInCurrentYear }
//     } else {
//         const extraWeeks = 26 - remainingWeeksThisYear
//         const nextYear = year + 1
//         const weeksInNextYear = getWeeksInYear(nextYear)
//
//         return {
//             startYear: year,
//             startWeek: week,
//             endYear: nextYear,
//             endWeek: Math.min(extraWeeks, weeksInNextYear),
//         }
//     }
// }

export function calculateWeeksToFetch() {
    const { year, week } = getCurrentYearAndWeek()
    const weeksInCurrentYear = getWeeksInYear(year)
    const totalToFetch = 6
    const endWeekRaw = week + (totalToFetch - 1)
    if (endWeekRaw <= weeksInCurrentYear) {
        return { startYear: year, startWeek: week, endYear: year, endWeek: endWeekRaw }
    } else {
        const nextYear = year + 1
        const endWeekNextYear = endWeekRaw - weeksInCurrentYear
        const weeksInNextYear = getWeeksInYear(nextYear)
        return { startYear: year, startWeek: week, endYear: nextYear, endWeek: Math.min(endWeekNextYear, weeksInNextYear) }
    }
}

// /**
//  * Determines if the current month is a Daylight Saving Time (DST) transition month.
//  *
//  * This function checks whether the current month is:
//  * - The month when DST **started** (e.g., March in the U.S.).
//  * - The month when DST **ended** (e.g., November in the U.S.).
//  *
//  * @param {string} date Optional date to check if it is in the DST transition month, otherwise fallback to current date.
//  * @returns {boolean} `true` if the current month is the start or end month of DST, otherwise `false`.
//  */
// export function isDSTTransitionMonth(date = null) {
//     const now = date ? new Date(date) : new Date()
//     const year = now.getFullYear()
//     const standardOffset = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset())
//     let dstStartMonth = null
//     let dstEndMonth = null
//     let lastOffset = standardOffset
//     for (let month = 0; month < 12; month++) {
//         for (let day = 1; day <= 31; day++) {
//             const testDate = new Date(year, month, day)
//             if (testDate.getMonth() !== month) break
//             const testOffset = testDate.getTimezoneOffset()
//             if (dstStartMonth === null && testOffset < standardOffset) dstStartMonth = month
//             if (dstStartMonth !== null && dstEndMonth === null && testOffset === standardOffset) dstEndMonth = month
//             lastOffset = testOffset
//         }
//     }
//     return now.getMonth() === dstStartMonth || now.getMonth() === dstEndMonth
// }

// /**
//  * Determines the start and end dates of Daylight Saving Time (DST) for the current year.
//  *
//  * DST starts on the second Sunday of March at 2:00 AM (when clocks move forward by 1 hour).
//  * DST ends on the first Sunday of November at 2:00 AM (when clocks move back by 1 hour).
//  *
//  * @returns {{ dstStart: Date | null, dstEnd: Date | null }} An object containing:
//  *   - `dstStart`: The exact Date object representing when DST starts, or `null` if not found.
//  *   - `dstEnd`: The exact Date object representing when DST ends, or `null` if not found.
//  */
// export function getDSTStartEndDates() {
//     const year = new Date().getFullYear()
//     let dstStart = null
//     let dstEnd = null
//     const janOffset = new Date(year, 0, 1).getTimezoneOffset()
//     const julOffset = new Date(year, 6, 1).getTimezoneOffset()
//     const standardOffset = Math.max(janOffset, julOffset)
//     for (let month = 2; month < 3; month++) { // March
//         for (let day = 1; day <= 31; day++) {
//             const testDate = new Date(year, month, day, 2, 0, 0)
//             if (testDate.getMonth() !== month) break
//             if (testDate.getTimezoneOffset() < standardOffset) {
//                 dstStart = testDate
//                 break
//             }
//         }
//         if (dstStart) break
//     }
//     for (let month = 10; month < 11; month++) { // November
//         for (let day = 1; day <= 7; day++) {
//             const testDate = new Date(year, month, day, 2, 0, 0)
//             if (testDate.getMonth() !== month) break
//             if (testDate.getDay() === 0 && testDate.getTimezoneOffset() === standardOffset) {
//                 dstEnd = testDate
//                 break
//             }
//         }
//         if (dstEnd) break
//     }
//     if (dstStart && new Date() > dstEnd) dstStart = null
//     return { dstStart, dstEnd }
// }

// /**
//  * Checks if two dates fall on opposite sides of a Daylight Saving Time (DST) change.
//  *
//  * @param {Date} previousDate The earlier date.
//  * @param {Date} currentDate The later date.
//  * @returns {boolean} True if the timezone offset differs, indicating a DST transition.
//  */
// export function crossesDSTBoundary(previousDate, currentDate) {
//     if (!previousDate || !currentDate) return false
//     return new Date(previousDate).getTimezoneOffset() !== new Date(currentDate).getTimezoneOffset()
// }

/**
 * @param {Date} date1 The date to be compared to date2 (or today)
 * @param {Date} [date2=new Date()] The most recent date to be compared (leave empty for today's date).
 * @returns {number} The number of days difference between the specified date and today.
 */
export function daysAgo(date1, date2 = new Date()) {
    return Math.floor((date2 - date1) / (1_000 * 60 * 60 * 24));
}
//
// /**
//  * Monday - 1
//  * Tuesday - 2
//  * Wednesday - 3
//  * Thursday - 4
//  * Friday - 5
//  * Saturday - 6
//  * Sunday - 7
//  */
// export function getCurrentDay() {
//     const day = (new Date()).getDay()
//     return day === 0 ? 7 : day
// }

export function fixTime(delayedDate, episodeDate, modify) {
    const delayed = new Date(delayedDate)
    const episodeAt = new Date(episodeDate)
    if (modify) delayed.setDate(delayed.getDate() + (episodeAt.getDay() - delayed.getDay()))
    delayed.setUTCHours(episodeAt.getUTCHours())
    delayed.setUTCMinutes(episodeAt.getUTCMinutes())
    delayed.setUTCSeconds(episodeAt.getUTCSeconds())
    return past(delayed, 0, false)
}

export function loadJSON(filePath) {
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, JSON.stringify([]))
    try {
        return JSON.parse(fs.readFileSync(filePath))
    } catch (error) {
        return []
    }
}

/** Remove absent values throughout JSON data while retaining false, zero and empty strings. */
export function omitNullish(value) {
    const present = item => item !== null && item !== undefined && (typeof item !== 'number' || Number.isFinite(item))
    if (Array.isArray(value)) return value.filter(present).map(omitNullish)
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).filter(([, item]) => present(item)).map(([key, item]) => [key, omitNullish(item)]))
    }
    return value
}

function ensureDirectoryExists(filePath) {
    const dir = path.dirname(filePath)
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
    }
}

/**
 * Checks the fetched series count against the saved schedule to detect API degradation.
 * Exits the process if the count drops below 40% of the saved schedule (critical),
 * or returns a warning string if below 75% (warning). Returns null if all is well.
 *
 * @param {Array} lists The fetched timetable entries to validate.
 * @param {Array} currentSchedule The saved schedule to compare against.
 * @returns {string|null} A warning message, or null if the count is acceptable.
 */
export function checkThreshold(lists, currentSchedule) {
    const criticalThreshold = Math.floor(currentSchedule.length * .40)
    const warnThreshold = Math.floor(currentSchedule.length * .75)
    if (currentSchedule.length > 0 && lists.length < criticalThreshold) {
        console.error(`CRITICAL: Timetable fetch returned only ${lists.length} series but the saved schedule has ${currentSchedule.length} (min expected: ${criticalThreshold}). AniList or the AnimeSchedule API may be degraded. Aborting to prevent cascade data loss.`)
        process.exit(1)
    } else if (currentSchedule.length > 0 && lists.length < warnThreshold) {
        const warning = `WARNING: Timetable fetch returned only ${lists.length} series but the saved schedule has ${currentSchedule.length} (expected at least ${warnThreshold}). AniList or the AnimeSchedule API may be partially degraded.`
        console.error(warning)
        return warning
    }
    return null
}

// /**
//  * Corrects zero episode series by adjusting episode numbers and updating feeds
//  * @param {string} type - Dub or Sub.
//  * @param {Array} mediaList - List of media to check and correct
//  * @param {Array} existingSchedule - Existing schedule to check previous zero episode status
//  * @param {Array} existingFeed - Existing feed to be checked and modified.
//  * @param {Array} changes - Array to push change messages to
//  */
// export async function correctZeroEpisodes(type, mediaList, existingSchedule, existingFeed, changes) {
//     const { hasZeroEpisode, getMediaMaxEp } = await import('./anime.js')
//     for (const _entry of mediaList) {
//         const entry = _entry?.media?.media ?? _entry
//         const foundEntry = existingSchedule?.find(media => (media?.media?.media ?? media).id === entry.id)
//         const existingEntry = foundEntry?.media?.media ?? foundEntry
//         let isZeroEpisode = existingEntry?.zeroEpisode
//         if (isZeroEpisode === undefined) {
//             console.log(`(${type}) Detected series ${entry.title.english ?? entry.title.romaji ?? entry.title.native} is missing zeroEpisode result, checking for zero episodes...`)
//             const zeroEpisodeResult = await hasZeroEpisode(entry, null)
//             isZeroEpisode = zeroEpisodeResult !== null && zeroEpisodeResult.length > 0
//             if (!isZeroEpisode && getMediaMaxEp(entry, true) >= 4) entry.zeroEpisode = false
//         }
//         if (isZeroEpisode) {
//             if (!entry.airingSchedule?.nodes?.some(node => node.episode === 0) && entry.airingSchedule?.nodes?.some(node => node.episode >= 1)) {
//                 console.log(`(${type}) Zero episode series detected for ${entry.title.english ?? entry.title.romaji ?? entry.title.native}, correcting episode numbers...`)
//                 if (_entry?.episodeNumber !== undefined) _entry.episodeNumber = _entry.episodeNumber - 1
//                 entry.airingSchedule.nodes.forEach(node => {
//                     const oldEpisode = node.episode
//                     node.episode = node.episode - 1
//                     console.log(`(${type}) Correcting ${entry.title.english ?? entry.title.romaji ?? entry.title.native} Episode ${oldEpisode} -> ${node.episode}`)
//                 })
//             }
//         }
//         if (isZeroEpisode || existingEntry?.zeroEpisode !== null) entry.zeroEpisode = isZeroEpisode ?? existingEntry?.zeroEpisode
//     }
//     let feedChanged = false
//     for (const _entry of mediaList.filter(media => (media?.media?.media ?? media).zeroEpisode)) {
//         const entry = _entry?.media?.media ?? _entry
//         const foundEntry = existingSchedule?.find(media => (media?.media?.media ?? media).id === entry.id)
//         const previousEntry = foundEntry?.media?.media ?? foundEntry
//         if (previousEntry?.zeroEpisode === undefined) {
//             const episodesToCorrect = existingFeed.filter(episode => episode.id === entry.id)
//             if (episodesToCorrect.length > 0) {
//                 const hasEpZero = episodesToCorrect.some(episode => episode.episode.aired === 0)
//                 if (!hasEpZero && episodesToCorrect.some(ep => ep.episode.aired >= 1)) {
//                     console.log(`(${type}) Correcting existing episodes feed for zero episode series: ${entry.title.english ?? entry.title.romaji ?? entry.title.native}`)
//                     episodesToCorrect.forEach(ep => {
//                         if (ep.episode.aired >= 1) {
//                             const oldEpisode = ep.episode.aired
//                             ep.episode.aired = ep.episode.aired - 1
//                             console.log(`(${type}) Corrected episode ${oldEpisode} -> ${ep.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native}`)
//                             changes.push(`(${type}) Corrected episode ${oldEpisode} -> ${ep.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native}`)
//                         }
//                     })
//                     feedChanged = true
//                 }
//             }
//         }
//     }
//     if (feedChanged) {
//         const newFeed = Object.values([...existingFeed].reduce((acc, item) => { acc[`${item.id}_${item.episode.airedAt}`] = acc[`${item.id}_${item.episode.airedAt}`] || []; acc[`${item.id}_${item.episode.airedAt}`].push(item); return acc; }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt))
//         saveJSON(path.join(`./raw/${type.toLowerCase()}-episode-feed.json`), newFeed)
//         saveJSON(path.join(`./readable/${type.toLowerCase()}-episode-feed-readable.json`), newFeed, true)
//         const lastUpdated = loadJSON(path.join('./raw/last-updated.json'))
//         const updatedAt = past(new Date(), 0, true)
//         if (type === 'Sub') lastUpdated.subbed.episodes = updatedAt
//         else lastUpdated.dubbed.episodes = updatedAt
//         saveJSON(path.join(`./raw/last-updated.json`), lastUpdated)
//         saveJSON(path.join(`./readable/last-updated-readable.json`), lastUpdated, true)
//     }
//     return mediaList
// }

export function saveJSON(filePath, data, prettyPrint = false) {
    ensureDirectoryExists(filePath)
    fs.writeFileSync(filePath, JSON.stringify(data, null, prettyPrint ? 2 : 0))
}

// /**
//  * Used to fill in missing/needed info for the episode feed, helping fix issues that can occur when updating the script.
//  * @param {String} type The type (key) to fetch and set, e.g. 'format'
//  * @param {String} feed The episode feed to modify, either sub, dub, or hentai.
//  */
// export async function updateEpisodeFeed(type, feed) {
//     const { anilistClient } = await import('./anilist.js')
//     const episodeFeed = loadJSON(path.join(`./raw/${feed}-episode-feed.json`))
//     const missingTypeIDs = Array.from(new Set(episodeFeed.filter(entry => !entry[type]).map(entry => entry.id)))
//
//     if (missingTypeIDs.length === 0) {
//         console.log(`No missing ${type}(s) detected for ${feed.includes('dub') ? 'Dubbed' : feed.includes('hentai') ? 'Hentai' : 'Subbed'} Episodes.`)
//         return episodeFeed
//     }
//
//     console.log(`Fetching ${type}(s) for IDs: ${missingTypeIDs}`)
//
//     const searchResponse = await anilistClient.searchAllIDS({ id: missingTypeIDs })
//     const updatedFeed = episodeFeed.map(entry => {
//         if (!entry[type]) {
//             const matchedMedia = searchResponse.data.Page.media.find(media => media.id === entry.id)
//             if (matchedMedia) {
//                 const { episode, ...rest } = entry
//                 return { ...rest, [type]: matchedMedia[type], episode }
//             }
//         }
//         return entry
//     }).sort((a, b) => new Date(b.episode.airedAt).getTime() - new Date(a.episode.airedAt).getTime())
//
//     saveJSON(path.join(`./raw/${feed}-episode-feed.json`), updatedFeed)
//     saveJSON(path.join(`./readable/${feed}-episode-feed-readable.json`), updatedFeed, true)
//     console.log(`${feed.includes('dub') ? 'Dubbed' : feed.includes('hentai') ? 'Hentai' : 'Subbed'} Episode feed successfully updated with missing ${type}(s).`)
// }
