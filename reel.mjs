// reel.mjs — গত ২ দিনে পোস্ট হওয়া বইয়ের ছবিগুলো (সর্বোচ্চ ৮টি) জুড়ে ৯:১৬ slide-video (Reel) বানিয়ে Instagram ও Facebook Page-এ পোস্ট
// ছবি আসে images/ ফোল্ডার ও history.json থেকে (post.mjs লিখে রাখে); মিউজিক আসে music/ ফোল্ডার থেকে (fetch-music workflow একবার চালিয়ে)
// চলে প্রতিদিন; ৮টি নতুন ছবি জমলেই reel হয় (অর্থাৎ ২ দিন পর পর)। FORCE=1 দিলে ৩টি হলেই হয়
import fs from 'fs';
import path from 'path';
import { execFileSync, execSync } from 'child_process';
import sharp from 'sharp';

const GRAPH_VER = process.env.GRAPH_VERSION || 'v27.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VER}`;
const RUPLOAD = `https://rupload.facebook.com/video-upload/${GRAPH_VER}`;
const IG_ID = process.env.IG_ACCOUNT_ID;
const FB_ID = process.env.FB_PAGE_ID;
const TOKEN = process.env.FB_PAGE_TOKEN;
const DRY_RUN = process.env.DRY_RUN === '1';
const FORCE = process.env.FORCE === '1';
const REPO = process.env.GITHUB_REPOSITORY;
const BRANCH = process.env.GITHUB_REF_NAME || 'main';
const MAX_SLIDES = 8, NEED = FORCE ? 3 : 8;
const W = 1080, H = 1920, IMG_W = 1080, IMG_H = 1350, IMG_Y = 380, IMG_PAD = 20, COUNTER_Y = 270; // ছবি প্রায় পুরো চওড়া (১০৪০px), ওপর থেকে ৩৮০px-এ নিচের দিকে; counter ছবির ঠিক ওপরে
const SLIDE_SEC = 8, INTRO_SEC = 1.9, OUTRO_SEC = 2.2, FADE = 0.35, FPS = 30;
const HISTORY_FILE = 'history.json', STATE_FILE = 'reel-state.json';
const WORK = process.env.REEL_WORK || 'reel-work';
const VID_DIR = 'video'; // তৈরি ভিডিও এখানে save হয় (dry run-এও)

const F_REG = 'Noto Sans Bengali', F_BOLD = 'Noto Sans Bengali Bold', F_LATIN = 'DejaVu Sans';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => execSync(cmd, { stdio: 'inherit' });
const hasStaged = () => { try { execSync('git diff --cached --quiet'); return false; } catch { return true; } };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };

// ── ক্যাপশন: ১২টি টাইটেল ঘুরে ঘুরে ({n} = বইয়ের সংখ্যা) ──
const TITLES = [
  'গত দুই দিনের {n}টি বই, আপনার তালিকায় কোনটা আছে? 📚',
  'কোন বইটা আগে পড়বেন? কমেন্টে জানান 👇',
  'এই বইগুলোর কোনটা আপনি পড়েছেন?',
  'পড়ার মতো বই খুঁজছেন? এখান থেকে বেছে নিন',
  '{n}টি বই, একটি reel, সব বইপ্রেমীর জন্য ❤️',
  'যে বইগুলো আপনার শেলফে থাকা উচিত',
  'ঘুমানোর আগে ১০ পাতা, এই {n}টির যেকোনো একটা 🌙',
  'পরের বই কী পড়বেন ভাবছেন? এই তালিকা আপনার জন্য',
  'ক্লাসিক থেকে আধুনিক, দুই দিনের নতুন সংগ্রহ ✨',
  'বইয়ের ঘ্রাণে ভরা একটা সন্ধ্যা ☕📖',
  'যে বন্ধু বই ভালোবাসে, তাকে ট্যাগ করুন 🏷️',
  'এই সপ্তাহের পড়ার তালিকা এখানেই',
];
const FIXED_TAGS = ['#পাঠকঘর', '#pathokghar', '#বাংলাবই', '#বইপ্রেমী'];
const TAG_POOL = ['#বইপড়ি', '#bookstagram', '#bengalibooks', '#বইরিভিউ', '#বইয়েরজগৎ', '#bookworm', '#readingtime', '#বাংলাসাহিত্য'];
const CAP_LIMIT = 1900; // IG সীমা ২২০০; নিরাপদ থাকতে ১৯০০

