// post.mjs — পাঠক ঘরের /feed/books.xml থেকে প্রতিদিন একটি বই Instagram ও Facebook Page-এ পোস্ট
// ছবি: ১০৮০×১৩৫০ (৪:৫), পাঠক ঘরের রঙে — বইয়ের নাম, কভার ও সংক্ষিপ্ত বিবরণ
import fs from 'fs';
import crypto from 'crypto';
import { execSync } from 'child_process';
import sharp from 'sharp';

const FEED_URL = process.env.BOOKS_FEED_URL || 'https://pathokghar.com/feed/books.xml';
const GRAPH = `https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v27.0'}`;
const IG_ID = process.env.IG_ACCOUNT_ID;
const FB_ID = process.env.FB_PAGE_ID;
const TOKEN = process.env.FB_PAGE_TOKEN;
const DRY_RUN = process.env.DRY_RUN === '1'; // শুধু ছবি ও ক্যাপশন বানায়, পোস্ট/commit করে না
const REPO = process.env.GITHUB_REPOSITORY;  // owner/repo (Actions নিজেই দেয়)
const BRANCH = process.env.GITHUB_REF_NAME || 'main';
const STATE_FILE = 'posted.json';
const HASHTAG = '#pathokghar';
const UA = { 'User-Agent': 'pathokghar-post-bot/1.0' };
const W = 1080, H = 1350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => execSync(cmd, { stdio: 'inherit' });

// ── feed পার্স ──
const unescapeXml = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? unescapeXml(m[1].trim()) : '';
};
function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const b = m[1];
    const enc = b.match(/<enclosure\s+url="([^"]+)"/);
    return { title: tag(b, 'title'), link: tag(b, 'link'), desc: tag(b, 'description'), image: enc ? unescapeXml(enc[1]) : '' };
  }).filter((x) => x.title && x.link && x.image);
}

// শব্দের শেষে কেটে … দেয়
function clip(s, max) {
  const a = Array.from(s);
  if (a.length <= max) return s;
  let out = a.slice(0, max - 1).join('');
  const i = out.lastIndexOf(' ');
  if (i > max * 0.6) out = out.slice(0, i);
  return out.trimEnd().replace(/[,;:।.\-–—]+$/, '') + '…';
}

