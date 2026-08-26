//=============================================================================
// AilushaDialogueSpeed.js 
// 对话加速插件 ver 1.2
// 世間知らずの猫エルーシャ (RPG Maker MV) 用
//
// 功能：
//   * 按住「加速按键」（默认 Ctrl）即可按选项菜单里设定的档位加速对话显示
//   * 每帧显示字数可设：普通(1) / 快(2) / 更快(4) / 超快(8) / 瞬间(999)
//   * 游戏中用 \. \| \! 等控制码「强制限速」的地方，等待帧数会被同比例压缩
//   * 滚动文本（scrollNoFast 也生效）、战斗日志同样加速
//   * 设置项「对话加速速度」直接写入游戏自带「选项」菜单，并随 config 持久化
//
// 注：加载后自动停用 UTA_MessageSkip 的裸跳功能（共用 Ctrl 键，双处理会冲突）。
//     若希望 UTA 的跳过照常工作，请把本插件的 Accel Key 改成别的键。
//=============================================================================

/*:
 * @plugindesc v1.2 对话加速——按住快捷键按设定档位加速对话，可突破强制限速
 * @author Ailusha
 *
 * @help
 * ================================ 说明 =====================================
 * 按住「加速按键」即可按「选项 → 对话加速速度」设定的档位加速对话显示：
 *
 *   - 普通消息   ：按档位每帧显示 N 个字（1 / 2 / 4 / 8 / 瞬间）
 *   - 强制限速   ：\\.(等15帧) \\|(等60帧) \\!(暂停) 等控制码等待会被同比例压缩
 *   - 页面暂停   ：加速时自动翻页，不再卡在"▼"处
 *   - 滚动文本   ：滚动速度 ×档位（scrollNoFast 限制也生效）
 *   - 战斗日志   ：每条间隔 16 帧 ÷ 档位
 *
 * 本插件接管并停用 UTA_MessageSkip 的裸跳功能（同用 Ctrl 键，双处理冲突）。
 *
 * 「瞬间」档是真正的跳过模式（比按住回车更快）：
 *   - 整段文本一帧显示（回车也能做到）
 *   - 同帧关闭本段，自动翻页不等待（回车要一下一下按）
 *   - 跳过窗口开合动画（openness ±32/帧 × 8帧）与脸图加载等待
 *   - 场景结束（没有下一个消息）时窗口正常关闭，不会一直悬在屏幕上
 *
 * 事件里的「等待N帧」指令（◆等待）也会随加速按倍率压缩：
 *   - 游戏对话常在两句话之间插入◆等待来做节奏，不压缩的话文字会瞬间跳过但中间
 *     仍留一整段停顿（「瞬间」档尤其明显）。压缩后各档位：瞬间→1帧、超快→÷8、
 *     更快→÷4、快→÷2，与文字速度一致。
 *   - 可选项「Compress Event Waits」控制是否压缩，默认开；关闭则事件等待保持原长。
 * ================================= 安装 ====================================
 * 1. 把本文件放入 js/plugins/
 * 2. 在 plugins.js 中、UTA_MessageSkip 之后注册（保证后加载以覆盖它）：
 *      { "name": "AilushaDialogueSpeed", "status": true, "parameters": {
 *          "Accel Key": "control",
 *          "Option Label": "对话加速速度",
 *          "Speed Levels": "1,2,4,8,999",
 *          "Level Names": "普通,快,更快,超快,瞬间",
 *          "Default Level": "1" } }
 * 3. 游戏内「选项」菜单新增「对话加速速度」，左右/确定切换档位，自动保存。
 * ================================= 备注 ====================================
 * - 加速键默认 control(Ctrl)。本引擎把 Ctrl 与 Alt 都映射为 'control'，
 *   按住 Alt 也会触发加速（引擎固有问题，无法单独区分）。
 * - 档位名称与每帧字数一一对应；字数设为 1 即"普通"，按住也不加速。
 * - 设置随 config 持久化，和音量一样保存在 StorageManager。
 * =============================================================================
 *
 * @param Accel Key
 * @desc 触发加速的按键名（Input.keyMapper 中的名称：control / shift / tab / pageup / pagedown …）
 * @default control
 *
 * @param Option Label
 * @desc 选项菜单里显示的条目名
 * @default 对话加速速度
 *
 * @param Speed Levels
 * @desc 各档位每帧显示的字数，逗号分隔；与 Level Names 一一对应
 * @default 1,2,4,8,999
 *
 * @param Level Names
 * @desc 各档位的显示名，逗号分隔
 * @default 普通,快,更快,超快,瞬间
 *
 * @param Default Level
 * @desc 默认档位索引（0 起，对应 Level Names 第一档）
 * @default 1
 *
 * @param Compress Event Waits
 * @desc 是否把事件里的"等待N帧"指令按档位倍率压缩（瞬间档→1帧）。默认开；关闭则事件等待保持原长（保留动画节奏）
 * @default true
 */