function buildCaption(items, track, st) {
  let ti; do { ti = Math.floor(Math.random() * TITLES.length); } while (TITLES.length > 1 && ti === st.lastTitle);
  const title = TITLES[ti].replace('{n}', bn(items.length));
  const tags = [...FIXED_TAGS, ...[...TAG_POOL].sort(() => Math.random() - 0.5).slice(0, 4)].join(' ');
  const cta = '📖 সব বই: pathokghar.com (লিংক bio-তে)';
  const credit = track ? `🎵 Music: "${track.title}" by ${track.artist} (${track.source}) — ${track.license}` : '';
  const fixed = [title, '', cta, '', tags, credit ? '\n' + credit : ''].join('\n');
  let list = items.map((b, i) => `${bn(i + 1)}. ${b.title}`);
  // ক্যাপশন বড় হলে তালিকা ছোট করা (শেষ থেকে বাদ)
  while (list.length > 1 && (fixed.length + list.join('\n').length) > CAP_LIMIT) list.pop();
  const caption = [title, '', list.join('\n'), '', cta, '', tags, credit ? '\n' + credit : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { caption, titleIdx: ti };
}

// ── ফ্রেম আঁকা ──
async function T(text, { font, color = '#fff', width, align = 'left', spacing = 10, wrap = 'word' }) {
  const markup = `<span foreground="${color}">${esc(text)}</span>`;
  const r = await sharp({ text: { text: markup, font, width, rgba: true, wrap, align, spacing } }).png().toBuffer({ resolveWithObject: true });
  return { input: r.data, w: r.info.width, h: r.info.height };
}
const centered = (t, top) => ({ input: t.input, left: Math.round((W - t.w) / 2), top });

// স্লাইড: ঝাপসা ব্যাকগ্রাউন্ড (ছবিরই বড় সংস্করণ) + মাঝখানে মূল ছবি + কোণ গোলাকার
async function slideFrame(imgPath, idx, total) {
  const src = fs.readFileSync(imgPath);
  const bg = await sharp(src).resize(W, H, { fit: 'cover' }).blur(38).modulate({ brightness: 0.5, saturation: 1.15 }).toBuffer();
  const fg = await sharp(src).resize(IMG_W - IMG_PAD * 2, H - IMG_Y - 200, { fit: 'inside' }).ensureAlpha().toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height;
  const rounded = await sharp(fg.data).composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="36" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const PAD = IMG_PAD; // শ্যাডোর ক্যানভাস (cw + ২×PAD ≤ W থাকতে হবে)
  const shadow = await sharp({ create: { width: cw + PAD * 2, height: ch + PAD * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="36" fill="rgba(0,0,0,0.55)"/></svg>`), left: PAD, top: PAD }]).png().toBuffer()
    .then((b) => sharp(b).blur(14).png().toBuffer());
  const left = Math.round((W - cw) / 2), top = IMG_Y;
  const counter = await T(`${bn(idx)} / ${bn(total)}`, { font: `${F_BOLD} 40`, color: '#ffffff', width: 400, align: 'centre' });
  return sharp(bg).composite([
    { input: shadow, left: left - PAD, top: top - PAD + 14 },
    { input: rounded, left, top },
    centered(counter, COUNTER_Y),
  ]).jpeg({ quality: 92 }).toBuffer();
}

function darkBg(c1, c2) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<pattern id="d" width="54" height="54" patternUnits="userSpaceOnUse"><circle cx="27" cy="27" r="4" fill="#ffffff" opacity=".07"/></pattern></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#d)"/></svg>`);
}

async function introFrame(n, recent) {
  const a = await T(recent ? 'গত দুই দিনের' : 'সাম্প্রতিক', { font: `${F_REG} 64`, color: '#dbe6fb', width: 900, align: 'centre' });
  const b = await T(`${bn(n)}টি বই`, { font: `${F_BOLD} 190`, color: '#facc15', width: 900, align: 'centre' });
  const c = await T('কোনটা আপনার তালিকায় আছে?', { font: `${F_REG} 52`, color: '#ffffff', width: 900, align: 'centre' });
  const brand = await T('পাঠক ঘর', { font: `${F_BOLD} 46`, color: '#ffffff', width: 600, align: 'centre' });
  const total = a.h + 30 + b.h + 40 + c.h;
  let y = Math.round((H - total) / 2) - 60;
  const layers = [centered(a, y), centered(b, y + a.h + 30), centered(c, y + a.h + 30 + b.h + 40), centered(brand, 270)];
  return sharp(darkBg('#0b2a5b', '#0b57d0')).composite(layers).jpeg({ quality: 92 }).toBuffer();
}

async function outroFrame() {
  const a = await T('আরও বই পড়ুন', { font: `${F_REG} 60`, color: '#dbe6fb', width: 900, align: 'centre' });
  const b = await T('পাঠক ঘর', { font: `${F_BOLD} 170`, color: '#facc15', width: 900, align: 'centre' });
  const c = await T('pathokghar.com', { font: `${F_LATIN} 50`, color: '#ffffff', width: 900, align: 'centre', wrap: 'none' });
  const d = await T('লিংক bio-তে', { font: `${F_BOLD} 50`, color: '#ffffff', width: 900, align: 'centre' });
  const total = a.h + 30 + b.h + 40 + c.h + 24 + d.h;
  const y = Math.round((H - total) / 2) - 60;
  const layers = [centered(a, y), centered(b, y + a.h + 30), centered(c, y + a.h + b.h + 70), centered(d, y + a.h + b.h + c.h + 94)];
  return sharp(darkBg('#0b57d0', '#0b2a5b')).composite(layers).jpeg({ quality: 92 }).toBuffer();
}

// ── ffmpeg: ফ্রেমগুলো ধীর zoom + crossfade করে জোড়া, সঙ্গে মিউজিক ──
function renderVideo(frames, durs, music, out) {
  const args = ['-y', '-v', 'error'];
  frames.forEach((f, i) => args.push('-framerate', String(FPS), '-loop', '1', '-t', String(durs[i] + 0.5), '-i', f));
  const total = durs.reduce((a, b) => a + b, 0) - FADE * (durs.length - 1);
  if (music) args.push('-stream_loop', '-1', '-i', music);
  else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  const f = [];
  frames.forEach((_, i) => {
    const D = durs[i];
    f.push(`[${i}:v]scale=w='trunc(${W}*(1+0.035*t/${D})/2)*2':h='trunc(${H}*(1+0.035*t/${D})/2)*2':eval=frame,crop=${W}:${H},setsar=1,fps=${FPS},format=yuv420p[v${i}]`);
  });
  let last = 'v0', acc = durs[0];
  for (let i = 1; i < frames.length; i++) {
    const off = (acc - FADE).toFixed(3);
    f.push(`[${last}][v${i}]xfade=transition=fade:duration=${FADE}:offset=${off}[x${i}]`);
    last = `x${i}`; acc = acc + durs[i] - FADE;
  }
  const ai = frames.length;
  f.push(`[${ai}:a]atrim=0:${total.toFixed(2)},asetpts=N/SR/TB,aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0, total - 1.8).toFixed(2)}:d=1.8,volume=${music ? '0.85' : '1'}[a]`);
  args.push('-filter_complex', f.join(';'), '-map', `[${last}]`, '-map', '[a]', '-t', total.toFixed(2),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-g', String(FPS * 2),
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  return total;
}

// ── Graph API ──
async function graph(p, params, method = 'POST') {
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const res = method === 'GET' ? await fetch(`${GRAPH}/${p}?${body}`) : await fetch(`${GRAPH}/${p}`, { method, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(`${p}: ${j.error ? j.error.message : 'HTTP ' + res.status}`);
  return j;
}
async function waitPublic(url) {
  for (let i = 0; i < 18; i++) {
    const r = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (r && r.ok) return;
    await sleep(5000);
  }
  throw new Error('ভিডিওর পাবলিক URL পাওয়া যায়নি: ' + url);
}

// Instagram Reel: container (media_type=REELS, video_url) → প্রসেস শেষ হলে publish
async function postInstagramReel(videoUrl, caption) {
  const c = await graph(`${IG_ID}/media`, { media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: 'true' });
  for (let i = 0; i < 30; i++) { // সর্বোচ্চ ~৫ মিনিট
    const s = await graph(c.id, { fields: 'status_code,status' }, 'GET');
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('Instagram reel প্রসেস ব্যর্থ: ' + (s.status || s.status_code));
    await sleep(10000);
  }
  return graph(`${IG_ID}/media_publish`, { creation_id: c.id });
}

// Facebook Page Reel: start → rupload-এ ফাইল (binary) → finish (PUBLISHED)
async function postFacebookReel(file, description) {
  const st = await graph(`${FB_ID}/video_reels`, { upload_phase: 'start' });
  const buf = fs.readFileSync(file);
  const up = await fetch(`${RUPLOAD}/${st.video_id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${TOKEN}`, offset: '0', file_size: String(buf.length), 'Content-Type': 'application/octet-stream' },
    body: buf,
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false || uj.error) throw new Error('FB reel আপলোড ব্যর্থ: ' + JSON.stringify(uj).slice(0, 300));
  return graph(`${FB_ID}/video_reels`, { upload_phase: 'finish', video_id: st.video_id, video_state: 'PUBLISHED', description });
}

// ── main ──
if (!DRY_RUN && !IG_ID && !FB_ID) throw new Error('IG_ACCOUNT_ID বা FB_PAGE_ID কিছুই সেট নেই');
if (!DRY_RUN && !TOKEN) throw new Error('FB_PAGE_TOKEN সেট নেই');

const history = readJson(HISTORY_FILE, []);
let pending = history.filter((h) => !h.reeled && fs.existsSync(h.img));
let recent = true;
if (pending.length < NEED) {
  if (DRY_RUN && pending.length < 3 && fs.existsSync('images')) { // dry-run: ইতিহাস না থাকলে images/ থেকে নমুনা
    const files = fs.readdirSync('images').filter((f) => /\.jpg$/.test(f) && f !== 'preview.jpg').sort().slice(-MAX_SLIDES);
    pending = files.map((f) => ({ title: `(নমুনা) ${f}`, img: path.join('images', f), reeled: false }));
    recent = false;
    console.log('dry-run: history খালি, images/ থেকে নমুনা নেওয়া হলো');
  } else if (!DRY_RUN || pending.length < 3) {
    console.log(`reel হবে না: নতুন ছবি ${pending.length}টি, দরকার ${NEED}টি। (FORCE=1 দিলে ${3}টি হলেই হয়)`);
    process.exit(0);
  }
}
if (!pending.length) { console.log('কোনো ছবি নেই'); process.exit(0); }
const items = pending.slice(-MAX_SLIDES);

const credits = readJson('music/credits.json', []).filter((c) => fs.existsSync(c.file));
const st = readJson(STATE_FILE, { lastTitle: -1, lastTrack: '' });
const pool = credits.filter((c) => c.file !== st.lastTrack);
const track = credits.length ? pick(pool.length ? pool : credits) : null;
if (!track) console.log('⚠ music/ ফোল্ডারে ট্র্যাক নেই — reel নিঃশব্দ হবে (আগে Fetch Music workflow চালান)');

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
const frames = [], durs = [];
const f0 = `${WORK}/00-intro.jpg`; fs.writeFileSync(f0, await introFrame(items.length, recent)); frames.push(f0); durs.push(INTRO_SEC);
for (let i = 0; i < items.length; i++) {
  const f = `${WORK}/${String(i + 1).padStart(2, '0')}-slide.jpg`;
  fs.writeFileSync(f, await slideFrame(items[i].img, i + 1, items.length)); frames.push(f); durs.push(SLIDE_SEC);
}
const fz = `${WORK}/99-outro.jpg`; fs.writeFileSync(fz, await outroFrame()); frames.push(fz); durs.push(OUTRO_SEC);

const out = `${WORK}/reel.mp4`;
const secs = renderVideo(frames, durs, track && track.file, out);
const { caption, titleIdx } = buildCaption(items, track, st);
console.log(`reel: ${items.length}টি স্লাইড, ${secs.toFixed(1)} সেকেন্ড, মিউজিক: ${track ? track.title : 'নেই'}, ${(fs.statSync(out).size / 1048576).toFixed(1)}MB`);
console.log('\n--- ক্যাপশন ---\n' + caption);

// ভিডিও repo-র video/ ফোল্ডারে commit → Instagram-এর পাবলিক raw URL-এর জন্যও লাগে। dry run-এ একটি ফাইলই (reel-preview.mp4) প্রতিবার বদলায়
sh('git config user.name "github-actions"'); sh('git config user.email "actions@github.com"');
fs.mkdirSync(VID_DIR, { recursive: true });
if (DRY_RUN) {
  fs.copyFileSync(out, `${VID_DIR}/reel-preview.mp4`);
  sh(`git add ${VID_DIR}/reel-preview.mp4`);
  if (hasStaged()) { sh('git commit -m "reel preview (dry run)"'); sh('git push'); }
  console.log(`\n${VID_DIR}/reel-preview.mp4 repo-তে save হয়েছে (পোস্ট হয়নি, history.json বদলায়নি)`);
  process.exit(0);
}

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const vidPath = `${VID_DIR}/reel-${stamp}.mp4`;
fs.copyFileSync(out, vidPath);
sh(`git add ${vidPath}`); sh(`git commit -m "reel: ${stamp}"`); sh('git push');

let ok = false, failed = false;
if (IG_ID) {
  try {
    const url = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${vidPath}`;
    await waitPublic(url);
    await postInstagramReel(url, caption); ok = true; console.log('Instagram Reel ✓');
  } catch (e) { failed = true; console.error('Instagram Reel ✗', e.message); }
}
if (FB_ID) {
  try { await postFacebookReel(out, caption); ok = true; console.log('Facebook Reel ✓'); }
  catch (e) { failed = true; console.error('Facebook Reel ✗', e.message); }
}

if (ok) { // অন্তত একটিতে গেলে ছবিগুলো "reel-এ ব্যবহৃত" ধরা হয় (আবার পোস্ট করলে প্রথমটিতে ডুপ্লিকেট হতো)
  const used = new Set(pending.map((p) => p.img));
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history.map((h) => (used.has(h.img) ? { ...h, reeled: true } : h)), null, 2));
  fs.writeFileSync(STATE_FILE, JSON.stringify({ lastTitle: titleIdx, lastTrack: track ? track.file : '' }, null, 2));
  sh(`git add ${HISTORY_FILE} ${STATE_FILE}`);
  // repo হালকা রাখতে এই reel বাদে বাকি পুরনো ভিডিও মুছে ফেলা
  for (const dir of [VID_DIR, 'reels']) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (`${dir}/${f}` !== vidPath && /^reel-\d+\.mp4$/.test(f)) sh(`git rm -q -f "${dir}/${f}"`);
  }
  if (hasStaged()) { sh('git commit -m "update reel state"'); sh('git push'); }
}
if (failed) process.exit(1);
