import type { Express,RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { scoreRecord } from '@parikshahub/contracts';
import { requireAdmin,systemClock,transaction } from '@parikshahub/platform';

export function resultRoutes(app:Express,pool:pg.Pool,auth:RequestHandler){
 const path='/api/v1/admin/results/:examId';
 app.get(path,auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId);
  const revisions=await pool.query('SELECT id,version,digest,release_at AS "releaseAt",data->>\'expectedCount\' AS count FROM result_revisions WHERE exam_id=$1 ORDER BY version',[examId]);
  res.json({revisions:revisions.rows});
 });
 app.post(path+'/publish',auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId);
  const {version,releaseAt}=z.object({version:z.number().int().positive(),releaseAt:z.iso.datetime()}).strict().parse(req.body);
  const result=await transaction(pool,async db=>{
   // Serialize release schedules for an exam. Results are complete before the revision is inserted.
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[examId]);
   const row=(await db.query<{id:string;release_at:Date|null}>('SELECT id,release_at FROM result_revisions WHERE exam_id=$1 AND version=$2 FOR UPDATE',[examId,version])).rows[0];
   if(!row)return {code:'complete_revision_required'};
   const requested=new Date(releaseAt);
   if(row.release_at)return +row.release_at===+requested?{id:row.id,version,releaseAt}:{code:'release_schedule_immutable'};
   const previous=(await db.query<{release_at:Date|null}>('SELECT release_at FROM result_revisions WHERE exam_id=$1 AND version=$2',[examId,version-1])).rows[0];
   if(version>1&&(!previous?.release_at||+requested<=+previous.release_at))return {code:'publish_predecessor_first'};
   const now=systemClock.now();
   await db.query('UPDATE result_revisions SET published_at=$2,release_at=$3 WHERE id=$1',[row.id,now,requested]);
   return {id:row.id,version,releaseAt};
  });
  if('code'in result){res.status(409).json(result);return;}res.json(result);
 });
 app.get('/api/v1/me/result',auth,async(req,res)=>{
  if(res.locals.identity.role!=='candidate'){res.sendStatus(403);return;}
  const examId=z.uuid().parse(req.query.examId),subject=String(res.locals.identity.sub);
  const now=systemClock.now();
  const found=await pool.query<{version:number;data:unknown;reason:string;prior:unknown;release_at:Date}>(
   `WITH visible AS (
      SELECT r.version,r.release_at,r.data->>'reason' AS reason,c.data
      FROM result_revisions r JOIN candidate_results c ON c.revision_id=r.id AND c.candidate_id=$2
      WHERE r.exam_id=$1 AND r.release_at<=$3 ORDER BY r.version DESC LIMIT 2
    )
    SELECT *,(SELECT data FROM visible ORDER BY version DESC OFFSET 1 LIMIT 1) AS prior FROM visible ORDER BY version DESC LIMIT 1`,
   [examId,subject,now]);
  const row=found.rows[0];
  if(!row){res.status(404).json({code:'result_not_available'});return;}
  const score=scoreRecord.parse(row.data),previous=row.prior?scoreRecord.parse(row.prior):null;
  res.json({version:row.version,releaseAt:row.release_at,reason:row.reason,rawQuarterUnits:score.rawQuarterUnits,normalisedCents:score.normalisedCents,
   wrong:score.wrong,rank:score.rank,contributions:score.contributions,changes:previous?score.contributions.flatMap((now,i)=>now===previous.contributions[i]?[]:[{question:i+1,before:previous.contributions[i],after:now}]):[],
   prior:previous?{rawQuarterUnits:previous.rawQuarterUnits,normalisedCents:previous.normalisedCents,rank:previous.rank}:null});
 });
}
