import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as XLSX from "https://esm.sh/xlsx@0.18.5";
import * as zip from "https://esm.sh/@zip.js/zip.js@2.7.53";
import { Resend } from "https://esm.sh/resend@3.1.0";

// Deno Edge Runtime no soporta Web Workers de navegador para zip.js
zip.configure({ useWebWorkers: false });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-backup-secret",
};

interface VaultFieldSchema {
  name: string;
  label: string;
  required?: boolean;
}

interface BackupRow {
  category_id: string;
  category_name: string;
  fields_schema: VaultFieldSchema[] | null;
  credential_id: string | null;
  title: string | null;
  username: string | null;
  plain_password: string | null;
  metadata: Record<string, unknown> | null;
  notes: string | null;
  updated_at: string | null;
  last_password_rotation_at: string | null;
}

interface DriveFileItem {
  id: string;
  name: string;
  createdTime?: string;
}

// Comparación en tiempo constante para evitar timing attacks
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

// Formatea fecha en zona horaria UTC-5 (Ecuador / Colombia / Perú)
function formatLocalDateParts(date: Date): {
  dateStr: string;
  timeStr: string;
  readable: string;
} {
  const utcMinus5 = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  const yyyy = utcMinus5.getUTCFullYear();
  const mm = String(utcMinus5.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utcMinus5.getUTCDate()).padStart(2, "0");
  const hh = String(utcMinus5.getUTCHours()).padStart(2, "0");
  const min = String(utcMinus5.getUTCMinutes()).padStart(2, "0");
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    timeStr: `${hh}-${min}`,
    readable: `${yyyy}-${mm}-${dd} ${hh}:${min} (UTC-5)`,
  };
}

function formatIsoTimestamp(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return formatLocalDateParts(d).readable;
}

// Limpia el nombre de una pestaña de Excel (máximo 31 caracteres, sin caracteres inválidos)
function sanitizeSheetName(rawName: string, usedNames: Set<string>): string {
  const cleaned = (rawName || "Boveda")
    .replace(/[\\/?*[\]:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = (cleaned || "Boveda").slice(0, 31);

  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }

  let counter = 2;
  while (counter < 100) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }
  return `${base.slice(0, 26)}_${Date.now().toString().slice(-4)}`;
}

// Construye el archivo .xlsx en memoria con hoja Resumen + una hoja por bóveda
function buildWorkbookBytes(rows: BackupRow[], generatedAt: Date): {
  bytes: Uint8Array;
  vaultCount: number;
  credentialCount: number;
} {
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>(["resumen"]);

  // Agrupar por categoría preservando el orden devuelto por la BD
  const categories = new Map<
    string,
    {
      name: string;
      schema: VaultFieldSchema[];
      items: BackupRow[];
    }
  >();

  let totalCredentials = 0;

  for (const row of rows) {
    if (!categories.has(row.category_id)) {
      categories.set(row.category_id, {
        name: row.category_name,
        schema: Array.isArray(row.fields_schema) ? row.fields_schema : [],
        items: [],
      });
    }
    if (row.credential_id) {
      categories.get(row.category_id)!.items.push(row);
      totalCredentials++;
    }
  }

  // Hoja 1: Resumen
  const summaryRows: Array<Record<string, string | number>> = [
    {
      Campo: "Fecha de generación",
      Valor: formatLocalDateParts(generatedAt).readable,
    },
    {
      Campo: "Total de bóvedas",
      Valor: categories.size,
    },
    {
      Campo: "Total de credenciales",
      Valor: totalCredentials,
    },
    { Campo: "", Valor: "" },
    { Campo: "Bóveda", Valor: "Cantidad de credenciales" },
  ];

  for (const cat of categories.values()) {
    summaryRows.push({
      Campo: cat.name,
      Valor: cat.items.length,
    });
  }

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 34 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, "Resumen");

  // Una hoja por cada bóveda
  for (const cat of categories.values()) {
    const sheetName = sanitizeSheetName(cat.name, usedSheetNames);

    // Recopilar campos dinámicos definidos en fields_schema + cualquier clave extra en metadata
    const schemaFields = cat.schema.filter((f) => f && f.name);
    const knownMetaKeys = new Set(schemaFields.map((f) => f.name));
    const extraMetaKeys: string[] = [];

    for (const item of cat.items) {
      const meta = item.metadata || {};
      for (const key of Object.keys(meta)) {
        if (!knownMetaKeys.has(key)) {
          knownMetaKeys.add(key);
          extraMetaKeys.push(key);
        }
      }
    }

    const sheetRows: Array<Record<string, string>> = [];

    if (cat.items.length === 0) {
      const emptyRow: Record<string, string> = {
        "Título": "(Sin credenciales registradas)",
        "Usuario": "",
        "Contraseña": "",
      };
      for (const f of schemaFields) {
        emptyRow[f.label || f.name] = "";
      }
      emptyRow["Notas"] = "";
      emptyRow["Última Actualización"] = "";
      emptyRow["Última Rotación"] = "";
      sheetRows.push(emptyRow);
    } else {
      for (const item of cat.items) {
        const meta = item.metadata || {};
        const record: Record<string, string> = {
          "Título": item.title || "",
          "Usuario": item.username || "",
          "Contraseña": item.plain_password || "",
        };

        for (const f of schemaFields) {
          const val = meta[f.name];
          record[f.label || f.name] = val == null ? "" : String(val);
        }

        for (const extraKey of extraMetaKeys) {
          const val = meta[extraKey];
          record[extraKey] = val == null ? "" : String(val);
        }

        record["Notas"] = item.notes || "";
        record["Última Actualización"] = formatIsoTimestamp(item.updated_at);
        record["Última Rotación"] = formatIsoTimestamp(item.last_password_rotation_at);
        sheetRows.push(record);
      }
    }

    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const headers = Object.keys(sheetRows[0] || {});
    ws["!cols"] = headers.map((h) => {
      if (h === "Notas") return { wch: 38 };
      if (h === "Contraseña") return { wch: 24 };
      if (h === "Título") return { wch: 28 };
      if (h.startsWith("Última")) return { wch: 24 };
      return { wch: 22 };
    });

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  const xlsxArray = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return {
    bytes: new Uint8Array(xlsxArray),
    vaultCount: categories.size,
    credentialCount: totalCredentials,
  };
}

