# 音灵儿工作台

在 Apple Silicon Mac 上用歌词、曲风描述或一段哼唱创作歌曲。音灵儿使用 **YuE2-3B** 和 **MLX / Metal** 在本机推理，输出 48 kHz 立体声 FLAC，支持导出 MP3。

**选配置时先看这三项。** 建议至少 **16 GB 统一内存**，经常创作推荐 **32 GB 或以上**。默认安装的核心权重约 **10.45 GB**。本仓库的推理引擎只支持 Apple Silicon，无需独立显卡。

[安装与启动](#安装与启动) · [模型清单](#模型清单) · [本地实测](#本地实测) · [使用手册](docs/README.md) · [English technical guide](README.en.md)

![音灵儿工作台的玻璃耳机主视觉](yue2_studio/static/studio.png)

## 多少显存或统一内存能跑

苹果芯片上的 CPU 和 GPU 共享统一内存，选购 Mac 时直接看整机内存。当前版本没有 Windows、Linux 或 NVIDIA CUDA 推理后端，不能把下面的数据换算为独立显卡的最低显存。Intel Mac 和 Rosetta 环境也不支持。

| Mac 统一内存 | 建议用法 |
| --- | --- |
| 8 GB | 低于上游建议配置，不建议作为本项目的运行设备 |
| 16 GB | 建议的入门配置。先用快速模式，保持低内存模式为自动，关闭其他占用大量内存的应用 |
| 24 GB | 默认仍会启用低内存模式。可尝试高质量生成，并观察系统内存压力 |
| 32 GB 及以上 | 日常创作推荐。默认预算下一般使用常规模式，适合反复编曲和生成多个候选版本 |
| 64 GB | 已在 M5 Pro 上完成高质量整曲生成，见下方实测 |

[上游工作台记录](https://github.com/ianiv/YuE2#requirements)和[引擎说明](https://github.com/ianiv/mlx-Yue/blob/1332b148bf5588c357a14323a03c9b9e9f2b2737/README.md)给出的约 3 分钟歌曲、8 位 AR 参考峰值为常规模式约 **10.2 GiB**，低内存模式约 **5.3 GiB**。这是生成进程的参考占用，整机还要给 macOS、浏览器和其他应用留出空间。BF16、长曲、附加适配器和换声的占用可能不同。

- **快速**使用 8 位 AR 和 8 步声学生成，适合先听旋律。**高质量**使用 BF16 AR 和 32 步声学生成。
- **低内存模式**分阶段加载模型，降低同时驻留的权重占用。[当前配置](yue2_studio/config.py)在整机内存不超过 24 GiB 或预算低于 14 GiB 时自动启用。
- **内存预算**是进程保护阈值。默认取 24 GiB 和整机内存减 4 GiB 中较小的值，最低可设 6 GiB。例如 16 GB Mac 默认预算为 12 GiB。6 GiB 不是整机最低配置。

## 模型清单

[原始模型 YuE2-3B](https://huggingface.co/m-a-p/YuE2-3B) 约有 30 亿参数。安装脚本下载 [MLX 转换版](https://huggingface.co/vanch007/mlx-Yue2-3B)，无需另下原始权重。表中按本地权重文件字节数计算，磁盘容量采用十进制 GB，1 GB = 10⁹ 字节。

| 模型或文件 | 功能 | 约占磁盘 |
| --- | --- | ---: |
| `ar-8bit.safetensors` | 快速模式，规划乐谱并生成音乐令牌 | 2.66 GB |
| `ar-bf16.safetensors` | 高质量模式的自回归模型 | 4.33 GB |
| `nar-bf16.safetensors` | 两种模式共用的声学模型 | 2.93 GB |
| [YuE2-VAE](https://huggingface.co/m-a-p/YuE2-Vae) | 将声学表示解码为立体声音频 | 0.53 GB |
| [SheetSage2](https://huggingface.co/m-a-p/SheetSage2) | 参考音频、哼唱转录 | 0.23 GB |
| [MERT-v2-FullSong](https://huggingface.co/m-a-p/MERT-v2-FullSong) | 转录时提取音乐特征 | 2.53 GB |
| [哼唱适配器](https://huggingface.co/Mothersuperior/YuE2-hum-to-song) | 可选，保留哼唱的节奏与断句 | 0.42 GB |
| [Seed-VC](https://huggingface.co/Plachta/Seed-VC) 及配套文件 | 可选换声，含 Whisper Small、RMVPE、CAMPPlus、BigVGAN 等，按本机准备清单汇总 | 2.49 GB |

**按功能估算下载量**

| 安装范围 | 权重合计 |
| --- | ---: |
| 基础写歌，含两种 AR 精度、NAR 和 VAE | 10.45 GB |
| 基础写歌 + 参考音频转录 | 13.21 GB |
| 上述功能 + 哼唱适配器 | 13.63 GB |
| 上述功能 + 换声清单 | 16.12 GB |

默认会下载两种 AR 权重，单次任务按选择的精度加载。合计按原始字节数取整，不含 Python 环境、依赖缓存、额外 LoRA、上传文件和生成结果。建议基础安装预留 **25 GB**，全功能体验预留 **40 GB 以上**，长期作品库另计。

## 本地实测

一次实际任务使用 Apple M5 Pro、64 GB 统一内存、macOS 27.0.1、MLX 0.32.2。选择完整编曲、BF16、32 步，关闭低内存模式，未叠加 LoRA。

| 输出时长 | 乐谱规划 | 音乐令牌生成 | 声学生成 | 解码 | 端到端耗时 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 152.76 秒 | 32.81 秒 | 60.73 秒 | 64.75 秒 | 5.06 秒 | 164.96 秒 |

数据取自本机任务的 `summary.json`，音频约 2 分 33 秒，生成约 2 分 45 秒，乐谱与音乐令牌均未截断。这是单次结果，未记录该次峰值内存。上面的 16 GB 建议来自上游资料，本机没有在 16 GB 设备上复测。

## 安装与启动

使用原生 arm64 终端。M1–M4 需要 macOS 14.2 或更新版本，M5 需要 macOS 26.2 或更新版本。需要 Git、Python 3、[uv](https://docs.astral.sh/uv/) 和 FFmpeg。工作台使用 Python 3.12，uv 可自动安装。

首次安装需要联网，并且需要仓库访问权限。已安装 Homebrew 时可运行以下命令。

```bash
brew install uv ffmpeg
git clone https://github.com/Dxxxl/yue2-studio.git
cd yue2-studio
python3 scripts/bootstrap_sources.py
uv sync --frozen
uv run --frozen python scripts/setup.py
uv run --frozen yue2-studio --host 127.0.0.1 --port 8765 --open
```

[源码恢复脚本](scripts/bootstrap_sources.py)会先把固定版本的推理引擎放进 `vendor/mlx-Yue`。依赖安装需要这个目录。权重由[模型安装脚本](scripts/setup.py)单独下载并校验。

以后在项目目录运行最后一条命令即可，浏览器访问 [本地工作台](http://127.0.0.1:8765/)。在运行服务的终端按 Ctrl+C 停止。

### 可选功能

按需执行。已有的完整权重会被复用，`--with-hum` 已包含转录模型。

```bash
# 参考音频改编
uv run --frozen python scripts/setup.py --with-cover

# 参考音频改编和哼唱适配器
uv run --frozen python scripts/setup.py --with-hum

# 我的音色，使用独立的 Python 3.10 环境
source ./env.sh
.venv/bin/python scripts/setup_voice.py

# 只诊断本机环境和核心权重，不下载模型
.venv/bin/python scripts/setup.py --skip-download
```

换声安装后请重启工作台。详见[我的音色](docs/my-voice.md)、[哼唱成歌](docs/hum-to-song.md)和[适配器](docs/lora-adapters.md)。

## 创作与试听

1. 首页选择写歌、改编或哼唱。写歌时填写曲风和歌词，歌名可留空。用“插入段落”添加主歌、副歌等标记。
2. “草稿与版本”管理创作要求和历史版本。“AI 创作助手”可选，手动填词无需配置助手。
3. 选择快速或高质量，按需展开高级设置调整编曲、乐谱、种子和候选数量。任务按队列依次运行。
4. 在音乐库里点唱片试听按钮，点封面进入详情，下载 FLAC、MP3 或 ZIP。顶部声波按钮可开关界面动效。
5. 需要挑选不同版本时，使用[试听对比和创作笔记](docs/creative-notebook.md)或[项目管理](docs/projects.md)。

## 数据、网络与磁盘迁移

- Git 仓库只提供代码、文档和界面资源。请另行备份 `data/`、个人的 `songs/` 和自行收集的适配器。备份数据库前先停止服务。
- 写歌和换声推理在本机执行。可选的 [AI 助手](docs/ask-claude.md)会将提示词、创作要求和选定上下文发给配置的服务。浏览器会从 CDN 加载 abcjs，预听乐谱可能下载音色库。
- macOS 外接盘优先使用 APFS。exFAT 上的 `._` 元数据文件可能干扰权重校验或 Python 模块扫描。遇到校验失败先检查报错中列出的文件，勿直接删除模型。
- 换盘后虚拟环境可能保留旧绝对路径。新位置建议重新克隆并按安装步骤重建依赖，再恢复作品。参见[换机恢复](docs/version-control.md)与[故障排查](docs/troubleshooting.md)。

<a id="licences-and-attribution"></a>
## 许可与致谢

工作台代码采用 [MIT 许可](LICENSE)，基于 [ianiv/YuE2](https://github.com/ianiv/YuE2) 和 [mlx-Yue 引擎](https://github.com/ianiv/mlx-Yue)。音灵儿是工作台名称，模型清单使用上游名称以便查找和核验。

[原始生成模型](https://huggingface.co/m-a-p/YuE2-3B)和 [VAE](https://huggingface.co/m-a-p/YuE2-Vae) 标注 **CC BY-NC 4.0**。MLX 转换仓库的页面标签与随权重附带的 [LICENSE](https://huggingface.co/vanch007/mlx-Yue2-3B/blob/fa66d203dd56d7e033e05ee8b32269768984c4cc/LICENSE) 不同。商业使用前请核对原始权重、转换文件及各可选模型的许可与授权范围。
