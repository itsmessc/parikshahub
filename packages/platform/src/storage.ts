import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { S3Client, CreateBucketCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { z } from 'zod';

export const bytesDigest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function objectStorage() {
  const settings = z.object({ endpoint:z.url(), bucket:z.string(), accessKeyId:z.string(), secretAccessKey:z.string() })
    .parse(JSON.parse(await readFile('/run/config/storage.json','utf8')));
  const client = new S3Client({ endpoint:settings.endpoint, region:'us-east-1', forcePathStyle:true,
    credentials:{accessKeyId:settings.accessKeyId,secretAccessKey:settings.secretAccessKey},
    requestChecksumCalculation:'WHEN_REQUIRED', responseChecksumValidation:'WHEN_REQUIRED', maxAttempts:3 });
  async function read(key:string,bucket=settings.bucket,limit=4*1024*1024) {
    const result=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(30000)});
    if(!result.Body||result.ContentLength===undefined||result.ContentLength>limit)throw new Error('Object size outside contract');
    const bytes=Buffer.from(await result.Body.transformToByteArray());
    if(bytes.length>limit||bytes.length!==result.ContentLength)throw new Error('Object length mismatch');
    return bytes;
  }
  return { bucket:settings.bucket, read,
    async ensureBucket(){try{await client.send(new CreateBucketCommand({Bucket:settings.bucket}),{abortSignal:AbortSignal.timeout(30000)});}
      catch(error){if(!(error instanceof Error)||!['BucketAlreadyOwnedByYou','BucketAlreadyExists'].includes(error.name))throw error;}},
    async writeVerified(key:string,bytes:Buffer,contentType:string){
      const digest=bytesDigest(bytes);
      await client.send(new PutObjectCommand({Bucket:settings.bucket,Key:key,Body:bytes,ContentType:contentType,Metadata:{sha256:digest}}),{abortSignal:AbortSignal.timeout(30000)});
      if(bytesDigest(await read(key))!==digest)throw new Error('Stored object digest mismatch');
      return {digest,size:bytes.length};
    },
  };
}
export type ObjectStorage = Awaited<ReturnType<typeof objectStorage>>;
