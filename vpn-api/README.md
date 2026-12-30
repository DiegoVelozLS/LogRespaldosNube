# API de WireGuard para los servidores VPN

Recibe las peticiones de la intranet y agrega o quita peers en WireGuard. No guarda datos ni genera claves. Solo escucha en `127.0.0.1` y se publica con Cloudflare Tunnel.

```
Intranet (Vercel) ──HTTPS──> Cloudflare ──túnel──> cloudflared ──> vpn-api ──> wg.exe
```

**Una instalación administra un solo túnel de WireGuard** (una interfaz y un rango de IP). Si un servidor tiene varios túneles, solo el configurado puede tener la sincronización automática activada.

## Instalaciones

| Servidor en la intranet | Dirección | `IP_PREFIX` | Estado |
|---|---|---|---|
| Servidor 38 | `https://intranet-vpn.lsoftapp.com` | `10.38` | Funcionando |
| Servidor Azure | `https://vpn-azure.lsoftapp.com` | `10.0` | Funcionando (TunelListosoft) |

En el Servidor Azure, **TunelEcuviva** (`10.1`) no está automatizado: sus equipos se agregan a mano y debe quedar sin Sincronización en Caliente.

## Instalar en un servidor nuevo

Requisitos: Windows Server 2016 o superior, WireGuard con el túnel ya funcionando y acceso de administrador. Los comandos son de PowerShell **como administrador** en el servidor.

### 1. Node.js y la carpeta

Instalar Node.js LTS (24 o superior) desde nodejs.org y copiar la carpeta `vpn-api` a `C:\vpn-api`. No se copia el `.env.local` de otro servidor y no hace falta `npm install`.

### 2. Datos del túnel

```powershell
& "C:\Program Files\WireGuard\wg.exe" show
```

Anotar el nombre que aparece en `interface:` y confirmar el rango de las IPs de los peers.

### 3. Configuración

Cada servidor tiene su propia clave. Cambiar el nombre de la interfaz y el prefijo:

```powershell
cd C:\vpn-api
$clave = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
Set-Content -Path .env.local -Encoding ascii -Value "API_KEY=$clave", "WG_INTERFACE=NOMBRE_DE_LA_INTERFAZ", "IP_PREFIX=10.0"
icacls C:\vpn-api /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"
```

Opcionales en `.env.local`: `PORT` (8787) y `WG_EXE` (`C:\Program Files\WireGuard\wg.exe`).

### 4. Arranque automático

```powershell
$accion = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument "--env-file=.env.local server.ts" -WorkingDirectory "C:\vpn-api"
$inicio = New-ScheduledTaskTrigger -AtStartup
$ajustes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "VPN API" -Action $accion -Trigger $inicio -Settings $ajustes -User "SYSTEM" -RunLevel Highest
Start-ScheduledTask -TaskName "VPN API"
```

Comprobar que `(Get-ScheduledTask -TaskName "VPN API").State` devuelve `Running`.

### 5. Cloudflare Tunnel

1. En Cloudflare Zero Trust, **crear un túnel nuevo** para este servidor. No reutilizar el de otro servidor: Cloudflare repartiría las peticiones entre ambos.
2. Ejecutar en el servidor el comando de instalación de `cloudflared` que muestra Cloudflare.
3. Agregar la ruta (**Published application**): subdominio propio del servidor, dominio `lsoftapp.com`, **Path vacío**, URL `http://127.0.0.1:8787`.

Comprobar desde cualquier equipo:

```powershell
curl.exe -i "https://SUBDOMINIO.lsoftapp.com/status"
```

La respuesta correcta es `401` con `Clave inválida.`

### 6. Vercel

Editar `VPN_API_SERVERS` (Secret, entorno Production). Es un solo JSON con **todos** los servidores, en una línea. El nombre debe ser idéntico al de la intranet:

```
{"Servidor 38":{"url":"https://intranet-vpn.lsoftapp.com","key":"CLAVE_38"},"Servidor Azure":{"url":"https://vpn-azure.lsoftapp.com","key":"CLAVE_AZURE"}}
```

Vercel no muestra el valor guardado: hay que pegarlo completo, con las claves tomadas del `.env.local` de cada servidor. Después, hacer **Redeploy**.

### 7. Intranet

En el servidor nuevo, abrir **Información del túnel → Editar Túnel**, activar **Sincronización en Caliente** solo en el túnel configurado y guardar. Probar creando un equipo (debe quedar **Activo**) y eliminándolo.

## Problemas frecuentes

| Síntoma | Causa |
|---|---|
| El equipo queda **Pendiente** y no hay **Reintentar** | El túnel no tiene activada la sincronización |
| `VPN_API_SERVERS no es un JSON válido` | El valor no es la línea completa del paso 6 |
| `no está configurado en VPN_API_SERVERS` | El nombre no coincide con el de la intranet |
| `Clave inválida.` al sincronizar | La clave de Vercel no es la del servidor |
| `El servidor VPN no responde` | La tarea `VPN API` o `cloudflared` están detenidos |
| `ip debe ser una dirección de la red ...` | El túnel no es el que administra esta instalación |
| Error 1016 o respuesta de Vercel en `/status` | El registro DNS del subdominio no apunta al túnel |

## Operaciones

Todas piden la cabecera `X-Agent-Key`.

| Petición | Cuerpo | Respuesta |
|---|---|---|
| `GET /status` | | estado, túnel y cantidad de peers |
| `GET /peers` | | peers con IP y última conexión |
| `POST /peers` | `{ "publicKey": "...", "ip": "10.38.x.y" }` | `added` |
| `DELETE /peers` | `{ "publicKey": "..." }` | `removed` |

## Limitaciones

Los peers agregados por la API no se guardan en la configuración de WireGuard: se pierden al reiniciar el túnel o el servidor. Se reponen con **Sincronizar** en la intranet.

## Pruebas

`npm test` (usa un WireGuard simulado).
