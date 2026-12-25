# 热浪 HOTWAVE：媒体采集智能体 + Vue 3 瀑布流

在本机运行的内容聚合服务：启动时采集一次，默认每个整点再次采集；提取来源提供的文字、图片和视频地址，去重后写入本地 JSON。Vue 3 网站通过分页 API 读取这些内容。AI 摘要/主题/标签为可选增强，默认关闭。

**边界**：这不是“所有国内媒体”的通用爬虫。内置 4 个当前可公开访问的数据源，以及微博、抖音的授权 JSON 接口模板。公开可访问不等于获得全文、图片或视频的转载许可；公开上线前应核实数据源服务条款、转载/展示授权及 robots 规则。不会绕过登录、付费墙、签名、DRM 或反爬限制。

## 快速启动

需要 **Node.js 22.12+**，推荐 Node.js 24 LTS。

```bash
npm install

# 可选：复制 .env.agent.example 为 .env.agent 修改后端配置
# 默认无需模型密钥即可运行基础采集
npm run collect     # 采集一次，退出；不会启动定时器
npm run agent       # 采集服务 + 只读 API，默认 http://127.0.0.1:3001
```

开发页面在另一个终端启动：

```bash
npm run dev
```

打开 Vite 输出的地址，通常为 http://localhost:5173 。开发服务器自动将 /api 代理到 127.0.0.1:3001。默认展示真实采集数据，不会在失败时偷偷切换到示例。

生产运行：

```bash
npm run build
npm start
```

打开 http://127.0.0.1:3001 ，同一个进程提供 dist 静态网站、API 和每小时采集任务。如果服务已经在运行，不要再启动第二个同端口进程。

## 已接入数据源

配置文件：**server/sources.json**，更改后下一轮自动重新读取，无需改代码。

| 来源 | 适配器 | 默认内容 | 限制 |
| --- | --- | --- | --- |
| 中国新闻网 | RSS + 正文页 | 最新新闻、源 RSS 文字、部分正文及图片 | 每轮25条，最多8个正文请求 |
| IT之家 | RSS | 科技新闻、RSS 内文字与图片 | 每轮25条，无额外正文请求 |
| 央视网·短新闻 | CCTV JSON + 公开播放元数据 | 短片标题、简介、封面、时长、视频页面、源站提供的MP4/HLS地址 | 每轮25条及最多25个播放元数据请求；尊重公开/预览/版权限制标识 |
| 今日头条·热榜 | Toutiao JSON | 热点标题、来源热度、榜单名次、话题链接及源提供的图片 | 每轮30条；通常只有标题，不是正文 |
| 微博 | 通用授权 JSON | 消息、热搜、文字和媒体地址 | 默认关闭，需你提供可用/已授权接口 |
| 抖音 | 通用授权 JSON | 短视频文字、图片和视频链接 | 默认关闭，需你提供可用/已授权接口 |

这些是公开网页背后的接口/RSS，不保证长期稳定，也不是本项目获得的商业 API 授权。失效会写入数据源状态，并保留之前成功采集的内容。微博公开热搜在开发环境返回拒绝访问，因此不将其作为“已接入”来源。人民网 RSS 在检查时过旧，也未默认启用。

**排序**：默认按发布时间降序；没有可靠发布时间的热点，使用首次观察时间，publishedAt 仍保存为 null。按北京时间筛选月份。不同平台的热度不可直接比较，heat 只在来源提供时保存，heatScope 为 source-only；未构造“全网最热”或虚假热度。

## 本地 JSON

```text
data/
  content.json             最新完整内容库（网站读取入口）
  snapshots/<版本UUID>.json 每轮不可变内容快照，保证跨小时分页稳定
  runs/<版本UUID>.json      每轮采集日志、源状态及AI处理报告
  collector.lock           仅任务执行期间存在，阻止并发写入
```

