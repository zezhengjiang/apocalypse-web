# Apocalypse — Web

**中文** | [English](README.en.md)

C++/SFML 生存游戏 [**Apocalypse**](https://github.com/zezhengjiang/Apocalypse)
的 JavaScript 移植版:**零构建、零依赖**,渲染在单个 HTML5 canvas 上。
没有打包器、没有框架、不用 npm install —— 起一个静态服务器就能玩。

**在线玩:** https://zezhengjiang.github.io/apocalypse-web/

## 这个切片包含什么

完整游戏的一个可玩竖切片:

- 25×25 房间世界 + 街区(安全 / 危险 / 普通),昼夜时钟
  (每天 480 秒,活到第 **30 天**胜利)
- 生存数值(生命 / 饥饿 / 口渴 / 流血)、疾跑、安全区休息
- 僵尸的警戒 / 牵制 AI、近战、顿帧、屏幕震动
- 战利品:地面拾取、带守卫的空投箱
- 可进出的建筑(带墙体布局与箱子的室内)
- 放置物(捕兽夹、篝火)、投掷物(燃烧瓶、响罐)、火把燃料
- 每 10 天的午夜兽潮、街区横幅、提示条、HUD、快捷栏、
  暂停 / 死亡 / 胜利覆盖层、双语 UI(中文 / English)
- 完整背包:36 格,带图标、堆叠数、耐久条、悬停提示
  (名称 / 类别 / 效果)、点击使用 / 点击装备
- 箱子:**一键全取**,或点击搬运的面板(设置 → 开箱方式)
- 合成:按 **C** 打开制作面板,14 条配方、只列材料足够的,
  点击一行即制作(产物自动选中),`Esc` 关闭;材料不足 /
  背包已满各有提示,材料在地面、箱子与背包里都能凑
- 设置界面(主菜单和暂停菜单):主 / 音效 / 环境音量、语言、
  屏幕震动、走动自动拾取、开箱方式,持久化在 `localStorage`
- Web Audio 音效 + 环境底噪,HiDPI 清晰 canvas
  (后备存储尺寸 = 显示尺寸 × devicePixelRatio)

不在切片里(后续移植):商店、交易、地图、存档、NPC 剧情面板。

## 操作

| 按键 | 作用 |
| --- | --- |
| WASD / 方向键 | 移动(不能斜走) |
| Ctrl | 疾跑(需要饥饿) |
| 空格 | 挥砍 |
| E | 拾取 / 开箱 / 进出建筑 / 放置 / 投掷 / 使用 |
| C | 合成 —— 面板只列材料足够的配方,点击制作,`Esc` 关闭 |
| R | 睡到天亮(安全区,或室内的床) |
| B | 背包 —— 点快捷栏格子选中,点包内物品使用 / 装备 |
| 1–9 | 选快捷栏格子 |
| M | 静音 |
| Esc | 暂停 / 返回(设置界面里:↑↓ 选行,←→ 调整,R 重置) |

## 本地运行

ES 模块需要 `http://`,不能用 `file://`:

```sh
python3 -m http.server 8000
# 然后打开 http://127.0.0.1:8000/
```

## 测试

`test/interaction.mjs` 用 DevTools 协议驱动一个**真实的无头 Chromium** ——
主菜单 → 开场叙事 → 移动 → 战斗 → 拾取 → 箱子 → 建筑进出 →
背包 / 暂停 → 合成面板 → 睡觉 → 整条 E 动词链 → 设置界面 →
点击使用背包 → 箱子搬运面板 —— 任何 console 报错都会让它失败。
需要 `:8777` 上有一个静态服务器,并且 `chromium` 在 `PATH` 里:

```sh
python3 -m http.server 8777 &
node test/interaction.mjs
```

校验用的 URL 钩子(截图用,平时无害):
`?autostart=1` 跳过主菜单,`&tod=0.95` 钉死时钟,
`&state=dead|won|pause|bag|settings|chest|craft` 摆出某个覆盖层,
`&enter=1`、`&swing=1`、`&horde=1`、`&debug=1`。

## 目录结构

```
index.html      canvas + 模块入口
js/main.js      局内状态、输入、固定步长循环、24 步更新顺序
js/settings.js  持久化设置(音量、语言、玩法开关)
js/*.js         移植过来的模块(config、world、items、enemy、buildings 等)
assets/         精灵、图标、音效、子集化的 Noto Sans SC(woff2)
test/           CDP 交互测试
```

新增屏幕文案后要重新生成字体子集(canvas 能画出的每一个字形都必须在
子集里,否则 CJK 会渲染成豆腐块):

```sh
# 先从源码里收集字符,再重新子集化
~/.local/bin/pyftsubset /path/to/NotoSansCJKsc-Regular.otf \
  --text-file=<js/ 里用到的全部字符> --flavor=woff2 \
  --layout-features='*' --output-file=assets/fonts/noto-sans-sc-subset.woff2
```

更新顺序与常量和 C++ 版的 `src/game.cpp` / `game_update.cpp` 一一对应;
有分歧时以 C++ 端为准。
