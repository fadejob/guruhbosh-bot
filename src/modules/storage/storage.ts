/** Media storage: S3-compatible bucket when configured (e.g. Supabase Storage S3, R2, MinIO), local disk otherwise. */
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../../lib/env";

let s3: S3Client | null = null;
function client(): S3Client | null {
  const e = env();
  if (!e.S3_ENDPOINT || !e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY) return null;
  s3 ??= new S3Client({
    endpoint: e.S3_ENDPOINT,
    region: e.S3_REGION,
    forcePathStyle: true,
    credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY },
  });
  return s3;
}

export async function saveMedia(key: string, data: Buffer, contentType = "image/png"): Promise<string> {
  const c = client();
  if (c) {
    await c.send(new PutObjectCommand({ Bucket: env().S3_BUCKET, Key: key, Body: data, ContentType: contentType }));
    return `s3://${env().S3_BUCKET}/${key}`;
  }
  const file = path.resolve(env().LOCAL_STORAGE_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return `file://${key}`;
}

export async function readLocalMedia(key: string): Promise<Buffer> {
  return readFile(path.resolve(env().LOCAL_STORAGE_DIR, key));
}
