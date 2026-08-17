export function hashSeed(value) {
  const text = String(value || 'sheng-zhe-wei-ming');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
export default class Random {
  constructor(seed) {
    this.state = hashSeed(seed);
  }

  next() {
    let value = (this.state += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  between(min, max) {
    return min + (max - min) * this.next();
  }

  integer(min, max) {
    return Math.floor(this.between(min, max + 1));
  }

  chance(probability) {
    return this.next() < probability;
  }

  pick(items) {
    if (!items || items.length === 0) return null;
    return items[Math.floor(this.next() * items.length)];
  }

  shuffle(items) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const target = Math.floor(this.next() * (index + 1));
      const temporary = result[index];
      result[index] = result[target];
      result[target] = temporary;
    }
    return result;
  }
}
