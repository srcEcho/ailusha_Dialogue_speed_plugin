//=============================================================================
// AilushaDialogueSpeed 冒烟测试
// 模拟 RMMV 引擎环境，加载插件后验证： 
//   1. ConfigManager 持久化（makeData/applyData/readDialogueSpeed/clamp）
//   2. Window_Options 选项条目（新增 dialogueSpeed、状态文本、OK/左右循环）
//   3. Window_Message 按档位每帧推进 N 字、startWait 压缩、updateInput 跳暂停
//   4. Window_ScrollText 滚动速度倍增
//   5. Window_BattleLog 消息间隔缩短
//   6. UTA_MessageSkip 被停用
//   7. (v1.2) Game_Interpreter.command230 事件等待按档位压缩（代码默认开）
//   8. (v1.2) 瞬间档场景结束时窗口正常关闭（不再一直悬着）
// 档位索引 → 每帧字数：普通0=1, 快1=2, 更快2=4, 超快3=8, 瞬间4=999
// 运行：node smoke_dialogue_speed.js
//=============================================================================
'use strict';

var fs = require('fs');
var path = require('path');
var PLUGIN_PATH = path.join(__dirname, 'AilushaDialogueSpeed.js');

var asserts = 0, fails = 0;
function ok(cond, label) {
    asserts++;
    if (!cond) {
        fails++;
        console.log('  FAIL: ' + label);
    }
}
function eq(actual, expected, label) {
    var pass = actual === expected;
    asserts++;
    if (!pass) {
        fails++;
        console.log('  FAIL: ' + label + '  (got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) + ')');
    }
}

// 档位常量（与插件 Speed Levels / Level Names 对应）
var LV = { 普通: 0, 快: 1, 更快: 2, 超快: 3, 瞬间: 4 };

//------------------------------- 引擎 mock -------------------------------
Number.prototype.clamp = function(min, max) {
    return Math.min(Math.max(this, min), max);
};

global.PluginManager = {
    _params: {
        'AilushaDialogueSpeed': {
            'Accel Key': 'control',
            'Option Label': '对话加速速度',
            'Speed Levels': '1,2,4,8,999',
            'Level Names': '普通,快,更快,超快,瞬间',
            'Default Level': '1'
            // 注意: 不传 Compress Event Waits —— 正好验证插件代码默认值 'true'
            // (真实游戏 plugins.js 注册同样不传该参数)
        }
    },
    parameters: function(name) { return this._params[name] || {}; }
};

global.ConfigManager = {
    alwaysDash: false,
    commandRemember: false,
    bgmVolume: 100, bgsVolume: 100, meVolume: 100, seVolume: 100,
    makeData: function() {
        return {
            alwaysDash: this.alwaysDash,
            commandRemember: this.commandRemember,
            bgmVolume: this.bgmVolume, bgsVolume: this.bgsVolume,
            meVolume: this.meVolume, seVolume: this.seVolume
        };
    },
    applyData: function(config) {
        this.alwaysDash = this.readFlag(config, 'alwaysDash');
        this.commandRemember = this.readFlag(config, 'commandRemember');
    },
    readFlag: function(config, name) { return !!config[name]; },
    readVolume: function(config, name) { return config[name] || 0; }
};

global.Input = {
    keyMapper: { tab: 9, control: 17, shift: 16 },
    _pressed: {},
    isPressed: function(keyName) { return !!this._pressed[keyName]; }
};

