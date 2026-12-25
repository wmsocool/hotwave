import { createHash } from 'node:crypto'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { load } from 'cheerio'

export const hash = (value) => createHash('sha256').update(value).digest('hex')
const array = (value) => value == null ? [] : Array.isArray(value) ? value : [value]
const scalar = (value) => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : value?.['#text'] || ''

export function safeUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const url = new URL(value.trim(), base)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

export function plainText(html) {
  const $ = load(String(html || ''))
  $('script, style, noscript, iframe, form').remove()
  $('br').replaceWith('\n')
  $('p, div, li').append('\n')
  return $.root().text().replace(/[\t\r ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function mediaFromHtml(html, base) {
  const $ = load(String(html || ''))
  const srcsetFirst = (value) => String(value || '').split(',')[0]?.trim().split(/\s+/)[0] || ''
  const images = [
    $('meta[property="og:image"], meta[name="twitter:image"]').toArray().map((el) => $(el).attr('content')),
    $('img').toArray().map((el) => $(el).attr('data-src') || $(el).attr('data-original') || $(el).attr('data-lazy-src') || $(el).attr('src') || srcsetFirst($(el).attr('srcset'))),
  ].flat().map((value) => safeUrl(value, base)).filter(Boolean)
  const videos = [
    $('meta[property="og:video"], meta[property="og:video:url"], meta[name="twitter:player:stream"]').toArray().map((el) => $(el).attr('content')),
    $('video[src], video source[src]').toArray().map((el) => $(el).attr('src')),
  ].flat().map((value) => safeUrl(value, base)).filter(Boolean)
  const firstImage = $('img').first()
  const width = Number(firstImage.attr('width') || firstImage.attr('w'))
  const height = Number(firstImage.attr('height') || firstImage.attr('h'))
  return { images: [...new Set(images)], videos: [...new Set(videos)], ratio: width > 0 && height > 0 ? width / height : null }
}

export function parseDate(value) {
  if (!value) return null
  if (typeof value === 'number') value = value < 1e12 ? value * 1000 : value
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?$/.test(value)) {
    value = value.replace(' ', 'T') + '+08:00'
  }
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function canonicalUrl(input) {
  const url = new URL(input)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|spm|from|log_pb|rank|enter_from|source)$/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.href
}

export function normalize(row, source, at = new Date().toISOString()) {
  const url = safeUrl(row.url, source.url)
  const title = plainText(row.title)
  if (!url || !title) throw new Error('Entry requires a title and an HTTP(S) source URL')
  const media = mediaFromHtml(row.content || '', url)
  const images = [...new Set([...array(row.images), row.image, ...media.images].map((v) => safeUrl(v, url)).filter(Boolean))]
  const videos = [...new Set([...array(row.videoUrls), row.videoUrl, ...media.videos].map((v) => safeUrl(v, url)).filter(Boolean))]
  const content = plainText(row.content || row.summary || '')
  const type = ['news', 'video', 'weibo', 'message'].includes(row.type) ? row.type : source.type
  const heat = typeof row.heat === 'number' ? row.heat : Number(row.heat)
  const ratio = row.ratio || media.ratio
  return {
    id: `${source.id}-${hash(canonicalUrl(url)).slice(0, 24)}`,
    sourceId: source.id, source: source.name, type, title, url,
    image: images[0] || '', images, videoUrl: videos[0] || '', videoUrls: videos,
    videoPageUrl: type === 'video' ? url : '',
    sourceMediaId: typeof row.sourceMediaId === 'string' ? row.sourceMediaId : '',
    playbackCheckedAt: row.playbackCheckedAt || null,
    playbackAccess: row.playbackAccess || null,
    content, contentScope: row.contentScope || 'feed',
    summary: plainText(row.summary || content).slice(0, 400),
    duration: String(row.duration || ''),
    ratio: Number.isFinite(ratio) && ratio > 0 ? Math.max(0.65, Math.min(2, ratio)) : 1.2,
    heat: row.heat != null && row.heat !== '' && Number.isFinite(heat) && heat >= 0 ? heat : null,
    heatScope: row.heat != null ? 'source-only' : null,
    sourceRank: Number.isInteger(row.sourceRank) ? row.sourceRank : null,
    publishedAt: parseDate(row.publishedAt),
    firstSeenAt: at, lastSeenAt: at,
  }
}

export function parseRss(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('XML DTD/entities are not accepted')
  if (XMLValidator.validate(text) !== true) throw new Error('Invalid RSS XML')
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, processEntities: true }).parse(text)
  if (!doc.rss?.channel && !doc.feed) throw new Error('Response is not RSS or Atom')
  return array(doc.rss?.channel?.item || doc.feed?.entry).map((item) => {
    const html = scalar(item['content:encoded']) || scalar(item.content) || scalar(item.description) || scalar(item.summary)
    const links = array(item.link)
    const link = links.find((v) => typeof v === 'string' || !v['@_rel'] || v['@_rel'] === 'alternate')
    const group = item['media:group'] || {}
    const attachments = array(item.enclosure).concat(array(item['media:content']), array(group['media:content']))
    const thumbnails = array(item['media:thumbnail']).concat(array(group['media:thumbnail']))
    const mediaUrl = (value) => typeof value === 'string' ? value : value?.['@_url']
    const mediaType = (value) => typeof value === 'string' ? '' : value?.['@_type'] || ''
    const thumbnail = thumbnails[0]
    const imageAttachments = attachments.filter((value) => /^image\//.test(mediaType(value)) || /\.(?:avif|gif|jpe?g|png|webp)(?:\?|$)/i.test(mediaUrl(value) || ''))
    const videoAttachments = attachments.filter((value) => /^video\//.test(mediaType(value)) || /\.(?:m3u8|mp4|m4v|mov|webm)(?:\?|$)/i.test(mediaUrl(value) || ''))
    return {
      title: scalar(item.title), url: typeof link === 'string' ? link : link?.['@_href'],
      content: html, publishedAt: scalar(item.pubDate || item.published || item.updated || item['dc:date']),
      images: [mediaUrl(thumbnail), ...imageAttachments.map(mediaUrl)],
      videoUrls: videoAttachments.map(mediaUrl),
    }
  })
}

export function parseSource(text, source) {
  if (source.adapter === 'rss') return parseRss(text)
  const data = JSON.parse(text)
  if (source.adapter === 'cctv') {
    if (!Array.isArray(data.data?.list)) throw new Error('CCTV response has no video list')
    return data.data.list.map((v) => ({
      title: v.title, url: v.url, image: v.image, content: v.brief, duration: v.length,
      publishedAt: v.time, type: 'video',
      // guid is not a playback URL; do not manufacture a video stream from it.
      sourceMediaId: v.guid,
      videoUrl: v.videoUrl || '',
    }))
  }
  if (source.adapter === 'toutiao') {
    if (!Array.isArray(data.data)) throw new Error('Toutiao response has no list')
    return data.data.map((v, index) => ({
      title: v.Title, url: v.Url, image: v.Image?.url || v.Image?.url_list?.[0]?.url || '',
      ratio: v.Image?.width > 0 && v.Image?.height > 0 ? v.Image.width / v.Image.height : null,
      content: v.Abstract || '', contentScope: 'headline', heat: v.HotValue, sourceRank: index + 1,
      // A hot-board observation is not an article publication timestamp.
      publishedAt: null,
    }))
  }
  if (!Array.isArray(data.items)) throw new Error('Authorized JSON feed must return { items: [...] }')
  return data.items
}

export function parseCctvPlayback(text) {
  const data = JSON.parse(text)
  if (data.ack !== 'yes') throw new Error('Playback metadata unavailable')
  // Respect the player's published access flags. No DRM/signature circumvention.
  if (String(data.public) !== '1' || String(data.play) !== '1' || String(data.is_preview) !== '0'
    || String(data.is_protected) !== '0' || String(data.is_invalid_copyright) !== '0') {
    return { videoUrl: '', videoUrls: [], playbackAccess: 'restricted' }
  }
  const chapters = array(data.video?.chapters)
  const mp4 = chapters.length === 1 ? safeUrl(chapters[0].url) : ''
  const hls = safeUrl(data.hls_url)
  return { videoUrl: mp4 || hls, videoUrls: [...new Set([mp4, hls].filter(Boolean))], playbackAccess: 'public' }
}

export function extractArticle(html, url, selector) {
  const $ = load(html)
  $('script, style, nav, footer, form, iframe, .ad, .advertisement').remove()
  const body = $(selector || 'article').first()
  if (!body.length) throw new Error('Article body not found')
  const content = body.html() || ''
  const media = mediaFromHtml(content, url)
  const image = safeUrl($('meta[property="og:image"]').attr('content'), url)
  return { content, images: image ? [image, ...media.images] : media.images, videoUrls: media.videos, contentScope: 'article' }
}
