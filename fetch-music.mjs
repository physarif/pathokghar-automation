// fetch-music.mjs — একবার চালানোর স্ক্রিপ্ট: Kevin MacLeod (incompetech.com, CC BY 4.0) থেকে শান্ত ইন্সট্রুমেন্টাল ট্র্যাক নামিয়ে music/ ফোল্ডারে রাখে
// প্রতিটি ফাইল ffprobe দিয়ে যাচাই (সত্যিই অডিও, ≥৪০ সেকেন্ড); ব্যর্থ লিংক বাদ যায়, রান থামে না
// ফলাফল: music/*.mp3 ও music/credits.json (reel.mjs ক্যাপশনে ক্রেডিট বসাতে এটি পড়ে)
import fs from 'fs';
import { execFileSync } from 'child_process';

const WANT = Number(process.env.WANT || 12);          // কতগুলো ট্র্যাক রাখা হবে
const MIN_SEC = 40, MAX_MB = 12;
const BASE = 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/';
// প্রার্থী তালিকা (শান্ত/পিয়ানো/অ্যাম্বিয়েন্ট/হালকা জ্যাজ) — যেগুলো নামানো যাবে না সেগুলো বাদ, WANT পূর্ণ হলে থামে
const CANDIDATES = [
  'Gymnopedie No 1', 'Fresh Air', 'Dreamy Flashback', 'Healing', 'Wholesome', 'Study And Relax',
  'Crinoline Dreams', 'Night in Venice', 'Carefree', 'Ethereal Relaxation', 'Peaceful Desolation',
  'Relaxing Piano Music', 'Local Forecast - Elevator', 'Easy Lemon', 'Bossa Antigua', 'Lobby Time',
  'Jazz Brunch', 'Meditation Impromptu 01', 'Dream Culture', 'Dreamer',
];
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; pathokghar-post-bot/1.0)' };

fs.mkdirSync('music', { recursive: true });
const credPath = 'music/credits.json';
let credits = [];
if (fs.existsSync(credPath)) { try { credits = JSON.parse(fs.readFileSync(credPath, 'utf8')); } catch {} }
const have = new Set(credits.map((c) => c.title));

const probe = (file) => {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name:format=duration',
      '-of', 'json', file], { encoding: 'utf8' });
    const j = JSON.parse(out);
    return { audio: !!(j.streams && j.streams.length), duration: Number(j.format && j.format.duration) || 0 };
  } catch { return { audio: false, duration: 0 }; }
};

for (const title of CANDIDATES) {
  if (credits.length >= WANT) break;
  if (have.has(title)) continue;
  const slug = title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const file = `music/${slug}.mp3`;
  try {
    const res = await fetch(BASE + encodeURIComponent(title) + '.mp3', { headers: UA });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_MB * 1024 * 1024) throw new Error('ফাইল খুব বড়: ' + (buf.length / 1048576).toFixed(1) + 'MB');
    fs.writeFileSync(file, buf);
    const p = probe(file);
    if (!p.audio || p.duration < MIN_SEC) { fs.unlinkSync(file); throw new Error(`অডিও নয় বা খুব ছোট (${p.duration.toFixed(0)}s)`); }
    credits.push({ file, title, artist: 'Kevin MacLeod', source: 'incompetech.com', license: 'CC BY 4.0', duration: Math.round(p.duration) });
    console.log(`✓ ${title}  (${Math.round(p.duration)}s, ${(buf.length / 1048576).toFixed(1)}MB)`);
  } catch (e) {
    console.log(`✗ ${title}: ${e.message}`);
  }
}

fs.writeFileSync(credPath, JSON.stringify(credits, null, 2));
console.log(`\nমোট ${credits.length}টি ট্র্যাক music/-এ আছে`);
if (!credits.length) { console.error('একটিও নামানো যায়নি'); process.exit(1); }
