import express, { type Express,type RequestHandler } from 'express';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import { z } from 'zod';
import { cardProfileSchema } from '@parikshahub/contracts';
import { bytesDigest,transaction,type ObjectStorage } from '@parikshahub/platform';
import { validatePhoto } from '../domain/photo.js';

export async function photoRoutes(app:Express,pool:pg.Pool,auth:RequestHandler,storage:ObjectStorage){
 const machineKey=Buffer.from(await readFile('/run/config/operations-token','utf8'));
 const candidate:RequestHandler=(_req,res,next)=>{if(res.locals.identity.role!=='candidate'){res.status(403).json({code:'candidate_required'});return;}next();};
 app.put('/api/v1/me/photo',auth,candidate,express.raw({type:['image/png','image/jpeg'],limit:'2mb'}),async(req,res)=>{
  const examId=z.uuid().parse(req.query.examId),contentType=String(req.headers['content-type']);
  const bytes=z.instanceof(Buffer).parse(req.body);
  try{await validatePhoto(bytes,contentType);}catch{res.status(422).json({code:'photo_invalid_use_png_jpeg_16_to_2048_pixels_up_to_2mb'});return;}
  const digest=bytesDigest(bytes);
  const result=await transaction(pool,async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[examId]);
   if((await client.query('SELECT 1 FROM roster_seals WHERE exam_id=$1',[examId])).rowCount)return {error:'exam_roster_closed'};
   const application=(await client.query<{id:string}>('SELECT id FROM applications WHERE candidate_id=$1 AND exam_id=$2',[res.locals.identity.sub,examId])).rows[0];
   if(!application)return {error:'application_required'};
   const old=(await client.query<{digest:string;state:string}>('SELECT digest,state FROM application_photos WHERE application_id=$1 FOR UPDATE',[application.id])).rows[0];
   if(old&&old.digest!==digest)return {error:'initial_photo_already_recorded'};
   if(old?.state==='failed')await client.query("UPDATE application_photos SET state='queued',attempts=0 WHERE application_id=$1",[application.id]);
   if(!old)await client.query('INSERT INTO application_photos(application_id,content_type,digest,bytes,object_key,trace_id) VALUES($1,$2,$3,$4,$5,$6)',[application.id,contentType,digest,bytes,`photos/${application.id}/1/${digest}`,res.locals.traceId]);
   return {status:old?.state==='ready'?'ready':'queued',version:1};
  });if('error'in result){res.status(409).json({code:result.error});return;}res.status(202).json(result);
 });
 app.get('/api/v1/me/photo',auth,candidate,async(req,res)=>{
  const photo=(await pool.query(`SELECT p.state,p.version,p.digest,p.object_key,p.content_type FROM application_photos p JOIN applications a ON a.id=p.application_id WHERE a.candidate_id=$1 AND a.exam_id=$2`,[res.locals.identity.sub,z.uuid().parse(req.query.examId)])).rows[0];
  if(!photo){res.status(404).json({code:'photo_not_uploaded'});return;}
  if(req.query.download!=='true'){res.json({status:photo.state,version:photo.version});return;}
  if(photo.state!=='ready'){res.status(409).json({code:'photo_pending'});return;}
  const bytes=await storage.read(photo.object_key);if(bytesDigest(bytes)!==photo.digest){res.status(503).json({code:'photo_temporarily_unavailable'});return;}
  res.type(photo.content_type).send(bytes);
 });
 // This route has no reverse-proxy mapping and a credential scoped to profile reads.
 app.get('/internal/v1/rosters/:rosterId/card-profiles',async(req,res)=>{
  const supplied=Buffer.from(req.headers.authorization?.replace(/^Bearer /,'')??'');
  if(supplied.length!==machineKey.length||!timingSafeEqual(supplied,machineKey)){res.status(401).json({code:'machine_authentication_required'});return;}
  const id=z.uuid().parse(req.params.rosterId),after=z.uuid().optional().parse(req.query.after);
  const seal=(await pool.query("SELECT exam_id,expected_count FROM roster_seals WHERE id=$1 AND status='sealed'",[id])).rows[0];
  if(!seal){res.status(409).json({code:'sealed_roster_required'});return;}
  const rows=await pool.query(`SELECT a.id,a.candidate_id,a.full_name,to_char(a.date_of_birth,'YYYY-MM-DD') AS dob,p.state,p.content_type,p.digest,p.object_key
   FROM applications a LEFT JOIN application_photos p ON p.application_id=a.id WHERE a.exam_id=$1 AND a.eligible AND a.id>COALESCE($2::uuid,'00000000-0000-0000-0000-000000000000') ORDER BY a.id LIMIT 500`,[seal.exam_id,after??null]);
  const profiles=[];
  for(const row of rows.rows){
   if((row.state&&row.state!=='ready')||(!row.state&&process.env.LOCAL_DEMO_CONTROLS!=='true')){res.status(409).json({code:'photo_not_ready'});return;}
   profiles.push(cardProfileSchema.parse({applicationId:row.id,candidateId:row.candidate_id,fullName:row.full_name,dateOfBirth:row.dob,
    photo:row.state?{kind:'object',key:row.object_key,digest:row.digest,contentType:row.content_type,version:1}:{kind:'synthetic',seed:row.id,version:1,algorithm:'portrait-v1'}}));
  }
  res.json({rosterId:id,expectedCount:seal.expected_count,profiles});
 });
}
