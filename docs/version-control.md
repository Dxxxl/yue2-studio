# 代码版本管理

这个仓库保存工作台源码、界面、测试、文档、启动脚本和依赖锁定文件。
个人录音、音色、生成歌曲、歌词创作资料、数据库、密钥、模型、运行环境、缓存和诊断结果留在本机，
不随 Git 提交。私有仓库的访问权限在 GitHub 仓库设置中管理。

## 日常提交

在工作台目录中运行：

```bash
git status
git diff
git add yue2_studio scripts tests docs README.md pyproject.toml uv.lock .gitignore
git diff --cached --stat
git commit -m "说明这次改动"
git push
```

提交前检查暂存内容；模型、录音和 API 密钥不属于代码。
工作台的本机数据请单独备份，Git 仓库不能代替 `data/` 的备份。
不要为了上传模型或录音而使用 `git add -f` 绕过忽略规则。

## 新机器恢复

1. 克隆此私有仓库，并进入项目目录。
2. 安装 Git、Python 3.12、uv 和 ffmpeg。
3. 恢复固定版本的引擎源码，再安装工作台与模型：

```bash
python3 scripts/bootstrap_sources.py
uv sync --frozen
uv run python scripts/setup.py --with-cover
```

4. 如需“我的音色”，再运行：

```bash
uv run python scripts/setup_voice.py
```

5. 启动工作台：

```bash
uv run yue2-studio --open
```

`vendor/` 是可恢复的外部依赖，不作为本仓库源码提交。MLX 引擎固定版本由
`scripts/bootstrap_sources.py` 记录，Seed-VC 固定版本由 `scripts/setup_voice.py` 记录。
当前引擎源码已核对为干净的上游版本。本地若修改外部依赖，请将改动做成仓库里的补丁并更新恢复脚本，
避免把只存在 `vendor/` 中的修改遗漏在版本记录之外。
