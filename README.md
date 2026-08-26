# AilushaDialogueSpeed.js — 对话加速插件

世間知らずの猫エルーシャ（RPG Maker MV）对话加速插件。

## 功能 

- **快捷键**：按住加速键（默认 `Ctrl`）即开始加速；松开恢复普通速度。
- **可调档位**：游戏内「选项」菜单新增「对话加速速度」条目，左右/确定循环切换：

  | 档位 | 每帧显示字数 |
  |------|------|
  | 普通 | 1 |
  | 快（默认） | 2 |
  | 更快 | 4 |
  | 超快 | 8 |
  | 瞬间 | 999 |

- **突破强制限速**：`\.`(等15帧) `\|`(等60帧) `\!`(暂停) 等控制码的等待按档位压缩；页面暂停自动跳过；滚动文本（`scrollNoFast` 也生效）、战斗日志一并加速。
- **持久化**：档位随 config（`StorageManager`）保存，和音量一起读写。

### 瞬间档 = 真正的跳过模式（比按住回车快）

按住回车只能做到"整段文本一帧显示，暂停还要一下一下按"。**瞬间**档在此基础上：

- **同帧自动翻页**：文本推完的同一帧就关闭本段进入下一段，不用按一下等一下
- **跳过窗口开合动画**：强制 openness=255，砍掉每段 8 帧的开合
- **跳过脸图加载**：不等 `updateLoading` 阻塞
- **可选** `Compress Event Waits`（默认关）：把事件里的"等待N帧"指令压缩到 1 帧，
  快进整个过场（画面可能跳跃；担心破坏事件节奏就保持关）

## 文件

- `AilushaDialogueSpeed.js` — 插件本体
- `smoke_dialogue_speed.js` — 冒烟测试（mock 引擎，60 断言）

## 安装（已实装到 www_extracted）

1. 插件放入 `www_extracted/js/plugins/AilushaDialogueSpeed.js`
2. `www_extracted/js/plugins.js` 在 `UTA_MessageSkip` 之后注册
   （保证后加载，以停用其裸跳；两者共用 Ctrl，双处理会冲突）

## 验证

```bash
node --check AilushaDialogueSpeed.js
node smoke_dialogue_speed.js   # 42 断言
```

## 注意事项

- 本引擎把 `Ctrl` 与 `Alt` 都映射为 `control`，按住 Alt 也会触发加速（引擎固有，无法区分）。
- 插件加载时自动将 `utakata.MessageSkip.isPressedMsgSkipButton` 置为返回 `false`，
  停用 UTA_MessageSkip 的裸跳。若希望 UTA 照常工作，把 `Accel Key` 改为别的键（如 `pageup`）。
