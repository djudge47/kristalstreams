import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
