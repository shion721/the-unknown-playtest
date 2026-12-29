import { CardView } from './card-view.js';

// Presentation adapters only: never mutate card definitions or game state.
export class InvestigatorView extends CardView {
  get summary() { return `初期HP ${this.definition.hp} / SAN ${this.definition.san}`; }
}
export class RoomView extends CardView {
  get summary() { return this.definition.rulesText ?? ''; }
}
export class ItemView extends CardView {
  get summary() { return this.definition.rulesText ?? ''; }
}
export class EnemyView extends CardView {
  get summary() { return this.definition.rulesText ?? ''; }
}
export class EventView extends CardView {
  get summary() { return this.definition.rulesText ?? ''; }
}
const types = new Map([
  ['INVESTIGATOR', InvestigatorView], ['ROOM', RoomView], ['ITEM', ItemView],
  ['NORMAL_ENEMY', EnemyView], ['BOSS', EnemyView],
  ['NORMAL_EVENT', EventView], ['ESCAPE_EVENT', EventView], ['MADNESS', EventView],
]);
export function createCardView(definition, imagePath) {
  const View = types.get(definition.type) ?? CardView;
  return new View(definition, imagePath);
}
