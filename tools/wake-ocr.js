/**
 * 一键唤醒 / 自检 OCR 插件
 * ------------------------------------------------------------------
 * 背景: APK 装好后如果从没被启动过，MIUI 会把插件包标成 stopped=true，
 *       AutoJs6 就绑不上它的 Service，报 "bindService failed ... stopped=true"。
 *       插件自带 WakeActivity 专门清这个状态，但受 org.autojs.permission.PLUGIN 保护，
 *       只有 AutoJs6 自己能拉起（adb shell 会被拒绝）。
 *
 * 用法: AutoJs6 里运行本文件 → 再跑 main.js。
 * 结果: /sdcard/三角洲助手/wake.txt
 */
var util = require("../lib/util.js");
var ocrMod = require("../lib/ocr.js");
var S = require("../lib/state.js").S;

var REPORT = util.dataPath("wake.txt");
var lines = [];

function say(s) {
  lines.push(s);
  util.log(s);
}

function save() {
  try {
    files.write(REPORT, lines.join("\n") + "\n");
  } catch (e) { /* ignore */ }
}

function main() {
  S.cfg = require("../config.js");
  util.setLogFile("wake.log");
  util.initScreen();

  say("===== 唤醒 OCR 插件 " + new Date().toLocaleString() + " =====");
  say("插件包: " + ocrMod.HOST_PKG);
  say("唤醒前: " + ocrMod.summary());

  say("调用 WakeActivity ...");
  ocrMod.wake();
  sleep(2500);

  var ok = ocrMod.available();
  say("唤醒后: " + ocrMod.summary());
  say("available = " + ok);

  if (ok) {
    say("引擎: " + ocrMod.engineName());
    if (util.prepareCapture(1)) {
      var t0 = Date.now();
      var list = ocrMod.items(null, true);
      say("试识别: " + list.length + " 条, 耗时 " + (Date.now() - t0) + "ms");
      var n = 0;
      for (var i = 0; i < list.length && n < 10; i++) {
        say("  \"" + list[i].text + "\" @(" + Math.round(list[i].cx) + "," + Math.round(list[i].cy) + ")");
        n++;
      }
      util.toastMsg("OCR 可用（" + ocrMod.engineName() + "）");
    } else {
      say("OCR 可用，但没有截图权限（运行 main.js 时再授权即可）");
      util.toastMsg("OCR 可用，但没有截图权限");
    }
  } else {
    say("");
    say("仍不可用。原因: " + ocrMod.reason());
    say("处理: 打开 AutoJs6 侧边栏「插件」→ 找到 Rapid OCR → 点「启用」/「授权」");
    util.toastMsg("OCR 仍不可用，请到「插件」页启用");
  }

  save();
}

try {
  main();
} catch (e) {
  try { util.log("唤醒工具异常: " + e); } catch (e1) { /* ignore */ }
  try { util.toastMsg("异常: " + e); } catch (e2) { /* ignore */ }
  try { save(); } catch (e3) { /* ignore */ }
}
