const endpoint = import.meta.env.VITE_HOT_FEED_URL?.trim() || '/api/hot-feed'
export const isDemo = import.meta.env.VITE_FEED_MODE === 'demo'
export const isLocalFeed = !isDemo && endpoint === '/api/hot-feed'
export const cover = (name) => `${import.meta.env.BASE_URL}covers/${name}.jpg`

// Titles and scores are examples, not claims about current events or popularity.
const demoRows = [
  ['news', 'city', 1.26, '城市观察', '入冬前的最后一抹秋色，藏在这些城市街角', '从通勤路上的银杏，到公园里渐变的树影，一组照片记录城市入冬前的颜色。'],
  ['video', 'space', 0.96, '太空放映室', '从地面到云层之上，镜头记录火箭升空的瞬间', '从倒计时到冲上云霄，跟着镜头看看一次发射会经历哪些阶段。', '02:38'],
  ['weibo', 'outdoors', 1.38, '微博话题', '#周末去户外# 你最近拍到的风景是什么？', '山间晨雾、林中小径、草地上的动物：这个话题收集大家随手拍下的户外风景。'],
  ['video', 'coffee', 1.10, '日常研究所', '跟拍一家街角咖啡馆，听一听开门前的声音', '磨豆、擦桌、摆好菜单。用一段慢镜头看看街角店铺是怎样开始一天的。', '01:46'],
  ['weibo', 'cat', 1.25, '微博话题', '#猫咪迷惑行为# 家里到底谁在养谁？', '从抢纸箱到无视新玩具，来看看铲屎官们分享的猫咪日常。'],
  ['news', 'library', 1.02, '人文周刊', '从图书馆到社区书店，城市里的免费阅读空间', '梳理几种常见的公共阅读空间，以及出发前值得确认的开放时间和借阅规则。'],
  ['video', 'mountains', 1.34, '山野频道', '凌晨出发，只为等山脊上的第一道光', '沿着步道到达山脊，用延时摄影记录天色一点点变亮的过程。', '03:12'],
  ['weibo', 'street', 1.10, '微博话题', '#今晚抬头看天# 分享你镜头里的夜色', '有的是刚刚亮起的城市灯光，有的是被拍成剪影的树。大家在话题里分享不同地方的夜晚。'],
  ['video', 'basketball', 1.08, '球场之外', '用慢镜头拆解一次漂亮的传球配合', '从无球跑动到出手前的最后一步，逐帧观察队友是怎样为彼此腾出空间的。', '01:25'],
  ['news', 'film', 1.20, '光影编辑部', '胶片拍不完的那一卷，年轻人为什么又迷上了它？', '拍完不能立刻看、冲洗要等、每次按下快门都有成本。三位摄影爱好者谈谈自己为什么仍然喜欢胶片。'],
  ['weibo', 'forest', 1.19, '微博话题', '#给耳朵放个假# 听一听树林里的声音', '风吹树叶、脚踩落叶，还有偶尔的鸟叫。这个话题征集没有配乐的自然录音。'],
  ['news', 'train', 1.27, '旅行周刊', '火车旅行不只看终点：如何挑一段风景好的路线', '挑选靠窗座位、留意日落方向、给换乘留出时间。一份从车窗风景出发的旅行清单。'],
  ['video', 'ocean', 1.12, '慢游计划', '追着日落走，把黄昏的十分钟留在镜头里', '镜头从亮处转向地平线，记录落日到夜幕之间很容易被错过的几分钟。', '02:09'],
  ['news', 'computer', 1.31, '科技视界', '一张芯片照片里，能看出哪些门道？', '从封装到电路板，解释几个在消费电子新闻里经常出现、却容易混淆的概念。'],
  ['news', 'museum', 1.17, '展览手记', '看展不必赶场：给第一次逛展的人一份小指南', '怎样查预约、看展签和选择停留时间？这份清单适合想慢慢看完一场展览的人。'],
  ['video', 'cycling', 1.10, '两轮日记', '从街道骑到城外，记录一段不用赶时间的骑行', '不拼速度，也不记录排名，看看骑行路线沿途的小店、绿道与休息点。', '04:02'],
  ['weibo', 'food', 1.24, '微博话题', '#一人食也要好好吃# 晒出今晚的餐桌', '收集工作日也能完成的小份料理，以及独自吃饭时愿意重复做的菜单。'],
  ['video', 'music', 1.33, '现场收音机', '从调音到灯光亮起，一场小型演出是怎样开场的', '用后台视角记录乐器准备、试音以及演出开场前的最后几分钟。', '03:28'],
  ['news', 'moon', 1.10, '科普笔记', '第一次观星，先学会看方向还是先买望远镜？', '从选一片够暗的天空开始。了解月相、光污染和肉眼观测这三个入门概念。'],
  ['weibo', 'sneakers', 1.26, '微博话题', '#每天多走一点# 一双鞋走过的路线', '有人走熟悉的河边，有人专门绕开主路：分享那些愿意走第二遍的路线。'],
  ['weibo', 'reading', 1.02, '微博话题', '#最近读完的一页# 想把哪句话留给下个月？', '不必晒完整书单，分享一页读完还想再看一眼的文字，也说说它为什么让你停下来。'],
  ['video', 'coast', 1.29, '自然放映厅', '沿着海岸线走一公里，看看潮水带来了什么', '从石滩走到岸边，观察退潮后显露的小水洼、贝壳和岩石纹理。', '02:51'],
  ['weibo', 'dog', 1.14, '微博话题', '#遛狗遇见的朋友# 毛孩子的社交时间', '牵绳出门后，散步途中最让人记住的时刻是什么？话题收集人与狗的街头偶遇。'],
  ['news', 'building', 1.22, '城市观察', '站在老楼和玻璃幕墙之间，读懂一条街的变化', '从建筑材料、店招与街道尺度观察街区变化，试着给日常经过的地方做一张笔记。'],
]

