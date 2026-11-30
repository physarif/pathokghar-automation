// post.mjs — পাঠক ঘরের /feed/books.xml থেকে প্রতিদিন একটি বই Instagram ও Facebook Page-এ পোস্ট
// ছবি: কভার ১০৮০×১৩৫০ (৪:৫) ক্যানভাসে, পেছনে কভারেরই ঝাপসা ব্যাকগ্রাউন্ড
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
const HASHTAG = '#pathokghar #পাঠকঘর #বাংলাবই #banglabook #বইপড়ি';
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

// ── ছবি: ৪:৫ ক্যানভাস, মাঝখানে কভার, পেছনে ঝাপসা কভার ──
async function buildImage(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`কভার ডাউনলোড ব্যর্থ: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const bg = await sharp(buf).resize(W, H, { fit: 'cover' }).blur(30).modulate({ brightness: 0.65 }).toBuffer();
  const fg = await sharp(buf).resize({ width: 900, height: 1150, fit: 'inside' }).toBuffer();
  return sharp(bg).composite([{ input: fg, gravity: 'centre' }]).jpeg({ quality: 90 }).toBuffer();
}

// ── অবস্থা (কোন বই কোথায় পোস্ট হয়েছে) ──
function loadState() {
  let s = {};
  if (fs.existsSync(STATE_FILE)) { try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {} }
  if (Array.isArray(s)) s = { ig: s, fb: s };
  return { ig: s.ig || [], fb: s.fb || [], random: !!s.random };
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
const books = parseFeed(await res.text()).reverse(); // feed-এর শেষ (পুরনো বই) থেকে শুরু
if (!books.length) throw new Error('feed-এ কোনো বই নেই');

let state = loadState();
const isDone = (b) => (!IG_ID || state.ig.includes(b.link)) && (!FB_ID || state.fb.includes(b.link));
let pending = books.filter((b) => !isDone(b));
if (!pending.length) { state = { ig: [], fb: [], random: true }; pending = books; console.log('সব বই পোস্ট হয়েছে, নতুন চক্র শুরু (র‍্যান্ডম)'); }
// আগের রানে একটি প্ল্যাটফর্মে ব্যর্থ হলে ওই বইয়েই আবার চেষ্টা; নইলে প্রথম চক্রে ক্রমানুসারে, পরের চক্রগুলোতে র‍্যান্ডম
const partial = pending.find((b) => state.ig.includes(b.link) || state.fb.includes(b.link));
const book = partial || (state.random ? pending[Math.floor(Math.random() * pending.length)] : pending[0]);

const desc = clip(book.desc.replace(/\s+/g, ' ').trim(), 300);
const igCaption = [book.title, desc, book.link, HASHTAG].filter(Boolean).join('\n\n');
const fbMessage = [book.title, desc, book.link, HASHTAG].filter(Boolean).join('\n\n');
const image = await buildImage(book.image);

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
