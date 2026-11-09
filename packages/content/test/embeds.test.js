import assert from 'node:assert/strict';
import { test } from 'node:test';

import { embeds, withoutEmbeds, youtubeId } from '../embeds.js';
import { render } from '../markdown.js';

const draw = {
  image: ({ src, alt, caption }) => `[image ${src} | ${alt} | ${caption}]`,
  video: (id) => `[video ${id}]`,
};

test('youtubeId reads every address YouTube gives out, and nothing else', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=LyK8WoqHJj0',
    'https://youtube.com/watch?v=LyK8WoqHJj0&t=42s',
    'https://m.youtube.com/watch?v=LyK8WoqHJj0',
    'https://youtu.be/LyK8WoqHJj0?si=abc',
    'https://www.youtube.com/embed/LyK8WoqHJj0',
    'https://www.youtube-nocookie.com/embed/LyK8WoqHJj0',
    'https://www.youtube.com/shorts/LyK8WoqHJj0',
    'https://www.youtube.com/live/LyK8WoqHJj0',
  ]) assert.equal(youtubeId(url), 'LyK8WoqHJj0', url);

  for (const url of [
    'https://www.youtube.com/channel/UCLhvBe3DH1BAyEL8DjFmbbg',
    'https://www.youtube.com/watch?v=',
    'https://example.com/watch?v=LyK8WoqHJj0',
    'javascript:alert(1)',
    'not a url',
  ]) assert.equal(youtubeId(url), '', url);
});

test('a picture alone in its paragraph is drawn, with its description and caption', () => {
  const html = render('Before.\n\n![The quartet on stage](news/a1b2.jpg "Live at Hill")\n\nAfter.');
  assert.equal(
    embeds(html, draw),
    '<p>Before.</p>\n[image news/a1b2.jpg | The quartet on stage | Live at Hill]\n<p>After.</p>\n',
  );
});

test('two pictures on consecutive lines are two figures', () => {
  const html = render('![one](news/1.jpg)\n![two](news/2.jpg)');
  assert.equal(embeds(html, draw), '[image news/1.jpg | one | ]\n[image news/2.jpg | two | ]\n');
});

test('a key written in angle brackets, as the editor writes one with a space, reads back', () => {
  const html = render('![](<news/my photo.jpg>)');
  assert.equal(embeds(html, draw), '[image news/my photo.jpg |  | ]\n');
});

test('a bare YouTube address alone on its line is a video', () => {
  const html = render('Watch:\n\nhttps://www.youtube.com/watch?v=LyK8WoqHJj0\n\nThanks!');
  assert.equal(embeds(html, draw), '<p>Watch:</p>\n[video LyK8WoqHJj0]\n<p>Thanks!</p>\n');
});

test('a named link to YouTube stays a link, as one news entry has always had it', () => {
  const html = render('[Preview video](https://www.youtube.com/watch?v=LyK8WoqHJj0)');
  assert.equal(embeds(html, draw), html);
});

test('an address inside a sentence, or a picture inside one, is left alone', () => {
  const html = render(
    'See https://www.youtube.com/watch?v=LyK8WoqHJj0 for more.\n\nAn ![inline](news/x.jpg) picture.',
  );
  assert.equal(embeds(html, draw), html);
});

test('withoutEmbeds takes both out and keeps the text', () => {
  const html = render('Text.\n\n![x](news/x.jpg)\n\nhttps://youtu.be/LyK8WoqHJj0\n\nMore.');
  assert.equal(withoutEmbeds(html), '<p>Text.</p>\n\n\n<p>More.</p>\n');
});

test('what a drawer is given is the text, unescaped once', () => {
  const html = render('![Tim & Liz "live"](news/x.jpg)');
  assert.equal(embeds(html, draw), '[image news/x.jpg | Tim & Liz "live" | ]\n');
});

test('kindOf reads a library file by its extension, and fileName names it', async () => {
  const { kindOf, fileName } = await import('../embeds.js');
  assert.equal(kindOf('news/a.jpg'), 'image');
  assert.equal(kindOf('news/a.MP3'), 'audio');
  assert.equal(kindOf('recording-samples/a.m4a'), 'audio');
  assert.equal(kindOf('news/clip.mp4'), 'video');
  assert.equal(kindOf('downloads/programme.pdf'), 'file');
  assert.equal(kindOf('https://example.com/a.pdf?x=1'), 'file');
  assert.equal(fileName('downloads/My%20Programme.pdf'), 'My Programme.pdf');
  assert.equal(fileName('downloads/100%.pdf'), '100%.pdf', 'a bare percent sign is kept');
});
