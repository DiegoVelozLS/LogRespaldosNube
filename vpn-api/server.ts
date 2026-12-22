import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createApp } from './app.ts';

const run = promisify(execFile);

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Falta la variable ${name} en .env.local`);
    process.exit(1);
  }
  return value;
}

const apiKey = required('API_KEY');
if (apiKey.length < 32) {
  console.error('API_KEY debe tener al menos 32 caracteres.');
  process.exit(1);
}

const config = {
  apiKey,
  wgInterface: required('WG_INTERFACE'),
  ipPrefix: required('IP_PREFIX'),
};
const wgExe = process.env.WG_EXE || 'C:\\Program Files\\WireGuard\\wg.exe';
const port = Number(process.env.PORT || 8787);

// Solo escucha dentro del servidor; desde fuera se llegará por Cloudflare Tunnel.
createApp(config, async (args) => (await run(wgExe, args, { timeout: 10_000 })).stdout).listen(
  port,
  '127.0.0.1',
  () => console.log(`API VPN en http://127.0.0.1:${port} (túnel ${config.wgInterface})`)
);
