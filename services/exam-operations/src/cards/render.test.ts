import { expect,test } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { createRequire } from 'node:module';
import { renderCard,verificationImage } from './render.js';
import { credentialToken,credentialId } from './token.js';
// jsQR's CommonJS entry exports the decoder function directly.
const jsQR: typeof import('jsqr').default = createRequire(import.meta.url)('jsqr');
const id='00000000-0000-4000-a000-000000000001',key='synthetic-test-key-not-a-runtime-secret';
const profile={applicationId:id,candidateId:'00000000-0000-4000-a000-000000000002',fullName:'Synthetic Candidate',dateOfBirth:'1998-06-15',photo:{kind:'synthetic' as const,seed:id,version:1 as const,algorithm:'portrait-v1' as const}};
const settings={examName:'Synthetic test examination',centres:[{id:'demo',name:'Synthetic venue',address:'Synthetic address. Not a real examination location.'}],sessions:[{id:'one',label:'Session one',startsAt:'2026-12-29T03:30:00.000Z',endsAt:'2026-12-29T06:30:00.000Z'}]};
test('pinned profile/schedule/template creates a reproducible one-page PDF',async()=>{
 const input={profile,settings,seat:{centreId:'demo',sessionId:'one',seatNumber:12,groundFloor:true,scribe:true},credentialId:id,createdAt:new Date('2026-12-01T00:00:00Z'),signingKey:key,origin:'http://localhost:8080'};
 const first=await renderCard(input),second=await renderCard(input);
 expect(first.equals(second)).toBe(true);expect(first.subarray(0,5).toString()).toBe('%PDF-');
 expect((await PDFDocument.load(first)).getPageCount()).toBe(1);
 expect((await renderCard({...input,profile:{...profile,fullName:'Another Synthetic Candidate'}})).equals(first)).toBe(false);
});
test('an independent QR decoder reads the exact opaque verification link',async()=>{
 const qr=PNG.sync.read(await verificationImage(id,key,'http://localhost:8080'));
 const result=jsQR(new Uint8ClampedArray(qr.data),qr.width,qr.height);
 expect(result?.data).toBe(`http://localhost:8080/verify#${credentialToken(id,key)}`);
 expect(result?.data).not.toContain(profile.fullName);
});
test('credential verification rejects malformed or changed tokens',()=>{
 const token=credentialToken(id,key);expect(credentialId(token,key)).toBe(id);
 expect(credentialId(token+'0',key)).toBeNull();expect(credentialId(token,'other-test-key')).toBeNull();expect(credentialId('broken',key)).toBeNull();
});