const demoItems = demoRows.map(([type, image, ratio, source, title, summary, duration], index) => ({
  id: `demo-${index + 1}`,
  type,
  image: cover(image),
  ratio,
  source,
  title,
  summary,
  duration,
  heat: 986000 - index * 27600,
}))

export function safeLink(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const url = new URL(value, window.location.href)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

function chinaMonth(value) {
  if (!value) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date(value))
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  return year && month ? `${year}-${month}` : ''
}

function normalizeItem(item, type = 'all') {
  if (!item || typeof item.id !== 'string' || !item.id.trim() || typeof item.title !== 'string' || !item.title.trim()
    || !['news', 'video', 'weibo', 'message'].includes(item.type) || (type !== 'all' && item.type !== type)) {
    throw new Error('热榜条目缺少有效的 ID、标题或分类')
  }
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    image: safeLink(item.image),
    images: Array.isArray(item.images) ? item.images.map(safeLink).filter(Boolean) : [],
    ratio: Number.isFinite(item.ratio) && item.ratio > 0 ? Math.min(2, Math.max(0.65, item.ratio)) : 1.2,
    source: typeof item.source === 'string' && item.source.trim() ? item.source : '来源未标注',
    heat: Number.isFinite(item.heat) && item.heat >= 0 ? item.heat : null,
    duration: typeof item.duration === 'string' ? item.duration : '',
    summary: typeof item.summary === 'string' ? item.summary : '',
    url: safeLink(item.url),
    videoUrl: safeLink(item.videoUrl),
    content: typeof item.content === 'string' ? item.content : '',
    contentScope: item.contentScope,
    publishedAt: item.publishedAt,
    aiGenerated: Boolean(item.ai),
  }
}

let staticFeedPromise
async function fetchStaticFeed(signal) {
  if (!staticFeedPromise) {
    const url = new URL(`${import.meta.env.BASE_URL}hot-feed.json`, document.baseURI)
    staticFeedPromise = fetch(url, { signal, headers: { Accept: 'application/json' } })
      .then((response) => {
        if (!response.ok) throw new Error(`静态热榜请求失败：${response.status}`)
        return response.json()
      })
      .then((data) => {
        if (!Array.isArray(data?.items)) throw new Error('静态热榜文件格式不正确')
        return data
      })
      .catch((error) => {
        staticFeedPromise = null
        throw error
      })
  }
  return staticFeedPromise
}

async function fetchStaticPage({ month, type, cursor, signal }) {
  const data = await fetchStaticFeed(signal)
  const filtered = data.items
    .filter((item) => (type === 'all' || item.type === type)
      && chinaMonth(item.publishedAt || item.firstSeenAt) === month)
    .map((item) => normalizeItem(item, type))
  const start = Number(cursor ?? 0)
  const end = start + 10
  return { items: filtered.slice(start, end), nextCursor: end < filtered.length ? String(end) : null }
}

export async function fetchFeed({ month, type, cursor, signal }) {
  if (isDemo) {
    const filtered = type === 'all' ? demoItems : demoItems.filter((item) => item.type === type)
    const start = Number(cursor ?? 0)
    const end = start + (type === 'all' ? 10 : 6)
    return { items: filtered.slice(start, end), nextCursor: end < filtered.length ? String(end) : null }
  }
  if (import.meta.env.VITE_FEED_MODE === 'static') return fetchStaticPage({ month, type, cursor, signal })

  const url = new URL(endpoint, window.location.href)
  url.searchParams.set('month', month)
  url.searchParams.set('type', type)
  url.searchParams.set('limit', '10')
  if (cursor !== null) url.searchParams.set('cursor', cursor)
  else url.searchParams.delete('cursor')

  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`热榜接口请求失败：${response.status}`)
  const data = await response.json()
  if (!Array.isArray(data?.items) || !(data.nextCursor === null || typeof data.nextCursor === 'string')) {
    throw new Error('热榜接口返回格式不正确')
  }
  return { items: data.items.map((item) => normalizeItem(item, type)), nextCursor: data.nextCursor }
}
