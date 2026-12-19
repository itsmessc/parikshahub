import type pg from 'pg';
import type { rosterEventSchema } from '@parikshahub/contracts';
import type { z } from 'zod';
import { transaction,rosterPageDigest,rosterManifestDigest } from '@parikshahub/platform';
export async function receiveRoster(pool:pg.Pool,event:z.infer<typeof rosterEventSchema>){
 await transaction(pool,async client=>{
  const inserted=await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id',['operations.roster.v1',event.eventId]);if(!inserted.rowCount)return;
  const p=event.payload;
  await client.query('INSERT INTO exam_state(exam_id) VALUES($1) ON CONFLICT DO NOTHING',[p.examId]);
  await client.query('INSERT INTO received_rosters(id,exam_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[p.rosterId,p.examId]);
  const manifest=(await client.query<{exam_id:string;sealed:boolean;digest:string}>('SELECT * FROM received_rosters WHERE id=$1 FOR UPDATE',[p.rosterId])).rows[0]!;
  if(manifest.exam_id!==p.examId)throw new Error('Roster identity conflict');
  if(event.type==='application.roster-page'){
   const page=event.payload;
   if(rosterPageDigest(page.members)!==page.digest)throw new Error('Roster page digest mismatch');
   const prior=(await client.query<{digest:string}>('SELECT digest FROM received_roster_pages WHERE roster_id=$1 AND page_index=$2',[p.rosterId,page.pageIndex])).rows[0];
   if(prior&&prior.digest!==page.digest)throw new Error('Conflicting roster page');
   if(!prior){
    await client.query(`INSERT INTO roster_members(roster_id,application_id,candidate_id,applied_at,preferences,ground_floor,scribe)
     SELECT $1,(x->>'id')::uuid,(x->>'candidateId')::uuid,(x->>'appliedAt')::timestamptz,
     ARRAY(SELECT jsonb_array_elements_text(x->'preferences')::int),(x->>'groundFloor')::boolean,(x->>'scribe')::boolean FROM jsonb_array_elements($2::jsonb) x`,[p.rosterId,JSON.stringify(page.members)]);
    await client.query('INSERT INTO received_roster_pages(roster_id,page_index,digest,member_count) VALUES($1,$2,$3,$4)',[p.rosterId,page.pageIndex,page.digest,page.members.length]);
   }
  }else{
   const end=event.payload;
   if(manifest.sealed&&manifest.digest!==end.digest)throw new Error('Conflicting roster seal');
   await client.query('UPDATE received_rosters SET sealed=true,expected_count=$2,page_count=$3,digest=$4 WHERE id=$1',[p.rosterId,end.count,end.pageCount,end.digest]);
  }
  await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2) ON CONFLICT DO NOTHING',[event.eventId,event]);
 });
}
export async function readyRoster(client:pg.PoolClient,id:string,examId:string){
 const row=(await client.query<{sealed:boolean;expected_count:number;page_count:number;digest:string;exam_id:string}>('SELECT * FROM received_rosters WHERE id=$1',[id])).rows[0];
 if(!row||!row.sealed||row.exam_id!==examId)return null;
 const pages=await client.query<{page_index:number;digest:string;member_count:number}>('SELECT page_index,digest,member_count FROM received_roster_pages WHERE roster_id=$1 ORDER BY page_index',[id]);
 if(pages.rows.length!==row.page_count||pages.rows.some((x,i)=>x.page_index!==i)||pages.rows.reduce((n,x)=>n+x.member_count,0)!==row.expected_count||rosterManifestDigest(pages.rows.map(x=>x.digest))!==row.digest)return null;
 return row;
}