- JSON 文件使用 UTF-8，先写同目录临时文件并同步，再重命名，避免读到半写入内容。
- URL/来源的稳定 ID 用于增量去重；同一内容再次出现会更新，保留 firstSeenAt。不同媒体的转载保留来源；API 对相同规范化 URL 再去重，不按相似标题武断合并新闻。
- 来源失败保留旧内容；坏 JSON 不会被静默重置。单个正文提取失败会回退为源列表提供的文字。
- **媒体只保存 URL，不下载视频或图片文件**。签名链接可能过期，源站也可能限制防盗链或跨域。无图片的内容使用前端占位，无播放直链的视频跳转原页面。
- 不执行网页脚本、不加载网页播放器，不将视频 GUID 冒充视频地址。
- 不自动删除历史数据。整份快照会随积累增加磁盘占用，生产需安排备份与保留策略；删除旧快照会令使用它的旧分页游标失效，前端可点“刷新列表”。

条目字段示意（示意值，不是假装采集到的新闻）：

```json
{
  "id": "source-稳定摘要",
  "sourceId": "cctv",
  "source": "央视网·短新闻",
  "type": "video",
  "title": "来源标题",
  "url": "https://publisher.example/article",
  "image": "https://publisher.example/cover.jpg",
  "images": ["https://publisher.example/cover.jpg"],
  "videoPageUrl": "https://publisher.example/article",
  "videoUrl": "",
  "videoUrls": [],
  "content": "来源正文或简介，不包含HTML脚本",
  "contentScope": "feed",
  "summary": "来源文字的简短摘录",
  "duration": "00:02:10",
  "ratio": 1.2,
  "heat": null,
  "heatScope": null,
  "sourceRank": null,
  "publishedAt": "2026-11-11T04:00:00.000Z",
  "firstSeenAt": "2026-11-11T05:00:00.000Z",
  "lastSeenAt": "2026-11-11T06:00:00.000Z"
}
```

contentScope 为 article（指定正文容器）、feed（RSS/API提供的文字）或 headline（只有标题级数据）。不承诺每条都有全文、配图或播放直链。AI 开启后，补充 ai 对象，原始 content 与来源字段不被 AI 覆盖。

## 开启 AI 增强

复制 .env.agent.example 为 **.env.agent**，设置：

```dotenv
AGENT_AI_ENABLED=true
AGENT_AI_MAX_ITEMS=10
ANTHROPIC_API_KEY=你的服务端密钥
```

也可使用官方 SDK 支持的本机登录凭据。不要把密钥交给前端，也不要设置为 VITE_ 变量。

- 使用官方 @anthropic-ai/sdk、模型 claude-opus-5-5，流式请求 + 结构化 JSON 输出，生成摘要、主题和标签。
- **开启即表示允许将采集标题/文字发送给 Anthropic，产生 API 费用**；首次开发验证未调用付费模型。每轮最多处理10条待处理/有变化的内容，可配置1～100条；失败后本轮停止AI增强，基础采集仍落盘。
- 默认开启服务端 refusal fallback（fallbacks: default）；被策略拒绝时可能由服务端备用模型处理，并产生相应费用，ai.model/usage/fallbackUsed 记录实际信息。
- 按标题+正文哈希缓存 AI 结果，不重复处理相同文字。
- 单条AI输入上限48000字节，超限明确记为AI失败、保留原文，不会偷偷截断后声称读完全文。每次输出上限4096 tokens、超时60秒，不自动重试付费请求。
- 不让模型编造正文、热度或媒体URL，也不向模型开放抓取/写文件工具；网页中的指令只作为不可信内容。页面明确标注 AI 摘要，以源站原文为准。
- 这是一条有界的采集→清洗→可选AI整理→存储工作流，不是可任意执行命令的通用自主智能体。

## 扩展媒体/API

新增 RSS：在 sources.json 复制一个 rss 条目，配置 id/name/url/type。需要正文时配置精确的 detailHosts 和 contentSelector。默认网络层只允许所配主机的 HTTP(S) 标准端口，拒绝私网地址、跨白名单重定向、凭据URL、超限响应；使用校验后固定的 DNS 地址。源配置是可信管理员配置，**不要提供公开写配置的 API**。

微博/抖音或其他授权 JSON 源：

1. 在 .env.agent 设置 WEIBO_FEED_URL/WEIBO_FEED_TOKEN 或 DOUYIN_FEED_URL/DOUYIN_FEED_TOKEN。
2. 在 sources.json 将对应 enabled 改为 true。
3. 接口返回以下统一格式。token 如配置，会在请求同源时以 Authorization: Bearer 发送，不写入内容库。

