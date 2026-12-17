/**
 * Schickt Bots in einen bestehenden Raum – praktisch zum Ausprobieren allein.
 *   npx tsx scripts/join.ts ABCDE 5            # 5 Bots spielen mit
 *   npx tsx scripts/join.ts ABCDE 5 --passive  # schreiben, rufen aber nie «Stopp»
 */
import { Bot } from './bot.ts';

const [code, count = '4', flag] = process.argv.slice(2);
const url = process.env.URL ?? 'http://localhost:3001';
if (!code) {
  console.log('Aufruf: npx tsx scripts/join.ts RAUMCODE [ANZAHL] [--passive]');
  process.exit(1);
}
const names = ['Heidi', 'Ueli', 'Vreni', 'Rösti', 'Sepp', 'Chläus', 'Bärni', 'Zora', 'Mägi', 'Housi', 'Fondue', 'Gipfeli'];
for (let i = 0; i < Number(count); i++) {
  const bot = new Bot(names[i % names.length], url, flag === '--passive');
  bot.socket.emit('room:join', { code, name: names[i % names.length] }, (r: any) => {
    if (!r.ok) console.error(r.error);
  });
}
console.log(`${count} Bots im Raum ${code}. Ctrl+C beendet.`);
