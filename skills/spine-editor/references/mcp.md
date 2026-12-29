# Spine MCP 操作与验收

适配 spine-mcp 0.71.0。先查看实际客户端提供的工具及输入定义，名称可能带有前缀。不要根据服务器简介就断言某个调用入口可用。

## 选择可用的路径

| 工具集 | 能做什么 | 工具不可见时 |
|---|---|---|
| core，14 项 | 内置指南、报告翻页、运动试算、诊断、状态、工程信息、检查、验证、原生渲染、增加与编辑动画、备份及恢复 | 可先检查动画，再按明确的路径编辑。可用本地代码时可选只读试算 |
| animation，默认 18 项 | 另有 `spine_export_json`、`spine_measure`、`spine_generate_animation`、`spine_derive_animation` | 大参数工具可能由客户端按需提供。生成器不可用时按实际绑定编写关键帧 |
| all，42 项 | 另有绑定、美术、跨工程、动画对比、混合检查、媒体及运行时导出 | 没有扩展工具时给出编辑器做法。确需扩展时可说明设置 `SPINE_MCP_TOOLSET=all` 并重启服务，避免为普通动画改动全局配置 |

## 读与定位

- 使用绝对路径。缺少可用输入时先查任务相关工程，多个候选且意图不明时再询问。`spine_doctor` 查 CLI、授权、版本、工作目录和媒体工具。续做先用 `spine_status(project)` 看外部变更、上次写入和暂存。
- `spine_project_info(paths)` 给出 .spine 的版本、FPS 和骨架列表。`spine_inspect(input)` 可读取 .spine、JSON 或受支持的 .skel/.skel.bytes。多骨架明确 `skeleton`。原生动画导入与渲染需要 .spine。`spine_export_json` 是用于分析的缓存，勿当成原工程编辑。
- 先查 summary，再按任务取 `bones`、`constraints`、`slots`、`skins`。`view: "animation"` 要传 `animation`，可按 `owner`、`kind` 缩小范围。均为包含匹配，核对精确名称。`kind` 用 `bone.rotate` 等检查结果中的名称，与编辑路径格式不同。
- 条目按 `nextOffset` 翻页，键按各轨道 `nextKeyOffset` 翻页。文本超出 8000 字符可能收到摘要。`truncated` 时用 `spine_read_report` 的 `uri` 传 `report`，再按返回的 `next` 翻页，或读取本机 `file`，不要从截断结果推断“没有”。若工具先报结果太大，缩小骨骼范围或采样率。
- `spine_validate` 记录源工程已有问题和位置。自动循环识别依赖名称，中文名或一次性过渡用 `loopAnimations` 明确实际循环集合。该列表用于校验，运行时是否循环仍由播放配置决定。

## 选择编辑方式

| 意图 | 请求策略 |
|---|---|
| 复制源动作，修改几条时间线 | `spine_edit_animation` 的 `source` 指向现有动作，`name` 优先新名字，`edits: []` 仅复制。详见[关键帧示例](keys.md) |
| 手工设计完整动作 | `spine_add_animation` 传一段完整的 4.3 动画对象。引用现有骨骼、插槽、附件和事件，避免把整份骨架 JSON 填进 animation |
| 已有动作变速、改幅度、偏移或镜像 | `spine_derive_animation` 按 `ops` 顺序执行。`retime.factor` 乘的是时长。`scaleValues` 可限定骨骼及 `kinds: ["rotate"]`。`offsetBones`、`offsetSlots` 分开调整。`mirror` 做空间镜像，`swapBones` 交换轨道。核对非对称装饰、事件及物理 |
| 制作预设动作或整合关键姿势 | `spine_generate_animation` 传 `type` 和同名参数对象。`suggestions` 表示还缺输入。中文建议为空时沿绑定查找真实对象。详见[动作设计](animation.md) |
| 只改现有动作的起止、补间或清理 | `blocking` 可产生阶梯版本，`spline` 可补平滑曲线，`clean` 可能改时间及精度。保留有意停顿、小数帧和瞬态，逐版核对。`loopFix` 只能处理部分通道，不能代替观察接缝 |

## 在编辑器中连续看草稿

若客户端提供 `livePreview`，需要在 Spine 中连续看画面时，给新增、编辑、派生或生成动画请求加 `livePreview: true` 和 `apply: false`。打开返回的 `livePreview.project` 并选择动画 `preview`。同一工程、骨架和时长的试改会刷新图片。每轮从已保存动作出发，重发完整编辑。时长改变时重新打开相同的预览路径。独立工程仅显示默认皮肤的采样序列帧，不能从中取回骨骼键。定稿时移除 `livePreview`，按下述写入和验收流程交付。不要把预览工程导入原件。

