export default class AssetStore {
  constructor() {
    this.assets = {};
    this.load('background', 'images/shelter-bg.jpg');
    this.load('cast', 'images/cast-sheet.jpg');
    this.load('castExtra', 'images/cast-extra.jpg');
  }

  load(key, source) {
    const image = wx.createImage();
    const record = { image, loaded: false, failed: false, source };
    image.onload = () => {
      record.loaded = true;
    };
    image.onerror = () => {
      record.failed = true;
    };
    image.src = source;
    this.assets[key] = record;
    return record;
  }

  get(key) {
    const record = this.assets[key];
    return record && record.loaded ? record.image : null;
  }
}
