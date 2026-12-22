// API local que traduce peticiones de la intranet a comandos de wg.exe.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';

export interface Config {
  apiKey: string;
  wgInterface: string; // nombre del túnel en WireGuard, ej. Listosoft-VPN
  ipPrefix: string; // primeros dos octetos de este servidor, ej. 10.38
}

/** Ejecuta wg.exe con los argumentos dados y devuelve su salida. */
export type RunWg = (args: string[]) => Promise<string>;

interface Peer {
  publicKey: string;
  allowedIps: string[];
  endpoint: string | null;
  latestHandshake: string | null;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const PUBLIC_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

function requirePublicKey(value: unknown): string {
  if (typeof value !== 'string' || !PUBLIC_KEY.test(value)) {
    throw new HttpError(400, 'publicKey no es una clave de WireGuard válida.');
  }
  return value;
}

function isOwnIp(ip: string, prefix: string): boolean {
  const octets = ip.split('.');
  return (
    octets.length === 4 &&
    octets.every((o) => /^(0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255) &&
    `${octets[0]}.${octets[1]}` === prefix
  );
}

async function listPeers(config: Config, runWg: RunWg): Promise<Peer[]> {
  const output = await runWg(['show', config.wgInterface, 'dump']);
  // La primera línea es la interfaz e incluye la clave privada del servidor: se descarta.
  return output
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const [publicKey, , endpoint, allowedIps, handshake] = line.split('\t');
      return {
        publicKey,
        allowedIps: allowedIps === '(none)' ? [] : allowedIps.split(','),
        endpoint: endpoint === '(none)' ? null : endpoint,
        latestHandshake:
          Number(handshake) > 0 ? new Date(Number(handshake) * 1000).toISOString() : null,
      };
    });
}

async function addPeer(config: Config, runWg: RunWg, body: any) {
  const publicKey = requirePublicKey(body?.publicKey);
  const ip = body?.ip;
  if (typeof ip !== 'string' || !isOwnIp(ip, config.ipPrefix)) {
    throw new HttpError(400, `ip debe ser una dirección de la red ${config.ipPrefix}.x.x.`);
  }
  const allowedIp = `${ip}/32`;
  const peers = await listPeers(config, runWg);

  // WireGuard movería la IP sin avisar y dejaría al otro equipo sin conexión.
  if (peers.some((p) => p.publicKey !== publicKey && p.allowedIps.includes(allowedIp))) {
    throw new HttpError(409, `La IP ${ip} ya la usa otro equipo en el servidor.`);
  }
  const existing = peers.find((p) => p.publicKey === publicKey);
  if (existing) {
    if (existing.allowedIps.length === 1 && existing.allowedIps[0] === allowedIp) {
      return { added: false };
    }
    throw new HttpError(409, 'Esa clave ya está registrada en el servidor con otra IP.');
  }

  await runWg(['set', config.wgInterface, 'peer', publicKey, 'allowed-ips', allowedIp]);
  return { added: true };
}

async function removePeer(config: Config, runWg: RunWg, body: any) {
  const publicKey = requirePublicKey(body?.publicKey);
  const existing = (await listPeers(config, runWg)).find((p) => p.publicKey === publicKey);
  if (!existing) return { removed: false };

  // Solo se quitan equipos de la red que administra esta API.
  const isOwn = existing.allowedIps.every((a) => isOwnIp(a.split('/')[0], config.ipPrefix));
  if (!isOwn) throw new HttpError(403, 'Ese equipo no pertenece a la red administrada.');

  await runWg(['set', config.wgInterface, 'peer', publicKey, 'remove']);
  return { removed: true };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) throw new HttpError(413, 'Petición demasiado grande.');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'El cuerpo debe ser JSON.');
  }
}

export function createApp(config: Config, runWg: RunWg) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expectedKey = digest(config.apiKey);

  // Los cambios van de uno en uno para que la revisión de IP repetida sea confiable.
  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };

  const route = async (req: IncomingMessage) => {
    if (!timingSafeEqual(digest(String(req.headers['x-agent-key'] ?? '')), expectedKey)) {
      throw new HttpError(401, 'Clave inválida.');
    }
    switch (`${req.method} ${req.url}`) {
      case 'GET /status': {
        const peers = await listPeers(config, runWg);
        return { status: 'ok', interface: config.wgInterface, peers: peers.length };
      }
      case 'GET /peers':
        return { peers: await listPeers(config, runWg) };
      case 'POST /peers': {
        const body = await readJson(req);
        return oneAtATime(() => addPeer(config, runWg, body));
      }
      case 'DELETE /peers': {
        const body = await readJson(req);
        return oneAtATime(() => removePeer(config, runWg, body));
      }
      default:
        throw new HttpError(404, 'Ruta no encontrada.');
    }
  };

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let status = 200;
    let payload: object;
    try {
      payload = await route(req);
    } catch (error) {
      if (error instanceof HttpError) {
        status = error.status;
        payload = { error: error.message };
      } else {
        console.error(error);
        status = 500;
        payload = { error: 'No se pudo ejecutar la operación en WireGuard.' };
      }
    }
    if (req.method !== 'GET') console.log(new Date().toISOString(), req.method, req.url, status);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  });
}
