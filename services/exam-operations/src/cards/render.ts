import { createHash } from 'node:crypto';
import { PDFDocument,StandardFonts,rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';
import type { CardProfile,DocumentSettings } from '@parikshahub/contracts';
import { bytesDigest,type ObjectStorage } from '@parikshahub/platform';
import { credentialToken } from './token.js';
const portraits=new Map<number,Buffer>();
export function syntheticPortrait(seed:string){
 const palette=createHash('sha256').update(seed).digest()[0]!%32;
 const cached=portraits.get(palette);if(cached)return cached;
 const image=new PNG({width:80,height:100});
 for(let y=0;y<100;y++)for(let x=0;x<80;x++){
  const head=((x-40)/16)**2+((y-34)/21)**2<=1;
  const body=((x-40)/35)**2+((y-103)/42)**2<=1;
  const at=(y*80+x)*4;
  const colour=head?[210+palette,177+palette,151+palette]:body?[40+palette*2,82+palette,74+palette]:[238,242,235];
  image.data[at]=colour[0]!;image.data[at+1]=colour[1]!;image.data[at+2]=colour[2]!;image.data[at+3]=255;
 }
 const bytes=PNG.sync.write(image,{colorType:2});portraits.set(palette,bytes);return bytes;
}
export async function verificationImage(id:string,key:string,origin:string){return QRCode.toBuffer(`${origin.replace(/\/$/,'')}/verify#${credentialToken(id,key)}`,{errorCorrectionLevel:'M',margin:4,scale:2});}
export type CardSeat={centreId:string;sessionId:string;seatNumber:number;groundFloor:boolean;scribe:boolean};
export async function renderCard(input:{profile:CardProfile;seat:CardSeat;settings:DocumentSettings;credentialId:string;createdAt:Date;signingKey:string;origin:string},storage?:ObjectStorage){
 const {profile,seat,settings}=input;
 const centre=settings.centres.find(x=>x.id===seat.centreId),session=settings.sessions.find(x=>x.id===seat.sessionId);
 if(!centre||!session)throw new Error('Pinned document metadata incomplete');
 const photo=profile.photo.kind==='synthetic'?syntheticPortrait(profile.photo.seed):await storage!.read(profile.photo.key,'parikshahub-applications',2*1024*1024);
 if(profile.photo.kind==='object'&&bytesDigest(photo)!==profile.photo.digest)throw new Error('Pinned photo digest mismatch');
 const doc=await PDFDocument.create();doc.setCreationDate(input.createdAt);doc.setModificationDate(input.createdAt);doc.setProducer('ParikshaHub admit-card-v1');doc.setCreator('ParikshaHub');doc.setTitle('Examination admit card');
 const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const page=doc.addPage([595,842]);
 const text=(value:string,x:number,y:number,size=11,strong=false,maxWidth=500)=>page.drawText(value,{x,y,size,font:strong?bold:regular,color:rgb(.12,.22,.19),maxWidth,lineHeight:size+4});
 page.drawRectangle({x:0,y:730,width:595,height:112,color:rgb(.13,.38,.30)});
 page.drawText('ParikshaHub',{x:40,y:792,size:25,font:bold,color:rgb(1,1,1)});
 page.drawText('EXAMINATION ADMIT CARD',{x:40,y:762,size:11,font:regular,color:rgb(.85,.94,.88)});
 text(settings.examName,40,696,17,true,400);
 const embedded=profile.photo.kind==='object'&&profile.photo.contentType==='image/jpeg'?await doc.embedJpg(photo):await doc.embedPng(photo);
 page.drawImage(embedded,{x:455,y:566,width:80,height:100});
 text(profile.photo.kind==='synthetic'?'Synthetic portrait':'Candidate photo',450,552,8);
 text('CANDIDATE',40,650,9,true);text(profile.fullName,40,628,15,true,380);
 text(`Date of birth: ${profile.dateOfBirth}`,40,582);
 text('EXAMINATION CENTRE',40,524,9,true);text(centre.name,40,502,14,true);text(centre.address,40,479,11,false,490);
 text('SESSION',40,410,9,true);text(session.label,40,388,13,true);
 const format=(iso:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(iso)).replaceAll('\u00a0',' ');
 text(`${format(session.startsAt)} - ${format(session.endsAt)} IST`,40,366);
 text(`Seat number: ${seat.seatNumber}`,40,322,14,true);
 text(`Ground-floor seating: ${seat.groundFloor?'Yes':'No'} | Scribe reserved: ${seat.scribe?'Yes':'No'}`,40,298);
 const qr=await verificationImage(input.credentialId,input.signingKey,input.origin);
 page.drawImage(await doc.embedPng(qr),{x:418,y:118,width:132,height:132});
 text('VERIFY THIS DOCUMENT',40,228,9,true);text('Scan the QR code to check current validity.',40,207,10,false,340);
 text('Verification shows validity only, never candidate details.',40,188,10,false,340);
 text('Check your centre and session before travelling.',40,139,10,false,340);
 text('Keep this card and the required identification with you.',40,120,10,false,340);
 page.drawLine({start:{x:40,y:80},end:{x:555,y:80},color:rgb(.8,.85,.8),thickness:1});
 text('Template admit-card-v1 | Photo version 1 | Times shown in IST',40,59,8);
 return Buffer.from(await doc.save({useObjectStreams:true}));
}
