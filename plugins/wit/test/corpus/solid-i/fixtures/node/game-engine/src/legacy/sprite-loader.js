/** @implements {AssetLoader} */
export class SpriteLoader {
  constructor() {
    this.cache = new Map();
  }

  async load(url) {
    if (this.cache.has(url)) return this.cache.get(url);
    const img = new Image();
    img.src = url;
    await img.decode();
    this.cache.set(url, img);
    return img;
  }

  unload(url) {
    throw new Error("not implemented");
  }
}
