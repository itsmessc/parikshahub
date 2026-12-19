import { PDFDocument } from 'pdf-lib';
export async function validatePhoto(bytes:Buffer,contentType:string){
 if(bytes.length<24||bytes.length>2*1024*1024)throw new Error('Photo must be at most 2 MB');
 const pdf=await PDFDocument.create();
 if(contentType==='image/png'){
  if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('PNG required');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(width<16||height<16||width>2048||height>2048)throw new Error('Photo dimensions outside limit');
  await pdf.embedPng(bytes);
 }else if(contentType==='image/jpeg'){
  const image=await pdf.embedJpg(bytes);
  if(image.width<16||image.height<16||image.width>2048||image.height>2048)throw new Error('Photo dimensions outside limit');
 }else throw new Error('Use PNG or JPEG');
}
