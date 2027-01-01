// Simplified-Chinese presentation layer for the 音灵儿工作台 web UI.
// It translates display text and accessibility labels only. API values, form values,
// model names, job parameters, lyrics and scores remain unchanged.

const EXACT = new Map([
  ["Codex CLI is not logged in; run codex login, then retry", "Codex CLI 尚未登录，请先运行 codex login，再重试"],
  ["Could not check Codex CLI login; run codex login status", "无法检查 Codex 登录状态，请运行 codex login status"],
  ["Leave blank to use the provider default", "留空使用服务的默认模型"],
  ["Codex CLI found", "已找到 Codex CLI"], ["no Codex CLI", "未找到 Codex CLI"],
  ["voice_convert", "音色转换"],
  ["prepare", "准备音频"], ["separate", "分离人声"], ["convert", "转换音色"], ["mix", "合成歌曲"],
  ["音灵儿工作台", "音灵儿工作台"],
  ["Generate", "生成"], ["Create", "创作歌曲"], ["Cover", "参考音频改编"], ["Hum", "哼唱成歌"],
  ["Projects", "项目"], ["Library", "音乐库"], ["Settings", "设置"], ["Queue", "任务队列"],
  ["Loading…", "加载中…"], ["connecting…", "正在连接…"], ["offline", "离线"],
  ["ready", "就绪"], ["cold", "待机"], ["busy", "生成中"], ["queued", "排队中"],
  ["running", "生成中"], ["done", "已完成"], ["failed", "失败"], ["cancelled", "已取消"],
  ["available", "可用"], ["unavailable", "不可用"], ["present", "已安装"], ["missing", "缺失"],
  ["on", "开启"], ["off", "关闭"], ["Auto", "自动"], ["none", "无"], ["Random", "随机"],
  ["required", "必填"], ["optional", "可选"], ["end", "结束"], ["from", "从"], ["to", "到"],

  ["Create song", "生成歌曲"], ["Create songs", "生成歌曲"], ["Results", "生成结果"], ["Clear list", "清空列表"],
  ["Title", "标题"], ["Style", "曲风描述"], ["Lyrics", "歌词"], ["Request", "创作要求"],
  ["section tags below", "可用下方按钮插入段落"], ["Genre suggestions", "曲风建议"], ["Insert section tag", "插入歌词段落"],
  ["Optional display title", "可选：歌曲显示名称"], ["engine default", "使用引擎默认值"],
  ["Supply an ABC score (optional)", "提供 ABC 乐谱（可选）"], ["Load file", "载入文件"],
  ["Mode (chain of thought)", "创作规划模式"], ["Mode", "模式"],
  ["full", "完整编曲"], ["melody", "仅规划旋律"], ["quality", "高质量"], ["fast", "快速"], ["custom", "自定义"],
  ["Preset", "质量预设"], ["Quality", "高质量"], ["Fast", "快速"], ["Custom", "自定义"],
  ["Precision", "计算精度"], ["ODE steps 4–64", "ODE 采样步数（4–64）"], ["ODE steps", "ODE 采样步数"],
  ["LoRA adapters", "LoRA 适配器"], ["Seed", "随机种子"], ["CFG scale", "提示词遵循强度（CFG）"],
  ["Variations", "候选版本数"], ["random seeds", "每个版本使用不同随机种子"],
  ["Songs you create here appear in this column — play them as soon as they finish, then tweak and submit another take.", "生成的歌曲会显示在这里。完成后可以立即试听，也可以调整参数后继续生成新版本。"],
  ["Describe the style, write lyrics with section tags, pick a preset — results play right here.", "描述曲风、填写带段落标签的歌词并选择质量预设，生成结果会显示在右侧。"],
  ["full = plan score + arrangement, melody = plan melody only, off = no score", "完整编曲＝规划旋律、和弦与编曲；仅规划旋律＝只规划主唱旋律；关闭＝不生成乐谱。"],
  ["AI creative assistant", "AI 创作助手"], ["Refine what's already in the form", "根据当前表单内容继续修改"],
  ["Thinking…", "正在构思…"], ["Undo", "撤销"], ["Redo", "重做"], ["No changes", "没有修改"],
  ["Describe the song — genre, mood, vocals, language, tempo, length…", "描述想要的歌曲：曲风、情绪、人声、语言、速度、时长等…"],

  ["Drop an audio file", "拖入参考音频"], ["or click to choose", "或点击选择文件"], ["Choose audio file", "选择音频文件"],
  ["Cover song", "参考音频改编"], ["Create cover", "生成改编歌曲"], ["Continue recording", "续写歌曲"],
  ["Melody → full", "旋律 → 完整编曲"], ["Melody → vocal", "旋律 → 仅人声旋律"], ["Full transcription", "完整转录"],
  ["Cover the whole melody", "全程沿用参考旋律"], ["Continue from the clip", "从参考片段继续创作"],
  ["Clip", "截取片段"], ["Clip start", "片段开始时间"], ["Clip end", "片段结束时间"], ["Task", "转录方式"],
  ["Melody", "旋律使用方式"], ["Source", "参考来源"], ["defaults to the file name", "默认使用文件名"],
  ["Drop a recording", "拖入哼唱录音"], ["Record a hum", "录制哼唱"], ["Record", "开始录音"], ["Stop", "停止录音"],
  ["Continue my melody", "续写我的旋律"], ["Hum is whole melody", "哼唱作为完整旋律"], ["Ignore notes", "忽略音高"],
  ["Prosody adapter", "演唱节奏适配器"], ["Hum influence", "哼唱影响强度"], ["Create song from hum", "根据哼唱生成歌曲"],

  ["All kinds", "全部类型"], ["All presets", "全部质量"], ["Search title, style or lyrics…", "搜索标题、曲风或歌词…"],
  ["Select", "选择"], ["Uploads", "上传文件"], ["Failed and cancelled", "失败与已取消"],
  ["Play", "播放"], ["Pause", "暂停"], ["Open", "打开"], ["Delete", "删除"],
  ["Use this seed", "使用此随机种子"], ["Regenerate", "重新生成"], ["Regenerate from its score", "根据乐谱重新生成"],
  ["Download FLAC", "下载 FLAC"], ["artifacts.zip", "全部工程文件"], ["Playback controls are in the bar at the bottom.", "播放控制栏位于页面底部。"],
  ["Click to rename", "点击重命名"], ["Details", "详情"], ["Audio", "音频时长"], ["Created", "创建时间"], ["Job", "任务编号"],
  ["Timing", "耗时统计"], ["Stage", "阶段"], ["Seconds", "秒"], ["Share", "占比"], ["No timing recorded.", "没有耗时记录。"],
  ["Score", "乐谱"], ["Score (from your hum)", "乐谱（来自你的哼唱）"], ["Continued score", "续写后的乐谱"],
  ["Play score (MIDI)", "播放乐谱（MIDI）"], ["Loading sounds…", "正在加载音色…"],
  ["Style (optional edit)", "曲风描述（可修改）"], ["Regenerate from score", "根据此乐谱重新生成"],
  ["More variations", "生成更多版本"], ["Open in Create", "在创作页打开"], ["← Library", "← 返回音乐库"],
  ["Transcription (from the uploaded audio)", "转录结果（来自上传音频）"], ["Your hum (transcribed)", "你的哼唱（已转录）"],
  ["Your hum (the open score the planner continued)", "你的哼唱（作为续写开头）"],
  ["Source clip (the opening the planner continued)", "参考片段（作为续写开头）"],

  ["New project", "新建项目"], ["Project", "项目"], ["Track", "曲目"], ["Tracks", "曲目"], ["Takes", "版本"],
  ["Project name", "项目名称"], ["Track name", "曲目名称"], ["New project…", "新建项目…"], ["New track…", "新建曲目…"],
  ["No projects yet", "还没有项目"], ["No tracks yet", "还没有曲目"], ["Add track", "添加曲目"],
  ["New take", "生成新版本"], ["Add from Library", "从音乐库添加"], ["Play album", "播放整张专辑"], ["Export ZIP", "导出 ZIP"],
  ["chosen", "已选定"], ["Choose", "选定"], ["Detach", "移出曲目"], ["Note…", "备注…"], ["Note", "备注"],
  ["Thumbs up", "喜欢"], ["Thumbs down", "不喜欢"], ["Stars", "评分"], ["Not rated", "未评分"],

  ["Generation", "生成设置"], ["Default preset", "默认质量预设"], ["Memory budget", "内存上限"],
  ["Low-memory mode", "低内存模式"], ["Require AC power before running jobs", "仅在接通电源时运行生成任务"],
  ["Fast numerics", "快速数值计算"], ["Storage", "存储"], ["Appearance", "外观"], ["Theme", "主题"],
  ["Follow system", "跟随系统"], ["Light", "浅色"], ["Dark", "深色"], ["never", "永不"],
  ["Provider", "服务方式"], ["Model", "对话模型"], ["API key", "API 密钥"],
  ["Save settings", "保存设置"], ["Test", "测试"], ["Testing…", "正在测试…"], ["Clear key", "清除密钥"],
  ["Engine status", "生成引擎状态"], ["Engine", "生成引擎"], ["Memory", "内存"], ["Low-memory", "低内存模式"],
  ["Current job", "当前任务"], ["Queued", "排队数量"], ["Version", "版本"], ["Models", "模型"],
  ["Weights", "模型权重"], ["Converted", "主模型"], ["VAE", "音频解码器（VAE）"], ["Presets", "质量预设"],
  ["Server", "服务"], ["Refreshes every 5 s.", "每 5 秒自动刷新。"],

  ["Load", "加载模型"], ["Transcribe", "转录音频"], ["Plan", "编写乐谱"], ["Semantic", "生成音乐语义"],
  ["Synthesize", "合成音频"], ["Decode", "解码音频"], ["Save", "保存文件"], ["Total", "总耗时"],
  ["Waiting for worker", "正在等待生成进程"], ["Starting…", "正在启动…"], ["Cancel", "取消"], ["Dismiss", "关闭"],
  ["Previous track", "上一首"], ["Next track", "下一首"], ["Now playing", "正在播放"],
  ["Open the song page", "打开歌曲详情页"], ["Stop and hide the player", "停止并隐藏播放器"], ["Close player", "关闭播放器"],
  ["Player", "播放器"], ["Main", "主导航"], ["Engine state", "生成引擎状态"],

  ["Install the Codex CLI or add an API key in", "请安装 Codex CLI，或在"],
  ["Codex CLI not found; install Codex CLI or the Codex desktop app", "未找到 Codex CLI，请安装 Codex CLI 或 Codex 桌面应用"],
  ["no API key: add one in Settings or set ANTHROPIC_API_KEY", "未配置 API 密钥：请在设置中填写，或设置 ANTHROPIC_API_KEY"],
  ["Settings", "设置"],
  ["BF16 AR, 32 ODE steps (reference quality)", "BF16 自回归模型，32 步 ODE 采样（参考级质量，速度较慢）"],
  ["8-bit AR, 8 ODE steps (faster than realtime)", "8 位自回归模型，8 步 ODE 采样（速度快于实时）"],
  ["Pick precision (bf16/8bit/4bit) and 4-64 ODE steps", "自行选择精度（BF16/8 位/4 位）和 4–64 步 ODE 采样"],
  ["+ Add LoRA", "+ 添加 LoRA"], ["Add LoRA", "添加 LoRA"],
  ["No adapters found — drop .safetensors files into models/loras.", "尚未发现适配器。把 .safetensors 文件放入 models/loras 目录即可使用。"],
  ["No adapters — drop .safetensors files (or PEFT folders) into this directory; rescanned every 5 s.", "尚未安装适配器。把 .safetensors 文件或 PEFT 文件夹放入此目录，系统每 5 秒重新扫描一次。"],
  ["Merged into the AR / acoustic weights for this job; stack an AR adapter with a NAR one. Scale 1 = as trained.", "仅对本次任务生效：LoRA 会合并到自回归或声学模型中；可以叠加一个 AR 与一个 NAR 适配器。强度 1 表示训练时的原始强度。"],
  ["Instrumental adapter: use bare section tags ([intro], [verse]…) or [instrumental] in the lyrics — timed tags tend to overrun to the length cap; songs land around 3–5 min regardless of the plan.", "使用纯音乐适配器时，歌词栏请用普通段落标签（如 [intro]、[verse]）或 [instrumental]。带时间的标签容易生成到时长上限，歌曲通常约 3–5 分钟。"],
  ["Roll a random seed", "生成一个随机种子"], ["Roll a seed", "生成随机种子"],
  ["Let the server pick a fresh seed for every submit", "每次提交都由服务生成新的随机种子"],
  ["Random seed (instead of inheriting)", "使用随机种子（不沿用当前种子）"],
  ["Regenerate from this score", "根据此乐谱重新生成"],
  ["Regenerate keeps the lyrics and mode; variations start from a fresh random seed.", "重新生成会保留歌词与创作模式；多个候选版本会从新的随机种子开始。"],
  ["Edit the ABC below; the score re-renders as you type.", "可在下方编辑 ABC 乐谱，输入时上方乐谱会实时更新。"],
  ["▶ Play score (MIDI)", "▶ 播放乐谱（MIDI）"],
  ["Add this song to a project track as a take; rate it and choose it as the track's final take.", "把这首歌曲加入某个项目曲目，作为一个候选版本；你可以评分并选定最终版本。"],
  ["Add as a take", "添加为候选版本"],

  ["Transcribe an existing recording and re-imagine it in a new style, or continue it into a new song.", "上传一段现有录音，识别其中的旋律后用新曲风重新编曲，也可以把片段作为开头继续创作一首新歌。"],
  ["mp3, wav, flac, m4a, ogg · up to 200 MB", "支持 mp3、wav、flac、m4a、ogg，最大 200 MB"],
  ["Minutes:seconds or seconds; leave blank for the start / end of the recording. Only this part is transcribed.", "可填写“分:秒”或秒数；开始或结束留空时使用录音对应的起点或终点。只有截取的片段会被转录。"],
  ["The transcription is the complete score; the new song follows it from start to end.", "把转录结果作为完整乐谱，新歌曲从头到尾沿用这段旋律。"],
  ["Transcribe the melody, let 音灵儿 write the full arrangement. Recommended for covers.", "只识别主旋律，再由音灵儿重新编写完整伴奏。适合做全新编曲的翻唱。"],
  ["Transcribe the melody and follow it with the vocal line only.", "识别主旋律，新歌曲只让人声声部跟随该旋律。"],
  ["Transcribe the whole arrangement and follow it closely (closest to the original).", "识别完整编曲并尽量沿用，生成结果最接近参考音频。"],
  ["The upload (or the clip) is transcribed first (SheetSage2 + MERT), then the song is generated from that score — or, with Continue, grows out of it.", "系统先用 SheetSage2 与 MERT 转录上传音频或截取片段，再依据乐谱生成歌曲；选择“继续创作”时，会以该片段为开头续写。"],

  ["Hum to song", "哼唱成歌"],
  ["Hum a melody for 10–30 seconds, add a style and lyrics, get a whole song built around it.", "哼唱 10–30 秒旋律，再填写曲风和歌词，系统会围绕你的旋律创作完整歌曲。"],
  ["Drop a recording of your hum", "拖入你的哼唱录音"], ["10–30 s is plenty · mp3, wav, flac, m4a, ogg, webm", "建议 10–30 秒；支持 mp3、wav、flac、m4a、ogg、webm"],
  ["● Record", "● 开始录音"], ["Uses your microphone (allow access when asked); stops automatically after 2 minutes.", "使用麦克风录音（首次使用时需允许访问），最长 2 分钟后自动停止。"],
  ["Hum is the whole melody", "哼唱作为完整旋律"], ["Ignore the notes", "忽略哼唱音高"],
  ["The hum's notes open the score; 音灵儿 writes the rest of the song around them (the hummed phrase tends to come back as the hook).", "把哼唱旋律放在乐谱开头，再由音灵儿续写完整歌曲；哼唱片段通常会作为歌曲记忆点再次出现。"],
  ["None — score continuation only", "无——只根据转录乐谱续写"],
  ["No hum adapter in models/loras — download hum_adapter_v1_combined.safetensors to shape phrasing from the hum.", "models/loras 中没有哼唱适配器。安装 hum_adapter_v1_combined.safetensors 后，才能让哼唱的音高和节奏更直接影响演唱。"],
  ["The hum is transcribed (SheetSage2), the score is continued by the planner, and — with an adapter — its pitch and timing shape the decoder.", "系统先用 SheetSage2 转录哼唱，再由规划模型续写乐谱；安装哼唱适配器后，哼唱的音高与节奏还会进一步影响最终演唱。"],

  ["CREATE", "创作"], ["COVER", "参考音频"], ["HUM", "哼唱"], ["REGENERATE", "重新生成"],
  ["made in", "生成耗时"], ["preset", "质量"], ["seed", "种子"], ["mode", "模式"], ["▶ Play", "▶ 播放"],
  ["Albums and soundtracks: named tracks, several takes per track, one chosen take each.", "用于管理专辑和原声带：每个项目包含多条曲目，每条曲目可以保存多个候选版本并选定最终版本。"],
  ["No projects yet. Name one above, then add tracks and takes.", "还没有项目。请先在上方新建项目，再添加曲目和候选版本。"],
  ["Jobs run one at a time on the GPU.", "生成任务会依次使用 GPU 运行。"], ["Nothing queued. Create a song or make a cover.", "任务队列为空。你可以创作歌曲或用参考音频进行改编。"],

  ["Auto — off for this Mac", "自动——这台 Mac 当前关闭"], ["Auto — on for this Mac", "自动——这台 Mac 当前开启"],
  ["Off", "关闭"], ["On", "开启"], ["found", "已找到"],
  ["Auto — logged-in Codex CLI, else Anthropic API", "自动——优先使用已登录的 Codex CLI，否则使用 Anthropic API"],
  ["Off — hide the AI creative assistant box", "关闭——隐藏 AI 创作助手"],
  ["Fills the Create / Cover / Hum forms from a prompt. The CLI uses your Codex login; the API key is stored in data/app.db.", "根据自然语言自动填写创作、参考音频改编和哼唱成歌表单。CLI 使用本机 Codex 登录，无需填写密钥；API 密钥会保存在 data/app.db。"],
  ["Loads the models one at a time so a song fits in ~5.5 GiB; costs a second or two per Quality song. Auto turns it on for Macs with 24 GB or less.", "依次加载模型，使生成任务约占 5.5 GiB 内存；高质量模式每首会多花约 1–2 秒。内存不超过 24 GB 的 Mac 会自动开启。"],
  ["Runs both CFG branches in one pass and uses native BF16 attention for synthesis (about 2.5× faster synthesis on M5). Songs differ very slightly from exact mode, so a seed only reproduces a song made in the same mode.", "一次完成两条 CFG 分支，并使用原生 BF16 注意力进行合成；在 M5 上合成约快 2.5 倍。结果与精确模式会有轻微差异，因此同一随机种子只会在相同模式下复现相同歌曲。"],
  ["Auto-delete unused uploads after N days (blank = never)", "自动删除超过 N 天且未使用的上传文件（留空＝永不删除）"],
  ["Uploads no job references are removed from data/uploads at startup and after each job; uploads a queued or running job needs are never touched. Manage them under Library → Uploads.", "启动服务和每次任务完成后，会清理 data/uploads 中没有被任务引用的过期文件；排队中或生成中的任务所需文件不会被删除。可在“音乐库 → 上传文件”中管理。"],
  ["No API key is saved", "尚未保存 API 密钥"], ["API key removed", "API 密钥已清除"], ["Settings saved", "设置已保存"],
  ["No timing recorded.", "没有耗时记录。"],
  ["create", "创作"], ["cover", "参考音频"], ["hum", "哼唱"], ["regenerate", "重新生成"],
  ["Nothing queued.", "任务队列为空。"], ["Create a song", "创作歌曲"], ["make a cover", "使用参考音频改编"], ["or", "或"],
  ["pop, female vocal, upbeat", "流行乐、女声、欢快"], ["lo-fi hip hop", "低保真嘻哈"],
  ["orchestral cinematic", "电影感管弦乐"], ["indie rock, male vocal", "独立摇滚、男声"],
  ["jazz trio", "爵士三重奏"], ["edm, synth", "电子舞曲、合成器"],
  ["warm piano ballad", "温暖钢琴抒情曲"], ["city pop, groovy bass", "城市流行、律动贝斯"],
  ["— BF16 AR, 32 ODE steps (reference quality)", "— BF16 自回归模型，32 步 ODE 采样（参考级质量）"],
  ["— 8-bit AR, 8 ODE steps (faster than realtime)", "— 8 位自回归模型，8 步 ODE 采样（速度快于实时）"],
  ["— Pick precision (bf16/8bit/4bit) and 4-64 ODE steps", "— 自行选择精度（BF16/8 位/4 位）和 4–64 步 ODE 采样"],
  ["Codex CLI not found; install Codex CLI or the Codex desktop app · no API key: add one in Settings or set ANTHROPIC_API_KEY", "未找到 Codex CLI，也未配置 Anthropic API 密钥；请在设置中填写，或设置 ANTHROPIC_API_KEY"],
]);

