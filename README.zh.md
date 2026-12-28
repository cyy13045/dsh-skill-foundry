<div align="center">

# Skill Foundry · 技能工坊

**为 DeepSeek Harness 里的 Agent Skills 准备的本地工作台。**

<img src="assets/banner.webp" alt="Skill Foundry · 技能工坊 — 为 DeepSeek Harness 里的 Agent Skills 准备的本地工作台" width="100%">

[![License: MIT](https://img.shields.io/badge/License-MIT-c9a15a.svg)](./LICENSE)
[![DSH: 0.4.0-rc.1](https://img.shields.io/badge/DSH-0.4.0--rc.1-c9a15a.svg)](#快速开始)

[English](README.md) · 简体中文 · [安全说明](SECURITY.md) · [架构](docs/ARCHITECTURE.md)

</div>

---

## 这是什么

技能工坊是 **DeepSeek Harness（DSH）** 中的本地优先双语工作台。它以 **技能工坊** 入口出现在左侧栏，把普通的 `$DSH_HOME/skills` 文件夹变成能编写、理解、版本化和分享技能的地方——不用离开 DSH，也不用另开应用。

它面向已经在用技能或刚想开始的人：把可复用的工作流写成一个可移植的 `SKILL.md`，在它被模型看到之前先检查一遍，并始终清楚 DSH 能发现哪些内容。

## 为什么需要它

写一个技能很容易，信任它却很难。一文件夹 Markdown 不打开就看不见；直接修改正在使用的技能可能打断工作流；第三方技能常让人在看正文之前先相信它的描述。

技能工坊把生命周期讲清楚：**草稿 → 审查 → 发布 → 快照 → 回滚**。AI 帮你阅读和改进技能，但不替你做决定。技能库留在本机，没有账号、云同步或独立应用。

## 你会得到什么

<img src="assets/features.webp" alt="从粗略想法到值得信任的技能：在护栏内编写、让 AI 给出依据、分享但不失去控制——配图为 DSH 中真实的技能工坊编辑器" width="100%">

**在护栏内编写。** 从可移植的 Agent Skills 模板开始，编辑元数据和 Markdown 并实时预览，添加参考文件，发布前校验。保存的草稿对 DSH 不可见。每次接受的修改都会留下可对比、可回滚的快照。

**让 AI 给出依据。** 每一行和详情页都有 **问 AI**，包括只读技能。点击一次得到结构化解读：做什么、何时用、如何工作、输入产出、外部操作、风险、不确定性与依据。可在同一抽屉继续追问。独立的 **AI 审查** 给出实用建议，仅作参考。

**分享但不失去控制。** 已发布技能可导出为可移植 ZIP，技能 ZIP 导入一律先成草稿。整库备份恢复逐项选择 **保留 / 替换 / 另存**；替换前自动做本机备份，旧技能进入回收站；无效的存档技能会隔离为草稿，不会被悄悄启用。

**有把握地描述与导入。** 让当前模型为技能生成中文一句话描述——单技能或最多 20 个的批量——逐条预览、编辑、接受，旧描述留在版本历史里。在技能市场中，可以按商店地址设为“信任”直接启用，免去手动发布草稿；也可开启自动 AI 审查。非信任商店导入同样停留在市场页显示结果与审查报告，只有你主动点“查看技能”才进入详情。分享链接仍预览固定版本，GitHub 导入会固定公开提交并在结构化提问中让你逐个选择。来源记录支持手动检查更新，本地已编辑内容绝不会被覆盖。

## 工作方式

草稿不在 DSH 扫描目录中。发布检查错误与警告，警告需要明确确认。停用把技能移出 DSH 扫描目录而不改写内容，启用再移回。删除先经过回收站。

AI 可以阅读、解释、审查和修改草稿。AI 发起的写入从草稿开始；通过 DSH 工具发布、启用、停用或删除需要真人实时确认，发布确认绑定整个草稿包。使用 DSH 中已经配置好的模型，不需要另填 API Key。

## 快速开始

**环境：** Windows + DSH Desktop **0.4.0-rc.1** 是本次实测组合；macOS、Linux 在本版本未实机验证。Node.js 22+ 只在从源码构建时需要。

### 在 DSH 中直接安装

1. 打开 DSH Desktop，在左侧栏进入 **插件 → 添加插件**。
2. 填入以下任一安装来源：

   - **npm 包名：** `dsh-skill-foundry`
   - **GitHub 地址：** `https://github.com/cyy13045/dsh-skill-foundry`

3. 用 **npm 包名** 安装时，在安装源中选择 **自定义地址**，填写 `https://registry.npmjs.org`（npm 官方源）；部分公共镜像同步较慢，安装失败时请改用官方地址。点击 **安装**，如果 DSH 询问是否启用，请启用 **技能工坊**，然后在左侧栏打开 **技能工坊**。GitHub 无法连通时可使用可用代理，或改用 npm 包名。

npm 包名安装 npm registry 上的正式版（当前为 v0.2.4，含商店信任与自动审查）；GitHub 地址直接安装默认分支（同样为 v0.2.4），仓库已提交可直接加载的 `dist/`，pnpm 不需要执行包构建脚本。两种来源二选一：如果 DSH 提示插件已安装，请先卸载另一份；之前用过 npm 包名，切到 GitHub 地址前也请移除 DSH 里的 npm 安装配置。

v0.2.4 是安全修复版本：Markdown 渲染禁止 style 标签、内联样式、表单与远程媒体；归档与审批路径拒绝路径碰撞和确认期间并发修改；凭据识别与 AI 脱敏已加强；依赖已升级。详见 [CHANGELOG.md](CHANGELOG.md)。

### 商店信任与自动审查

打开 **技能市场**：

- **信任当前商店** 按精确商店 URL 保存信任。可信商店导入后直接启用，免去手动发布草稿；确定性阻断错误和同名冲突仍保留草稿，且永远不会自动覆盖现有技能。
- **商店导入时自动 AI 审查** 使用当前选定的 DSH 模型（不赋予工具）审查脱敏后的非敏感文本。非信任商店只有在结论为 `pass` 且规则检查零错误、零警告时才自动启用；模型存疑、拒绝、输出格式异常或调用失败时，一律保留为未启用草稿。
- 可信与非信任的导入结果都会**留在商店页**汇总显示；只有你点击 **查看技能** 才会进入对应技能详情。

### 从 Release 压缩包安装

1. 从 [Releases](https://github.com/cyy13045/dsh-skill-foundry/releases/latest) 下载 `dsh-skill-foundry-0.2.4.tgz` 与 `SHA256SUMS.txt`。
2. 校验下载（PowerShell）：

   ```powershell
   Get-FileHash .\dsh-skill-foundry-0.2.4.tgz -Algorithm SHA256
   ```

   结果应与 `SHA256SUMS.txt` 中的哈希一致。
3. 在 **插件 → 添加插件** 中填入下载的 `.tgz` 文件的绝对路径；也可以在终端把它安装到 **desktop** profile：

   ```sh
   dsh plugin --profile desktop add ./dsh-skill-foundry-0.2.4.tgz
   ```

4. 重新加载 DSH Desktop，在左侧栏打开 **技能工坊**。

> **旧版 DSH 的说明：** 0.3.0-rc.5 缺少应用内安装器使用的自带 pnpm。DSH Desktop 0.4.0-rc.1 自带 pnpm 11.28.5，上面的 npm 包名与 GitHub 地址安装路径已在该运行时实测。如果更旧的 DSH 报告找不到 pnpm 模块，请先升级或重装 DSH。

### 升级与卸载

在 **插件 → 添加插件** 中安装较新的 npm 版本或 GitHub 地址后重载。卸载也在这个插件页完成。移除插件**不会删除** `$DSH_HOME/skills` 中已启用的技能；`$DSH_HOME/skill-foundry` 下的技能工坊数据也会保留，直到你自行清理。操作前建议先备份。

## 实测，而非假定

| 范围 | 结果 |
|---|---|
| **Windows · DSH Desktop 0.4.0-rc.1 · v0.2.3 商店导入** | **真实策略验收：** 在临时 localhost 商店中，非信任且未开自动审查时保存草稿且不离开商店页；勾选信任后 `sf-accept-trusted` 立即启用；取消信任并开启自动 AI 审查后，当前模型审查返回 `pass`，`sf-accept-ai` 自动启用，完整 Markdown 审查报告在商店页正常展开。所有测试技能均已永久删除，原商店 `https://skillstore.cyy123.top`、33 个原生目录项与设置已恢复。 |
| **Windows · DSH Desktop 0.4.0-rc.1 · 添加插件** | **0.2.2 历史安装验收：** GitHub 地址与 npm 包名均可通过插件管理器安装，启用后插件以 active 加载，工作台可正常使用。 |
| **Windows · DSH Desktop 0.4.0-rc.1 · desktop profile** | **之前的真实环境验收：** 插件加载并处于 active，侧栏工作台正常渲染并列出 40 个技能；切换到 `browser-skill` 后详情与内容预览均正常显示。本次未重新执行 AI 调用，也未修改技能。 |
| **Windows · DSH Desktop 0.3.0-rc.5 · desktop profile（上一版本）** | **之前的真实环境验收：** 一个测试技能完成 草稿 → 发布 → 被 DSH 原生发现 → 停用 → 启用 → 回收站 → 永久删除；AI 解读与追问在当前配置的模型上成功返回。测试技能随后已清理。 |
| **自动化测试** | **92 项通过：** 库、版本、归档、路径与安全回归（含归档路径碰撞拒绝、审批哈希绑定、凭据文件识别、AI 脱敏、YAML 循环拒绝与 Markdown 净化）、AI 工具与审批、RPC 校验、双语键一致性、包可安装性，以及中文描述、商店信任与自动审查、分享、GitHub 授权与更新保护测试。 |
| **macOS / Linux、其他 DSH 版本** | 有对应设计，但本版本**未实机验证**。 |
| **每个弹窗与每种恢复场景的浏览器自动化** | 尚未全部做端到端覆盖；核心领域、安全与 RPC 边界有自动化测试。详见 [架构说明](docs/ARCHITECTURE.md)。 |

## 隐私与边界

- **本地优先。** 没有账号、云同步或独立应用。备份可能包含私人附件，请妥善保管。
- **AI 按请求显式启用。** 手动 AI 功能和你显式开启的 **商店导入时自动 AI 审查** 会把选中的技能文本发送给 DSH 当前配置的模型，并消耗该模型提供方的额度。敏感文件名和二进制会被跳过，正文里的常见密钥模式会脱敏；模型判断不能保证安全，自动启用还需要同时满足规则检查条件。
- **校验不是安全证书。** 它能减少常见错误，但不能证明技能安全。技能工坊从不执行技能脚本；AI 回答仅作参考，可能出错。
- **v0.2.4 的范围。** 技能市场需自行配置地址、不内置默认商店；账号、审核与托管位于单独的参考商店，不在本插件内。仍然没有云同步或脚本执行沙箱。
- **Agent Skills 标准。** 模板遵循可移植结构：一个目录、根 `SKILL.md`、YAML frontmatter、面向触发场景的描述以及可选参考文件。DSH 专有行为留在集成边界。详见[编写指南](docs/authoring-guide.zh.md)（[English](docs/authoring-guide.en.md)）。

完整信任模型与私下报告漏洞的方式见 [SECURITY.md](SECURITY.md)。

## 开发

```sh
npm ci
npm run check        # 构建 bundle 并运行测试
npm test             # node --test；不需要网络
npm run build        # 用 esbuild 构建 Host 与浏览器 Client 到 dist/
npm run assets       # 从源码同步模板与编写指南
```

从源码构建需要 Node.js 22+（Windows 已测）。运行时依赖为 `yaml` 和 `fflate`；浏览器依赖打包进客户端。详见[架构](docs/ARCHITECTURE.md)、[贡献指南](CONTRIBUTING.md)、[更新日志](CHANGELOG.md)与[第三方声明](THIRD_PARTY_NOTICES.md)。

## 许可证

[MIT](./LICENSE) © [cyy13045](https://github.com/cyy13045)

技能工坊是社区插件，不是 DeepSeek 官方产品。
