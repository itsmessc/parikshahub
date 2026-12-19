import { expect,test } from 'vitest';
import { validatePhoto } from './photo.js';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAoCAIAAAAQS2/OAAAAQklEQVR4nO3RQQ0AMAjFUIZvnEzBVCKhXDgs6RPwScqp+2JTrq6HBwb8ATIRMhEyETIRMhEyETIRMhEyETIR+j9RAx7gAhNeThNHAAAAAElFTkSuQmCC','base64');
test('initial photo accepts a bounded real PNG and rejects mismatched content types',async()=>{
 await expect(validatePhoto(image,'image/png')).resolves.toBeUndefined();
 await expect(validatePhoto(image,'image/jpeg')).rejects.toThrow();
 await expect(validatePhoto(Buffer.from('not a photo'),'image/png')).rejects.toThrow();
});
test('oversized photo dimensions are rejected before decoding image data',async()=>{
 const oversized=Buffer.from(image);oversized.writeUInt32BE(100000,16);
 await expect(validatePhoto(oversized,'image/png')).rejects.toThrow('dimensions');
 await expect(validatePhoto(Buffer.alloc(2*1024*1024+1),'image/png')).rejects.toThrow();
});