const PATTERNS = [
  [/^Create (\d+) variations$/, "生成 $1 个候选版本"],
  [/^(\d+) of (\d+) songs$/, "$1 / $2 首歌曲"],
  [/^ready( · .*)$/, "就绪$1"], [/^busy( · .*)$/, "生成中$1"], [/^cold( · .*)$/, "待机$1"],
  [/^Engine (ready|busy|cold|offline)(.*)$/, (_, state, rest) => `生成引擎${EXACT.get(state) || state}${rest}`],
  [/^made in (.+)$/, "生成耗时 $1"], [/^(\d+) min ago$/, "$1 分钟前"], [/^(\d+) h ago$/, "$1 小时前"],
  [/^Failed and cancelled \((\d+)\)$/, "失败与已取消（$1）"], [/^Uploads \((\d+)\)$/, "上传文件（$1）"],
  [/^Auto — (on|off) for this Mac$/, (_, state) => `自动——这台 Mac 当前${state === "on" ? "开启" : "关闭"}`],
  [/^BF16 AR, 32 ODE steps \(reference quality\)$/, "BF16 自回归模型，32 步 ODE 采样（参考级质量）"],
  [/^just now$/, "刚刚"], [/^Applied: (.+)$/, "已应用：$1"],
  [/^(\d+) stars?$/, "$1 星"], [/^(\d+) of 5 stars$/, "$1 / 5 星"],
  [/^Lyrics of (.+)$/, "查看《$1》的歌词"], [/^Lyrics: (.+)$/, "歌词：$1"],
  [/^Play (.+)$/, "播放 $1"], [/^Pause (.+)$/, "暂停 $1"],
  [/^New take for (.+)$/, "为 $1 生成新版本"],
  [/^This view failed to load: (.+)$/, "页面加载失败：$1"],
  [/^Could not render score: (.+)$/, "无法显示乐谱：$1"],
  [/^Memory budget \(GiB, (.+)\)$/, "内存上限（GiB，$1）"],
  [/^MLX watchdog limit;.*$/, "这是 MLX 的内存保护上限；修改后会在下次任务时重建生成管线。普通模式峰值约 10 GiB，低内存模式约 5.5 GiB。这台 Mac 有 64 GiB 内存，最多可分配 60 GiB，预留 4 GiB 给 macOS。"],
];

