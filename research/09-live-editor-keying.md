# 在当前 Spine 工程中修改骨骼并写入真实关键帧

2026-12-21 · Windows · Spine Professional 4.3.26 · 可行性调研

**值得先做单骨骼、单帧的界面自动化实验。** 成功标准是原窗口里的指定骨骼当场改变，摄影表出现或更新目标通道的真实关键帧，切走再回来仍能看到该值，动画师可以继续编辑和撤销。全过程无需导入、导出、替换工程或自动保存。本次只核查了资料和本机配置，未在用户工程上打键。

## 能用的接口

- [官方 FAQ](https://esotericsoftware.com/support#Does-Spine-have-a-plugin-system)说明 Spine 没有公开插件系统。官方人员在[编辑器集成讨论](https://esotericsoftware.com/forum/d/30882-developing-a-custom-in-editor-tool-for-spine--where-to-start/5)提到可以使用 AutoHotkey 操作快捷键。对 AnimTools 的技术分析属于推测。
- 本机运行 `Spine.com --advanced` 未发现附加到现有编辑会话的参数。`--server` 选择启动器服务器，`--animate-mode` 决定打开工程时的模式。现有 MCP 的 `editorStatus` 只能识别进程和最近打开的文件，无法确认当前选区。
- [官方对剪贴板的答复](https://esotericsoftware.com/forum/d/27005-copy--paste-bone-transforms)说明整组骨骼变换存在编辑器内部。向系统剪贴板写一段 JSON 无法模拟复制骨骼。数值框可以逐项输入。

## 最接近的第三方工具

DeepSeek 检索到的 [Spine Tools / AnimTools](https://boosty.to/animtools) 值得按功能对标。作者介绍的 Posing 可以恢复选定姿势，Motion Overlay 可以把临时父骨的运动烘焙到原骨骼，[Chain Offset](https://boosty.to/animtools/posts/5dc3c762-8c1e-47a2-8c1f-b8abf8da9daa) 可以按选骨顺序错开键并一次撤销。以上是作者的功能说明。本次未找到可公开核验的实现源码，无法确认具体通信方式、是否完全避免中间文件或在本机版本上的兼容性。

## 最小实验

先在包含真实骨骼的测试工程中验证。以下示例只调整动画里的局部旋转，不动设置姿势。

1. 绑定唯一窗口和进程，核实工程、动画模式、活动动画、帧号、单选骨骼、坐标轴。要求已暂停，未启用多键调整。已有未打键改动时避免自动跳帧，切换时间可能使它们丢失。
2. 先支持用户已选中的骨骼和当前帧。在本地轴下读出旋转数值，例如 12°，目标增加 5°。向旋转框输入绝对目标 17 并确认。将读数和目标绑定到本次请求，超时后先回读，避免重复相加。编辑器显示值与导出的相对设置姿势的旋转键值含义不同。[变换与数值输入](https://esotericsoftware.com/spine-tools#Numeric-entry)
3. 查自动打键开关和该属性钥匙颜色。已有红键时核对数值，橙色未打键时只给旋转通道打键。避免使用会把其他待定修改一起写入的 `K`。[关键帧](https://esotericsoftware.com/spine-keys#Setting-keys) · [快捷键](https://esotericsoftware.com/spine-cheat-sheet)
4. 核对原窗口、骨骼、帧号、读数和摄影表对应轨道。测试中切到邻帧再返回，验证值保留。记录撤销前后读数、键的存在状态和实际撤销次数。不可假定多个界面动作能一次撤销。[撤销与重做](https://esotericsoftware.com/spine-ui)
5. 任一身份、焦点、选区或读数不确定时停止并报告最后已确认的步骤。避免自动保存、重复发键或盲目撤销。使用界面自动化时需要占用前台，不能保证用户同时拖动骨骼时可靠工作。

## 扩展到按名、按帧编辑

可以用[层级树搜索](https://esotericsoftware.com/spine-tree#Text-search)输入精确正则，例如 `/^头$/`，同时核对骨架及骨骼类型，排除同名插槽、附件和约束。用[摄影表当前位置框](https://esotericsoftware.com/spine-dopesheet#Timeline-position)输入帧号并读回，支持小数帧。按秒调用时使用当前时间轴的实际帧率。先覆盖局部旋转，再覆盖父级坐标下的平移和缩放。

本机 `%USERPROFILE%\Spine\settings\hotkeys-1.txt` 中，`C / V / X` 分别选择旋转、平移、缩放，`L` 给当前变换工具打键，`Ctrl+Z` 撤销。单独的 `Key Rotation`、`Local Axes`、`Parent Axes` 未绑定。方向键支持微调，步长需实测。优先使用数值框，避免按键次数推算精确角度。首个原型需要评估 Windows 可访问性接口是否暴露这些控件，无法可靠读出时再验证截图定位和数字识别。
