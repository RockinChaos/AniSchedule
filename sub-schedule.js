// noinspection JSUnresolvedReference,NpmUsedModulesInstalled

import { past, loadJSON, saveJSON, omitNullish, durationMap, splitMalId } from './utils/util.js'
import path from 'path'

let updatedSubbedEpisodes = false
let updatedHentaiEpisodes = false

// update sub schedule //
export async function fetchSubSchedule() {
    const { anilistClient } = await import('./utils/anilist.js')
    const { writeFile } = await import('node:fs/promises')
    const existingSubbedSchedule = loadJSON(path.join('./raw/sub-schedule.json'))
    const changes = []

    const date = new Date()
    const seasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL']
    const years = [date.getFullYear(), date.getFullYear() - 1, date.getFullYear() - 2, date.getFullYear() - 3]
    const currentSeason = seasons[Math.floor((date.getMonth() / 12) * 4) % 4]
    const results = { data: { Page: { media: [], pageInfo: { hasNextPage: false } } } }

    // fetch series that are not currently releasing for the current season (typically not yet released).
    for (let page = 1, hasNextPage = true; hasNextPage; ++page) {
        const res = await anilistClient.search({ season: currentSeason, year: years[0], status_not: 'RELEASING', page, perPage: 50 })
        if (!res?.data && res?.errors) throw res.errors[0]
        hasNextPage = res.data.Page.pageInfo.hasNextPage
        res.data.Page.media.forEach(media => media?.airingSchedule?.nodes?.sort((a, b) => a.airingAt - b.airingAt || a.episode - b.episode))
        results.data.Page.media = results.data.Page.media.concat(res.data.Page.media)
    }

    // search each season for any currently releasing series, the duration is the current and past 5 years.
    for (let season of seasons) {
        for (let year of years) {
            for (let page = 1, hasNextPage = true; hasNextPage; ++page) {
                const res = await anilistClient.search({ season, year, status: 'RELEASING', page, perPage: 50 })
                if (!res?.data && res?.errors) throw res.errors[0]
                hasNextPage = res.data.Page.pageInfo.hasNextPage
                results.data.Page.media = results.data.Page.media.concat(res.data.Page.media)
            }
        }
   }

    // get the next years winter series if we have reached the end of the current year.
    if (currentSeason === 'FALL') {
        for (let page = 1, hasNextPage = true; hasNextPage; ++page) {
            const res = await anilistClient.search({ season: 'WINTER', year: years[0] + 1, page, perPage: 50 })
            if (!res?.data && res?.errors) throw res.errors[0]
            hasNextPage = res.data.Page.pageInfo.hasNextPage
            results.data.Page.media = results.data.Page.media.concat(res.data.Page.media)
        }
    }

    // fetch missing episodes not yet fetched airing in the next two weeks.
    const currentTime = Math.floor(date.getTime() / 1_000)
    const airingSchedule = await anilistClient.fetchAiringSchedule({ from: currentTime, to: (currentTime + 14 * 24 * 60 * 60) })
    airingSchedule.data.Page.airingSchedules.forEach(schedule => {
        if (!results.data.Page.media.some(media => media.id === schedule.media.id)) {
            results.data.Page.media.push(schedule.media)
        }
    })

    results.data.Page.media.forEach(media => media?.airingSchedule?.nodes?.sort((a, b) => a.airingAt - b.airingAt || a.episode - b.episode))
    results.data.Page.media = results.data.Page.media.filter((media, index, self) => media.airingSchedule?.nodes?.[0]?.airingAt && self.findIndex(m => m.id === media.id) === index).sort((a, b) => a.id - b.id)
	//.sort((a, b) => a.airingSchedule.nodes[0].episode - b.airingSchedule.nodes[0].episode).sort((a, b) => a.airingSchedule.nodes[0].airingAt - b.airingSchedule.nodes[0].airingAt) // probably best to retire sorting like this. It will help reduce the number of line changes in a commit, reducing complexity.

    let media = results?.data?.Page?.media
    media.forEach((a) => { if (new Date(a.airingSchedule.nodes[0].airingAt).getTime() > (new Date().getTime() / 1_000) && !(a.airingSchedule.nodes[0].episode > 1)) a.unaired = true })
    if (media?.length > 0) {
        let existingSubbedFeed = loadJSON(path.join('./raw/sub-episode-feed.json'))
        // skip zero episode checks, this causes issues. TODO: Improve accuracy.
        //media = omitNullish(await correctZeroEpisodes('Sub', media, existingSubbedSchedule, existingSubbedFeed, changes))
        media = omitNullish(media)
        console.log(`Successfully resolved ${media.length} airing, saving...`)
        await writeFile('./raw/sub-schedule.json', JSON.stringify(media))
        await writeFile('./readable/sub-schedule-readable.json', JSON.stringify(media, null, 2))
        // skip zero episode checks, this causes issues. TODO: Improve accuracy.
        // changes.push(...await updateSubFeed(false, await correctZeroEpisodes('Sub', (await anilistClient.searchAllIDS({ id: media.map((entry) => entry.id), aired: true }))?.data?.Page?.media, media, existingSubbedFeed, changes)))
        changes.push(...await updateSubFeed(false, (await anilistClient.searchAllIDS({ id: media.map((entry) => entry.id), aired: true }))?.data?.Page?.media)) // find any missing for the currently scheduled media.
        changes.push(...await findMissingEpisodes())
        existingSubbedFeed = loadJSON(path.join('./raw/sub-episode-feed.json'))
        const existingHentaiFeed = loadJSON(path.join('./raw/hentai-episode-feed.json'))
        for (const type of ['Sub', 'Hentai']) {
            let modified = false
            media.forEach(entry => {
                (type !== 'Hentai' ? existingSubbedFeed : existingHentaiFeed).filter(media => media.id === entry.id).forEach(episode => {
                    const idMal = splitMalId(entry.id, episode.episode.aired) ?? entry.idMal
                    if ((idMal && (episode.idMal !== idMal && episode.episode.aired !== 0)) || (episode.format !== entry.format) || (episode.duration !== (entry.duration ? entry.duration : durationMap[entry.format]))) {
                        changes.push(`(${type}) Updated Episode ${episode.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native} to correct its idMal, format, and duration.`)
                        console.log(`(${type}) Updated Episode ${episode.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native} to correct its idMal, format, and duration as it was found to be different than the current airing schedule.`)
                        if (idMal && episode.episode.aired !== 0) episode.idMal = idMal
                        episode.format = entry.format
                        episode.duration = entry.duration ? entry.duration : durationMap[entry.format]
                        modified = true
                    }
                })
            })
            if (modified) {
                const newFeed = Object.values([...(type !== 'Hentai' ? existingSubbedFeed : existingHentaiFeed)].reduce((acc, item) => { acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] = acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] || []; acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`].push(item); return acc }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt) || (b.id ?? b.idMal) - (a.id ?? a.idMal))
                saveJSON(path.join(`./raw/${type !== 'Hentai' ? 'sub' : 'hentai'}-episode-feed.json`), newFeed)
                saveJSON(path.join(`./readable/${type !== 'Hentai' ? 'sub' : 'hentai'}-episode-feed-readable.json`), newFeed, true)
                if (type === 'Hentai') updatedHentaiEpisodes = true
                else updatedSubbedEpisodes = true
                console.log(`(${type}) Episodes have been corrected and saved...`)
            }
        }
        const lastUpdated = loadJSON(path.join('./raw/last-updated.json'))
        const updatedAt = past(new Date(), 0, true)
        const scheduleChanged = JSON.stringify(media) !== JSON.stringify(existingSubbedSchedule)
        if (updatedHentaiEpisodes) lastUpdated.hentai.episodes = updatedAt
        if (updatedSubbedEpisodes) lastUpdated.subbed.episodes = updatedAt
        if (scheduleChanged) {
            lastUpdated.subbed.schedule = updatedAt
            console.log(`${media.length} airing series have been saved to the schedule.`)
        } else console.log(`${media.length} airing series, no changes were detected... keeping previous schedule`)
        if (updatedHentaiEpisodes || updatedSubbedEpisodes || scheduleChanged) {
            saveJSON(path.join(`./raw/last-updated.json`), lastUpdated)
            saveJSON(path.join(`./readable/last-updated-readable.json`), lastUpdated, true)
        }
    } else {
        console.error('Error: Failed to resolve the sub airing schedule, it cannot be null!')
        process.exit(1)
    }
    return changes
}

// find and add any releases not found in the fetched airingSchedule, this should rarely ever be needed... //
async function findMissingEpisodes() {
    const { anilistClient } = await import('./utils/anilist.js')
    const { getAniMappings } = await import('./utils/anime.js')
    const changes = []
    const currentTime = Math.floor(new Date().getTime() / 1_000)

    const airingSchedule = await anilistClient.fetchAiringSchedule({ from: (currentTime - 4 * 24 * 60 * 60), to: currentTime })
    const existingSubbedSchedule = loadJSON(path.join('./raw/sub-schedule.json'))
    let existingSubbedFeed = loadJSON(path.join('./raw/sub-episode-feed.json'))
    const existingHentaiFeed = loadJSON(path.join('./raw/hentai-episode-feed.json'))

    for (const type of ['Sub', 'Hentai']) {
        let missingEpisodes = []
        airingSchedule.data.Page.airingSchedules.filter((entry) => entry.media.seasonYear >= (new Date().getFullYear() - 1)).forEach((entry) => {
            if (((type !== 'Hentai' && !entry.media.genres?.includes('Hentai')) || (type === 'Hentai' && entry.media.genres?.includes('Hentai')))) {
                // Check if this is a zero episode series and correct the episode number
                let correctedEpisode = entry.episode
                if (type !== 'Hentai') { // Only check for Sub, Hentai never has zero episodes
                    if (existingSubbedSchedule?.find(media => media.id === entry.media.id)?.zeroEpisode) {
                        correctedEpisode = entry.episode - 1
                        console.log(`(Sub) Zero episode series detected for ${entry.media.title.english ?? entry.media.title.romaji ?? entry.media.title.native}, correcting episode ${entry.episode} -> ${correctedEpisode}`)
                    }
                }

                if ((entry.airingAt <= currentTime) && !(type !== 'Hentai' ? existingSubbedFeed : existingHentaiFeed).some((ep) => ep.id === entry.media.id && ep.episode.aired === correctedEpisode)) { // episode has aired and is missing from existing feed.
                    changes.push(`(${type}) Added Missing Episode ${correctedEpisode} for ${entry.media.title.english ?? entry.media.title.romaji ?? entry.media.title.native}`)
                    console.log(`(${type}) Adding Missing Episode ${correctedEpisode} for ${entry.media.title.english ?? entry.media.title.romaji ?? entry.media.title.native} to the episode feed.`)
                    const missingEpisode = {
                        id: entry.media.id,
                        ...(entry.media.idMal ? { idMal: entry.media.idMal } : {}),
                        format: entry.media.format,
                        duration: entry.media.duration ? entry.media.duration : durationMap[entry.media.format],
                        episode: {
                            aired: correctedEpisode,
                            airedAt: past(new Date(entry.airingAt * 1_000), 0, false),
                            addedAt: past(new Date(), 0, true)
                        }
                    }
                    missingEpisodes.push(missingEpisode)
                }
            }
        })
        if (missingEpisodes.length > 0) { // save the missing episodes to the existing feed.
            const newFeed = Object.values([...missingEpisodes.filter(({ id, episode }) => !(type !== 'Hentai' ? existingSubbedFeed : existingHentaiFeed).some(media => media.id === id && media.episode.aired === episode.aired)), ...(type !== 'Hentai' ? existingSubbedFeed : existingHentaiFeed)].reduce((acc, item) => { acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] = acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] || []; acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`].push(item); return acc }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt) || (b.id ?? b.idMal) - (a.id ?? a.idMal))
            saveJSON(path.join(`./raw/${type !== 'Hentai' ? 'sub' : 'hentai'}-episode-feed.json`), newFeed)
            saveJSON(path.join(`./readable/${type !== 'Hentai' ? 'sub' : 'hentai'}-episode-feed-readable.json`), newFeed, true)
            if (type === 'Sub') existingSubbedFeed = newFeed
            if (type === 'Hentai') updatedHentaiEpisodes = true
            else updatedSubbedEpisodes = true
            console.log(`Added ${missingEpisodes.length} Missing Episode(s) from the ${type} feed!`)
        } else {
            console.log(`No missing ${type} Episode(s) were found in the airing schedule.`)
        }
    }

    // Check for gap episodes in existingSubbedSchedule
    console.log('Checking for missing episodes in the episode feed based on the next scheduled episode(s)...')
    const gapEpisodes = []
    const nonHentaiSchedule = existingSubbedSchedule.filter(entry => !entry.genres?.includes('Hentai')) // Filter out Hentai since mappings RARELY has info on these.
    for (const entry of nonHentaiSchedule) {
        if (!entry.airingSchedule?.nodes?.length) continue
        const scheduledEpisodes = entry.airingSchedule.nodes.map(node => node.episode).sort((a, b) => a - b)
        const lowestScheduledEpisode = scheduledEpisodes[0]
        const feedEpisodes = existingSubbedFeed.filter(media => media.id === entry.id).map(media => media.episode.aired).sort((a, b) => a - b)
        if (feedEpisodes.length === 0) continue
        const highestFeedEpisode = feedEpisodes[feedEpisodes.length - 1]
        const previousEpisode = lowestScheduledEpisode - 1
        if (previousEpisode > 0 && !feedEpisodes.includes(previousEpisode)) {
            const missingEpisodes = []
            for (let ep = highestFeedEpisode + 1; ep < lowestScheduledEpisode; ep++) missingEpisodes.push(ep);
            if (missingEpisodes.length > 0) {
                console.log(`Found gap for ${entry.title.english ?? entry.title.romaji ?? entry.title.native} (ID: ${entry.id}): Missing episodes ${missingEpisodes.join(', ')} between ${highestFeedEpisode} and ${lowestScheduledEpisode}`)
                gapEpisodes.push({
                    id: entry.id,
                    idMal: entry.idMal,
                    title: entry.title.english ?? entry.title.romaji ?? entry.title.native,
                    format: entry.format,
                    duration: entry.duration ? entry.duration : durationMap[entry.format],
                    missingEpisodes,
                    scheduledTime: entry.airingSchedule.nodes[0].airingAt,
                    existingFeedEpisodes: existingSubbedFeed.filter(media => media.id === entry.id)
                })
            }
        }
    }

    // Fetch mappings for gap episodes and add them to the feed
    if (gapEpisodes.length > 0) {
        console.log(`Found ${gapEpisodes.length} anime with missing episodes based on the schedule, fetching mappings...`)
        let missingEpisodes = 0
        const currentDate = new Date()
        for (const gap of gapEpisodes) {
            const aniMappings = await getAniMappings({ id: gap.id, idMal: gap.idMal })
            const sortedExistingEpisodes = gap.existingFeedEpisodes.sort((a, b) => b.episode.aired - a.episode.aired)
            const highestExistingEpisode = sortedExistingEpisodes[0]
            const minAirdate = highestExistingEpisode ? new Date(highestExistingEpisode.episode.airedAt) : null
            for (const episodeNum of gap.missingEpisodes) {
                const episodeData = aniMappings.episodes?.[episodeNum.toString()]
                if (episodeData?.airdate) {
                    let airdate = new Date(episodeData.airdate)
                    const existingEpisodeOnSameDate = gap.existingFeedEpisodes.find(ep => new Date(ep.episode.airedAt).toISOString().split('T')[0] === airdate.toISOString().split('T')[0])
                    if (existingEpisodeOnSameDate) {
                        const existingDate = new Date(existingEpisodeOnSameDate.episode.airedAt)
                        airdate.setHours(existingDate.getHours(), existingDate.getMinutes(), existingDate.getSeconds())
                    } else {
                        const scheduledDate = new Date(gap.scheduledTime * 1_000)
                        airdate.setHours(scheduledDate.getHours(), scheduledDate.getMinutes(), scheduledDate.getSeconds())
                    }
                    if (minAirdate && airdate < minAirdate) {
                        console.log(`(Sub) Warning: Episode ${episodeNum} of ${gap.title} has airdate ${airdate.toISOString()} which is before the highest existing episode ${minAirdate.toISOString()}.`)
                        airdate = new Date(minAirdate)
                    }
                    if (airdate > currentDate) {
                        console.log(`(Sub) Skipping Episode ${episodeNum} for ${gap.title} as it has not aired yet (airdate: ${past(airdate, 0, false)})`)
                        continue
                    }
                    const missingEpisode = {
                        id: gap.id,
                        ...(gap.idMal ? { idMal: gap.idMal } : {}),
                        format: gap.format,
                        duration: gap.duration,
                        episode: {
                            aired: episodeNum,
                            airedAt: past(airdate, 0, false),
                            addedAt: past(new Date(), 0, true)
                        }
                    }
                    if (!existingSubbedFeed.some(ep => ep.id === gap.id && ep.episode.aired === episodeNum)) {
                        missingEpisodes++
                        existingSubbedFeed.push(missingEpisode)
                        changes.push(`(Sub) Added Missing Episode ${episodeNum} for ${gap.title} (between existing episodes)`)
                        console.log(`(Sub) Added Missing Episode ${episodeNum} for ${gap.title} with airdate ${past(airdate, 0, false)}`)
                    }
                } else console.log(`(Sub) Warning: No mappings found for episode ${episodeNum} of ${gap.title}... will try again later.`)
            }
        }

        if (missingEpisodes) {
            const updatedFeed = Object.values([...existingSubbedFeed].reduce((acc, item) => { acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] = acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] || []; acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`].push(item); return acc }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt) || (b.id ?? b.idMal) - (a.id ?? a.idMal))
            saveJSON(path.join('./raw/sub-episode-feed.json'), updatedFeed)
            saveJSON(path.join('./readable/sub-episode-feed-readable.json'), updatedFeed, true)
            updatedSubbedEpisodes = true
            console.log(`Added ${missingEpisodes} Missing Episode(s) from the Sub feed!`)
        }
    } else console.log(`No missing Sub Episode(s) were found in the episode feed.`)
    return changes
}

// update sub schedule episode feed //
export async function updateSubFeed(scheduleUpdate = false, newSchedule) {
    const changes = []
    const schedule = newSchedule ? newSchedule : loadJSON(path.join('./raw/sub-schedule.json'))
    const exactSubbedFeed = loadJSON(path.join('./raw/sub-episode-feed.json'))
    const exactHentaiFeed = loadJSON(path.join('./raw/hentai-episode-feed.json'))
    const existingSubbedFeed = structuredClone(exactSubbedFeed)
    const existingHentaiFeed = structuredClone(exactHentaiFeed)

    const newEpisodes = []
    const modifiedEpisodes = []
    const removedEpisodes = []
    const newHentaiEpisodes = []
    const modifiedHentaiEpisodes = []
    const removedHentaiEpisodes = []
    schedule.forEach(entry => {
        const hentai = entry.genres?.includes('Hentai')
        entry.airingSchedule?.nodes?.forEach(node => {
            const scheduledAiringTime = new Date(node.airingAt * 1_000)
            const existingEpisodes = [...existingSubbedFeed.filter(media => media.id === entry.id), ...existingHentaiFeed.filter(media => media.id === entry.id)]

            // Make any necessary corrections to aired episodes.
            existingEpisodes.forEach(existing => {
                if (existing.episode?.aired === node.episode) {
                    if (scheduledAiringTime.getTime() > Date.now() + 4 * 60 * 1_000) { // Retain buffered releases within four minutes of airing.
                        const feed = hentai ? existingHentaiFeed : existingSubbedFeed
                        const index = feed.findIndex(ep => ep.id === entry.id && ep.episode.aired === node.episode)
                        if (index !== -1) {
                            feed.splice(index, 1)
                            changes.push(`(${hentai ? 'Hentai' : 'Sub'}) Removed Episode ${node.episode} of ${entry.title.english ?? entry.title.romaji ?? entry.title.native} as it has been delayed`)
                            console.log(`Removed Episode ${node.episode} of ${entry.title.english ?? entry.title.romaji ?? entry.title.native} from the ${hentai ? 'Hentai' : 'Subbed'} Episode Feed as it has been delayed!`)
                            if (hentai) removedHentaiEpisodes.push(existing)
                            else removedEpisodes.push(existing)
                        }
                    } else { // Filter out any existing episode feed entries that matches any delayed episodes
                        const airedAt = new Date(existing.episode.airedAt)
                        if (Math.abs(airedAt - scheduledAiringTime) > 30 * 1_000) {
                            existing.episode.airedAt = past(scheduledAiringTime, 0, false)
                            changes.push(`(${hentai ? 'Hentai' : 'Sub'}) Modified Episode ${node.episode} of ${entry.title.english ?? entry.title.romaji ?? entry.title.native} from ${past(airedAt, 0, false)} to ${existing.episode.airedAt}`)
                            console.log(`Modified Episode ${node.episode} of ${entry.title.english ?? entry.title.romaji ?? entry.title.native} from the ${hentai ? 'Hentai' : 'Subbed'} Episode Feed with aired date from ${past(airedAt, 0, false)} to ${existing.episode.airedAt}`)
                            if (hentai) modifiedHentaiEpisodes.push(existing)
                            else modifiedEpisodes.push(existing)
                        }
                    }
                }
            })

            const newEpisode = {
                id: entry.id,
                ...(entry.idMal ? { idMal: entry.idMal } : {}),
                format: entry.format,
                duration: entry.duration ? entry.duration : durationMap[entry.format],
                episode: {
                    aired: node.episode,
                    airedAt: past(new Date(node.airingAt * 1_000), 0, false),
                    addedAt: past(new Date(), 0, true)
                }
            }

            if (!existingEpisodes.some(ep => ep.episode.aired === node.episode) && (new Date(node.airingAt * 1_000 - (scheduleUpdate ?  4 * 60 * 1_000 : 0))) <= new Date()) {
                if (hentai) newHentaiEpisodes.push(newEpisode)
                else newEpisodes.push(newEpisode)
                changes.push(`(${hentai ? 'Hentai' : 'Sub'}) Added${newSchedule ? ' Missing' : ''} Episode ${newEpisode.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native}`)
                console.log(`Adding${newSchedule ? ' Missing' : ''} Episode ${newEpisode.episode.aired} for ${entry.title.english ?? entry.title.romaji ?? entry.title.native} to the ${hentai ? 'Hentai' : 'Subbed'} Episode Feed.`)
            }
        })
    })

    const newFeed = Object.values([...newEpisodes.filter(({ id, episode }) => !existingSubbedFeed.some(media => media.id === id && media.episode.aired === episode.aired)), ...existingSubbedFeed].reduce((acc, item) => { acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] = acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] || []; acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`].push(item); return acc }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt) || (b.id ?? b.idMal) - (a.id ?? a.idMal))
    const hentaiFeed = Object.values([...newHentaiEpisodes.filter(({ id, episode }) => !existingHentaiFeed.some(media => media.id === id && media.episode.aired === episode.aired)), ...existingHentaiFeed].reduce((acc, item) => { acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] = acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`] || []; acc[`${item.id ?? item.idMal}_${item.episode.airedAt}`].push(item); return acc }, {})).map(group => group.sort((a, b) => b.episode.aired - a.episode.aired)).flat().sort((a, b) => new Date(b.episode.airedAt) - new Date(a.episode.airedAt) || (b.id ?? b.idMal) - (a.id ?? a.idMal))

    if (JSON.stringify(newFeed) !== JSON.stringify(exactSubbedFeed || {})) { // helps prevent rebase conflicts
        saveJSON(path.join('./raw/sub-episode-feed.json'), newFeed)
        saveJSON(path.join('./readable/sub-episode-feed-readable.json'), newFeed, true)
    }
    if (JSON.stringify(hentaiFeed) !== JSON.stringify(exactHentaiFeed || {})) { // helps prevent rebase conflicts
        saveJSON(path.join('./raw/hentai-episode-feed.json'), hentaiFeed)
        saveJSON(path.join('./readable/hentai-episode-feed-readable.json'), hentaiFeed, true)
    }

    if (newHentaiEpisodes.length > 0 || modifiedHentaiEpisodes.length > 0 || removedHentaiEpisodes.length > 0 || newEpisodes.length > 0 || modifiedEpisodes.length > 0 || removedEpisodes.length > 0) {
        const lastUpdated = loadJSON(path.join('./raw/last-updated.json'))
        const updatedAt = past(new Date(), 0, true)

        if (newHentaiEpisodes.length > 0 || modifiedHentaiEpisodes.length > 0 || removedHentaiEpisodes.length > 0) {
            console.log(
                `${newHentaiEpisodes.length > 0 ? `Added ${newHentaiEpisodes.length}${newSchedule ? ' Missing' : ''}` : ''}`
                + `${modifiedHentaiEpisodes.length > 0 ? `${newHentaiEpisodes.length > 0 ? ' and ' : ''}Modified ${modifiedHentaiEpisodes.length}` : ''}`
                + `${removedHentaiEpisodes.length > 0 ? `${(newHentaiEpisodes.length > 0 || modifiedHentaiEpisodes.length > 0) ? ' and ' : ''}Removed ${removedHentaiEpisodes.length}` : ''}`
                + ` episode(s) ${(modifiedHentaiEpisodes.length > 0 || removedHentaiEpisodes.length > 0) ? 'from' : 'to'} the Hentai Episodes Feed.`)
            lastUpdated.hentai.episodes = updatedAt
            console.log(`Logged a total of ${existingHentaiFeed.length + newHentaiEpisodes.length} Hentai Episodes to date.`)
        } else console.log(`No changes detected for the Hentai Episodes Feed.`)

        if (newEpisodes.length > 0 || modifiedEpisodes.length > 0 || removedEpisodes.length > 0) {
            console.log(`${newEpisodes.length > 0 ? `Added ${newEpisodes.length}${newSchedule ? ' Missing' : ''}` : ''}`
                + `${modifiedEpisodes.length > 0 ? `${newEpisodes.length > 0 ? ' and ' : ''}Modified ${modifiedEpisodes.length}` : ''}`
                + `${removedEpisodes.length > 0 ? `${(newEpisodes.length > 0 || modifiedEpisodes.length > 0) ? ' and ' : ''}Removed ${removedEpisodes.length}` : ''}`
                + ` episode(s) ${(modifiedEpisodes.length > 0 || removedEpisodes.length > 0) ? 'from' : 'to'} the Subbed Episodes Feed.`)
            lastUpdated.subbed.episodes = updatedAt
            console.log(`Logged a total of ${existingSubbedFeed.length + newEpisodes.length} Subbed Episodes to date.`)
        } else console.log(`No changes detected for the Subbed Episodes Feed.`)

      saveJSON(path.join(`./raw/last-updated.json`), lastUpdated)
      saveJSON(path.join(`./readable/last-updated-readable.json`), lastUpdated, true)
    } else console.log(`No changes detected for the Subbed or Hentai Episodes Feed.`)

    return changes
}