// ----------------------------- Window_Message ----------------------------
// 基础 updateMessage 忠实复刻引擎：正常时每帧推进 1 字（_showFast 才连推）
function FakeWindowMessage() {}
FakeWindowMessage.prototype.updateMessage = function() {
    if (this._textState) {
        while (!this.isEndOfText(this._textState)) {
            if (this.needsNewPage(this._textState)) { this.newPage(this._textState); }
            this.updateShowFast();
            this.processCharacter(this._textState);
            if (!this._showFast && !this._lineShowFast) { break; }
            if (this.pause || this._waitCount > 0) { break; }
        }
        if (this.isEndOfText(this._textState)) { this.onEndOfText(); }
        return true;
    }
    return false;
};
FakeWindowMessage.prototype.isEndOfText = function(state) { return state.index >= state.text.length; };
FakeWindowMessage.prototype.needsNewPage = function(state) { return state.y + state.height > this._height; };
FakeWindowMessage.prototype.newPage = function(state) { state.y = 0; state.x = 0; };
FakeWindowMessage.prototype.updateShowFast = function() {
    if (this.isTriggered('ok') || this.isTriggered('shift')) { this._showFast = true; }
};
FakeWindowMessage.prototype.isTriggered = function(name) { return false; };
FakeWindowMessage.prototype.processCharacter = function(state) { state.index++; };
// 引擎式 onEndOfText：startInput 失败才 startPause/terminate，然后 _textState=null
FakeWindowMessage.prototype.startInput = function() {
    if (this._hasChoice) { return true; }
    return false;
};
FakeWindowMessage.prototype.onEndOfText = function() {
    this._ended = true;
    if (!this.startInput()) {
        if (!this._pauseSkip) {
            this.startPause();
        } else {
            this.terminateMessage();
        }
    }
    this._textState = null;
};
FakeWindowMessage.prototype.startWait = function(count) { this._waitCount = count; };
FakeWindowMessage.prototype.startPause = function() { this.startWait(10); this.pause = true; };
FakeWindowMessage.prototype.updateInput = function() {
    if (this.pause) {
        if (this._triggered) {
            this.pause = false;
            if (!this._textState) { this.terminateMessage(); }
        }
        return true;
    }
    return false;
};
FakeWindowMessage.prototype.terminateMessage = function() {
    this._terminated = true;
    this.close();
};
FakeWindowMessage.prototype.open = function() {
    if (this.openness < 255) { this._opening = true; }
    this._closing = false;
};
FakeWindowMessage.prototype.close = function() {
    if (this.openness > 0) { this._closing = true; }
    this._opening = false;
};
// 引擎式 Window_Base.updateOpen/updateClose：openness ±32/帧
FakeWindowMessage.prototype.updateWait = function() {
    if (this._waitCount > 0) { this._waitCount--; return true; }
    return false;
};
FakeWindowMessage.prototype.isOpening = function() { return !!this._opening; };
FakeWindowMessage.prototype.isClosing = function() { return !!this._closing; };
FakeWindowMessage.prototype.isOpen = function() { return this.openness > 0; };
FakeWindowMessage.prototype.canStart = function() { return !!this._hasText; };
FakeWindowMessage.prototype.startMessage = function() {
    this._textState = { index: 0, text: this._nextText || '', x: 0, y: 0, height: 10 };
    this.open();
};
FakeWindowMessage.prototype.checkToNotClose = function() {
    if (this.isClosing() && this.isOpen()) {
        if (this.canStart()) { this.open(); }
    }
};
// 忠实复刻引擎 Window_Message.update 主循环：updateWait → updateLoading → updateInput → updateMessage
// （startPause 残留的 _waitCount 若不先被加速插件清零，会在这里阻塞，段与段之间出现间隔）
FakeWindowMessage.prototype.update = function() {
    if (this._opening) {
        this.openness += 32;
        if (this.openness >= 255) { this._opening = false; }
    }
    if (this._closing) {
        this.openness -= 32;
        if (this.openness <= 0) { this._closing = false; }
    }
    this.openness = this.openness.clamp(0, 255);
    this.checkToNotClose();
    if (!this.isOpening() && !this.isClosing()) {
        if (this.updateWait()) { return; }
        else if (this.updateLoading()) { return; }
        else if (this.updateInput()) { return; }
        else if (this.updateMessage()) { return; }
        else if (this.canStart()) { this.startMessage(); }
        else { this.startInput(); return; }
    }
};
FakeWindowMessage.prototype.updateLoading = function() {
    if (this._faceBitmap) {
        if (this._faceBitmap.isReady()) {
            this._faceBitmap = null;
            return false;
        }
        return true;
    }
    return false;
};
FakeWindowMessage.prototype.isAnySubWindowActive = function() {
    return !!this._subWindowActive;
};
global.Window_Message = FakeWindowMessage;

