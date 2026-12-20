import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, access } from 'node:fs/promises';

// Owner-approved Kristal Streams website APK, December 5, 2026.
// Keep independent release assertions; do not derive these from the source file.
const bytes=160058490;
const sha256='bf361aee36acb870bcbc255a75cc241333c794ac0a14845b0e04187a962287a8';
const digest=buffer=>createHash('sha256').update(buffer).digest('hex');
const verify=(buffer,label)=>{assert.equal(buffer.length,bytes,label+' size');assert.equal(digest(buffer),sha256,label+' SHA-256');};
const source=await readFile(new URL('../public/downloads/KristalStreams.apk',import.meta.url));
verify(source,'Approved source APK');
source[100]^=1;assert.throws(()=>verify(source,'Corrupt source'));source[100]^=1;
console.log('PASS: the current approved source APK matches the independent size and digest; a corrupted source fails');
if(process.argv.includes('--built')){
  const built=await readFile(new URL('../dist/downloads/KristalStreams.apk',import.meta.url));
  verify(built,'Public distribution APK');
  assert.deepEqual(built,source);
  // The retired October thumbnail test installer is not a current public release.
  await assert.rejects(access(new URL('../dist/downloads/KristalStreams-Test.apk',import.meta.url)),{code:'ENOENT'});
  console.log('PASS: public distribution contains the exact December installer and no retired test APK');
}
