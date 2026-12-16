import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { NEWS_EDITION, newsArticles, categories } from '../src/data/newsArticles.ts';
assert.equal(NEWS_EDITION, 'December 16, 2026');
assert.equal(newsArticles.length, 8);
assert.equal(new Set(newsArticles.map(a=>a.id)).size, newsArticles.length);
assert.equal(newsArticles.filter(a=>a.featured).length, 3);
const approved = new Set(['media.nfl.com','www.nfl.com','www.aboutamazon.com','www.developer.amazon.com','www.nielsen.com','blog.youtube','blog.google','www.nba.com','cdn.nba.com','android-developers.googleblog.com','support.google.com']);
for (const article of newsArticles) {
  assert.ok(categories.includes(article.category));
  assert.ok(article.title && article.excerpt && article.sourceDate.includes('2026'));
  assert.ok(article.paragraphs.length >= 2 && article.sources.length >= 1);
  assert.match(article.image, /^\/news-images\/[a-z]+\.webp$/);
  assert.ok(article.photo.alt && article.photo.credit && article.photo.caption);
  assert.equal(new URL(article.photo.source).protocol, 'https:');
  assert.equal(new URL(article.photo.licenseUrl).protocol, 'https:');
  const photoFile = new URL('../public'+article.image, import.meta.url);
  const bytes = readFileSync(photoFile);
  assert.ok(statSync(photoFile).size > 10000, 'Undersized photo: '+article.image);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WEBP');
  if (article.photo.license.startsWith('CC BY-SA')) assert.match(article.photo.licenseUrl, /creativecommons\.org\/licenses\/by-sa\//);
  for (const source of article.sources) {
    const url = new URL(source.url);
    assert.equal(url.protocol,'https:');
    assert.ok(approved.has(url.hostname), 'Unreviewed source: '+url.hostname);
  }
}
assert.equal(newsArticles.filter(a=>a.category==='Sports').length, 2);
assert.match(newsArticles.find(a=>a.id==='fire-tv-vega-2026').paragraphs.join(' '), /Existing Android APKs should not be assumed compatible/);
const page=readFileSync(new URL('../src/pages/News.tsx',import.meta.url),'utf8');
assert.ok(page.includes('href={source.url}') && page.includes('rel="noopener noreferrer"'));
assert.ok(page.includes('article.category === selectedCategory') && page.includes('/news?article='));
console.log('PASS: December edition: 8 unique stories, 3 featured, dated primary sources, category filtering and article links.');

assert.equal(new Set(newsArticles.map(a=>a.image)).size, 8);
assert.ok(page.includes('article.photo.licenseUrl') && page.includes('article.photo.source') && page.includes('article.photo.alt'));
assert.match(newsArticles.find(a=>a.id==='fire-tv-vega-2026').photo.caption,/not the 2026 Vega model/);
console.log('PASS: 8 distinct local WebP images, image descriptions, creator/source/license attribution and archive captions.');
