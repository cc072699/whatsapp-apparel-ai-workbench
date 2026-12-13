// Windows launch adapter; platform-maintained scripts are left intact.
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });
if (process.env.SUDA_WEBUSER) {
  try { JSON.parse(process.env.SUDA_WEBUSER); }
  catch { process.env.SUDA_WEBUSER = process.env.SUDA_WEBUSER.replace(/\\"/g, '"'); }
}
Object.assign(process.env, { NODE_ENV: 'development', MIAODA_LOCAL_DEV: '1', MIAODA_APP_TYPE: '3', SERVER_PORT: '3037' });
const children = [
  spawn(process.execPath, ['node_modules/@nestjs/cli/bin/nest.js', 'start', '--watch'], { stdio: 'inherit', env: process.env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.config.ts', '--port', '5187'], { stdio: 'inherit', env: process.env }),
];
for (const child of children) {
  child.on('error', error => process.stderr.write(`${error.message}\n`));
}
process.on('SIGINT', () => { for (const child of children) child.kill(); process.exit(0); });
