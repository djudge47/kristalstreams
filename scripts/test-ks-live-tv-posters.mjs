import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { catalogPreviewItems, catalogSliderItems, liveTvPosterItems, awardCatalogPreviewItems, sitcomLiveTvPosterItems, findCatalogPreview } from '../src/lib/catalog-preview.ts';

assert.deepEqual(liveTvPosterItems.map(item=>item.id), [602,605,608,612,613]);
assert.deepEqual(catalogSliderItems.map(item=>item.id), [601,603,604,606,607,609]);
assert.equal(catalogPreviewItems.length,9,'Keep the existing hero items unchanged');
assert.ok(awardCatalogPreviewItems.every(item=>!liveTvPosterItems.includes(item)&&!catalogSliderItems.includes(item)&&!catalogPreviewItems.includes(item)&&findCatalogPreview(item.type,String(item.id))===item));
assert.ok(sitcomLiveTvPosterItems.every(item=>liveTvPosterItems.includes(item)&&!catalogSliderItems.includes(item)&&!catalogPreviewItems.includes(item)));
assert.equal(new Set([...catalogSliderItems,...liveTvPosterItems].map(item=>item.id)).size,11);
for (const item of liveTvPosterItems) {
  assert.ok(item.image.startsWith('/featured/'));
  assert.ok(item.posterWidth>0&&item.posterHeight>0);
  assert.equal(findCatalogPreview(item.type,String(item.id)),item);
}
const component=await readFile(new URL('../src/components/TrendingSlider.tsx',import.meta.url),'utf8');
assert.match(component,/aria-labelledby="live-tv-posters-title"/);
assert.match(component,/liveTvPosterItems\.map/);
assert.match(component,/grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5/);
assert.match(component,/object-contain/);
assert.match(component.split('aria-labelledby="live-tv-posters-title"')[1],/style=\{item\.contrast === undefined/);
assert.doesNotMatch(component,/awardCatalogPreviewItems\.map/);
console.log('PASS: five fixed Live TV posters; two current sitcoms; awards absent from homepage; no lost detail links.');