(function() {
    'use strict';

    //------------------------------- 参数 -------------------------------
    var params = PluginManager.parameters('AilushaDialogueSpeed');
    var accelKey      = String(params['Accel Key'] || 'control');
    var optionLabel   = String(params['Option Label'] || '对话加速速度');
    var speedLevels   = String(params['Speed Levels'] || '1,2,4,8,999')
                            .split(',').map(function(s){ return Number(s); });
    var levelNames    = String(params['Level Names'] || '普通,快,更快,超快,瞬间')
                            .split(',');
    var defaultLevel  = Number(params['Default Level'] !== undefined
                            ? params['Default Level'] : 1);
    var compressEventWaits = String(params['Compress Event Waits'] || 'true') === 'true';

    // 当前档位每帧显示字数
    function accelRate() {
        var idx = ConfigManager.dialogueSpeed;
        if (idx < 0 || idx >= speedLevels.length) { return 1; }
        return speedLevels[idx] || 1;
    }

    // 是否处于加速状态：按住按键 且 档位不是"普通"
    function isAccelActive() {
        if (!Input.isPressed(accelKey)) { return false; }
        return accelRate() > 1;
    }

    // 瞬间档：真正的跳过模式（快过按住回车）
    // 除每帧显示全段外，还跳过窗口开合动画/脸图加载，并同帧关闭本段
    function isTurbo() {
        return isAccelActive() && ConfigManager.dialogueSpeed === speedLevels.length - 1;
    }

    //----------------------------- 设置持久化 ----------------------------
    ConfigManager.dialogueSpeed = defaultLevel;

    var _ConfigManager_makeData = ConfigManager.makeData;
    ConfigManager.makeData = function() {
        var config = _ConfigManager_makeData.call(this);
        config.dialogueSpeed = this.dialogueSpeed;
        return config;
    };

    var _ConfigManager_applyData = ConfigManager.applyData;
    ConfigManager.applyData = function(config) {
        _ConfigManager_applyData.call(this, config);
        this.dialogueSpeed = this.readDialogueSpeed(config);
    };

    ConfigManager.readDialogueSpeed = function(config) {
        var value = config.dialogueSpeed;
        if (value !== undefined) {
            return Number(value).clamp(0, levelNames.length - 1);
        } else {
            return defaultLevel;
        }
    };

    //------------------------------ 选项菜单 ------------------------------
    var _Window_Options_makeCommandList = Window_Options.prototype.makeCommandList;
    Window_Options.prototype.makeCommandList = function() {
        _Window_Options_makeCommandList.call(this);
        this.addCommand(optionLabel, 'dialogueSpeed');
    };

    var _Window_Options_statusText = Window_Options.prototype.statusText;
    Window_Options.prototype.statusText = function(index) {
        var symbol = this.commandSymbol(index);
        if (symbol === 'dialogueSpeed') {
            var idx = ConfigManager.dialogueSpeed;
            return levelNames[idx] !== undefined ? levelNames[idx] : '';
        }
        return _Window_Options_statusText.call(this, index);
    };

    function _cycleDialogueSpeed(delta) {
        // 引擎 Window_Options.setConfigValue 是通用的（ConfigManager[symbol] = v），
        // 直接走 changeValue 即可完成 落盘 + 重绘 + 光标 SE
        var len = levelNames.length;
        var next = (ConfigManager.dialogueSpeed + delta + len) % len;
        this.changeValue('dialogueSpeed', next);
    }

    var _Window_Options_processOk = Window_Options.prototype.processOk;
    Window_Options.prototype.processOk = function() {
        var symbol = this.commandSymbol(this.index());
        if (symbol === 'dialogueSpeed') {
            _cycleDialogueSpeed.call(this, +1);
            return;
        }
        _Window_Options_processOk.call(this);
    };

    var _Window_Options_cursorRight = Window_Options.prototype.cursorRight;
    Window_Options.prototype.cursorRight = function(wrap) {
        if (this.commandSymbol(this.index()) === 'dialogueSpeed') {
            _cycleDialogueSpeed.call(this, +1);
            return;
        }
        _Window_Options_cursorRight.call(this, wrap);
    };

    var _Window_Options_cursorLeft = Window_Options.prototype.cursorLeft;
    Window_Options.prototype.cursorLeft = function(wrap) {
        if (this.commandSymbol(this.index()) === 'dialogueSpeed') {
            _cycleDialogueSpeed.call(this, -1);
            return;
        }
        _Window_Options_cursorLeft.call(this, wrap);
    };

    //----------------------------- 对话显示加速 ---------------------------
    var _Window_Message_updateMessage = Window_Message.prototype.updateMessage;
    Window_Message.prototype.updateMessage = function() {
        if (this._textState && isAccelActive()) {
            var count = 0;
            var limit = accelRate();
            while (!this.isEndOfText(this._textState) && count < limit) {
                if (this.needsNewPage(this._textState)) {
                    this.newPage(this._textState);
                }
                this.processCharacter(this._textState);
                count++;
                if (this.pause || this._waitCount > 0) { break; }
            }
            if (this.isEndOfText(this._textState)) {
                this.onEndOfText();
                // 瞬间档：同帧关闭本段（自动翻页），无需等下一帧处理暂停
                if (isTurbo() && this.pause && !this.isAnySubWindowActive()) {
                    this.pause = false;
                    this.terminateMessage();
                }
            }
            return true;
        }
        return _Window_Message_updateMessage.call(this);
    };

    // 加速时跳过等待/开合动画。
    // 引擎 Window_Message.update 循环顺序是 updateWait → updateLoading → updateInput → updateMessage：
    //   段末/\! 暂停 = startPause → _waitCount(压缩后)+pause=true。若 pause 时不把 _waitCount 清零，
    //   updateWait 会先阻塞若干帧，updateInput 的"清暂停自动翻页"根本到不了 → 段与段之间出现间隔。
    //   因此只要处于暂停就清 _waitCount；而 \. \| 只设 _waitCount 不清 pause，仍保留"同比例压缩"的节拍等待。
    //   瞬间档额外跳过开合动画（openness ±32/帧 × 8帧）。
    //   v1.2：瞬间档只在"对话仍在进行"时强制保持窗口全开；一旦场景结束
    //   （$gameMessage 不再 busy、也没有正在显示的文本），就让窗口正常关闭，
    //   避免松键后空对话框一直悬在屏幕上。
    var _Window_Message_update = Window_Message.prototype.update;
    Window_Message.prototype.update = function() {
        if (isAccelActive()) {
            if (this.pause) {
                this._waitCount = 0;
            }
            if (isTurbo()) {
                if (!$gameMessage.isBusy() && !this._textState) {
                    // 场景结束：允许窗口正常关闭
                    this._opening = false;
                    if (!this.isClosing() && this.isOpen()) {
                        this.close();
                    }
                } else {
                    // 对话仍在进行：跳过开合动画，保持全开
                    this._opening = false;
                    this._closing = false;
                    this.openness = 255;
                }
            }
        }
        return _Window_Message_update.call(this);
    };

    // 瞬间档：不等脸图加载（原逻辑 bitmap 未就绪会阻塞整帧）
    var _Window_Message_updateLoading = Window_Message.prototype.updateLoading;
    Window_Message.prototype.updateLoading = function() {
        if (isTurbo()) {
            this._faceBitmap = null;
            return false;
        }
        return _Window_Message_updateLoading.call(this);
    };

    // 事件里的"等待N帧"(code 230) 按档位倍率压缩：
    // 游戏对话常在两句之间插◆等待做节奏，不压缩的话瞬间档文字跳段后仍停一整段。
    // 各档位：瞬间(÷999→1帧)、超快÷8、更快÷4、快÷2；由 Compress Event Waits 开关控制(默认开)。
    var _Game_Interpreter_command230 = Game_Interpreter.prototype.command230;
    Game_Interpreter.prototype.command230 = function() {
        if (compressEventWaits && isAccelActive()) {
            this.wait(Math.max(1, Math.floor(this._params[0] / accelRate())));
            return true;
        }
        return _Game_Interpreter_command230.call(this);
    };

    // 强制限速：\. \| 等控制码的等待帧数按档位压缩
    var _Window_Message_startWait = Window_Message.prototype.startWait;
    Window_Message.prototype.startWait = function(count) {
        if (isAccelActive()) {
            count = Math.floor(count / accelRate());
        }
        _Window_Message_startWait.call(this, count);
    };

    // 页面/\! 暂停：加速时自动跳过（选项/数字/物品子窗口激活时不接管，保持引擎原样）
    var _Window_Message_updateInput = Window_Message.prototype.updateInput;
    Window_Message.prototype.updateInput = function() {
        if (this.pause && isAccelActive() && !this.isAnySubWindowActive()) {
            this.pause = false;
            if (!this._textState) {
                this.terminateMessage();
            }
            return true;
        }
        return _Window_Message_updateInput.call(this);
    };

    //----------------------------- 滚动文本 -------------------------------
    var _Window_ScrollText_scrollSpeed = Window_ScrollText.prototype.scrollSpeed;
    Window_ScrollText.prototype.scrollSpeed = function() {
        var speed = _Window_ScrollText_scrollSpeed.call(this);
        if (isAccelActive()) {
            speed *= accelRate();
        }
        return speed;
    };

    //----------------------------- 战斗日志 -------------------------------
    var _Window_BattleLog_messageSpeed = Window_BattleLog.prototype.messageSpeed;
    Window_BattleLog.prototype.messageSpeed = function() {
        var speed = _Window_BattleLog_messageSpeed.call(this);
        if (isAccelActive()) {
            speed = Math.max(1, Math.floor(speed / accelRate()));
        }
        return speed;
    };

    //------------------ 停用 UTA_MessageSkip 的裸跳，避免同键冲突 ----------
    if (typeof utakata !== 'undefined' && utakata.MessageSkip) {
        utakata.MessageSkip.isPressedMsgSkipButton = function() { return false; };
    }

    console.log('[AilushaDialogueSpeed v1.2] loaded. AccelKey=' + accelKey +
                ' Levels=[' + speedLevels.join(',') + '] default=' + defaultLevel +
                ' compressEventWaits=' + compressEventWaits);
})();
