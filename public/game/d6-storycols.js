// The written preview and recap on the page: the article on the left, the storyline cards on the right
// (two columns on a wide screen); on a phone the same pieces become tabs. makeTabs() in core.js wires the
// tabs and game.js keeps the chosen tab across live refreshes. Text comes from src/gameStory.js (preview)
// and d6-recap.js (recap); this file only lays it out.
import { esc } from './core.js';

const chips = (list) => (list?.length ? `<div class="gs-chips">${list.map((c) => `<i>${esc(c)}</i>`).join('')}</div>` : '');

function cardsHtml(title, cards) {
  return `<h2>${esc(title)}</h2>${cards.map((c) => `<div class="gs-card" data-kind="${esc(c.kind)}">
      <b>${esc(c.label)}</b><p>${esc(c.text)}</p>${chips(c.chips)}<small class="gs-trace">From: ${esc(c.trace)}</small></div>`).join('')}`;
}

/**
 * story: { paragraphs, cards }. tabs: [[id, label]] in phone order; panels: { id: html } for anything beyond
 * the article and the cards (the Pregame matchup cards, the recap details). Panels with ids "story" and
 * "cards" are made here.
 */
export function storyColumns(story, { articleTitle, cardsTitle, cardsTab = cardsTitle, extra = [] }) {
  const article = `<section class="b-card gs-art" data-panel-group="gs" data-panel="story"><h2>${esc(articleTitle)}</h2>${story.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}${(story.keys ?? []).map((k) => `<h3>${esc(k.title)}</h3><ul>${k.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}</section>`;
  const cards = `<aside class="b-card gs-cards" data-panel-group="gs" data-panel="cards" hidden>${cardsHtml(cardsTitle, story.cards)}</aside>`;
  const tabs = [['story', articleTitle], ['cards', cardsTab], ...extra.map((e) => [e.id, e.tab])];
  const panels = extra.map((e) => `<div class="gs-extra" data-panel-group="gs" data-panel="${esc(e.id)}" hidden>${e.html}</div>`).join('');
  return `<div class="gs" data-tab-scope>
    <div class="b-tabs gs-tabs" data-tabs="gs" role="tablist">${tabs.map(([id, label], i) => `<button type="button" role="tab" data-tab="${esc(id)}" aria-selected="${i === 0}">${esc(label)}</button>`).join('')}</div>
    <div class="gs-cols">${article}${cards}</div>
    ${panels}
  </div>`;
}