// ------------------------------ Game_Interpreter ---------------------------
function FakeInterpreter() {}
FakeInterpreter.prototype.command230 = function() {
    this.wait(this._params[0]);
    return true;
};
FakeInterpreter.prototype.wait = function(duration) { this._waitCount = duration; };
global.Game_Interpreter = FakeInterpreter;

// ------------------------------ Window_Options ----------------------------
function FakeWindowOptions() { this._list = []; this._index = 0; this._sePlayed = false; }
FakeWindowOptions.prototype.makeCommandList = function() {
    this.addCommand('步行', 'alwaysDash');
    this.addCommand('记忆指令', 'commandRemember');
};
FakeWindowOptions.prototype.addCommand = function(name, symbol) {
    this._list.push({ name: name, symbol: symbol, enabled: true });
};
FakeWindowOptions.prototype.commandSymbol = function(index) { return this._list[index].symbol; };
FakeWindowOptions.prototype.index = function() { return this._index; };
FakeWindowOptions.prototype.findSymbol = function(symbol) {
    for (var i = 0; i < this._list.length; i++) {
        if (this._list[i].symbol === symbol) { return i; }
    }
    return -1;
};
// 忠实复刻 rpg_windows.js:2770-2785 —— 通用读写、值变化才 redraw+SE
FakeWindowOptions.prototype.getConfigValue = function(symbol) {
    return ConfigManager[symbol];
};
FakeWindowOptions.prototype.setConfigValue = function(symbol, value) {
    ConfigManager[symbol] = value;
};
FakeWindowOptions.prototype.changeValue = function(symbol, value) {
    var lastValue = this.getConfigValue(symbol);
    if (lastValue !== value) {
        this.setConfigValue(symbol, value);
        this.redrawItem(this.findSymbol(symbol));
        this._sePlayed = true;
    }
};
FakeWindowOptions.prototype.redrawItem = function(index) { this._redrawIndex = index; };
FakeWindowOptions.prototype.isVolumeSymbol = function(symbol) { return symbol.indexOf('Volume') >= 0; };
FakeWindowOptions.prototype.volumeOffset = function() { return 20; };
FakeWindowOptions.prototype.cursorRight = function(wrap) {
    var symbol = this.commandSymbol(this.index());
    if (this.isVolumeSymbol(symbol)) {
        this.changeValue(symbol, this.getConfigValue(symbol) + this.volumeOffset());
    } else if (symbol === 'alwaysDash' || symbol === 'commandRemember') {
        this.changeValue(symbol, !this.getConfigValue(symbol));
    }
};
FakeWindowOptions.prototype.cursorLeft = function(wrap) {
    var symbol = this.commandSymbol(this.index());
    if (this.isVolumeSymbol(symbol)) {
        this.changeValue(symbol, this.getConfigValue(symbol) - this.volumeOffset());
    } else if (symbol === 'alwaysDash' || symbol === 'commandRemember') {
        this.changeValue(symbol, !this.getConfigValue(symbol));
    }
};
FakeWindowOptions.prototype.processOk = function() {
    var symbol = this.commandSymbol(this.index());
    if (this.isVolumeSymbol(symbol)) {
        this.changeValue(symbol, this.getConfigValue(symbol) + this.volumeOffset());
    } else {
        this.changeValue(symbol, !this.getConfigValue(symbol));
    }
};
FakeWindowOptions.prototype.statusText = function(index) {
    var symbol = this.commandSymbol(index);
    if (symbol === 'alwaysDash') { return ConfigManager.alwaysDash ? 'ON' : 'OFF'; }
    if (symbol === 'commandRemember') { return ConfigManager.commandRemember ? 'ON' : 'OFF'; }
    return '';
};
global.Window_Options = FakeWindowOptions;