export const displayBrand = value => value.replace(/yue2/gi, "音灵儿");

function translated(value) {
  if (typeof value !== "string" || !value) return value;
  // Historical test titles and engine messages can contain the former brand.
  value = displayBrand(value);
  const leading = value.match(/^\s*/)[0];
  const trailing = value.match(/\s*$/)[0];
  const core = value.slice(leading.length, value.length - trailing.length || value.length);
  if (!core) return value;
  if (EXACT.has(core)) return leading + EXACT.get(core) + trailing;
  for (const [pattern, replacement] of PATTERNS) {
    if (pattern.test(core)) return leading + core.replace(pattern, replacement) + trailing;
  }
  return value;
}

function skipText(node) {
  const el = node.parentElement;
  return !el || !!el.closest("script,style,pre,code,textarea,.mono,.lyrics-block,.score");
}

function translateNode(root) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    if (skipText(root)) return;
    const next = translated(root.nodeValue);
    if (next !== root.nodeValue) root.nodeValue = next;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    for (const attr of ["placeholder", "title", "aria-label"]) {
      if (!root.hasAttribute(attr)) continue;
      const old = root.getAttribute(attr), next = translated(old);
      if (old !== next) root.setAttribute(attr, next);
    }
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (skipText(node)) continue;
      const next = translated(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
    } else {
      for (const attr of ["placeholder", "title", "aria-label"]) {
        if (!node.hasAttribute(attr)) continue;
        const old = node.getAttribute(attr), next = translated(old);
        if (old !== next) node.setAttribute(attr, next);
      }
    }
  }
}

export function installChineseUI() {
  document.documentElement.lang = "zh-CN";
  translateNode(document.body);
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData") translateNode(mutation.target);
      else if (mutation.type === "attributes") translateNode(mutation.target);
      else for (const node of mutation.addedNodes) translateNode(node);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["placeholder", "title", "aria-label"],
  });
}
