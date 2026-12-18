# LUMENFALL · 星陨幸存者

一个原创的低多边形 3D 第三人称动作 Roguelite：在坠毁的星环上探索三个正在熄灭的区域，用强化与遗物堆叠出每一次不同的远征。

项目使用 **Three.js + TypeScript + Vite**，所有模型、地形、特效、音效与背景音乐都在运行时由代码生成，运行期不依赖外部图片、音频或网络素材。玩法节奏参考《雨中冒险 2》的探索—战斗—星门—Boss 循环，但世界、名称、美术、音乐和数值系统均为独立设计。

![LUMENFALL 标题画面](docs/screenshots/title.png)

![区域探索](docs/screenshots/gameplay.png)

## 核心体验

- **第三人称动作射击**：鼠标瞄准、左键连射、Space 相位冲刺、E 脉冲波。
- **雨中冒险式节奏**：探索区域 → 收集经验光粒 → 三选一强化 → 开启补给箱 → 启动星门 → 击败守门者 → 前往下一区域。
- **三个区域**：青荧海岸、紫晶荒原、风暴核心，拥有独立配色、地形、敌人权重与守门者。
- **局内成长**：12 种可叠层强化与 6 种遗物，改变伤害、射速、弹道、冲刺、脉冲、吸血、掉落与掉落磁吸等属性。
- **完整闭环**：三区域通关后进入胜利界面，也可选择“继续深入”进入无尽模式；失败后记录本局区域、用时、击杀与等级。
- **即时反馈**：命中标记、伤害数字、暴击与元素粒子、屏幕震动、受击红色暗角、技能冷却、小地图、Boss 血条、区域入场字幕。

## 截图

| 战斗 | 强化选择 |
| --- | --- |
| ![战斗画面](docs/screenshots/combat.png) | ![强化选择](docs/screenshots/levelup.png) |

![守门者 Boss](docs/screenshots/boss.png)

## 操作

| 输入 | 动作 |
| --- | --- |
| `W A S D` / 方向键 | 移动 |
| 鼠标 | 瞄准（点击屏幕可重新锁定鼠标） |
| 鼠标左键 | 射击 |
| `Space` | 相位冲刺（短暂无敌并加速） |
| `E` | 脉冲波（范围伤害） |
| `F` | 交互：打开补给箱、启动星门、进入下一区域 |
| `1` / `2` / `3` | 升级时快速选择对应强化 |
| `Esc` / `P` | 暂停 / 继续 |
| `M` | 静音 / 取消静音 |

> 当前版本面向桌面键盘与鼠标体验，触屏设备暂无操作支持。鼠标锁定失败时，可按住鼠标右键拖动视角，游戏会继续运行。

## 启动与构建

需要 Node.js 20+（开发时使用 Node 26）。

```bash
npm install
npm run dev
# 打开 http://127.0.0.1:5173
```

生产构建与本地预览：

```bash
npm run build
npm run preview
# 打开 http://127.0.0.1:4173
```

`vite.config.ts` 使用 `base: './'`，`dist/` 可以直接作为静态站点部署。

## 测试与验收

```bash
npm run typecheck     # TypeScript 严格检查
npm test              # Vitest 纯逻辑测试
npx playwright install chromium
npm run test:e2e      # Playwright 端到端测试（真实浏览器 + WebGL）
```

当前验收结果：

- `npm run typecheck`：通过。
- `npm test`：15 项纯逻辑测试通过，覆盖成长叠层、遗物效果、升级池、经验阈值、难度与威胁曲线、随机数确定性等。
- `npm run test:e2e`：2 项端到端测试通过。测试使用真实 Chrome 页面操作，覆盖：
  - 标题 → 开始 → 移动 → 冲刺 → 脉冲 → 鼠标转动视角 → 射击击杀 → 升级卡点击 → 补给箱与遗物 → 星门 → Boss 击败与区域切换 → 暂停/继续 → 死亡与重新开始。
  - 第三区星门 → Boss → 胜利界面 → 继续无尽 → 刷新后从 `localStorage` 读取最佳记录。
