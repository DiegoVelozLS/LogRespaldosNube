# API de WireGuard para el servidor VPN

Recibe las peticiones de la intranet y agrega o quita peers en WireGuard. No guarda datos ni genera claves. Solo escucha en `127.0.0.1`.

## Probarla en el servidor

Requiere Node.js 24 o superior. No necesita `npm install`.

1. Copiar la carpeta `vpn-api` al servidor.
2. Generar la clave: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. Crear el archivo `.env.local` en la carpeta:

```
API_KEY=la_clave_generada
WG_INTERFACE=Listosoft-VPN
IP_PREFIX=10.38
```

Opcionales: `PORT` (8787) y `WG_EXE` (`C:\Program Files\WireGuard\wg.exe`).

4. En PowerShell **como administrador**, dentro de la carpeta: `npm start`
5. En otra ventana:

```powershell
Invoke-RestMethod http://127.0.0.1:8787/status -Headers @{ 'X-Agent-Key' = 'la_clave_generada' }
```

## Operaciones

Todas piden la cabecera `X-Agent-Key`.

| Petición | Cuerpo | Respuesta |
|---|---|---|
| `GET /status` | | estado, túnel y cantidad de peers |
| `GET /peers` | | peers con IP y última conexión |
| `POST /peers` | `{ "publicKey": "...", "ip": "10.38.x.y" }` | `added` |
| `DELETE /peers` | `{ "publicKey": "..." }` | `removed` |

## Pendiente

- Los peers agregados por la API se pierden al reiniciar el túnel; la sincronización desde la intranet los repondrá.
- Instalarla como servicio de Windows y publicarla con Cloudflare Tunnel.
- Conectar la intranet.

## Pruebas

`npm test` (usa un WireGuard simulado).