// ── ছবি: ৪:৫ ক্যানভাস, পাঠক ঘরের রঙে (ক্রিম-নীল) — বইয়ের নাম, কভার ও সংক্ষিপ্ত বিবরণ ──
const C = { bg: '#F0F3F8', blue: '#0B57CF', blueSoft: '#D6E4FB', text: '#1f2937', body: '#4b5563', muted: '#6b7280' };
const SERIF = "Noto Serif Bengali, serif";
const SANS = "Noto Sans Bengali, sans-serif";
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// শব্দ ভেঙে সর্বোচ্চ n অক্ষরের লাইন; maxLines ছাড়ালে শেষ লাইন কেটে … দেয়
function wrapLines(s, n, maxLines) {
  const lines = []; let line = '';
  for (const w of s.split(' ')) {
    const next = line ? line + ' ' + w : w;
    if (Array.from(next).length > n && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = clip(lines.slice(maxLines - 1).join(' '), n);
    return kept;
  }
  return lines;
}

async function buildImage(url, title, desc) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`কভার ডাউনলোড ব্যর্থ: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  // কভার: বাক্সের ভেতরে অনুপাত ঠিক রেখে, গোল কোণ, সামান্য বাঁকা, ছায়া সহ
  const BOX_W = 440, BOX_H = 660, R = 14;
  const resized = await sharp(buf).resize({ width: BOX_W, height: BOX_H, fit: 'inside' }).png().toBuffer();
  const { width: cw, height: ch } = await sharp(resized).metadata();
  const mask = Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="${R}" fill="#fff"/></svg>`);
  const rounded = await sharp(resized).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const tilted = await sharp(rounded).rotate(-5, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const tm = await sharp(tilted).metadata();
  const shadowSrc = await sharp(tilted).ensureAlpha().extractChannel('alpha').toBuffer();
  const shadow = await sharp({ create: { width: tm.width, height: tm.height, channels: 4, background: { r: 31, g: 41, b: 55, alpha: 1 } } })
    .joinChannel(shadowSrc).png().toBuffer()
    .then((b) => sharp(b).extend({ top: 60, bottom: 60, left: 60, right: 60, background: { r: 0, g: 0, b: 0, alpha: 0 } }).blur(22).png().toBuffer());
  const shadowFaded = await sharp(shadow).ensureAlpha().linear([1, 1, 1, 0.38], [0, 0, 0, 0]).png().toBuffer();

  const cx = W - tm.width - 70, cy = 440;

  // শিরোনাম: সর্বোচ্চ ২ লাইন, দৈর্ঘ্য অনুযায়ী ফন্ট সাইজ
  const tSize = Array.from(title).length <= 14 ? 96 : 76;
  const tLines = wrapLines(title, tSize === 96 ? 20 : 26, 2);
  const titleSvg = tLines.map((l, i) => `<text x="80" y="${300 + i * (tSize + 18)}" font-family="${SERIF}" font-weight="700" font-size="${tSize}" fill="${C.text}">${esc(l)}</text>`).join('');
  const titleBottom = 300 + (tLines.length - 1) * (tSize + 18);

  // বিবরণ: বাম কলামে সর্বোচ্চ ৬ লাইন, বামে নীল দাগ
  const dLines = wrapLines(desc, 20, 7);
  const dTop = Math.max(titleBottom + 130, 524);
  const dSvg = dLines.map((l, i) => `<text x="112" y="${dTop + i * 62}" font-family="${SERIF}" font-size="40" fill="${C.body}">${esc(l)}</text>`).join('');
  const dBarH = dLines.length * 62 - 4;

  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${W}" height="${H}" fill="${C.bg}"/>
    <rect width="${W}" height="14" fill="${C.blue}"/>
    <circle cx="${cx + tm.width / 2}" cy="${cy + tm.height / 2}" r="340" fill="${C.blueSoft}" fill-opacity="0.75"/>
    <rect x="80" y="82" width="190" height="54" rx="27" fill="${C.blue}"/>
    <text x="175" y="119" font-family="${SANS}" font-weight="700" font-size="30" fill="#fff" text-anchor="middle">আজকের বই</text>
    <text x="${W - 80}" y="120" font-family="${SERIF}" font-weight="700" font-size="40" fill="${C.blue}" text-anchor="end">পাঠক ঘর</text>
    ${titleSvg}
    <rect x="80" y="${titleBottom + 36}" width="84" height="8" rx="4" fill="${C.blue}"/>
    <rect x="80" y="${dTop - 40}" width="6" height="${dBarH}" rx="3" fill="${C.blue}"/>
    ${dSvg}
    <rect x="80" y="1182" width="320" height="82" rx="41" fill="${C.blue}"/>
    <text x="240" y="1236" font-family="${SANS}" font-weight="700" font-size="36" fill="#fff" text-anchor="middle">বিনামূল্যে পড়ো</text>
    <text x="${W - 80}" y="1236" font-family="${SANS}" font-size="32" fill="${C.muted}" text-anchor="end">pathokghar.com</text>
  </svg>`);

  return sharp(svg).composite([
    { input: shadowFaded, left: cx - 60 + 14, top: cy - 60 + 22 },
    { input: tilted, left: cx, top: cy },
  ]).jpeg({ quality: 90 }).toBuffer();
}

// ── অবস্থা (কোন বই কোথায় পোস্ট হয়েছে) ──
function loadState() {
  let s = {};
  if (fs.existsSync(STATE_FILE)) { try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {} }
  if (Array.isArray(s)) s = { ig: s, fb: s };
  return { ig: s.ig || [], fb: s.fb || [] };
}

// ── Graph API ──
async function graph(path, params, method = 'POST') {
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const res = method === 'GET'
    ? await fetch(`${GRAPH}/${path}?${body}`)
    : await fetch(`${GRAPH}/${path}`, { method, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(`${path}: ${j.error ? j.error.message : 'HTTP ' + res.status}`);
  return j;
}

async function postInstagram(imageUrl, caption) {
  const c = await graph(`${IG_ID}/media`, { image_url: imageUrl, caption });
  for (let i = 0; i < 12; i++) {
    const s = await graph(c.id, { fields: 'status_code' }, 'GET');
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR') throw new Error('Instagram ছবি প্রসেস ব্যর্থ');
    await sleep(5000);
  }
  return graph(`${IG_ID}/media_publish`, { creation_id: c.id });
}

const postFacebook = (imageUrl, message) => graph(`${FB_ID}/photos`, { url: imageUrl, message });

// raw.githubusercontent-এ ফাইল পাবলিক হওয়া পর্যন্ত অপেক্ষা
async function waitPublic(url) {
  for (let i = 0; i < 12; i++) {
    const r = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (r && r.ok) return;
    await sleep(5000);
  }
  throw new Error('ছবির পাবলিক URL পাওয়া যায়নি: ' + url);
}

// ── main ──
if (!DRY_RUN && !IG_ID && !FB_ID) throw new Error('IG_ACCOUNT_ID বা FB_PAGE_ID কিছুই সেট নেই');
if (!DRY_RUN && !TOKEN) throw new Error('FB_PAGE_TOKEN সেট নেই');

const res = await fetch(FEED_URL, { headers: UA });
if (!res.ok) throw new Error(`feed পড়া যায়নি: HTTP ${res.status}`);
const books = parseFeed(await res.text()); // নতুন বই আগে
if (!books.length) throw new Error('feed-এ কোনো বই নেই');

let state = loadState();
const isDone = (b) => (!IG_ID || state.ig.includes(b.link)) && (!FB_ID || state.fb.includes(b.link));
let book = books.find((b) => !isDone(b));
if (!book) { state = { ig: [], fb: [] }; book = books[0]; console.log('সব বই পোস্ট হয়েছে, নতুন চক্র শুরু'); }

const desc = clip(book.desc.replace(/\s+/g, ' ').trim(), 300);
const igCaption = [`📚 ${book.title}`, desc, `🔗 ${book.link}`, HASHTAG].filter(Boolean).join('\n\n');
const fbMessage = [`📚 ${book.title}`, desc, book.link, HASHTAG].filter(Boolean).join('\n\n');
const image = await buildImage(book.image, book.title, clip(book.desc.replace(/\s+/g, ' ').trim(), 140));

if (DRY_RUN) {
  fs.writeFileSync('preview.jpg', image);
  console.log('--- Instagram ক্যাপশন ---\n' + igCaption + '\n\n--- Facebook পোস্ট ---\n' + fbMessage);
  console.log('\npreview.jpg তৈরি হয়েছে (পোস্ট বা commit হয়নি)');
  process.exit(0);
}

// ছবি repo-তে রেখে commit → পাবলিক raw URL
const hash = crypto.createHash('sha1').update(book.link).digest('hex').slice(0, 10);
const imgPath = `images/${hash}.jpg`;
fs.mkdirSync('images', { recursive: true });
fs.writeFileSync(imgPath, image);
sh('git config user.name "github-actions"');
sh('git config user.email "actions@github.com"');
sh(`git add ${imgPath}`);
sh(`git commit -m "image: ${hash}"`);
sh('git push');
const imageUrl = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${imgPath}`;
await waitPublic(imageUrl);

let failed = false;
if (IG_ID && !state.ig.includes(book.link)) {
  try { await postInstagram(imageUrl, igCaption); state.ig.push(book.link); console.log('Instagram ✓', book.title); }
  catch (e) { failed = true; console.error('Instagram ✗', e.message); }
}
if (FB_ID && !state.fb.includes(book.link)) {
  try { await postFacebook(imageUrl, fbMessage); state.fb.push(book.link); console.log('Facebook ✓', book.title); }
  catch (e) { failed = true; console.error('Facebook ✗', e.message); }
}

// অবস্থা সেভ করে ছবি মুছে commit (repo বড় হবে না)
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
sh(`git rm -q -f ${imgPath}`);
sh(`git add ${STATE_FILE}`);
sh('git commit -m "update posted.json"');
sh('git push');

if (failed) process.exit(1); // যেটা ব্যর্থ, পরের রানে ওই বইয়েই আবার চেষ্টা হবে