// Empaqueta el Excel en un archivo .zip cifrado con AES-256
async function buildEncryptedZip(
  xlsxFilename: string,
  xlsxBytes: Uint8Array,
  password: string
): Promise<Uint8Array> {
  const writer = new zip.Uint8ArrayWriter();
  const zipWriter = new zip.ZipWriter(writer, {
    password,
    encryptionStrength: 3, // 3 = AES-256
  });

  await zipWriter.add(xlsxFilename, new zip.Uint8ArrayReader(xlsxBytes));
  return await zipWriter.close();
}

// Utilidades Base64URL para firmar el JWT de Google Service Account
function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Obtiene un access_token de Google Drive usando Service Account (JWT RS256)
async function getGoogleAccessToken(
  serviceAccountEmail: string,
  privateKeyPem: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccountEmail,
    scope: "https://www.googleapis.com/auth/drive",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`GOOGLE_AUTH_ERROR (${tokenResp.status}): ${errText}`);
  }

  const tokenData = await tokenResp.json();
  if (!tokenData.access_token) {
    throw new Error("GOOGLE_AUTH_ERROR: Google no devolvió access_token.");
  }
  return tokenData.access_token as string;
}

// Sube el .zip a la carpeta de Google Drive (compatible con Unidades Compartidas)
async function uploadZipToGoogleDrive(
  accessToken: string,
  folderId: string,
  filename: string,
  zipBytes: Uint8Array
): Promise<{ id: string; name: string }> {
  const boundary = `-------vault-backup-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({
    name: filename,
    parents: [folderId],
    mimeType: "application/zip",
  });

  const enc = new TextEncoder();
  const part1 = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/zip\r\n\r\n`
  );
  const part2 = enc.encode(`\r\n--${boundary}--`);

  const body = new Uint8Array(part1.length + zipBytes.length + part2.length);
  body.set(part1, 0);
  body.set(zipBytes, part1.length);
  body.set(part2, part1.length + zipBytes.length);

  const uploadUrl =
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name";

  const resp = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GOOGLE_DRIVE_UPLOAD_ERROR (${resp.status}): ${errText}`);
  }

  return (await resp.json()) as { id: string; name: string };
}

// Mantiene solo las últimas N copias y elimina/mueve a papelera las más antiguas
async function enforceDriveRetention(
  accessToken: string,
  folderId: string,
  keepCount: number
): Promise<{ totalFound: number; removedCount: number; removedNames: string[] }> {
  const query = encodeURIComponent(
    `'${folderId}' in parents and name contains 'respaldo_bovedas_' and name contains '.zip' and trashed = false`
  );
  const listUrl =
    `https://www.googleapis.com/drive/v3/files?q=${query}` +
    `&orderBy=createdTime%20desc&pageSize=100` +
    `&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,createdTime)`;

  const listResp = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listResp.ok) {
    const errText = await listResp.text();
    throw new Error(`GOOGLE_DRIVE_LIST_ERROR (${listResp.status}): ${errText}`);
  }

  const listData = await listResp.json();
  const files: DriveFileItem[] = listData.files || [];
  const toRemove = files.slice(keepCount);
  const removedNames: string[] = [];

  for (const file of toRemove) {
    // Intenta eliminar definitivamente; si el rol es "Gestor de contenido" (403), lo mueve a la papelera
    const deleteResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${file.id}?supportsAllDrives=true`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (deleteResp.ok) {
      removedNames.push(file.name);
      continue;
    }

    if (deleteResp.status === 403) {
      const trashResp = await fetch(
        `https://www.googleapis.com/drive/v3/files/${file.id}?supportsAllDrives=true`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ trashed: true }),
        }
      );
      if (trashResp.ok) {
        removedNames.push(`${file.name} (papelera)`);
      } else {
        console.warn(`No se pudo mover a papelera ${file.name}:`, await trashResp.text());
      }
    } else {
      console.warn(`No se pudo eliminar ${file.name}:`, await deleteResp.text());
    }
  }

  return {
    totalFound: files.length,
    removedCount: removedNames.length,
    removedNames,
  };
}

