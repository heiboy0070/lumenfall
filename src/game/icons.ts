import type { IconName, Rarity } from './config';

const PATHS: Record<IconName, string> = {
  burst:
    '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5 19 19M19 5l-3.5 3.5M8.5 15.5 5 19"/><circle cx="12" cy="12" r="2.2"/>',
  bolt: '<path d="M13 2 5 13h6l-1 9 8-12h-6l1-8Z"/>',
  boot: '<path d="M6 3v10l3 2 2 4h6v-4l-3-2v-3l-3-1V3H6Z"/>',
  shield: '<path d="M12 3 5 6v5c0 4.2 2.9 7.4 7 9 4.1-1.6 7-4.8 7-9V6l-7-3Z"/><path d="M12 7v9"/>',
  crit: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  split: '<path d="M4 12h6M10 12l4-5h5M10 12l4 5h5"/><path d="m16 4 3 3-3 3M16 14l3 3-3 3"/>',
  pierce: '<path d="M3 12h17M16 8l4 4-4 4"/><circle cx="10" cy="12" r="2.5"/>',
  magnet: '<path d="M5 4v8a7 7 0 0 0 14 0V4h-4v8a3 3 0 0 1-6 0V4H5Z"/>',
  phase: '<path d="M12 3 4 12l8 9 8-9-8-9Z"/><path d="M8 12h8"/>',
  spore:
    '<circle cx="8" cy="9" r="2.2"/><circle cx="15" cy="7" r="2"/><circle cx="13" cy="15" r="2.5"/><path d="M8 17c1 2 3 3 5 3.5"/>',
  pulse: '<circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  hunter: '<path d="M12 3 5 12l7 9 7-9-7-9Z"/><circle cx="12" cy="12" r="2"/><path d="M12 7v2M12 15v2M7 12h2M15 12h2"/>',
  flame: '<path d="M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9Z"/>',
  coil: '<path d="M5 17a7 7 0 1 1 14 0"/><path d="M8 17a4 4 0 1 1 8 0"/><path d="M5 17h4M15 17h4"/>',
  aegis: '<path d="M12 3 5 6v5c0 4.2 2.9 7.4 7 9 4.1-1.6 7-4.8 7-9V6l-7-3Z"/><path d="m8 11 3 3 5-6"/>',
  lens: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="2"/>',
  prism: '<path d="M12 3 3 19h18L12 3Z"/><path d="M12 3v16M7 11h10"/>',
};

export function iconSvg(name: IconName, className = 'icon'): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

export function rarityLabel(rarity: Rarity): string {
  switch (rarity) {
    case 'common':
      return '常规';
    case 'rare':
      return '稀有';
    case 'epic':
      return '史诗';
    case 'legendary':
      return '传说';
  }
}

export function rarityColor(rarity: Rarity): string {
  switch (rarity) {
    case 'common':
      return '#9fb3c8';
    case 'rare':
      return '#62f7e5';
    case 'epic':
      return '#ffb45e';
    case 'legendary':
      return '#c49bff';
  }
}
