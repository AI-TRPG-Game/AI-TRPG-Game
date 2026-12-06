import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', '..', 'data', 'cards');

export class CardLoader {
  /** 获取所有人物卡牌 */
  getCharacterCards() {
    const filePath = path.join(DATA_DIR, 'characters.json');
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  /** 根据 card_id 获取单张人物卡牌 */
  getCharacterCard(cardId) {
    const cards = this.getCharacterCards();
    return cards.find(c => c.card_id === cardId) || null;
  }

  /** 获取所有道具卡牌 */
  getItemCards() {
    const filePath = path.join(DATA_DIR, 'items.json');
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  /** 根据 card_ids 获取多张道具卡牌 */
  getItemCardsByIds(itemIds) {
    const cards = this.getItemCards();
    return cards.filter(c => itemIds.includes(c.card_id));
  }
}

export const cardLoader = new CardLoader();
