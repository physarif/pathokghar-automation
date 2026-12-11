// post.mjs — পাঠক ঘরের /feed/books.xml থেকে প্রতিদিন একটি বই Instagram ও Facebook Page-এ পোস্ট
// ছবি: ১০৮০×১৩৫০ (৪:৫), কভারের রঙ অনুযায়ী প্যালেট; পোস্টের ছবি images/ ফোল্ডারে থেকে যায়
import fs from 'fs';
import crypto from 'crypto';
import { execSync } from 'child_process';
import sharp from 'sharp';
import { tgEnabled, tgPhoto } from './tg.mjs';

const FEED_URL = process.env.BOOKS_FEED_URL || 'https://pathokghar.com/feed/books.xml';
const GRAPH = `https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v27.0'}`;
const IG_ID = process.env.IG_ACCOUNT_ID;
const FB_ID = process.env.FB_PAGE_ID;
const TOKEN = process.env.FB_PAGE_TOKEN;
const DRY_RUN = process.env.DRY_RUN === '1'; // শুধু ছবি ও ক্যাপশন বানায়, পোস্ট/commit করে না
const REPO = process.env.GITHUB_REPOSITORY;  // owner/repo (Actions নিজেই দেয়)
const BRANCH = process.env.GITHUB_REF_NAME || 'main';
const STATE_FILE = 'posted.json';
const HASHTAG = '#pathokghar #পাঠকঘর';
const UA = { 'User-Agent': 'pathokghar-post-bot/1.0' };
const W = 1080, H = 1350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => execSync(cmd, { stdio: 'inherit' });
const push = () => { sh('git pull --rebase --autostash origin ' + BRANCH); sh('git push origin HEAD:' + BRANCH); };
const hasStaged = () => { try { execSync('git diff --cached --quiet'); return false; } catch { return true; } };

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

// ── ছবি: ১০৮০×১৩৫০ (৪:৫) — ডটগ্রিড ব্যাকগ্রাউন্ড, হেলানো কার্ড, গোলাকার কভার, নিচে ভাসমান প্যানেল ──
// রঙ আসে কভারের প্রধান রঙ থেকে; কভার প্রায় সাদা/কালো/ধূসর হলে নীল প্যালেট
const F_REG = 'Noto Sans Bengali', F_BOLD = 'Noto Sans Bengali Bold', F_LATIN = 'DejaVu Sans';
const BRAND = 'পাঠক ঘর';
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

// কভারের প্রধান রঙ (hue) খোঁজা; একাধিক প্রধান রঙ থাকলে র‍্যান্ডম একটি
async function dominantHue(buf) {
  const { data, info } = await sharp(buf).resize(48, 72, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bins = Array.from({ length: 12 }, () => ({ w: 0, sx: 0, sy: 0 }));
  const total = info.width * info.height;
  let colorful = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    if (d === 0) continue;
    const s = d / (1 - Math.abs(2 * l - 1));
    if (s < 0.25 || l < 0.12 || l > 0.92) continue;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const w = s * (1 - Math.abs(2 * l - 1)), bi = Math.floor(h / 30) % 12, rad = (h * Math.PI) / 180;
    bins[bi].w += w; bins[bi].sx += Math.cos(rad) * w; bins[bi].sy += Math.sin(rad) * w;
    colorful++;
  }
  if (colorful / total < 0.12) return null;
  const sorted = bins.filter((b) => b.w > 0).sort((a, b) => b.w - a.w);
  const c = pick(sorted.filter((b) => b.w >= sorted[0].w * 0.35).slice(0, 3));
  return (Math.atan2(c.sy, c.sx) * 180 / Math.PI + 360) % 360;
}

function makePalette(h) {
  if (h === null) { // ফলব্যাক: নীল
    return { name: 'নীল (ফলব্যাক)', bg: '#f5f8ff', dot: '#b9cdf5', card: '#d6e3fb', stroke: '#9db9ee', panel: '#0b57d0',
      text: '#ffffff', link: '#dbe6fb', accent: '#ffffff', shadow: '11,60,140' };
  }
  const panel = hsl(h, 60, 24);
  const accent = pick(['#facc15', '#ffffff', hsl(h, 90, 82), hsl(h + 150, 85, 78)]);
  return { name: `hue ${Math.round(h)}°`, bg: hsl(h, 80, 97), dot: hsl(h, 55, 78), card: hsl(h, 70, 90), stroke: hsl(h, 55, 68),
    panel, text: hsl(h, 40, 96), link: hsl(h, 40, 82), accent, shadow: hexRgb(panel) };
}