- `npm run build`：生产构建通过。
- 人工浏览器检查：标题、第一/二/三区、Boss、胜利与游戏结束界面均完成截图；1440×900、1280×720、980×768 与 390×844 视口均无横向溢出。

### 调试接口

为了便于 QA 与端到端测试，页面暴露了 `window.__LUMENFALL__`：

```ts
window.__LUMENFALL__.snapshot();
window.__LUMENFALL__.debug.start(20261218);
window.__LUMENFALL__.debug.enterZone(3);
window.__LUMENFALL__.debug.grantXp(100);
window.__LUMENFALL__.debug.teleportPlayer(x, z);
window.__LUMENFALL__.debug.activatePortal();
window.__LUMENFALL__.debug.killBoss();
window.__LUMENFALL__.debug.finishCharge();
```

这些接口仅用于开发与自动化验收，不参与正常 UI 操作。

## 代码结构

| 路径 | 内容 |
| --- | --- |
| `src/main.ts` | 入口，创建 `Game` 并挂载调试接口 |
| `src/game/game.ts` | 状态机、战斗结算、升级/遗物、星门、区域流程、最佳记录、相机 |
| `src/game/config.ts` | 玩家、敌人、Boss、区域数值与种子 |
| `src/game/world.ts` | 程序化地形、天空、星星、太阳、行星、植被、岩石与远景 |
| `src/game/player.ts` | 程序化低多边形游侠、移动、冲刺、射击与脉冲 |
| `src/game/enemies.ts` | 爬行体、喷吐者、灵体、精英与守门者 AI、模型与攻击 |
| `src/game/projectiles.ts` | 敌我弹体池、扫掠碰撞、地形碰撞 |
| `src/game/pickups.ts` | 经验光粒、遗物拾取、补给箱 |
| `src/game/teleporter.ts` | 星门、星环、能量场与充能状态 |
| `src/game/effects.ts` | 粒子、冲击环、伤害数字池 |
| `src/game/upgrades.ts` | 强化/遗物定义与纯函数计算 |
| `src/game/input.ts` | 键鼠、Pointer Lock 与右键拖动回退 |
| `src/game/audio.ts` | WebAudio 合成音效与背景音乐 |
| `src/game/ui.ts`、`src/styles.css` | 标题、HUD、升级/暂停/结算界面与响应式样式 |
| `tests/` | Vitest 纯逻辑测试 |
| `e2e/` | Playwright 端到端测试 |

## 设计与实现要点

- **确定性区域布局**：每个区域根据 `zoneSeed(zone, runSeed)` 生成地形与目标位置；相同种子可复现测试。
- **状态机**：`title | playing | levelup | paused | victory | gameover`。任何覆盖层都会冻结模拟，只有状态切换逻辑能恢复游玩。
- **连续性**：区域切换保留等级、经验、强化、遗物与已受伤的生命；进入下一区域恢复 18% 最大生命。
- **难度曲线**：威胁等级和敌人数值随时间上升，区域越深倍率越高；Boss 血量与伤害也跟随缩放。
- **资源生命周期**：切换区域时销毁敌人、拾取物、星门、弹体与特效；玩家与音频引擎在整局内复用。
- **性能取舍**：限制设备像素比为 1.5，使用粒子/弹体/伤害数字对象池、低面数几何体与单太阳阴影，保证桌面端流畅。

## 当前边界

- 仅支持桌面键盘与鼠标；不含触屏/手柄操作。
- 单机体验；无联机、云存档、设置菜单与多语言切换。
- 最佳记录只保存最近一次最佳远征的摘要，不保存局内存档。
- 更多内容（区域、敌人、强化、Boss 形态）可以继续扩展，但当前版本已具备完整的三区通关与无尽循环。

## License

[MIT](LICENSE)
