/* 打包脚本：跑 electron-builder 出 Windows 便携版 exe。
 * 用法：
 *   node tools/build.mjs          完整打包（portable exe）
 *   node tools/build.mjs --dir    只出解包目录（跑得快，用于验证）
 *
 * 镜像：electron / electron-builder 的二进制都走 npmmirror，避免直连官方源失败。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const DIR_ONLY = process.argv.includes("--dir");

const MIRRORS = {
  ELECTRON_MIRROR: "https://npmmirror.com/mirrors/electron/",
  ELECTRON_BUILDER_BINARIES_MIRROR: "https://npmmirror.com/mirrors/electron-builder-binaries/"
};

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: "inherit",
      shell: process.platform === "win32",
      env: { ...process.env, ...MIRRORS, ...(opts.env || {}) }
    });
    child.on("error", reject);
    child.on("exit", code => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} 退出码 ${code}`));
    });
  });
}

/* 前置检查：图标与 electron 二进制 */
function precheck() {
  const ico = path.join(ROOT, "build", "icon.ico");
  if (!fs.existsSync(ico)) {
    console.log("· 缺少 build/icon.ico，正在生成…");
  }
  const electronExe = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");
  if (!fs.existsSync(electronExe)) {
    console.error("! 未找到 electron 二进制，请先执行：");
    console.error("  set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/");
    console.error("  npm install");
    process.exit(1);
  }
}

async function main() {
  precheck();

  // 图标生成（幂等）
  if (!fs.existsSync(path.join(ROOT, "build", "icon.ico"))) {
    await run(process.execPath, [path.join("tools", "make-icon.mjs")]);
  }

  const args = ["electron-builder", "--win", "--publish", "never"];
  if (DIR_ONLY) args.push("--dir");
  else args.push("--x64");

  console.log("· 开始打包" + (DIR_ONLY ? "（仅解包目录）" : "（便携版 exe）") + "…");
  await run("npx", args);

  // 产物清单
  console.log("\n· 产物：");
  if (!fs.existsSync(DIST)) { console.log("  dist/ 不存在"); return; }
  const walk = (dir, depth = 0) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 2) walk(p, depth + 1);
      else if (!e.isDirectory() && /\.(exe|7z|blockmap|yml)$/i.test(e.name)) {
        const kb = (fs.statSync(p).size / 1024).toFixed(0);
        console.log(`  ${path.relative(ROOT, p)}  (${kb} KB)`);
      }
    }
  };
  walk(DIST);
}

main().catch(err => {
  console.error("打包失败：", err.message);
  process.exit(1);
});
