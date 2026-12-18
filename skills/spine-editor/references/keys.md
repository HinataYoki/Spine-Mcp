# 关键帧与调用示例

以下请求针对 spine-mcp 0.70.1。绝对路径、骨架、源动作、目标名必须替换成当前工程的实际值。示例的 `apply` 均为 false。先用 `spine_inspect` 查清轨道和设置姿势。

## 从时间线到路径

路径从单个动画内部开始，每个名称独占一个数组元素，即使名称含有斜杠也保留原样。下表中的 B、S、C、A 分别表示骨骼、插槽、约束、附件的真实名称。

| `path` 模板 | 常用键值和易错点 |
|---|---|
| `["bones",B,"rotate"]` | `value`，相对设置旋转的度数。旧格式 `angle` 不能照搬 |
| `["bones",B,"translate"]`、`scale`、`shear` | 合并轨道用 `x`、`y`。平移及剪切为偏移，缩放为倍率。零位通常是 0，缩放中性值为 1 |
| `["bones",B,"translatex"]` 等 | 已分离时沿用 translatex/y、scalex/y、shearx/y 的 `value`。不要给同一通道再叠一条合并轨道 |
| `["slots",S,"attachment"]` | `name` 是已存在的附件或皮肤占位符。隐藏时省略 name，避免空字符串。需要恢复时显式切回原附件 |
| `["slots",S,"rgba"]` | `color` 为 RRGGBBAA。分离的 rgb 和 alpha、双色 rgba2/rgb2 按原键格式写，透明度单轨用 `value` |
| `["ik",C]` | `mix`、`softness` 及需要保留的方向和压缩等。对比同一时刻目标骨的平移键 |
| `["transform",C]` | 核对 mixRotate、mixX、mixY、mixScaleX、mixScaleY、mixShearY。映射由设置中的约束决定 |
| `["path",C,"position"]` 或 `spacing`、`mix` | 先查模式与单位。mix 轨道包含旋转和位移混合值 |
| `["physics",C,"mix"]` 等 | 查实际导出的数值轨道。reset 是离散操作，切勿套数值缓动 |
| `["slider",C,"time"]` 或 `mix` | 在 4.3.13 本地解析器中使用 `value`。`time` 字段是外层动作的键时刻，手动滑块的 `value` 是所采姿势的时间。骨驱动型先查来源骨 |
| `["attachments","default",S,A,"deform"]` | 用真实皮肤名和原始 `offset`、`vertices` 等。加权网格按顶点影响展开。避免凭图上点数拼数组 |
| `["events"]` | `name` 引用已定义事件，保留需要的载荷。同刻不同名可共存。删除是按时间，可能连同该时刻的其他事件一起删除 |
| `["drawOrder"]` | 按原始 `offsets` 结构，核对绘制及剪裁起止。`drawOrderFolder` 不在局部编辑路径内 |

## 编辑语义

- 每个 `set` 传非空 `keys`。`upsert` 按时间覆盖完整键，必须带回同键所需的其他字段。`append` 同时刻冲突会报错。`replace` 替换整轨，只在知道全轨内容及尾键时使用。请求外层 `replace` 控制同名动画覆盖。
- `delete` 传 `times` 指定时刻，省略会删整轨。时间按小数点后六位匹配，以原导出值为准。批量删除后复核每个时刻。移动已有键时先确认目的地，再按顺序删除和补键，避免误覆盖。
- 从键 i 到 i+1 的插值由 i 的出段决定。可用 `linear`、`stepped`、`ease-in`、`ease-out`、`ease-in-out`、`smooth` 或归一化控制点。`easing` 只应用到本次给出的键。若前一个键是阶梯，单加峰值键会突然跳入。
- 单通道归一化控制点为 `[u1,v1,u2,v2]`，时间分量在 0 到 1。原始 `curve` 的点对应 `[t0+u·Δt, a+v·(b−a)]`，每通道四个数。合并平移通常有八个数，顺序为 X、Y。同次编辑不要混用 `easing` 与键内 `curve`。同值两端之间有波峰时用中间姿势明确表达，避免重算削平。附件切换、事件、绘制顺序不用贝塞尔。
- 插入与删除会改变相邻插值。支持的数值轨道会重新换算已有曲线。特别核对平段、反弹和极短段。原生形变轨道检查原始曲线及其绝对时间。保留特殊数据时先作副本导入验证。

## 三个最小请求

**局部移动**。下例仅适用于已验证的 DFY 绑定。源 idle 的左腿目标平移在 0 和 4 秒为零，首键阶梯。连同 0 秒改出段，回位后保留 4 秒的原键。检查膝盖和脚踝。

```json
{
  "project": "F:/spine-mcp/DFY/DFY.spine", "skeleton": "DFY",
  "source": "idle", "name": "idle_knee_preview", "editor": "staging", "apply": false,
  "loopAnimations": ["idle_knee_preview"],
  "edits": [{
    "op": "set", "mode": "upsert", "path": ["bones", "腿_L关节1", "translate"],
    "easing": "ease-in-out",
    "keys": [{"time": 0, "x": 0, "y": 0}, {"time": 0.5, "x": -8, "y": 0}, {"time": 1, "x": 0, "y": 0}]
  }]
}
```

**调整整段时长**。用 `spine_derive_animation` 将 4 秒变为 4.8 秒。检查对齐整帧后的事件、形变和物理反应。

```json
{
  "project": "F:/spine-mcp/DFY/DFY.spine", "skeleton": "DFY",
  "source": "idle", "name": "idle_slow_preview", "apply": false,
  "ops": [{"op": "retime", "factor": 1.2}]
}
```

**新建呼吸草稿**。用 `spine_generate_animation`。这段请求从设置姿势生成独立动作，不会自动合并进 idle。检查头部继承缩放、领带、上臂和脸的变化。

```json
{
  "project": "F:/spine-mcp/DFY/DFY.spine", "skeleton": "DFY",
  "type": "breathe", "name": "breath_preview", "apply": false,
  "breathe": {"torso": ["胸"], "followers": ["头"], "period": 2, "amount": 0.03, "restStart": true}
}
```

跨版本请检查本机工具参数和工程导出。官方 [JSON 说明](https://en.esotericsoftware.com/spine-json-format) 有些示例使用其他版本的布局，4.3 字段优先依据实际文件、同版运行时读取和写回验证。
