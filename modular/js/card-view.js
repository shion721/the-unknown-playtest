/** Presentation-only card model. Engine definitions remain unchanged. */
export class CardView {
  constructor(definition, imagePath) {
    this.definition = definition;
    this.imagePath = imagePath;
  }
  get title() { return this.definition.title ?? this.definition.name ?? this.definition.id; }
  appendImage(parent, fallback) {
    if (!this.imagePath) return false;
    const image = document.createElement('img');
    image.alt = this.title;
    image.className = 'art painted';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => { image.remove(); fallback(); }, { once: true });
    image.src = new URL('../' + this.imagePath, import.meta.url).href;
    parent.append(image);
    return true;
  }
}
