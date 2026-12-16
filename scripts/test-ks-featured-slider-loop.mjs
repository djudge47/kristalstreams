import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
const source = await readFile('src/lib/slider-loop.ts', 'utf8');
const loop = await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ESNext}}).outputText).toString('base64'));
const titles = Array.from({length:9}, (_,index)=>index);
const visible = (position, count) => loop.orderedLoop(titles,position).slice(position.offset,position.offset+count);
for(const count of [1,4]) {
  for(const dir of [-1,1]) {
    let position = loop.loopStart;
    for(let i=0;i<100;i++) {
      const before = visible(position,count);
      const moving = loop.moveLoop(position,dir,titles.length,false);
      assert.equal(moving.animate,true);
      assert.equal(moving.offset,1+dir);
      assert.equal(loop.moveLoop(moving,dir,titles.length,false),moving);
      const expected = Array.from({length:count},(_,j)=>loop.wrapIndex(before[0]+dir+j,titles.length));
      assert.deepEqual(visible(moving,count),expected);
      position = loop.settleLoop(moving,titles.length);
      assert.deepEqual(visible(position,count),expected,'The invisible recenter must preserve every visible title');
      assert.equal(new Set(loop.orderedLoop(titles,position)).size,titles.length);
      assert.equal(position.offset,1);
      assert.deepEqual(visible(loop.moveLoop(loop.settleLoop(moving,titles.length),dir,titles.length,true),count),expected.map(x=>loop.wrapIndex(x+dir,titles.length)));
    }
  }
}
console.log('PASS: 400 bidirectional desktop/mobile rotations, no duplicate cards or visible recenter, reduced motion supported');