// ------------------------------ Scroll/Battle -----------------------------
function FakeWindowScrollText() {}
FakeWindowScrollText.prototype.scrollSpeed = function() {
    return $gameMessage.scrollSpeed() / 2;
};
global.Window_ScrollText = FakeWindowScrollText;
global.$gameMessage = {
    scrollSpeed: function() { return 2; },
    scrollNoFast: function() { return false; },
    _busy: false,
    isBusy: function() { return !!this._busy; }
};

function FakeWindowBattleLog() {}
FakeWindowBattleLog.prototype.messageSpeed = function() { return 16; };
global.Window_BattleLog = FakeWindowBattleLog;

// --------------------------------- utakata --------------------------------
global.utakata = {
    MessageSkip: { isPressedMsgSkipButton: function() { return true; } }
};

//------------------------------ 加载插件本体 -------------------------------
console.log('== 加载插件 ==');
var pluginSrc = fs.readFileSync(PLUGIN_PATH, 'utf8');
eval(pluginSrc);

// 按住键 + 切档位
function accelOn(level) { ConfigManager.dialogueSpeed = level; Input._pressed.control = true; }
function accelOff() { Input._pressed.control = false; }

//==================== 1. ConfigManager 持久化 ====================
console.log('== 1. ConfigManager 持久化 ==');
eq(ConfigManager.dialogueSpeed, 1, '默认档位 = Default Level(1=快)');

var data = ConfigManager.makeData();
eq(data.dialogueSpeed, 1, 'makeData 包含 dialogueSpeed=1');

ConfigManager.dialogueSpeed = LV.更快;
eq(ConfigManager.makeData().dialogueSpeed, LV.更快, '改档后 makeData 跟随');

ConfigManager.applyData({ dialogueSpeed: LV.超快 });
eq(ConfigManager.dialogueSpeed, LV.超快, 'applyData 读取 dialogueSpeed=超快');

ConfigManager.applyData({ dialogueSpeed: 999 });
eq(ConfigManager.dialogueSpeed, LV.瞬间, '越界 clamp 到最后一档(瞬间)');

ConfigManager.applyData({});
eq(ConfigManager.dialogueSpeed, 1, '配置缺失回退默认档(快)');
ConfigManager.dialogueSpeed = LV.快;

//==================== 2. Window_Options 选项条目 ====================
console.log('== 2. Window_Options ==');
var opt = new Window_Options();
opt.makeCommandList();
var dsIdx = opt.findSymbol('dialogueSpeed');
ok(dsIdx >= 0, '命令列表包含 dialogueSpeed 条目');
eq(opt.statusText(dsIdx), '快', '档位快 状态文本 = "快"');

// OK 循环 +1
ConfigManager.dialogueSpeed = LV.快;
opt._index = dsIdx;
opt._redrawIndex = -1; opt._sePlayed = false;
opt.processOk();
eq(ConfigManager.dialogueSpeed, LV.更快, 'OK 键 快→更快');
eq(opt.statusText(dsIdx), '更快', '档位更快 状态文本 = "更快"');
eq(opt._redrawIndex, dsIdx, '循环后重绘该行');
ok(opt._sePlayed === true, '循环时播放光标 SE');

// 右箭头 +1，循环回绕
opt.cursorRight();
eq(ConfigManager.dialogueSpeed, LV.超快, '右箭头 更快→超快');
opt.cursorRight();
eq(ConfigManager.dialogueSpeed, LV.瞬间, '右箭头 超快→瞬间');
opt.cursorRight();
eq(ConfigManager.dialogueSpeed, LV.普通, '右箭头 瞬间→普通 回绕');

// 左箭头 -1
opt.cursorLeft();
eq(ConfigManager.dialogueSpeed, LV.瞬间, '左箭头 普通→瞬间 回绕');

// 非本插件条目仍走原逻辑
opt._index = opt.findSymbol('alwaysDash');
opt.processOk();
eq(ConfigManager.alwaysDash, true, 'alwaysDash 开关仍正常');
opt.cursorLeft();
eq(ConfigManager.alwaysDash, false, 'alwaysDash 再切回');
ConfigManager.dialogueSpeed = LV.快;

