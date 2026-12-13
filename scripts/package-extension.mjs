import './build-quote-engine.mjs';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const appUrl = process.argv[2] || 'http://127.0.0.1:3100/';
const parsed = new URL(appUrl);
if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
  throw new Error('请提供合法的 HTTP 或 HTTPS 工作台地址');
}

const manifest = JSON.parse(await readFile(resolve('extension', 'manifest.json'), 'utf8'));
const output = resolve('dist', `extension-v${manifest.version}`);
const zipPath = resolve('dist', 'whatsapp-sales-extension.zip');

await rm(output, { recursive: true, force: true });
await rm(zipPath, { force: true });
await mkdir(output, { recursive: true });

await writeFile(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
await writeFile(
  resolve(output, 'config.js'),
  `globalThis.WA_FEISHU_CONFIG = ${JSON.stringify({ appUrl })};\n`,
);

const files = new Set([
  manifest.background.service_worker,
  manifest.action.default_popup,
  'popup.css',
  'popup.js',
  ...manifest.content_scripts.flatMap((script) => script.js),
]);
for (const file of files) {
  await copyFile(resolve('extension', file), resolve(output, file));
}

await writeFile(
  resolve(output, '使用说明.txt'),
  `${manifest.name} v${manifest.version}（独立本地生产版）

1. 打开 Chrome / Edge / Ego 浏览器扩展管理页（chrome://extensions/），开启「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本项目下的 extension 文件夹（或本交付目录）。
3. 打开本地销售协同工作台：${appUrl}
4. 打开 WhatsApp Web（https://web.whatsapp.com/），右侧悬浮抽屉提供：
   - AI 回复（结合飞书 Wiki Hybrid RAG 知识库）
   - 快速报价（同步 16 套服装 ERP 核价主数据）
   - 实时背调（RDAP + 企业邮箱 MX + 官网嗅探 + 大模型综合研判）
   - 客户建档（一键写入本地 PGlite 台账并双向同步飞书多维表格）
`,
);

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-Command', `Compress-Archive -Path "${output}\\*" -DestinationPath "${zipPath}" -Force`],
    { stdio: 'ignore' },
  );
}

process.stdout.write(`独立生产版扩展 v${manifest.version} 已打包完成：${output}\nZIP 交付包：${zipPath}\n`);
