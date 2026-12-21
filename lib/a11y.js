/**
 * 无障碍服务状态检测
 * ------------------------------------------------------------------
 * 为什么不用 `if (!auto.waitFor())` 来判断:
 *   AutoJs6 6.8.0 的 auto.waitFor() 返回值并不可靠（实测服务已连接、系统里
 *   "Bound services: AutoJs6" 也在，但它的返回值不是 true），于是脚本会误报
 *   "请先开启无障碍服务"。
 *
 * 这里改成三重判断，任一成立即认为可用:
 *   1. auto.service 有实例（服务已绑定）
 *   2. auto.root 能取到根节点
 *   3. 真的用选择器读一次节点，能读到（功能性验证，最可靠）
 */
var util = require("./util.js");

function serviceObj() {
  try {
    if (typeof auto === "undefined" || !auto) return null;
    return auto.service || null;
  } catch (e) {
    return null;
  }
}

function rootNode() {
  try {
    if (typeof auto === "undefined" || !auto) return null;
    return auto.root || null;
  } catch (e) {
    return null;
  }
}

function nodeCount() {
  try {
    return util.toArray(classNameMatches(/.+/).find()).length;
  } catch (e) {
    return -1;
  }
}

/** 是否可用（已连接） */
function isConnected() {
  if (serviceObj()) return true;
  if (rootNode()) return true;
  return nodeCount() > 0;
}

function describe(v) {
  if (typeof v === "undefined") return "undefined";
  if (v === null) return "null";
  return typeof v + " (" + String(v) + ")";
}

/** 一行诊断信息，写日志用 */
function detail() {
  return "auto=" + (typeof auto) +
    " service=" + (serviceObj() ? "有" : "无") +
    " root=" + (rootNode() ? "有" : "无") +
    " 节点数=" + nodeCount();
}

/**
 * 确保无障碍可用。
 * 已连接: 立即返回 true（不会去调用 waitFor，避免被它的返回值坑到）
 * 未连接: 调用一次 auto.waitFor()（会跳到系统无障碍设置页），然后在 timeoutMs 内轮询
 */
function ensure(timeoutMs) {
  if (isConnected()) {
    util.log("无障碍服务: 已连接（" + detail() + "）");
    return true;
  }

  util.log("无障碍服务: 未连接（" + detail() + "），调用 auto.waitFor() ...");
  try {
    var ret = auto.waitFor();
    util.log("auto.waitFor() 返回: " + describe(ret));
  } catch (e) {
    util.log("auto.waitFor() 异常: " + e);
  }

  var end = Date.now() + (timeoutMs || 20000);
  var n = 0;
  while (Date.now() < end) {
    n++;
    if (isConnected()) {
      util.log("无障碍服务: 已连接（等待 " + n + " 次后，" + detail() + "）");
      return true;
    }
    sleep(500);
  }
  util.log("无障碍服务: 仍未连接（" + detail() + "）");
  return false;
}

module.exports = {
  isConnected: isConnected,
  ensure: ensure,
  detail: detail,
  nodeCount: nodeCount
};