//==================== 3. Window_Message 每帧推进 ====================
console.log('== 3. Window_Message 对话显示 ==');
function mkMsg() {
    var w = new Window_Message();
    w._height = 10;
    w.pause = false;
    w._waitCount = 0;
    w._terminated = false;
    w._ended = false;
    w._showFast = false;
    w._lineShowFast = false;
    w._pauseSkip = false;
    w._hasChoice = false;
    w._subWindowActive = false;
    w._faceBitmap = null;
    w.openness = 255;
    w._opening = false;
    w._closing = false;
    w._textState = { text: 'ABCDEFGHIJKLMNOP', index: 0, x: 0, y: 0, height: 1 };
    return w;
}

// 档位快(2字/帧)：一次 updateMessage 推进 2 字
accelOn(LV.快);
var w = mkMsg();
w.updateMessage();
eq(w._textState.index, 2, '快(2字/帧) 一次推进 2 字');

// 档位超快(8字/帧)
accelOn(LV.超快);
var w = mkMsg();
w.updateMessage();
eq(w._textState.index, 8, '超快(8字/帧) 一次推进 8 字');

// 档位更快(4字/帧)
accelOn(LV.更快);
var w = mkMsg();
w.updateMessage();
eq(w._textState.index, 4, '更快(4字/帧) 一次推进 4 字');

// 档位普通(1字/帧)按住键也不加速 → 走基础逐字
accelOn(LV.普通);
var w = mkMsg();
w.updateMessage();
eq(w._textState.index, 1, '普通(1字/帧) 按住键也只推进 1 字');

// 松开键（档位快不变）也只推进 1 字
accelOff();
var w = mkMsg();
w.updateMessage();
eq(w._textState.index, 1, '松开按键 回退到 1 字/帧');

// 文本短于档位时推进到结尾并触发 onEndOfText（onEndOfText 后 _textState 置 null，先留引用）
accelOn(LV.超快);
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 0; w._ended = false;
w._showFast = false; w._lineShowFast = false;
w._pauseSkip = false; w._hasChoice = false; w._subWindowActive = false;
w._textState = { text: 'AB', index: 0, x: 0, y: 0, height: 1 };
var st = w._textState;
w.updateMessage();
eq(st.index, 2, '短文本推进到结尾');
ok(w._ended === true, '推进到结尾触发 onEndOfText');
accelOff();

// startWait 压缩：\.(15帧) 按档位压缩
var w = new Window_Message();
w.pause = false; w._waitCount = 0;
accelOn(LV.快);        // 2字/帧
w.startWait(15);
eq(w._waitCount, 7, 'startWait(15) 快档 → floor(15/2)=7');
accelOn(LV.超快);      // 8字/帧
w.startWait(15);
eq(w._waitCount, 1, 'startWait(15) 超快 → floor(15/8)=1');
accelOn(LV.瞬间);      // 999字/帧
w.startWait(15);
eq(w._waitCount, 0, 'startWait(15) 瞬间 → 0 帧（等待消失）');
ConfigManager.dialogueSpeed = LV.快;
accelOff();

// updateInput 跳暂停：\! 页面暂停时加速自动继续
var w = new Window_Message();
w.pause = true;
w._textState = { text: 'X', index: 0, x: 0, y: 0, height: 1 };
accelOn(LV.快);
var ret = w.updateInput();
eq(ret, true, '暂停+加速 返回 true');
eq(w.pause, false, '暂停+加速 清除 pause');
ok(w._terminated !== true, '中途暂停不终止消息');
accelOff();

// 消息末尾暂停：加速时 terminate
var w = new Window_Message();
w.pause = true;
w._textState = null;
accelOn(LV.快);
w.updateInput();
ok(w._terminated === true, '末尾暂停+加速 自动终止消息');
accelOff();

// 无加速：暂停保持原样
var w = new Window_Message();
w.pause = true;
w._textState = null;
var ret = w.updateInput();
eq(w.pause, true, '无加速 暂停保持');
eq(ret, true, '无加速 暂停仍返回 true');

