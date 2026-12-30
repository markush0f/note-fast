import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { fileRoutes, validFile } from '../src/files';
import { FilesystemBlobStore } from '../src/file-storage';

describe('attachment validation and quota', () => {
  it('accepts only supported signatures, not HTML or SVG disguised as images', () => {
    expect(validFile('image/png', new Uint8Array([137,80,78,71,13,10,26,10]))).toBe(true);
    expect(validFile('image/jpeg', new Uint8Array([255,216,255]))).toBe(true);
    expect(validFile('image/gif', new TextEncoder().encode('GIF89a'))).toBe(true);
    expect(validFile('application/pdf', new TextEncoder().encode('%PDF-1.7'))).toBe(true);
    expect(validFile('image/png', new TextEncoder().encode('<svg onload="bad()"/>'))).toBe(false);
    expect(validFile('image/svg+xml', new TextEncoder().encode('<svg/>'))).toBe(false);
  });
  it('rolls back an over-quota upload and releases the transaction', async () => {
    const client = {
      query: vi.fn(async (sql: string) => ({ rows: sql.includes('AS bytes') ? [{ bytes: String(100 * 1024 * 1024) }] : [] })),
      release: vi.fn(),
    };
    const database = { query: vi.fn(), connect: vi.fn(async () => client) };
    const app = new Hono<{ Bindings: { clientIp?: string } }>();
    fileRoutes(app, database as unknown as import('pg').Pool, async () => ({ id: 'owner' }));
    const response = await app.request(`/api/files/${crypto.randomUUID()}`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-1.7' });
    expect(response.status).toBe(413);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO'))).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });
  it('rejects files over 10 MiB before writing to the database', async () => {
    const database = { query: vi.fn(), connect: vi.fn() };
    const app = new Hono<{ Bindings: { clientIp?: string } }>();
    fileRoutes(app, database as unknown as import('pg').Pool, async () => ({ id: 'owner' }));
    const response = await app.request(`/api/files/${crypto.randomUUID()}`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(10 * 1024 * 1024 + 1) });
    expect(response.status).toBe(413);
    expect(database.connect).not.toHaveBeenCalled();
  });
  it('stores binary payloads on filesystem when blobStore is configured without writing BYTEA to Postgres', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ntbk-files-'));
    try {
      const store = new FilesystemBlobStore(dir);
      const rows = new Map<string, { media_type: string; content: Buffer | null; size_bytes: number; storage_key: string | null }>();
      const client = {
        query: vi.fn(async (sql: string, params: unknown[] = []) => {
          if (sql.includes('AS bytes')) return { rows: [{ bytes: '0' }] };
          if (sql.includes('SELECT id FROM user_file')) return { rows: rows.has(String(params[1])) ? [{ id: params[1] }] : [] };
          if (sql.includes('INSERT INTO user_file')) {
            rows.set(String(params[1]), { media_type: String(params[2]), content: null, size_bytes: Number(params[3]), storage_key: String(params[4]) });
            return { rows: [] };
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      };
      const database = {
        query: vi.fn(async (_sql: string, params: unknown[] = []) => {
          const row = rows.get(String(params[1]));
          return { rows: row ? [row] : [] };
        }),
        connect: vi.fn(async () => client),
      };
      const app = new Hono<{ Bindings: { clientIp?: string } }>();
      fileRoutes(app, database as unknown as import('pg').Pool, async () => ({ id: 'owner' }), store);
      const id = crypto.randomUUID();
      const pdfBytes = new TextEncoder().encode('%PDF-1.7\nhello');
      const put = await app.request(`/api/files/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: pdfBytes });
      expect(put.status).toBe(200);
      expect(rows.get(id)?.content).toBeNull();
      expect(rows.get(id)?.storage_key).toBeTruthy();

      const get = await app.request(`/api/files/${id}`);
      expect(get.status).toBe(200);
      expect(new Uint8Array(await get.arrayBuffer())).toEqual(pdfBytes);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
