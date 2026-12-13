import { AvatarStyle } from '../shared/types';

export const CHARACTER_PORTRAITS = {
  heroine: '/src/assets/images/portrait_heroine_1797156889746.jpg',
  queen: '/src/assets/images/portrait_queen_1797156890454.jpg',
  explorer: '/src/assets/images/portrait_explorer_1797156895572.jpg',
  maya: '/src/assets/images/portrait_maya_1797156893213.jpg',
  zara: '/src/assets/images/portrait_zara_1797156894081.jpg',
} as const;

export function getHeroPortraitUrl(style: AvatarStyle | undefined): string {
  if (style === 'queen') return CHARACTER_PORTRAITS.queen;
  if (style === 'explorer') return CHARACTER_PORTRAITS.explorer;
  return CHARACTER_PORTRAITS.heroine;
}
