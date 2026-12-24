# dsh-skill-foundry · 技能工坊 / Skill Foundry

> 把可复用的经验打磨成技能，用 AI 读懂它，再放心交付。

**简体中文** · [English](README.md) · [安全说明](SECURITY.md) · [编写指南](docs/authoring-guide.zh.md)

技能工坊是 **DeepSeek Harness（DSH）** 的本地优先技能工作台。它以原生 **技能工坊** 入口出现在左侧栏，直接管理 `$DSH_HOME/skills` 里普通的用户全局技能；无需另开应用、注册账号或使用云同步。

![技能工坊编辑器在 Windows DSH Desktop 0.3.0-rc.5 中运行](docs/images/editor.png)

*Windows 验收时的真实截图；图中用于测试的草稿在验收后已删除。*

## 功能

- **一个本地技能库**：浏览、搜索、标签、收藏、批量选择原生用户技能，也能读取 DSH 社区/插件与项目技能。只读来源不可原地修改，可复制为草稿。
- **安全编写**：从可移植模板新建，编辑元数据与 Markdown 并预览，添加附件，保存版本快照，查看差异和回滚。校验会检查结构、路径、引用与常见密钥模式，阻断错误在发布前修正。
- **草稿与发布隔离**：保存草稿不等于发布/启用。发布替换同名技能、启停、删除都需要人工确认。停用只是移出 DSH 扫描目录，不改写正文；启用再移回。AI 只能改草稿。
- **每个技能都能“问 AI”**：列表每行、详情页及只读来源都有入口。一次点击得到结构化解读，区分一句话、解决什么、何时使用、如何工作、输入产出、外部操作、风险不确定与依据；可在同一抽屉追问。另有 **AI 审查** 给出改进建议，只作参考，不自动执行技能。
- **分享与恢复**：单个已发布技能可导出 ZIP 分享，ZIP 导入一律先成为草稿；整库可备份与恢复，冲突逐项选择 **保留 / 替换 / 另存**。替换前自动整库备份，旧技能经回收站保留。恢复中校验不通过的技能会隔离为草稿，不会直接进入 DSH。
- **原生体验**：完整简体中文/English 切换、跟随 DSH 的明暗主题、键盘操作与响应式布局。

## 环境与实测范围

| 项目 | 状态 |
|---|---|
| **Windows · DSH Desktop 0.3.0-rc.5 · 本地用户 profile** | **真实环境已测**：插件加载、侧栏 UI、创建草稿→发布→停用→启用→回收站→永久删除、DSH 原生技能目录变化、当前已配置模型的 AI 解读与追问、31 项自动化测试。 |
| DSH 0.2.x 及更早 | 不在此版本支持范围（`engines.dsh: ^0.3.0-rc.5`）。 |
| macOS / Linux | 代码采用 Node 与标准 Web API；本版本**未在实机验证**。 |
| 每个弹窗、每种恢复冲突都做真实浏览器点击测试 | 尚未全部覆盖。核心/安全/RPC 有自动化测试；范围见 [架构说明](docs/ARCHITECTURE.md)。 |

## 安装