```json
{
  "items": [
    {
      "title": "真实内容标题",
      "url": "https://platform.example/original",
      "type": "weibo",
      "publishedAt": "2026-11-11T12:00:00+08:00",
      "content": "授权接口提供的文字或HTML",
      "images": ["https://platform.example/image.jpg"],
      "videoUrl": "https://platform.example/video.mp4",
      "duration": "00:01:30",
      "heat": 12345
    }
  ]
}
```

必填 title/url；type 支持 news/video/weibo/message，缺省用配置的 type；其他字段可缺省。每轮读取接口返回的前 maxItems 条，**不自动遍历上游全部历史分页**。需要更多覆盖时，应提供按更新时间/热度返回的数据源或新增专用适配器。

## API 与前端

```http
GET /api/hot-feed?month=2026-11&type=all&limit=10
GET /api/hot-feed?month=2026-11&type=video&limit=10&cursor=不透明游标
GET /api/agent/status
```

分页返回 items、nextCursor、version、updatedAt、total、order。最后一页 nextCursor 为 null；后续页固定同一快照，刷新列表才读取最新快照。游标绑定月份、分类和页大小，不能混用。状态接口提供各源成功/失败/关闭状态、AI状态、下一轮时间。接口只读，不支持从网页触发收费任务。

前端保留五列最短列瀑布流、懒加载、滚动分页、分类、详情及移动端适配，并新增“消息”分类、采集状态和刷新列表。详情可查看采集文字及源提供的可播放视频。状态每60秒刷新，不会强行打乱正在浏览的分页内容。

如需原始示例页面，在 .env.local 设置 VITE_FEED_MODE=demo。VITE_HOT_FEED_URL 可替换为自己的同格式聚合接口。

## 每小时与持久运行

- npm run agent / npm start **启动时立即采集一次，之后按整点调度**。调整 AGENT_INTERVAL_MINUTES 可改变间隔。慢任务未完成时跳过相撞的时点，避免重叠。
- 需要进程持续运行且电脑保持开机联网；结束进程、关机或休眠期间不能采集，恢复后不会自动补抓漏掉的所有小时。
- IDE 后台进程不等于安装了系统服务。需要关闭终端/重启后继续运行时，使用 Windows 任务计划程序、systemd 或自己的进程管理器。项目不擅自创建系统任务。
- Windows 可在“任务计划程序”创建任务：程序选 Node.js 的 node.exe，参数填 `"D:\_work\my_project\server\index.js" --once`，起始于项目目录，触发器设置每1小时重复、持续无限期；同时选择“不启动新实例”。实际路径按本机调整。单次计划任务只负责更新JSON，网站/API另需常驻 npm start；也可改用登录/启动时常驻 npm start，**不要同时安排两套重复采集任务**。
- 若异常断电遗留 collector.lock：先停止所有采集进程，检查锁文件中的 PID、确认无进程使用后，手动删除该锁再重启。不要在任务运行时删锁。
- AGENT_PORT 默认3001；改动后须同步修改 vite.config.js 的代理目标。服务默认仅绑定127.0.0.1，远程部署使用反向代理与合适的安全/访问策略，不要直接暴露配置和 data 文件夹。

## 测试

```bash
npm test
npm run build
```

测试使用临时目录和模拟源，不访问媒体或收费模型。覆盖 RSS/Atom/JSON、图片/视频/正文提取、时间解析、去重、失败保留、互斥锁、坏JSON保护、快照分页、私网拦截、AI缓存/异常及HTTP接口。真实网络测试另用 npm run collect。

## 目录

```text
server/
  index.js       服务入口与定时器
  config.js      服务端配置
  sources.json   数据源列表
  network.js     限域、超时、大小限制、重试与私网防护
  extract.js     RSS/JSON/HTML清洗与字段标准化
  collector.js   采集流水线、增量合并与报告
  ai.js          可选AI摘要/分类
  store.js       原子JSON、快照与文件锁
  http.js        分页API、状态与生产静态文件
src/             Vue 3 页面与瀑布流
  tests/         离线自动化测试
```

原始示例/头图摄影来自 [Unsplash](https://unsplash.com)，遵循 [Unsplash License](https://unsplash.com/license)，不代表真实事件现场。真实新闻配图由源站提供，其版权归原权利方；不应用示例摄影替代真实新闻配图。图标来自 lucide-vue-next（ISC）。
