import crypto from 'node:crypto';
import net from 'node:net';

const ENCRYPTION_SALT = 'cinematic-ai-studio-v1-salt';

export function isEncryptionConfigured(): boolean {
  const secret = process.env.MASTER_KEY_SECRET?.trim();
  return Boolean(secret && secret.length >= 16);
}

function getMasterKey(): Buffer {
  const secret = process.env.MASTER_KEY_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      'Server encryption secret MASTER_KEY_SECRET (>= 16 chars) is not configured in Settings > Secrets. Refusing to store credentials without authenticated encryption.'
    );
  }
  return crypto.scryptSync(secret, ENCRYPTION_SALT, 32);
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  maskedSuffix: string;
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error('Secret value cannot be empty.');
  }
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const suffix = trimmed.length > 4 ? trimmed.slice(-4) : '••••';
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    maskedSuffix: `••••••••${suffix}`,
  };
}

export function decryptSecret(payload: { ciphertext: string; iv: string; authTag: string }): string {
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskApiKey(key?: string | null): string {
  if (!key) return '';
  const trimmed = key.trim();
  if (trimmed.length <= 4) return '••••';
  return `••••••••${trimmed.slice(-4)}`;
}

function isPrivateIp(host: string): boolean {
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (ipVersion === 6) {
    const lower = host.toLowerCase();
    return (
      lower === '::1' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return false;
}

export function assertSafeOutboundUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; allowHttp?: boolean } = {}
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const allowedProtocols = options.allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Protocol ${parsed.protocol} is not permitted for this connection.`);
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocalHostName =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal';

  if (hostname === 'metadata.google.internal' || hostname === '169.254.169.254') {
    throw new Error('Cloud metadata endpoints are strictly blocked.');
  }

  if (!options.allowLocalhost && (isLocalHostName || isPrivateIp(hostname))) {
    throw new Error('Private network and loopback addresses are blocked for remote providers.');
  }

  return parsed;
}