从 [Releases](https://github.com/cyy13045/dsh-skill-foundry/releases/latest) 下载 `dsh-skill-foundry-0.1.0.tgz` 与 `SHA256SUMS.txt`。这是 DSH 插件包；只有从源码构建才需要 Node。

1. 校验下载（PowerShell）：`Get-FileHash .\dsh-skill-foundry-0.1.0.tgz -Algorithm SHA256`，对照 `SHA256SUMS.txt`。
2. 通过 DSH 的插件机制安装到 **desktop** profile。例如在能使用同版本 DSH CLI 的终端里：

   ```sh
   dsh plugin --profile desktop add ./dsh-skill-foundry-0.1.0.tgz
   ```

   也可以在 DSH 的插件安装界面选择解压后的目录或安装包。它是标准 npm 包结构，但**未发布到 npm**。
3. 重新加载 Desktop，左侧栏打开 **技能工坊**；页眉显示“仅保存在此设备”。

> **本版本构建环境的安装记录：** 应用内安装器在接触本包前就因自带 pnpm 路径缺失失败（`E:\DeepSeek\resources\runtime\primary-runtime\dependencies\pnpm\bin\pnpm.mjs`，`MODULE_NOT_FOUND`）。因此实际验收使用可逆的本地 profile 依赖（`link:H:/ab/dsh-skill-foundry`）并手动启用 `include:skill-foundry`；我们没有把应用内安装器写成“成功”。若你的 DSH 也报相同缺失文件，请先修复/重装 DSH，再尝试安装 tgz。

### 升级与卸载

安装新版本 tgz 后重载。卸载用同一插件管理方式（如 `dsh plugin --profile desktop remove dsh-skill-foundry`）。卸载插件**不会删除** `$DSH_HOME/skills` 中已启用的原生技能；`$DSH_HOME/skill-foundry` 内的草稿、停用区、回收站和版本也会保留，除非你自行清理。建议先备份。

## 快速上手

1. **浏览与筛选**：左侧可筛全部、已启用、草稿、已停用、只读来源、收藏、回收站。搜索或标签过滤变化会清空当前批量选择，避免误操作被隐藏项。批量栏支持收藏、打标签、启停、移入回收站。
2. **新建**：从模板开始，填写名称、描述和正文，按需添加 `references/`、`scripts/`、`assets/` 附件。保存草稿后 DSH 看不到；可选择从模板直接保存并启用。名称使用小写字母、数字和连字符；描述尽量把“做什么、何时用”写前面，DSH 可能截断目录描述。
3. **问 AI**：列表行的“问 AI”或详情工具栏“AI 解读技能”。展开“发送给 AI 的内容”可检查默认正文和附件清单，再勾选需要附带的可选文本。回答按栏目给出依据与不确定项；底部同一输入框可追问，Esc 关闭。
4. **审查与发布**：AI 审查只给建议。人工保存已启用技能会写入文件并保存旧版本快照；发布草稿会先校验，警告需确认，同名冲突需确认替换。版本页可查看差异并回滚，回滚同样会先保存当前版本快照。
5. **分享**：已启用/已停用技能详情页可导出 `<name>.zip`（本技能正文和附件）；导入技能 ZIP 只生成草稿。整库导入先给预览，再应用。
6. **恢复整库**：逐项看状态、校验与冲突，选择保留、替换（仅允许时）或重命名另存（`<name>-restored`）。应用前自动做本机整库备份；结果报告保留/替换/重命名数量和降级草稿数。存档里校验有阻断错误的技能会标记“已降级为草稿”；未受管理的磁盘路径冲突或一个条目同时冲突多个本机技能时，只允许保留或另存，不静默覆盖。

## 磁盘布局

```text
$DSH_HOME/
  skills/                         DSH 原生用户全局技能；已启用者在此被 DSH 发现
  skill-foundry/
    state.json                    标签、收藏、索引状态、模型偏好
    drafts/<id>/                  未发布草稿（不在 DSH 扫描目录）
    disabled/<id>/                停用技能，正文不改
    trash/<id>/                   回收站
    versions/<id>/<snapshot>/     文件快照与元数据
    backups/<timestamp>/          自动/手动整库备份
```

整库备份包含技能文件、状态、标签/收藏和版本历史。用户附件可能含私人内容、含密钥模式的正文也可能在备份里，请妥善保管备份。

## AI 与隐私边界

- 本地优先：无账号、遥测、云同步或商店。AI 复用**你在 DSH 中已配置的模型**及额度，不要求另填 API Key；请求会发送给该模型提供方，受其数据政策约束。本插件不另存密钥。
- 默认发送 `SKILL.md` 与文件清单。正文里常见密钥模式会脱敏，敏感文件名和二进制不作为可选文本附带；只有你额外勾选的文本才附带。模式识别不是绝对保证，敏感材料请先检查“发送给 AI 的内容”。
- AI 输出是不可信模型结果，经 HTML 清理后显示，可能错误或不完整；不会自动修改、发布、启停或删除技能。
- 提供给对话 AI 的 11 个 `skill_foundry_*` 工具可查模板/技能、校验、创建与改草稿。AI 写入仅限草稿；发布、启停、删除必须在当前父对话由真人明确确认。子代理、缺少回答者、拒绝或确认期间文件包变化都会失败关闭；发布确认绑定整个草稿包而不只是 `SKILL.md`。
- 校验与脱敏只能降低常见风险，不证明技能安全；工坊不执行技能脚本。漏洞报告见 [SECURITY.md](SECURITY.md)。

## 开发

```sh
npm ci
npm run build
npm test
node scripts/sync-assets.mjs
npm pack
```

源码构建需要 Node.js 22+（Windows 已测）。运行时依赖 `yaml`、`fflate`；浏览器依赖打进客户端。模板与[编写指南](docs/authoring-guide.zh.md)遵循可移植 Agent Skills 结构：一个目录、根 `SKILL.md`、YAML frontmatter、触发条件导向的描述和可选参考文件。`templates/skill-template/SKILL.md` 与界面展示使用同一份模板源。DSH 差异留在集成层：扫描目录、模型/工具配额、调用入口与插件 API；标准模板不写 DSH 专有调用旗标；原技能已有的扩展 frontmatter 可在编辑保存时保留。DSH 0.3.x 兼容性提示只是模板正文，不代表任意技能在所有运行时都得到验证。详见 [架构](docs/ARCHITECTURE.md)、[贡献](CONTRIBUTING.md)、[更新日志](CHANGELOG.md)。

## 许可证

[MIT](LICENSE)。第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