// Pango দিয়ে লেখা (বাংলা শেপিংসহ)
async function T(text, { font, color = '#fff', width, align = 'left', spacing = 10, wrap = 'word' }) {
  const markup = `<span foreground="${color}">${esc(text)}</span>`;
  const r = await sharp({ text: { text: markup, font, width, rgba: true, wrap, align, spacing } }).png().toBuffer({ resolveWithObject: true });
  return { input: r.data, w: r.info.width, h: r.info.height };
}

async function softShadow(w, h, r, blur, op, rgb) {
  const pad = blur * 3;
  const flat = await sharp({ create: { width: w + pad * 2, height: h + pad * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="rgba(${rgb},${op})"/></svg>`), left: pad, top: pad }]).png().toBuffer();
  return { input: await sharp(flat).blur(blur).png().toBuffer(), pad };
}

async function buildImage(url, linkText, descText) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`কভার ডাউনলোড ব্যর্থ: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  let hue = null;
  try { hue = await dominantHue(buf); } catch (e) { console.error('রঙ বের করা যায়নি, নীল ব্যবহার হবে:', e.message); }
  const pal = makePalette(hue);

  // বিবরণ: সর্বোচ্চ ৩ লাইনে ধরানো
  const SP = 10, DW = W - 160;
  // লেখার ছবির উচ্চতা অক্ষরের কালি অনুযায়ী বদলায়, তাই ৩ ও ৪ লাইনের নমুনা থেকে সীমা ঠিক করা
  const threeLines = (await T('ক\nক\nক', { font: `${F_REG} 34`, width: DW, spacing: SP })).h;
  const fourLines = (await T('ক\nক\nক\nক', { font: `${F_REG} 34`, width: DW, spacing: SP })).h;
  const maxDescH = threeLines + (fourLines - threeLines) * 0.7;
  // শব্দ ধরে ধরে যতটা ধরে ততটা নেওয়া — ৩য় লাইন ভরে শেষে …
  const words = descText.split(' ').filter(Boolean);
  const render = (k) => {
    const body = words.slice(0, k).join(' ').replace(/[,;:।.\-–—]+$/, '');
    return T(k < words.length ? body + '…' : body, { font: `${F_REG} 34`, color: pal.text, width: DW, spacing: SP });
  };
  let lo = 1, hi = words.length, best = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((await render(mid)).h <= maxDescH) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const desc = await render(best);
  const brand = await T(BRAND, { font: `${F_BOLD} 46`, color: pal.accent, width: 500 });

  // লিংক: আগে পাশে (ফন্ট ২৮→২২), না ধরলে নিজের লাইনে (২৮→২০), তাতেও না ধরলে ভেঙে
  const avail = DW - brand.w - 40;
  let link = null, ownLine = false;
  for (let s = 28; s >= 22 && !link; s -= 2) {
    const t = await T(linkText, { font: `${F_LATIN} ${s}`, color: pal.link, width: 2000, wrap: 'none' });
    if (t.w <= avail) link = t;
  }
  if (!link) {
    ownLine = true;
    for (let s = 28; s >= 20 && !link; s -= 2) {
      const t = await T(linkText, { font: `${F_LATIN} ${s}`, color: pal.link, width: 2000, wrap: 'none' });
      if (t.w <= DW) link = t;
    }
    if (!link) link = await T(linkText, { font: `${F_LATIN} 20`, color: pal.link, width: DW, wrap: 'word-char' });
  }

  // প্যানেলের মাপ ও অবস্থান (নিচ থেকে হিসাব)
  const contentH = 44 + desc.h + 18 + 2 + 27 + brand.h + (ownLine ? 10 + link.h : 0) + 36;
  const PT = H - 40 - contentH;

  // কভার: বাকি জায়গায় মাপমতো (৫৫০ প্রস্থ পর্যন্ত), গোলাকার কোণ + শ্যাডো
  const maxH = PT - 35 - 65;
  const fg = await sharp(buf).resize({ width: 550, height: maxH, fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height;
  const cx = Math.round((W - cw) / 2), cy = 65 + Math.round((maxH - ch) / 2);
  const cover = await sharp(fg.data).ensureAlpha().composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="18" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const sh = await softShadow(cw, ch, 18, 26, 0.38, pal.shadow);

  // ব্যাকগ্রাউন্ড: রঙ + ডটগ্রিড + হেলানো দুটি কার্ড
  const ccy = cy + ch / 2, fw = cw + 120, fh = Math.max(ch - 70, 200), ow = cw + 60, oh = Math.max(ch - 50, 220);
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="d" width="54" height="54" patternUnits="userSpaceOnUse"><circle cx="27" cy="27" r="4" fill="${pal.dot}" opacity=".55"/></pattern></defs>
<rect width="${W}" height="${H}" fill="${pal.bg}"/><rect width="${W}" height="${H}" fill="url(#d)"/>
<g transform="rotate(-5 540 ${ccy})"><rect x="${540 - fw / 2}" y="${ccy - fh / 2}" width="${fw}" height="${fh}" rx="36" fill="${pal.card}" opacity=".7"/></g>
<g transform="rotate(4 540 ${ccy})"><rect x="${540 - ow / 2}" y="${ccy - oh / 2}" width="${ow}" height="${oh}" rx="36" fill="none" stroke="${pal.stroke}" stroke-width="3"/></g></svg>`);

  const dTop = PT + 44, lineY = dTop + desc.h + 18, rowY = lineY + 27;
  const layers = [
    { input: sh.input, left: cx - sh.pad, top: cy - sh.pad + 16 },
    { input: cover, left: cx, top: cy },
    { input: Buffer.from(`<svg width="${W - 80}" height="${contentH}"><rect width="${W - 80}" height="${contentH}" rx="44" fill="${pal.panel}"/></svg>`), left: 40, top: PT },
    { input: desc.input, left: 80, top: dTop },
    { input: Buffer.from(`<svg width="${DW}" height="2"><rect width="${DW}" height="2" fill="${pal.accent}" opacity=".4"/></svg>`), left: 80, top: lineY },
    { input: brand.input, left: 80, top: rowY },
    ownLine
      ? { input: link.input, left: 80, top: rowY + brand.h + 10 }
      : { input: link.input, left: W - 80 - link.w, top: rowY + Math.round((brand.h - link.h) / 2) },
  ];
  console.log(`ছবির রঙ: ${pal.name}, প্যানেল ${pal.panel}, অ্যাকসেন্ট ${pal.accent}${ownLine ? ', লিংক আলাদা লাইনে' : ''}`);
  return sharp(bg).composite(layers).jpeg({ quality: 90 }).toBuffer();
}

// ── Story ছবি: ১০৮০×১৯২০ (৯:১৬) — পোস্টের ছবিটাই মাঝখানে, চারপাশে তারই ঝাপসা ব্যাকগ্রাউন্ড ──
// Instagram/Facebook story-তে ওপরে ~২৫০px ও নিচে ~২৫০–৩৪০px UI ঢাকে; ৪:৫ ছবি মাঝে বসালে ওপরে-নিচে ২৮৫px ফাঁকা থাকে, তাই কিছু কাটা পড়ে না
const SW = 1080, SH = 1920, S_R = 36;
async function buildStoryImage(postBuf) {
  const bg = await sharp(postBuf).resize(SW, SH, { fit: 'cover' }).blur(50).modulate({ brightness: 0.75, saturation: 1.1 }).toBuffer();
  const top = Math.round((SH - H) / 2);
  const rounded = await sharp(postBuf).ensureAlpha()
    .composite([{ input: Buffer.from(`<svg width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="${S_R}" fill="#fff"/></svg>`), blend: 'dest-in' }])
    .png().toBuffer();
  // শ্যাডো পুরো ক্যানভাসের মাপে (softShadow-এর ছবি ১০৮০-এর চেয়ে চওড়া হয়ে composite-এ ব্যর্থ হতো)
  const shadow = await sharp(Buffer.from(`<svg width="${SW}" height="${SH}"><rect x="0" y="${top + 18}" width="${W}" height="${H}" rx="${S_R}" fill="rgba(0,0,0,0.45)"/></svg>`)).blur(30).png().toBuffer();
  return sharp(bg).composite([
    { input: shadow, left: 0, top: 0 },
    { input: rounded, left: 0, top },
  ]).jpeg({ quality: 90 }).toBuffer();
}

// "বইয়ের নাম – লেখক" থেকে হ্যাশট্যাগ (স্পেস → _, চিহ্ন বাদ, বন্ধনীর অংশ বাদ)
const tagify = (s) => s.replace(/[^\p{L}\p{M}\p{N}\u200c\u200d\s]/gu, ' ').trim().split(/\s+/).filter(Boolean).join('_');
function bookTags(title) {
  const i = title.lastIndexOf(' – ');
  if (i <= 0) return []; // ' – ' না থাকলে কোনো ট্যাগ নয়
  const name = title.slice(0, i);
  const author = title.slice(i + 3);
  const a = tagify(author), b = tagify(name.replace(/\([^)]*\)/g, ''));
  const tags = [];
  if (a && Array.from(a).length <= 30) tags.push('#' + a);
  if (b && Array.from(b).length <= 25) tags.push('#' + b);
  return tags;
}

// ── অবস্থা (কোন বই কোথায় পোস্ট হয়েছে) ──
function loadState() {
  let s = {};
  if (fs.existsSync(STATE_FILE)) { try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {} }
  if (Array.isArray(s)) s = { ig: s, fb: s };
  return { ig: s.ig || [], fb: s.fb || [], tg: s.tg || [], random: !!s.random };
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

// Instagram: container বানিয়ে প্রসেস শেষ হলে publish (পোস্ট ও story দুটোতেই)
async function igPublish(params) {
  const c = await graph(`${IG_ID}/media`, params);
  for (let i = 0; i < 12; i++) {
    const s = await graph(c.id, { fields: 'status_code' }, 'GET');
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR') throw new Error('Instagram ছবি প্রসেস ব্যর্থ');
    await sleep(5000);
  }
  return graph(`${IG_ID}/media_publish`, { creation_id: c.id });
}
const postInstagram = (imageUrl, caption) => igPublish({ image_url: imageUrl, caption });
const postInstagramStory = (imageUrl) => igPublish({ image_url: imageUrl, media_type: 'STORIES' });

const postFacebook = (imageUrl, message) => graph(`${FB_ID}/photos`, { url: imageUrl, message });

// Facebook Page story: আলাদা unpublished ছবি আপলোড (story-র ছবি আগে কোনো পোস্টে ব্যবহার হলে চলে না) → photo_stories
async function postFacebookStory(imageUrl) {
  const ph = await graph(`${FB_ID}/photos`, { url: imageUrl, published: 'false' });
  return graph(`${FB_ID}/photo_stories`, { photo_id: ph.id });
}

// story ব্যর্থ হলেও মূল পোস্ট/posted.json/exit code প্রভাবিত হয় না
const STORIES = process.env.STORIES !== '0'; // STORIES=0 দিলে story বন্ধ
async function tryStory(name, fn) {
  if (!STORIES) return;
  try { await fn(); console.log(`${name} Story ✓`); }
  catch (e) { console.error(`${name} Story ✗ (মূল পোস্ট হয়ে গেছে):`, e.message); }
}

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
if (!pending.length) { state = { ig: [], fb: [], tg: [], random: true }; pending = books; console.log('সব বই পোস্ট হয়েছে, নতুন চক্র শুরু (র‍্যান্ডম)'); }
// আগের রানে একটি প্ল্যাটফর্মে ব্যর্থ হলে ওই বইয়েই আবার চেষ্টা; নইলে প্রথম চক্রে ক্রমানুসারে, পরের চক্রগুলোতে র‍্যান্ডম
const partial = pending.find((b) => state.ig.includes(b.link) || state.fb.includes(b.link));
const book = partial || (state.random ? pending[Math.floor(Math.random() * pending.length)] : pending[0]);

const desc = clip(book.desc.replace(/\s+/g, ' ').trim(), 500);
const hashtags = [HASHTAG, ...bookTags(book.title)].join(' ');
const igCaption = [book.title, desc, book.link, hashtags].filter(Boolean).join('\n\n');
const fbMessage = [book.title, desc, book.link, hashtags].filter(Boolean).join('\n\n');
const tgCaption = [book.title, desc, book.link].filter(Boolean).join('\n\n'); // Telegram: হ্যাশট্যাগ ছাড়া
const shortLink = book.link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const image = await buildImage(book.image, shortLink, desc);
const storyImage = await buildStoryImage(image);

if (DRY_RUN) {
  fs.writeFileSync('preview.jpg', image); // workflow-এর Artifacts-এর জন্য
  fs.mkdirSync('images', { recursive: true });
  fs.writeFileSync('images/preview.jpg', image); // repo-তেও থাকবে (প্রতিবার dry run-এ বদলাবে)
  fs.writeFileSync('preview-story.jpg', storyImage);
  fs.writeFileSync('images/preview-story.jpg', storyImage);
  console.log('--- Instagram ক্যাপশন ---\n' + igCaption + '\n\n--- Facebook পোস্ট ---\n' + fbMessage);
  sh('git config user.name "github-actions"');
  sh('git config user.email "actions@github.com"');
  sh('git add images/preview.jpg images/preview-story.jpg');
  if (hasStaged()) { sh('git commit -m "preview image (dry run)"'); push(); }
  console.log('\nimages/preview.jpg repo-তে save হয়েছে (পোস্ট হয়নি, posted.json বদলায়নি)');
  process.exit(0);
}

// ছবি repo-তে রেখে commit → পাবলিক raw URL (ছবি repo-তে থেকে যাবে)
const hash = crypto.createHash('sha1').update(book.link).digest('hex').slice(0, 10);
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const imgPath = `images/${hash}-${stamp}.jpg`;
fs.mkdirSync('images', { recursive: true });
fs.writeFileSync(imgPath, image);
const storyPath = `images/story-${hash}-${stamp}.jpg`;
fs.writeFileSync(storyPath, storyImage);
sh('git config user.name "github-actions"');
sh('git config user.email "actions@github.com"');
sh(`git add ${imgPath} ${storyPath}`);
sh(`git commit -m "image: ${hash}-${stamp}"`);
push();
const imageUrl = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${imgPath}`;
await waitPublic(imageUrl);
const storyUrl = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${storyPath}`;
await waitPublic(storyUrl);

let failed = false, anyOk = false;
if (IG_ID && !state.ig.includes(book.link)) {
  try { await postInstagram(imageUrl, igCaption); state.ig.push(book.link); anyOk = true; console.log('Instagram ✓', book.title); await tryStory('Instagram', () => postInstagramStory(storyUrl)); }
  catch (e) { failed = true; console.error('Instagram ✗', e.message); }
}
if (FB_ID && !state.fb.includes(book.link)) {
  try { await postFacebook(imageUrl, fbMessage); state.fb.push(book.link); anyOk = true; console.log('Facebook ✓', book.title); await tryStory('Facebook', () => postFacebookStory(storyUrl)); }
  catch (e) { failed = true; console.error('Facebook ✗', e.message); }
}
if (tgEnabled && !state.tg.includes(book.link)) { // Telegram channel (ব্যর্থ হলেও বাকি কিছুতে প্রভাব নেই)
  try { await tgPhoto(image, tgCaption); state.tg.push(book.link); console.log('Telegram ✓', book.title); }
  catch (e) { console.error('Telegram ✗', e.message); }
}

// অবস্থা সেভ করে commit
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
sh(`git add ${STATE_FILE}`);
// reel.mjs-এর জন্য: কোন ছবি কোন বইয়ের, আর কোনটি reel-এ গেছে (posted.json থেকে আলাদা ফাইল)
if (anyOk) {
  let history = [];
  try { history = JSON.parse(fs.readFileSync('history.json', 'utf8')); } catch {}
  history.push({ title: book.title, link: book.link, img: imgPath, cover: book.image, desc, at: new Date().toISOString(), reeled: false });
  fs.writeFileSync('history.json', JSON.stringify(history.slice(-200), null, 2));
  sh('git add history.json');
}
if (hasStaged()) { sh('git commit -m "update posted.json"'); push(); }

if (failed) process.exit(1); // যেটা ব্যর্থ, পরের রানে ওই বইয়েই আবার চেষ্টা হবে
