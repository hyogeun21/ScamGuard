import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const layout = JSON.parse(readFileSync(new URL('../src/game/main-menu-layout.json', import.meta.url)));
const buttons = ['main-help.png', 'main-start.png', 'main-exit.png'].map(key => layout.buttons[key]);
const cards = layout.featureCards;
const all = [...buttons, ...cards];

test('main menu buttons follow Figma order and center coordinates', () => {
  assert.ok(buttons[0].x < buttons[1].x && buttons[1].x < buttons[2].x);
  for (const b of buttons) {
    assert.equal(b.y, buttons[0].y);
    assert.equal(b.centerX, b.x + b.width / 2);
    assert.equal(b.centerY, b.y + b.height / 2);
  }
});
test('three introduction cards sit below the buttons', () => {
  assert.deepEqual(cards.map(c => c.title), ['1. 직접 조사', '2. 스스로 판단', '3. AI 맞춤 피드백']);
  for (const card of cards) {
    assert.ok(card.description.length > 0);
    assert.ok(card.y > Math.max(...buttons.map(b => b.y + b.height)));
  }
});
test('all menu rectangles are on screen and do not overlap', () => {
  for (const r of all) {
    assert.ok(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0);
    assert.ok(r.x + r.width <= layout.screen.width && r.y + r.height <= layout.screen.height);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    }
  }
});
