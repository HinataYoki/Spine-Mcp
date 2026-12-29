# GitHub MCP 与 Spine 编辑器预览评估

2026-12-21 · 本机 Windows、Spine Professional 4.3.26、DFY。外部项目按公开源码评估，未安装或运行第三方服务。本文的实测数据来自本仓库。

## 哪些方案能缩短每次试改的等待

| 项目和核查入口 | 编辑路径 | 在本仓库的取舍 |
| --- | --- | --- |
| [zhoushengmin/spine-mcp-server](https://github.com/zhoushengmin/spine-mcp-server/blob/master/src/spine/import-service.ts) | 备份，随后经 CLI 将 JSON 导回工程 | 本仓库已有备份、单动画导入和回读回滚。保留这条定稿路径，避免用整骨架回写处理局部调键 |
| [1425sd/spine-MCP](https://github.com/1425sd/spine-MCP/blob/main/src/tools/spine-open-project.ts) | 启动 Spine 打开文件，交还给动画师 | 明确返回可打开的预览工程路径。后续可增加按需打开，避免每次启动新窗口 |
| [UmutFarukDilli/spine-mcp](https://github.com/UmutFarukDilli/spine-mcp/blob/master/spine_mcp/api.py) | 在 JSON 层编辑和校验 | 直接渲染校验后的候选动画，避免为看一次姿势就写入草稿。保留原有工程级检查 |
| [egorfedorov/spine-mcp](https://github.com/egorfedorov/spine-mcp/blob/main/spine_cli.py) | 调用 CLI 将运行时 JSON 转换为可打开的工程 | 只在新时长首次使用时创建一条独立的换图时间线，之后复用 |
| [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender#components) | 宿主插件接收 socket 命令，支持视图验证 | 借鉴每次修改后可目视核查的流程。只开一个 socket 无法让 Spine 运行这些命令 |
| [CoplayDev/unity-mcp](https://github.com/CoplayDev/unity-mcp) | Unity 编辑器包与 MCP 服务对接，提供场景、资源和测试工具 | 借鉴按能力提供工具的思路。给现有四个写入入口增加可选参数，保持 11 / 15 / 39 个工具的分组 |

前四个项目的上述路径都无法修改已打开的 Spine 工程内存。Spine 团队在[编辑器集成答复](https://esotericsoftware.com/forum/d/30882-developing-a-custom-in-editor-tool-for-spine--where-to-start/5)中说明了当前插件限制。[官方手册](https://esotericsoftware.com/spine-images#Images-path)明确支持监视图片目录。因此本次把更新对象限制在独立预览工程的 PNG，保持工作工程和编辑器撤销历史独立。

## 已实现和实测

- [写入入口](../src/spine/write.ts)完成校验后，只有显式请求预览且没有阻断错误时才生成画面。试改与提交互斥。
- [预览模块](../src/spine/live-preview.ts)按源工程和骨架隔离目录，按时间线复用独立工程。缓存图集由工程状态、素材和 CLI 配置决定。[WebGL 渲染器](../src/spine/web.ts)在本机 Chrome 中采样，图片逐张比较后替换。
- 在 DFY 的 4 秒 idle 上修改头部旋转。首次 MCP 调用约 13.7 秒，包括源工程加载、图集和预览工程准备。缓存有效的后续调用约 1.6–2.0 秒。时间仅含工具调用，编辑器发现变更还需少量时间。这些是单机样本。
- 预览有 49 张图，包含末帧。Spine CLI 回读得到 49 个换图键，按每秒 4 帧原生渲染得到 16 帧，未报告警告。同一个 Spine 窗口在设置模式和动画模式都观察到头部角度变化。
- [集成测试](../tests/live-preview.test.ts)检查复用、原工程字节不变、同参数重试零张替换、缓存命中时零次 CLI 调用。外部窗口显示情况仍需目视验收。

## 下一步优先级

1. **需要改时长或切换皮肤时**，考虑做可选的常驻运行时播放器。可评估[官方 Skeleton Viewer](https://en.esotericsoftware.com/spine-skeleton-viewer)，它支持监听数据和图集，使用独立窗口。当前预览切换时长需打开对应工程。
2. **需要连续微调时**，优先考虑草稿版本号和增量编辑，支持 A/B 切换、丢弃和一次提交。现在每次请求从已保存源动作开始，需保留完整编辑列表。
3. **需要直接编辑原工程关键帧时**，可先验证有界面状态检查的前台自动化。详见[当前工程打键调研](09-live-editor-keying.md)。固定坐标宏受焦点、语言、布局影响，不适合作为默认写入机制。

操作示例与限制见[使用指南](../docs/USAGE.md#live-preview)。
