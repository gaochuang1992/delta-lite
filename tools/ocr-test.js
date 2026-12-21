/**
 * OCR 自检（装完插件后跑一次，确认能用、顺便看识别质量）
 * ------------------------------------------------------------------
 * 用法: AutoJs6 里运行本文件，屏幕停在要看的那一页（游戏登录页 / 特勤处都行）
 * 结果: 控制台 + /sdcard/三角洲助手/ocr.txt + 截图
 */
var util = require("../lib/util.js");
var a11y = require("../lib/a11y.js");
var ocrMod = require("../lib/ocr.js");
var S = require("../lib/state.js").S;

var REPORT = util.dataPath("ocr.txt");
var lines = [];

function say(s) {
  lines.push(s);
  util.log(s);
}

function main() {
  util.setLogFile("ocr.log");
  util.initScreen();
  S.cfg = require("../config.js");

  a11y.ensure(15000);

  say("===== OCR 自检 " + new Date().toLocaleString() + " =====");
  say("屏幕: " + S.W + "x" + S.H);

  var mode = "(读取失败)";
  try { mode = String(ocr.mode); } catch (e) { /* ignore */ }
  say("ocr.mode: " + mode);
  try {
    if (typeof ocr !== "undefined" && ocr && typeof ocr.summary === "function") {
      say("ocr.summary(): " + ocr.summary().replace(/\n/g, " | "));
    }
  } catch (e2) { /* ignore */ }
  say("封装状态: " + ocrMod.summary());

  if (!ocrMod.available()) {
    say("");
    say("OCR 不可用 → 打开 AutoJs6 侧边栏「插件」→ 找到 Rapid OCR → 启用 + 授权");
    say("（装完插件后，AutoJs6 可能要重启一次才认到）");
    save();
    util.toastMsg("OCR 不可用: " + ocrMod.reason());
    return;
  }

  var img = util.capture();
  if (!img) {
    say("截图失败：没有拿到屏幕录制权限，OCR 无法工作");
    save();
    util.toastMsg("没有截图权限");
    return;
  }
  say("截图: " + util.imgWidth(img) + "x" + util.imgHeight(img));

  var t0 = Date.now();
  var list = ocrMod.items(img, true);
  var cost = Date.now() - t0;
  say("");
  say("识别耗时: " + cost + "ms | 条目: " + list.length);
  var max = Math.min(list.length, 80);
  for (var i = 0; i < max; i++) {
    var it = list[i];
    say("  \"" + it.text + "\"  (" + Math.round(it.x) + "," + Math.round(it.y) + ")-(" +
      Math.round(it.x + it.w) + "," + Math.round(it.y + it.h) + ")  conf=" + it.conf);
  }

  say("");
  say("再看一次纯文本: " + ocrMod.texts(img, true).join(" | ").slice(0, 400));

  var p = util.saveShot(img, "ocr-" + Date.now());
  say("截图已保存: " + p);

  save();
  util.toastMsg("OCR 可用, 识别 " + list.length + " 条, " + cost + "ms");
}

function save() {
  try {
    files.write(REPORT, lines.join("\n") + "\n");
  } catch (e) { /* ignore */ }
}

try {
  main();
} catch (e) {
  try { util.log("OCR 自检异常: " + e); } catch (e1) { /* ignore */ }
  try { util.toastMsg("OCR 自检异常: " + e); } catch (e2) { /* ignore */ }
}
