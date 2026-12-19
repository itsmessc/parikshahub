import { createHmac,timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
export function credentialToken(id:string,key:string){return `${id}.${createHmac('sha256',key).update(`admit-card-v1:${id}`).digest('hex')}`;}
export function credentialId(token:string,key:string):string|null{
 const parts=token.split('.');if(parts.length!==2||!z.uuid().safeParse(parts[0]).success||!/^([a-f0-9]{64})$/.test(parts[1]!))return null;
 const expected=credentialToken(parts[0]!,key).split('.')[1]!;
 return timingSafeEqual(Buffer.from(parts[1]!,'hex'),Buffer.from(expected,'hex'))?parts[0]!:null;
}