## 先试算，后按目标交付

1. 对四个动画写入工具显式传 `apply: false`。检查 `destination`、`mode`、`issues`、时长、名称、受影响轨道及生成说明。预演不会在工程中创建新动画。特殊情况是 `blocking.save` 会单独写入姿势库，纯只读请求勿传此字段。需要预测局部编辑时可用 `spine_probe_motion`，见[试算指南](probe.md)。
2. 只要求分析或试算就停在该范围。要可打开的副本或新动作原生预览，使用 `apply: true`、`editor: "staging"` 和新名字。可选 `stagingPath` 为同目录独立 .spine 文件，以便相对图片路径继续有效。避免占用用户同名副本。要保存到原工程时遵循用户意图，`auto` 在编辑器运行或状态不明时会暂存，关闭时可直接改文件。不要把 `auto` 当成永远只写副本。
3. 需要直接修改原件时，先保存并关闭该工程，复用同一个 `project`，使用 `editor: "inPlace"`，保持 `source` 和 `name` 同名。`destination` 必须符合意图。不要每一轮都复制工程。`apply`、`replace`、`force` 和 `allowUpgrade` 由当次请求明确指定。同名覆盖仅在确需更新指定版本时用 `replace: true`，与编辑单条轨道的 `mode: "replace"` 分开。旧版本先查兼容性，防止无意升级。不要用 `inPlace` 绕过打开中的编辑器保护。
4. 实际写入后检查 `verification.animationMatches`、`otherAnimationsUnchanged`、`structureUnchanged` 及 `differences`。失败先读回滚结果，检查文件状态和错误原因，不盲目重试。副本重建时查看 `staged.pending`、`carried`。如果任一待导入动作无法迁移，保留原副本并先处理冲突。
5. 预览和测量都使用 `staged.stagedProject`，没有暂存才使用返回的 `project`。继续编辑时仍传原工程路径与相同的 `stagingPath`，`source` 填上次的动作名，指定 `editor: "staging"`。编辑和派生会读取已验证的待导入动作。即使中途关闭编辑器，`auto` 也会对该动作继续使用原暂存。要改回原件，先核对导入状态和保存结果。连续修改同一动作时保持 `name` 不变并显式 `replace: true`。禁止以副本再套副本。没有归属记录或文件被手动改过时先比较，避免覆盖独立草稿。
6. 用户需要合回原件时，先保存编辑器中应保留的修改，检查原件及暂存有无冲突。按返回的 `staged.importSteps` 在主菜单选择“导入项目”，核对源和目标骨架，只勾选需要的动画。保存后用 `spine_editor_status` 传原始 `project`、`staged` 副本路径与 `animations` 确认。若只交付副本，给出路径和动作名即可。
7. 恢复时对实际被改写的路径查 `spine_list_backups`。核对备份时间、原因和之后的新改动，`spine_restore_backup` 先试算。回退整个工程会影响之后的其他动作。美术图片备份另走 `spine_update_images.restore`。

## 验证三件事

**文件内容**。检查新增问题及源动画是否保留。`spine_inspect` 核对关键属性、事件和末键，避免依据键总数判断。如果某段发生外部修改，先重新取得现状。

**求解后的运动**。`spine_measure` 明确传 `bones`，至少覆盖驱动、预期运动的部位和需要保持的部位。默认选择可能漏掉静止骨。`rotation.range` 是求解后的局部旋转范围，`includeSamples` 返回逐帧世界位置和世界角度。两次测量对齐皮肤、采样率、预热和关键时刻。角度跨 360° 时还要观察运动方向和累计圈数。循环采样最后一点已回到开头，比较倒数第二帧到开头及相邻速度。一次性动作另看实际末键和近末帧。`rootMotion` 和 `parts` 会返回各自的专用报告，需常规采样时另发请求。

**画面和衔接**。`spine_render_frames` 的 `scale` 是百分比，`maxFrames` 控制缩略图采样。先看整段，再按返回目录和 FPS 查接触、眨眼、切图或打击附近的 PNG。原生预览无物理预热，勿据此推断稳定循环。检查折叠、遮挡、穿插、轮廓和支撑脚。扩展模式可用 `spine_compare_animations(input,a,b)`、`spine_timing`、`spine_motion_visual` 的 onion/arcs/graph 复核，用 `spine_mix_check` 在多个相位测试过渡。图像、数值和混合各自说明已确认的范围。