//==================== 3b. 瞬间档 turbo 跳过模式 ====================
console.log('== 3b. 瞬间档(turbo) ==');

// 同帧关闭：文本推完立刻 terminate（自动翻页），不用等下一帧
accelOn(LV.瞬间);
var w = mkMsg();
w._textState = { text: 'AB', index: 0, x: 0, y: 0, height: 1 };
w.updateMessage();
eq(w._textState, null, 'turbo 推完文本 _textState 置空');
ok(w._ended === true, 'turbo 推完触发 onEndOfText');
ok(w._terminated === true, 'turbo 同帧自动关闭本段(翻页)');
eq(w.pause, false, 'turbo 同帧清除暂停');
accelOff();

// 选项不被跳过：消息以选项结束时不自动关闭
accelOn(LV.瞬间);
var w = mkMsg();
w._hasChoice = true;
w._textState = { text: 'AB', index: 0, x: 0, y: 0, height: 1 };
w.updateMessage();
ok(w._ended === true, '有选项时仍显示完文本');
ok(w._terminated !== true, '有选项时不自动关闭');
accelOff();

// update：对话进行中跳过开合动画，强制全开 + 清残留等待
accelOn(LV.瞬间);
$gameMessage._busy = true;   // 有消息在途 → 仍在对话中
var w = new Window_Message();
w._height = 10; w.pause = true; w._waitCount = 5;
w._opening = true; w._closing = true; w.openness = 100;
w._textState = null;
w.update();  // 引擎循环内 updateInput→terminate 会把 _closing 短暂置回 true
w.update();  // 稳态: 下一帧 update 开头再次被清(与实机一致, 每帧开头都清)
eq(w.openness, 255, 'turbo 对话中 update 强制全开(255)');
eq(w._opening, false, 'turbo 对话中 update 清 _opening');
eq(w._closing, false, 'turbo 对话中 update 稳态清 _closing');
eq(w._waitCount, 0, 'turbo 对话中 update 清残留等待');
$gameMessage._busy = false;
accelOff();

// v1.2 场景结束：无消息在途且窗口空开 → 让窗口正常关闭（不再一直悬着）
accelOn(LV.瞬间);
$gameMessage._busy = false;
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 0;
w._opening = false; w._closing = false; w.openness = 255;
w._textState = null;
w.update();
ok(w.isClosing() === true, 'turbo 场景结束 触发窗口关闭');
ok(w._opening === false, 'turbo 场景结束 不清回开启动画');
accelOff();

// v1.2 场景结束且已在下动画：不强行打断关闭
accelOn(LV.瞬间);
$gameMessage._busy = false;
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 0;
w._opening = false; w._closing = true; w.openness = 100;
w._textState = null;
w.update();
eq(w._closing, true, 'turbo 场景结束 已关闭中不被打断');
ok(w.openness < 255, 'turbo 场景结束 不强制回到全开');
accelOff();

// 窗口全关(openness 0)且场景结束：不误触发关闭
accelOn(LV.瞬间);
$gameMessage._busy = false;
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 0;
w._opening = false; w._closing = false; w.openness = 0;
w._textState = null;
w.update();
ok(w.isClosing() === false, 'turbo 场景结束 窗口已关闭时不动');
accelOff();

// 无加速：不开窗也不关窗，完全走引擎
accelOff();
$gameMessage._busy = false;
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 3;
w._opening = false; w._closing = false; w.openness = 255;
w._textState = null;
w.update();
eq(w.openness, 255, '非加速 窗口保持现状');
eq(w._waitCount, 2, '非加速 仅引擎正常-1,不归零');

// 非 turbo：开合动画照常（openness ±32/帧）
var w = new Window_Message();
w._opening = true; w._closing = false; w.openness = 100;
w._waitCount = 3;
w.update();
eq(w.openness, 132, '非turbo 开合动画 +32/帧');
eq(w._opening, true, '非turbo 未开完仍在开');
eq(w._waitCount, 3, '非turbo 不动 _waitCount');

