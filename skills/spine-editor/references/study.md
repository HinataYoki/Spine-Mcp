# 官方课程与工程案例索引

以下链接来自 Esoteric Software。按问题查对应章节，再用当前工程做一个小对照。表中的操作练习是本 Skill 的应用建议。视频链接指向官方课程说明及嵌入视频，未收录视频副本。旧版操作与 4.3 不一致时，以实际工具和 [4.3 变更与交互教程](https://zh.esotericsoftware.com/blog/Spine-4.3-released) 为准。

## 编辑器学习路线

| 主题 | 官方资料 | 用自己的工程练习 |
|---|---|---|
| 从界面找到数据 | [用户指南](https://zh.esotericsoftware.com/spine-user-guide) · [界面](https://zh.esotericsoftware.com/spine-ui) · [骨架](https://en.esotericsoftware.com/spine-skeletons) · [层级树](https://en.esotericsoftware.com/spine-tree) | 选出活动骨架、目标动作、皮肤和受影响的插槽。指出哪些修改会波及整套动作 |
| 变换空间 | [骨骼](https://zh.esotericsoftware.com/spine-bones) · [变换工具](https://en.esotericsoftware.com/spine-tools) · [图片](https://en.esotericsoftware.com/spine-images) · [区域附件](https://en.esotericsoftware.com/spine-regions) | 对比父轴与世界轴移动，确认导出偏移和可见位移为何不同 |
| 编辑动作 | [关键帧](https://zh.esotericsoftware.com/spine-keys) · [创作动画](https://zh.esotericsoftware.com/spine-animating) · [摄影表](https://zh.esotericsoftware.com/spine-dopesheet) · [曲线图](https://zh.esotericsoftware.com/spine-graph) | 保留总时长，改一个停顿。对比阶梯、线性、贝塞尔在两键中间的表现 |
| 约束与跟随 | [执行顺序](https://zh.esotericsoftware.com/spine-constraints) · [IK](https://en.esotericsoftware.com/spine-ik-constraints) · [路径](https://en.esotericsoftware.com/spine-path-constraints) · [物理](https://zh.esotericsoftware.com/spine-physics-constraints) | 比较直接打旋转和移动目标。找一个有混合动画的例子，在不同时刻重复对照 |
| 美术与变形 | [PSD](https://en.esotericsoftware.com/spine-import-psd) · [网格](https://zh.esotericsoftware.com/spine-meshes) · [权重](https://en.esotericsoftware.com/spine-weights) · [换装](https://en.esotericsoftware.com/spine-skins) · [剪裁](https://en.esotericsoftware.com/spine-clipping) | 在不同皮肤和极端姿势检查袖口、脸部或膝盖。区分换图错误、层级错误和权重问题 |
| 验收与交付 | [播放](https://zh.esotericsoftware.com/spine-playback) · [预览轨道](https://en.esotericsoftware.com/spine-preview) · [事件](https://en.esotericsoftware.com/spine-events) · [导入](https://zh.esotericsoftware.com/spine-import) · [导出](https://en.esotericsoftware.com/spine-export) · [版本](https://en.esotericsoftware.com/spine-versioning) | 单播、叠加、切换分别看一遍。核对末键、事件和运行时版本 |

## Animating with Spine 专题

[系列入口与 B 站导航](https://zh.esotericsoftware.com/spine-videos) · [官方技巧索引](https://en.esotericsoftware.com/spine-tips)

| 课程 | 对应练习与验收 |
|---|---|
| [1 重量和质量](https://en.esotericsoftware.com/blog/Weight-and-Mass-Animating-with-Spine-1) · [2 动画原理](https://en.esotericsoftware.com/blog/The-12-Principles-Animating-with-Spine-2) | 为同一落地动作做轻、重两种承重节奏。先看剪影，检查支撑点是否明确 |
| [3 时间与间距](https://en.esotericsoftware.com/blog/Timing-and-Spacing-Animating-with-Spine-3) · [关键帧和缓动](https://en.esotericsoftware.com/blog/Keying-and-easing-techniques-Spine-Tips-6) | 固定起点与终点，只改中间速度。对照相邻帧间距 |
| [4 波动原理](https://en.esotericsoftware.com/blog/Wave-Principle-Animating-with-Spine-4) · [偏移](https://en.esotericsoftware.com/blog/Offsetting-Spine-Tips-2) | 对尾巴或布条的根、中、末端检查峰值传递和循环接缝 |
| [5 挤压与拉伸](https://en.esotericsoftware.com/blog/Squash-and-Stretch-Animating-with-Spine-5) · [网格权重工作流](https://en.esotericsoftware.com/blog/Mesh-weight-workflows) | 保持接触面，观察体积感和子骨继承的缩放，检查网格是否翻折 |
| [6 弧线](https://en.esotericsoftware.com/blog/Arcs-Animating-with-Spine-6) · [幻影](https://zh.esotericsoftware.com/spine-ghosting) | 跟踪道具尖端或手腕在相等时间间隔的位置。分清关节原点和所见末端 |
| [7 预备动作](https://en.esotericsoftware.com/blog/Anticipation-Animating-with-Spine-7) | 保持打击事件不动，通过调整预备幅度与时长比较可读性 |
| [8 跟随与重叠](https://en.esotericsoftware.com/blog/Follow-through-and-overlapping-action-Animating-with-Spine-8) · [物理设置](https://en.esotericsoftware.com/blog/Physics-setup-Spine-Tips-8) | 比较纯主运动、加物理和少量手工调整后的收势，排除重复驱动 |

## 通过官方工程解释绑定差异

[示例工程总表](https://en.esotericsoftware.com/spine-examples)。以下是对官方案例说明的归纳，用于定位同类问题。需要的是控制关系和验证方法，当前角色的数值需重新测量。

- [Spineboy](https://en.esotericsoftware.com/spine-examples-spineboy) 将髋与部分腿部控制分支分开。蹲下时先验证移动髋是否带走目标。脚掌带动腿目标的层级还会影响脚跟抬起。
- [Raptor](https://en.esotericsoftware.com/spine-examples-raptor) 分别处理腿和脚跟。网格可由多根骨共同影响，即使它只挂在一个插槽下。检查大腿和身体接缝时一起看髋部权重。
- [Stretchyman](https://en.esotericsoftware.com/spine-examples-stretchyman) 用 IK 改变加权路径，再由骨链沿路径分布。遇到大量细骨先找上游控制器，避免逐根打键。
- [Owl](https://en.esotericsoftware.com/spine-examples-owl) 通过前后层的相反位移制造视差，并可将眼部等动作分轨预览。先检查已有头转控制器，再决定是否写网格变形。
- [Mix-and-match](https://en.esotericsoftware.com/spine-examples-mix-and-match) 展示皮肤专用的骨骼和约束。在单一装扮上通过的动作，换装后需测试显示、排序和解算。
- [Alien](https://en.esotericsoftware.com/spine-examples-alien) 把换图关键帧和局部形变结合。检查插槽在哪一帧切图，再追踪各自附件上的变形，避免误改已隐藏的图片。

## 本地实现的依据

在用户提供的可信 spine-mcp 工作副本中按需读以下文件。独立安装的 Skill 不要求这些路径位于 Skill 内部。

- 工具可见性、分页与写入行为查 `src/tools/policy.ts`、`src/tools/register.ts`、`src/tools/write-tools.ts`、`src/spine/write.ts` 和 `src/spine/staging.ts`。
- 键值与轨道查 `src/spine/keyframes.ts`、`src/spine/curves.ts` 和当前环境的工具输入定义。4.3 约束与特殊轨道还可对照同版 `@esotericsoftware/spine-core` 的 SkeletonJson 解析器。
- 测量口径查 `src/spine/sample.ts`、`src/spine/measure.ts`。生成器能力查 `src/spine/poses.ts`、`src/spine/generate.ts`、`src/spine/walk.ts`、`src/spine/deform.ts`。
- `tests/fixtures/dfy.json` 用于中文骨名、分段单骨 IK 与物理。`tests/fixtures/mini.json` 用于双骨 IK 混合、换图、事件和故意的坏循环。它们是项目测试数据，和官方教学案例分开使用。