// Envía alerta por correo vía Resend únicamente cuando el respaldo falla
async function sendFailureAlertEmail(errorMsg: string): Promise<void> {
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const alertEmailRaw = Deno.env.get("BACKUP_ALERT_EMAIL");

  if (!resendApiKey || !alertEmailRaw) {
    console.warn("Alerta por correo omitida: falta RESEND_API_KEY o BACKUP_ALERT_EMAIL.");
    return;
  }

  const recipients = alertEmailRaw
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

  if (recipients.length === 0) return;

  const resend = new Resend(resendApiKey);
  const when = formatLocalDateParts(new Date()).readable;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; border: 1px solid #fecaca; border-radius: 12px; overflow: hidden;">
      <div style="background-color: #dc2626; color: white; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 20px;">⚠️ Fallo en Respaldo Automático de Bóvedas</h2>
      </div>
      <div style="padding: 24px;">
        <p style="margin-top: 0;">El respaldo programado de las bóvedas hacia Google Drive no pudo completarse.</p>
        <p><strong>Fecha:</strong> ${when}</p>
        <div style="background-color: #fef2f2; border-left: 4px solid #dc2626; padding: 14px; margin: 16px 0; font-family: monospace; font-size: 13px; word-break: break-word;">
          ${errorMsg.replace(/</g, "&lt;").replace(/>/g, "&gt;")}
        </div>
        <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">
          Revisa los logs de la Edge Function <code>backup-vault-to-drive</code> en Supabase Dashboard para más detalles.
        </p>
      </div>
    </div>
  `;

  try {
    const { error } = await resend.emails.send({
      from: "Intranet Listosoft <avisos@lsoftapp.com>",
      to: recipients,
      subject: "⚠️ Error en respaldo automático de bóvedas (Google Drive)",
      html,
    });
    if (error) {
      console.error("Error enviando alerta por Resend:", error);
    }
  } catch (mailErr) {
    console.error("Excepción enviando alerta por Resend:", mailErr);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const BACKUP_CRON_SECRET = Deno.env.get("BACKUP_CRON_SECRET");

  // 1. Verificar autorización mediante secreto compartido
  if (!BACKUP_CRON_SECRET) {
    return new Response(
      JSON.stringify({ error: "BACKUP_CRON_SECRET no está configurado en Supabase Secrets." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const providedSecret = req.headers.get("x-backup-secret") || "";
  if (!providedSecret || !timingSafeEqual(providedSecret, BACKUP_CRON_SECRET)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabase =
    SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
      ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
      : null;

  try {
    const BACKUP_ZIP_PASSWORD = Deno.env.get("BACKUP_ZIP_PASSWORD");
    const GOOGLE_DRIVE_FOLDER_ID = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID");
    const GOOGLE_SERVICE_ACCOUNT_EMAIL = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL");
    const GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY");
    const retentionRaw = Number(Deno.env.get("BACKUP_RETENTION_COUNT") || "4");
    const retentionCount = Number.isFinite(retentionRaw) && retentionRaw >= 1 ? Math.floor(retentionRaw) : 4;

    const missing: string[] = [];
    if (!SUPABASE_URL) missing.push("SUPABASE_URL");
    if (!SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
    if (!BACKUP_ZIP_PASSWORD) missing.push("BACKUP_ZIP_PASSWORD");
    if (!GOOGLE_DRIVE_FOLDER_ID) missing.push("GOOGLE_DRIVE_FOLDER_ID");
    if (!GOOGLE_SERVICE_ACCOUNT_EMAIL) missing.push("GOOGLE_SERVICE_ACCOUNT_EMAIL");
    if (!GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) missing.push("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY");

    if (missing.length > 0) {
      throw new Error(`MISSING_ENV_VARS: Faltan los secretos: ${missing.join(", ")}`);
    }

    // 2. Obtener bóvedas y credenciales descifradas vía RPC segura
    const { data: rows, error: rpcError } = await supabase!.rpc(
      "export_all_vault_credentials_for_backup"
    );

    if (rpcError) {
      throw new Error(`RPC_ERROR: ${rpcError.message}`);
    }

    const backupRows = (rows || []) as BackupRow[];
    const now = new Date();
    const { dateStr, timeStr } = formatLocalDateParts(now);

    // 3. Construir el archivo Excel (.xlsx) con una hoja por bóveda
    const { bytes: xlsxBytes, vaultCount, credentialCount } = buildWorkbookBytes(backupRows, now);
    const xlsxFilename = `respaldo_bovedas_${dateStr}.xlsx`;
    const zipFilename = `respaldo_bovedas_${dateStr}_${timeStr}.zip`;

    // 4. Cifrar en .zip con AES-256
    const zipBytes = await buildEncryptedZip(xlsxFilename, xlsxBytes, BACKUP_ZIP_PASSWORD!);

    // 5. Autenticar con Google Drive y subir el .zip
    const accessToken = await getGoogleAccessToken(
      GOOGLE_SERVICE_ACCOUNT_EMAIL!,
      GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY!
    );
    const uploaded = await uploadZipToGoogleDrive(
      accessToken,
      GOOGLE_DRIVE_FOLDER_ID!,
      zipFilename,
      zipBytes
    );

    // 6. Aplicar rotación automática (conservar solo las últimas N copias)
    const retention = await enforceDriveRetention(
      accessToken,
      GOOGLE_DRIVE_FOLDER_ID!,
      retentionCount
    );

    // 7. Registrar evento de auditoría en vault_audit_logs
    const summaryDetail = `${uploaded.name} (${vaultCount} bóvedas, ${credentialCount} credenciales)`;
    const { error: auditError } = await supabase!.rpc("log_vault_backup_event", {
      p_action: "BACKUP_EXPORT_DRIVE",
      p_detail: summaryDetail,
    });
    if (auditError) {
      console.warn("No se pudo registrar auditoría de respaldo:", auditError.message);
    }

    console.log("Respaldo completado:", summaryDetail, "Retención:", retention);

    return new Response(
      JSON.stringify({
        success: true,
        file: uploaded,
        vaultCount,
        credentialCount,
        zipSizeBytes: zipBytes.length,
        retention: {
          keepCount: retentionCount,
          removedCount: retention.removedCount,
          removedNames: retention.removedNames,
        },
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error("ERROR EN RESPALDO DE BÓVEDAS:", errorMsg);

    if (supabase) {
      try {
        await supabase.rpc("log_vault_backup_event", {
          p_action: "BACKUP_EXPORT_DRIVE_FAILED",
          p_detail: `ERROR: ${errorMsg}`,
        });
      } catch (auditErr) {
        console.error("Error registrando fallo en auditoría:", auditErr);
      }
    }

    await sendFailureAlertEmail(errorMsg);

    return new Response(
      JSON.stringify({
        success: false,
        error: errorMsg,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