// 段间无间隔（非turbo加速也要立即翻页）：
// 引擎循环 updateWait 先于 updateInput —— 段末 startPause 的残留 _waitCount 必须被加速清除，
// 否则 updateWait 先阻塞压缩后的帧数，updateInput 的"自动翻页"到不了 → 段与段之间出现时间间隔。
accelOn(LV.快); // rate=2
var w = new Window_Message();
w._height = 10; w.pause = false; w._waitCount = 0; w._terminated = false; w._hasChoice = false;
w.openness = 0;  // 初始关闭(无开合动画参与)
w._textState = { text: 'ABCD', index: 0, x: 0, y: 0, height: 1 };
w.update();  // 帧1: 快档推进2字 → index=2
w.update();  // 帧2: 推进2字 → index=4(末尾) → onEndOfText → startPause
ok(w._ended === true, '快档 4字两帧推完触发 onEndOfText');
ok(w.pause === true && w._waitCount === 5, '段末 startPause 置暂停(等待压缩 floor(10/2)=5)');
w.update();  // 帧3: 加速清 _waitCount → updateWait 不阻塞 → updateInput 清暂停+终止
ok(w._terminated === true, '段末下一帧立即终止(无段间间隔)');
ok(w._waitCount === 0 && w.pause === false, '残留等待清零, 暂停已解除');
accelOff();

// updateLoading：瞬间档不等脸图
accelOn(LV.瞬间);
var w = new Window_Message();
w._faceBitmap = { isReady: function() { return false; } };
eq(w.updateLoading(), false, 'turbo 不等脸图加载');
eq(w._faceBitmap, null, 'turbo 清掉脸图引用');
accelOff();
var w = new Window_Message();
w._faceBitmap = { isReady: function() { return false; } };
eq(w.updateLoading(), true, '非turbo 仍阻塞等脸图');

// command230：事件 wait 按档位压缩（依赖插件代码默认 Compress Event Waits=true，注册不传该参数时同样生效）
accelOn(LV.瞬间);            // rate 999
var it = new Game_Interpreter();
it._params = [60];
it.command230();
eq(it._waitCount, 1, '瞬间 事件wait 60 → 1 帧');
it._waitCount = 0;
accelOn(LV.快);              // rate 2
it.command230();
eq(it._waitCount, 30, '快 事件wait 60 → 30 帧(÷2)');
it._waitCount = 0;
accelOn(LV.更快);            // rate 4
it.command230();
eq(it._waitCount, 15, '更快 事件wait 60 → 15 帧(÷4)');
it._waitCount = 0;
accelOff();
it.command230();
eq(it._waitCount, 60, '非加速 事件wait 保持 60');

//==================== 4. Window_ScrollText 滚动加速 ====================
console.log('== 4. Window_ScrollText ==');
var sc = new Window_ScrollText();
eq(sc.scrollSpeed(), 1, '基础滚动速度 = 2/2 = 1');
accelOn(LV.快);
eq(sc.scrollSpeed(), 2, '快档滚动 ×2');
accelOn(LV.超快);
eq(sc.scrollSpeed(), 8, '超快滚动 ×8');
accelOff();

//==================== 5. Window_BattleLog 战斗日志 ====================
console.log('== 5. Window_BattleLog ==');
var bl = new Window_BattleLog();
eq(bl.messageSpeed(), 16, '基础消息间隔 16');
accelOn(LV.快);
eq(bl.messageSpeed(), 8, '快档 → 8');
accelOn(LV.超快);
eq(bl.messageSpeed(), 2, '超快 → 2');
accelOn(LV.瞬间);
eq(bl.messageSpeed(), 1, '瞬间 → 保底 1（不为 0）');
accelOff();

//==================== 6. UTA_MessageSkip 停用 ====================
console.log('== 6. UTA_MessageSkip ==');
eq(utakata.MessageSkip.isPressedMsgSkipButton(), false, 'UTA 裸跳被停用(返回 false)');

//------------------------------- 汇总 ---------------------------------
console.log('');
console.log('断言 ' + asserts + ' 项，失败 ' + fails + ' 项');
process.exit(fails === 0 ? 0 : 1);
