import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SecretStore } from '../host/AzureDevOps';

export interface SystemEncryption {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(bytes: Buffer): string;
}

export class DesktopSecretStore implements SecretStore {
  private known = new Map<string, string>();
  private pending = Promise.resolve();
  constructor(
    private directory: string,
    private encryption: SystemEncryption,
  ) {}

  private filename(key: string) {
    return path.join(this.directory, createHash('sha256').update(key).digest('hex') + '.bin');
  }

  private requireEncryption() {
    if (!this.encryption.isEncryptionAvailable())
      throw new Error('Le coffre du système est indisponible. Déverrouille-le puis réessaie.');
  }

  private perform<T>(action: () => Promise<T>): Promise<T> {
    const operation = this.pending.then(action);
    this.pending = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  get(key: string) {
    return this.perform(() => this.read(key));
  }

  private async read(key: string) {
    const file = this.filename(key);
    try {
      if ((await stat(file)).size > 1024 * 1024) throw new Error('Secret local trop volumineux.');
      this.requireEncryption();
      let value: string;
      try {
        value = this.encryption.decryptString(await readFile(file));
      } catch {
        throw new Error('Le coffre du système ne peut pas lire ce secret. Renseigne-le à nouveau.');
      }
      this.known.set(key, value);
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }

  store(key: string, value: string) {
    return this.perform(() => this.write(key, value));
  }

  private async write(key: string, value: string) {
    this.requireEncryption();
    let bytes: Buffer;
    try {
      bytes = this.encryption.encryptString(value);
    } catch {
      throw new Error('Le coffre du système ne peut pas chiffrer ce secret.');
    }
    if (bytes.length > 1024 * 1024) throw new Error('Secret local trop volumineux.');
    const file = this.filename(key);
    const temporary = `${file}.${randomUUID()}.tmp`;
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
      await rename(temporary, file);
      this.known.set(key, value);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  delete(key: string) {
    return this.perform(async () => {
      await rm(this.filename(key), { force: true });
      this.known.delete(key);
    });
  }

  redact(message: string) {
    // Keep exact values out of the diagnostics even when a tool omits a recognizable token prefix.
    for (const value of this.known.values())
      if (value) message = message.split(value).join('[secret masqué]');
    return message;
  }
}
