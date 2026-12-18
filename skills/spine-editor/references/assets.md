# 美术、绑定与交付

先辨别目标是放置图片、新建绑定、更新素材、修现有动画，还是导出给游戏。这些任务写入范围不同。下面扩展工具均取决于实际客户端暴露的能力。

## 新建与更新素材

| 任务 | 编辑器思路 | 当前 MCP |
|---|---|---|
| 分层 PSD 或切图进入工程 | 确认画布原点、缩放、裁切、遮罩、隐藏图层、层次和同一插槽的备选图。官方 PSD 导入支持命名标签 | `spine_import_layers` 读取 PSD、PhotoshopToSpine JSON 或 PNG 加布局，输出新工程。先预演核对图层，留意未支持的效果。导入完成仍需检查绑定 |
| 生成初始绑定 | 先标髋、肩、手脚关节和旋转支点，检查左右及重叠余量，再选网格和平滑范围 | `spine_auto_rig` 不传骨骼可获得建议。`joint`、`tip` 使用画布像素，Y 向下。复核后传 bones。选定角色比例和层归属，应用到新工程后看测试姿势 |
| 改设置骨骼、IK、物理、事件或皮肤 | 检查设置姿势改变会波及哪些现有动作。改动后比较典型动作和极端姿势 | `spine_rig_edit` 处理单骨架并写新文件。会走整骨架 JSON 往返，核查附带变化。仅支持实际 ops，不假设能增加任意滑块、变换约束或手绘权重 |
| 已有角色换画稿 | 核对 Images 目录、路径覆盖、原图边界与枢轴。避免破坏现有网格 UV | `spine_update_images` 改的是图片文件。先限定 `only` 并比较预览。共用图片目录的 .spine 副本不能隔离图片写入。恢复用本工具的图片备份 ID |

缺图先查项目相对路径、大小写及附件的实际 Path 覆盖。多个附件可能指向同一图片。单独复制 .spine 到另一个目录可能使图片失联。4.3 的“打包项目”可用于连同图片交接。手动导入 PSD 的标签及能力与本地的解析器不一定一致，以预演和合成图对照为准。

[图片](https://en.esotericsoftware.com/spine-images) · [导入 PSD](https://en.esotericsoftware.com/spine-import-psd) · [4.3 打包](https://zh.esotericsoftware.com/blog/Spine-4.3-released)

## 换装或换手势后消失

按以下顺序缩小问题。

1. 检查目标皮肤是否激活和组合顺序。确认当前动作在插槽上切的是普通附件还是皮肤占位符，并查活动皮肤如何提供实际图片。皮肤专属骨或约束也可能随皮肤失活。换装需要复用动作时优先沿用共同占位符。
2. 检查附件切换键、颜色及 Alpha。单个插槽同一时刻最多显示一个附件。需要同时显示两张图或交叉淡化时，核查是否已有两个可独立控制的插槽。层级树里隐藏骨骼图标不能代替隐藏插槽附件。
3. 检查 drawOrder 及文件夹顺序，确认剪裁的起始插槽、结束插槽和当前绘制顺序。结束插槽也受剪裁。调整手穿过躯干的层级时，检查刀、袖口、手套等是否一起换层。
4. 检查新姿态是否需要另一张图。单张正面素材缺少侧面时，先找替换图或组合姿势。切图前后匹配轮廓、支点和层级，必要时只做少量形变补间。
5. 可用 `spine_skins` 的 `combinations` 显式测试不同皮肤顺序、缺漏与重叠。单次 `spine_render_frames.skin` 只能传一个名称。实际显示以所选组合的预览为准。

[皮肤](https://en.esotericsoftware.com/spine-skins) · [插槽](https://zh.esotericsoftware.com/spine-slots) · [剪裁](https://en.esotericsoftware.com/spine-clipping) · [多姿态素材](https://en.esotericsoftware.com/blog/Rigging-new-poses-tutorial)

## 网格、权重与变形

- 先定变形目的。硬质部分保持形状，柔软部分沿弯折方向布点。检查肘膝内侧、外侧、边线和三角划分，用尽量少的必要影响骨。改变结构前保存可回退版本。
- 进权重视图观察关节两侧的实际影响骨，弯至几个极端姿势。局部平滑后检查是否扩散到刚性区域，再审慎去除小权重。看边缘顶点是否随躯干和相邻部位一起运动。
- 若所有动作在同一角度都开缝或反折，优先排查素材余量、支点、拓扑及权重。若只有单个动作出错，先看该段姿势、变形键、翻转和插值过冲。`spine_validate` 的 mesh-fold 等线索需结合原始画面。`spine_rig_qa` 可检查未使用对象、影响数、图像和接缝。
- 经常重复的弯曲优先利用骨与权重。特殊轮廓再用 deform，注意回到原姿势的时刻和相关联的网格。删除网格顶点、重置、重新描摹可能使权重或变形键丢失。需要大范围修补时保留原工程并确认任务包含绑定改动。
- 代价看受影响顶点的计算次数、关键帧数据量、图集和渲染批次，结合目标设备判断。不要凭键数直接决定清理整段动画。

[网格](https://zh.esotericsoftware.com/spine-meshes) · [权重](https://en.esotericsoftware.com/spine-weights) · [权重工作流](https://en.esotericsoftware.com/blog/Mesh-weight-workflows) · [指标](https://en.esotericsoftware.com/spine-metrics)

## 跨工程和交付

- **导入项目**用于从另一个 .spine 选择骨架或动画。确认已打键的骨骼、插槽、附件、事件及约束引用对应。变形网格除了数量还要核对顶点顺序和权重。相同名字不保证相同姿势。跨骨架时 `spine_transfer_animation` 先试算映射、缺失和缩放，核对实际接触。暂存合回见 [MCP 指南](mcp.md)。
- **导入数据**用于 JSON 等骨架数据。若计划往返，导出时启用 Nonessential data，保留原 .spine 和图片。扩展工具 `spine_snapshot` 传 label 会保存快照，`spine_reimport_diff` 可与快照或 `before` 文件对照结构和运动。
- **导出运行时数据**前确认目标 runtime 的主次版本。高版本保存后旧编辑器可能打不开。`spine_export_json` 是分析缓存。正式交付用 `spine_export` 选择格式、图集、缩放和独立输出目录。常规导出调用就会生成文件，参数中没有 apply。仅比较打包方案时用 sweep。避免覆盖既有输出。
- **边缘发黑或发白**时检查打包的预乘 Alpha、导入设置、着色器与混合是否一致，再查透明像素颜色、边距及缩放。`spine_budget` 用于估算，`spine_web_check` 或 `spine_unity_check` 视目标运行时验证。导入游戏工程会改变外部项目，限用户明确要求的范围。
- 音效、命中或脚步用已定义的事件，确认字符串、音量与时间。混合可能影响事件触发。`spine_mix_check` 可测试 transitions 和 lostEvents。导出后还需在实际播放环境验证业务触发。

[导入](https://zh.esotericsoftware.com/spine-import) · [导出](https://en.esotericsoftware.com/spine-export) · [版本](https://en.esotericsoftware.com/spine-versioning) · [纹理打包](https://en.esotericsoftware.com/spine-texture-packer) · [事件](https://en.esotericsoftware.com/spine-events)
