import { randomUUID } from 'node:crypto';
import express,{type Express,type RequestHandler} from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { bytesDigest, requireAdmin, transaction, type ObjectStorage } from '@parikshahub/platform';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const manifest=z.object({
 examId:z.uuid(),candidateId:z.uuid(),sessionId:z.string().regex(/^[a-z0-9-]{1,80}$/),
 revision:z.number().int().min(1).max(100),digest,partSizes:z.array(z.number().int().min(1).max(131072)).min(1).max(32)
}).strict().refine(m=>m.partSizes.reduce((sum,n)=>sum+n,0)<=2*1024*1024,'Sheet exceeds demo upload limit');
const sheet=z.object({format:z.literal('synthetic-sheet-v1'),answers:z.array(z.enum(['A','B','C','D']).nullable()).min(1).max(250),image:z.string().base64().max(2500000)}).strict();
const scanner:RequestHandler=(_req,res,next)=>{
 if(!['reviewer','board-admin'].includes(String(res.locals.identity.role))){res.sendStatus(403);return;}
 next();
};
type Upload={id:string;hub_id:string;manifest:z.infer<typeof manifest>;status:string;sheet_id:string|null};
type Part={part_number:number;digest:string;size:number;object_key:string};

export function uploadRoutes(app:Express,pool:pg.Pool,auth:RequestHandler,storage:ObjectStorage){
 const prefix='/api/v1/uploads';
 async function find(id:string,hub:string){return (await pool.query<Upload>('SELECT * FROM upload_sessions WHERE id=$1 AND hub_id=$2',[id,hub])).rows[0];}
 async function parts(id:string){return (await pool.query<Part>('SELECT * FROM upload_parts WHERE upload_id=$1 ORDER BY part_number',[id])).rows;}
 app.post(prefix,auth,scanner,async(req,res)=>{
  const data=manifest.parse(req.body), key=z.uuid().parse(req.header('Idempotency-Key'));
  const hub=String(res.locals.identity.sub);
  const result=await transaction(pool,async db=>{
   await db.query('INSERT INTO upload_sessions(id,hub_id,idempotency_key,manifest) VALUES($1,$2,$3,$4) ON CONFLICT(hub_id,idempotency_key) DO NOTHING',[randomUUID(),hub,key,data]);
   return (await db.query<Upload&{same:boolean}>('SELECT *, manifest=$3::jsonb AS same FROM upload_sessions WHERE hub_id=$1 AND idempotency_key=$2',[hub,key,data])).rows[0]!;
  });
  if(!result.same){res.status(409).json({code:'upload_key_conflict'});return;}
  res.status(201).json({id:result.id,status:result.status});
 });
 app.get(prefix+'/:id',auth,scanner,async(req,res)=>{
  const row=await find(z.uuid().parse(req.params.id),String(res.locals.identity.sub));
  if(!row){res.sendStatus(404);return;}
  res.json({id:row.id,status:row.status,sheetId:row.sheet_id,parts:(await parts(row.id)).map(p=>({number:p.part_number,digest:p.digest,size:p.size}))});
 });
 app.put(prefix+'/:id/parts/:part',auth,scanner,express.raw({type:'application/octet-stream',limit:'128kb'}),async(req,res)=>{
  const id=z.uuid().parse(req.params.id), index=z.coerce.number().int().min(0).max(31).parse(req.params.part);
  const hub=String(res.locals.identity.sub), row=await find(id,hub);
  if(!row){res.sendStatus(404);return;}
  if(row.status!=='open'){res.status(409).json({code:'upload_closed'});return;}
  const bytes=req.body;
  if(!Buffer.isBuffer(bytes)||bytes.length!==row.manifest.partSizes[index]){res.status(422).json({code:'part_length_mismatch'});return;}
  const md=digest.parse(req.header('X-Content-SHA256'));
  if(bytesDigest(bytes)!==md){res.status(422).json({code:'part_checksum_mismatch'});return;}
  const objectKey='upload-parts/'+md;
  await storage.writeVerified(objectKey,bytes,'application/octet-stream');
  const saved=await transaction(pool,async db=>{
   const locked=(await db.query<Upload>('SELECT * FROM upload_sessions WHERE id=$1 AND hub_id=$2 FOR UPDATE',[id,hub])).rows[0];
   if(locked?.status!=='open')return false;
   await db.query('INSERT INTO upload_parts VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id,index,md,bytes.length,objectKey]);
   return (await db.query<{digest:string}>('SELECT digest FROM upload_parts WHERE upload_id=$1 AND part_number=$2',[id,index])).rows[0]?.digest===md;
  });
  if(!saved){res.status(409).json({code:'part_conflict_or_upload_closed'});return;}
  res.json({number:index,digest:md,size:bytes.length});
 });
 app.post(prefix+'/:id/complete',auth,scanner,async(req,res)=>{
  const id=z.uuid().parse(req.params.id),hub=String(res.locals.identity.sub),row=await find(id,hub);
  if(!row){res.sendStatus(404);return;}
  function respond(done:Upload){res.status(done.status==='conflict'?409:200).json({status:done.status,sheetId:done.sheet_id});}
  if(row.status!=='open'){respond(row);return;}
  const saved=await parts(id),m=row.manifest;
  if(saved.length!==m.partSizes.length){res.status(409).json({code:'parts_missing'});return;}
  const buffers:Buffer[]=[];
  for(const p of saved){
   const bytes=await storage.read(p.object_key,undefined,131072);
   if(bytesDigest(bytes)!==p.digest){res.status(409).json({code:'stored_part_checksum_mismatch'});return;}
   buffers.push(bytes);
  }
  const bytes=Buffer.concat(buffers);
  if(bytesDigest(bytes)!==m.digest){res.status(422).json({code:'sheet_checksum_mismatch'});return;}
  let payload:unknown;
  try{payload=JSON.parse(bytes.toString('utf8'));}catch{res.status(422).json({code:'invalid_synthetic_sheet'});return;}
  const parsed=sheet.parse(payload);
  const image=Buffer.from(parsed.image,'base64');
  if(!image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){res.status(422).json({code:'invalid_synthetic_image'});return;}
  const objectKey='sheets/'+m.digest+'.json';
  await storage.writeVerified(objectKey,bytes,'application/json');
  const done=await transaction(pool,async db=>{
   const locked=(await db.query<Upload>('SELECT * FROM upload_sessions WHERE id=$1 AND hub_id=$2 FOR UPDATE',[id,hub])).rows[0]!;
   if(locked.status!=='open')return locked;
   await db.query('INSERT INTO sheet_objects VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[m.digest,objectKey,bytes.length]);
   const sheetId=randomUUID();
   const inserted=await db.query('INSERT INTO sheet_versions VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(exam_id,candidate_id,session_id,revision) DO NOTHING',[sheetId,m.examId,m.candidateId,m.sessionId,m.revision,m.digest,JSON.stringify(parsed.answers)]);
   const current=(await db.query<{id:string;digest:string}>('SELECT id,digest FROM sheet_versions WHERE exam_id=$1 AND candidate_id=$2 AND session_id=$3 AND revision=$4',[m.examId,m.candidateId,m.sessionId,m.revision])).rows[0]!;
   const status=inserted.rowCount?'accepted':current.digest===m.digest?'duplicate':'conflict';
   return (await db.query<Upload>('UPDATE upload_sessions SET status=$2,sheet_id=$3 WHERE id=$1 RETURNING *',[id,status,status==='conflict'?null:current.id])).rows[0]!;
  });
  respond(done);
 });
 app.get('/api/v1/admin/sheet-ingestion/:examId',auth,requireAdmin,async(req,res)=>{
  const exam=z.uuid().parse(req.params.examId);
  const data=(await pool.query('SELECT count(*)::int AS sheets,count(DISTINCT digest)::int AS objects FROM sheet_versions WHERE exam_id=$1',[exam])).rows[0];
  const conflicts=(await pool.query("SELECT count(*)::int AS conflicts FROM upload_sessions WHERE manifest->>'examId'=$1 AND status='conflict'",[exam])).rows[0]!;
  res.json({...data,...conflicts});
 });
}
