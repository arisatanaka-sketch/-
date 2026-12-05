import test from 'node:test';
import assert from 'node:assert/strict';
import {isTelopInk} from '../public/ocr-image.js';
test('keeps the chosen telop color and rejects outlines or green backgrounds',()=>{
  assert.equal(isTelopInk(245,220,40,'yellow'),true);
  assert.equal(isTelopInk(30,115,35,'yellow'),false);
  assert.equal(isTelopInk(20,20,20,'yellow'),false);
  assert.equal(isTelopInk(250,205,90,'gold'),true);
  assert.equal(isTelopInk(150,110,60,'gold'),false);
  assert.equal(isTelopInk(240,20,45,'red'),true);
  assert.equal(isTelopInk(180,160,150,'red'),false);
  assert.equal(isTelopInk(235,235,230,'white'),true);
  assert.equal(isTelopInk(245,215,25,'white'),false);
});
test('extracts blue and pale yellow interiors while rejecting white outlines',()=>{
  for(const [r,g,b] of [[0,80,255],[255,240,192]])assert.equal(isTelopInk(r,g,b,'fill'),true);
  assert.equal(isTelopInk(255,255,255,'fill'),false);
  assert.equal(isTelopInk(95,95,95,'fill'),false);
  assert.equal(isTelopInk(0,80,255,'blue'),true);
  assert.equal(isTelopInk(255,224,64,'blue'),false);
});
