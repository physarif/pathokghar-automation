// reel.mjs — গত ২ দিনে পোস্ট হওয়া বইগুলো (সর্বোচ্চ ৮টি) জুড়ে ৯:১৬ slide-video (Reel) বানিয়ে Instagram ও Facebook Page-এ পোস্ট
// প্রতি স্লাইড: বইয়ের আসল কভার + নিচে justify করা পুরো description আগে থেকেই থাকে, Android TTS-এর মতো শব্দ ধরে ধরে হাইলাইট এগোয় (সর্বোচ্চ ৮ লাইন) + একেবারে নিচে বামে "পাঠক ঘর", ডানে pathokghar.com (history.json-এ cover/desc না থাকলে পুরনো ছবি-স্লাইডে ফিরে যায়)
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
const W = 1080, H = 1920, IMG_W = 1080, IMG_H = 1350, IMG_Y = 380, IMG_PAD = 20; // ছবি প্রায় পুরো চওড়া (১০৪০px), ওপর থেকে ৩৮০px-এ নিচের দিকে
const SLIDE_SEC = 12, OUTRO_SEC = 2.6, FADE = 0.25, FPS = 30;
// নতুন স্লাইড লেআউট
const COVER_ZONE_Y = 150, COVER_ZONE_H = 760, COVER_MAX_W = 700;     // কভার এই বক্সে মাঝখানে বসে
const DESC_Y = 950, DESC_H = 700, DESC_W = 1000, DESC_LINES = 8;      // description বক্স (দুই পাশে ৪০px ফাঁক), সর্বোচ্চ ৮ লাইন
const DESC_MAX_CHARS = 480;                                           // reel-এর জন্য description-এর সর্বোচ্চ অক্ষর
const FOOT_BOTTOM = 1850;                                             // footer-এর নিচের কিনারা (১৯২০-এর ৭০px ওপরে); ওপরে তুলতে এটা কমাও
const HL_BG = '#facc15', HL_FG = '#111111';                           // বর্তমান শব্দের হাইলাইট (হলুদ জমিনে কালো লেখা)
const LEAD_SEC = 0.6, TAIL_SEC = 0.8, WORD_MAX_SEC = 0.45;            // শুরুর বিরতি, শেষের বিরতি, এক শব্দের সর্বোচ্চ সময়
const PROG_X = 36, PROG_Y = 54, PROG_H = 9, PROG_GAP = 12; // ওপরের স্টোরি-স্টাইল প্রোগ্রেস বার (ডেমো ১-এর মতো, ৩× স্কেলে)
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

// পুরনো স্লাইড (fallback — cover/desc না থাকলে): ছবিরই ঝাপসা বড় সংস্করণ ব্যাকগ্রাউন্ড + নিচের দিকে বড় কভার (কোনো zoom নেই, কভারে নাম-লেখক আগেই আছে)
async function slideFrame(imgPath) {
  const src = fs.readFileSync(imgPath);
  const bg = await sharp(src).resize(W, H, { fit: 'cover' }).blur(60).modulate({ brightness: 0.7 }).toBuffer();
  const fg = await sharp(src).resize(IMG_W - IMG_PAD * 2, H - IMG_Y - 200, { fit: 'inside' }).ensureAlpha().toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height, RX = 12;
  const rounded = await sharp(fg.data).composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="${RX}" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const left = Math.round((W - cw) / 2), top = IMG_Y;
  const shadow = await sharp(Buffer.from(`<svg width="${W}" height="${H}"><rect x="${left}" y="${top + 36}" width="${cw}" height="${ch}" rx="${RX}" fill="rgba(0,0,0,0.4)"/></svg>`)).blur(45).png().toBuffer();
  return sharp(bg).composite([{ input: shadow, left: 0, top: 0 }, { input: rounded, left, top }]).jpeg({ quality: 92 }).toBuffer();
}

// reel-এর জন্য description ছোট করা: বাক্যের শেষে (।/./?/!) কাটা, না পেলে শব্দের সীমায় কেটে …
function reelDesc(d) {
  const t = String(d || '').replace(/\s+/g, ' ').trim();
  if (t.length <= DESC_MAX_CHARS) return t;
  const cut = t.slice(0, DESC_MAX_CHARS);
  const end = Math.max(cut.lastIndexOf('।'), cut.lastIndexOf('.'), cut.lastIndexOf('?'), cut.lastIndexOf('!'));
  if (end >= DESC_MAX_CHARS * 0.5) return cut.slice(0, end + 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut).replace(/[,\-–—:;।]+$/, '') + '…';
}

// আসল কভার ডাউনলোড; ব্যর্থ হলে null (তখন পুরনো ছবি-স্লাইড)
async function fetchCover(url) {
  if (!url) return null;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
    const r = await fetch(url, { signal: ctl.signal }); clearTimeout(tm);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    await sharp(buf).metadata(); // ছবি কিনা যাচাই
    return buf;
  } catch { return null; }
}

// description: পুরো লেখা সাদা, justify; cur নম্বর শব্দটি হলুদ হাইলাইট (cur=-1 হলে কোনোটাই নয়)। লেখা ও লেআউট প্রতি ফ্রেমে হুবহু এক থাকে
async function descLayer(words, cur, size, raw) {
  const spacing = Math.round(size * 0.22);
  const markup = raw ?? words.map((w, i) => i === cur ? `<span background="${HL_BG}" foreground="${HL_FG}">${esc(w)}</span>` : `<span foreground="#ffffff">${esc(w)}</span>`).join(' ');
  const r = await sharp({ text: { text: markup, font: `${F_REG} ${size}`, width: DESC_W, rgba: true, wrap: 'word', align: 'left', justify: true, spacing } }).png().toBuffer({ resolveWithObject: true });
  return { input: r.data, w: r.info.width, h: r.info.height };
}

// ৮ লাইনের মধ্যে ধরে এমন সবচেয়ে বড় ফন্ট-সাইজ; ছোটতমেও না ধরলে শেষ থেকে শব্দ বাদ
async function fitText(allWords) {
  let words = allWords.slice();
  for (;;) {
    for (const sz of [46, 44, 42, 40, 38, 36, 34, 32, 30, 28, 26]) {
      const probe = await descLayer(words, -1, sz);
      const one = await descLayer(null, 0, sz, '<span>অ</span>'), two = await descLayer(null, 0, sz, '<span>অ\nঅ</span>');
      const pitch = Math.max(1, two.h - one.h), lines = Math.round((probe.h - one.h) / pitch) + 1;
      if (lines <= DESC_LINES && probe.h <= DESC_H) return { words, size: sz, probe };
    }
    words = words.slice(0, Math.max(1, Math.floor(words.length * 0.92)));
  }
}

// নতুন স্লাইডের স্থির অংশ: ঝাপসা ব্যাকগ্রাউন্ড + আসল কভার + footer (একেবারে নিচে বামে পাঠক ঘর, ডানে pathokghar.com)
async function coverBase(coverBuf) {
  const bg = await sharp(coverBuf).resize(W, H, { fit: 'cover' }).blur(60).modulate({ brightness: 0.55 }).toBuffer();
  const fg = await sharp(coverBuf).resize(COVER_MAX_W, COVER_ZONE_H, { fit: 'inside' }).ensureAlpha().toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height, RX = 12;
  const rounded = await sharp(fg.data).composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="${RX}" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const left = Math.round((W - cw) / 2), top = COVER_ZONE_Y + Math.round((COVER_ZONE_H - ch) / 2);
  const shadow = await sharp(Buffer.from(`<svg width="${W}" height="${H}"><rect x="${left}" y="${top + 28}" width="${cw}" height="${ch}" rx="${RX}" fill="rgba(0,0,0,0.45)"/></svg>`)).blur(40).png().toBuffer();
  const fl = await T('পাঠক ঘর', { font: `${F_BOLD} 56`, color: '#facc15', width: 500, wrap: 'none' });
  const fr = await T('pathokghar.com', { font: `${F_LATIN} 38`, color: '#ffffff', width: 600, wrap: 'none' });
  const rowH = Math.max(fl.h, fr.h), rowY = FOOT_BOTTOM - rowH;
  return sharp(bg).composite([
    { input: shadow, left: 0, top: 0 }, { input: rounded, left, top },
    { input: fl.input, left: 80, top: rowY + Math.round((rowH - fl.h) / 2) },
    { input: fr.input, left: W - 80 - fr.w, top: rowY + Math.round((rowH - fr.h) / 2) },
  ]).png().toBuffer();
}

// একটি স্লাইডের ফ্রেম: শব্দ ধরে ধরে হাইলাইট এগোয় (শব্দের দৈর্ঘ্য অনুযায়ী সময়); ffmpeg concat-list ফেরত দেয়
async function readSlide(coverBuf, desc, dir, totalSec) {
  fs.mkdirSync(dir, { recursive: true });
  const base = await coverBase(coverBuf);
  const { words, size, probe } = await fitText(reelDesc(desc).split(' ').filter(Boolean));
  const left = Math.round((W - probe.w) / 2), top = DESC_Y;
  const win = Math.max(1, totalSec - LEAD_SEC - TAIL_SEC), wt = words.map((w) => Array.from(w).length + 3), sum = wt.reduce((a, b) => a + b, 0);
  const wd = wt.map((x) => Math.min(WORD_MAX_SEC, win * x / sum));
  const files = [], durs = [];
  for (let k = -1; k <= words.length; k++) { // -1: শুরুর বিরতি; 0..n-1: প্রতিটি শব্দ; n: শেষে হাইলাইট ছাড়া পুরো লেখা
    const f = `${dir}/f${String(k + 1).padStart(3, '0')}.jpg`;
    const layer = await descLayer(words, k >= words.length ? -1 : k, size);
    fs.writeFileSync(f, await sharp(base).composite([{ input: layer.input, left, top }]).jpeg({ quality: 90 }).toBuffer());
    files.push(f); durs.push(k === -1 ? LEAD_SEC : k < words.length ? wd[k] : 0);
  }
  durs[durs.length - 1] = Math.max(0.5, totalSec - durs.slice(0, -1).reduce((a, b) => a + b, 0)); // শেষ ফ্রেম বাকি সময় থাকে
  const list = `${dir}/list.txt`;
  const lines = files.map((f, i) => `file '${path.resolve(f)}'\nduration ${durs[i].toFixed(3)}`);
  lines.push(`file '${path.resolve(files[files.length - 1])}'`); // concat demuxer-এর নিয়ম: শেষ ফাইল আবার
  fs.writeFileSync(list, lines.join('\n') + '\n');
  console.log(`  ফন্ট ${size}px, ${words.length}টি শব্দ, প্রতি শব্দ ≈${(win / words.length).toFixed(2)}s`);
  return list;
}

// শেষের স্লাইড (ডেমো ১): নীল গ্রেডিয়েন্টে "আরও বই পড়ুন / পাঠক ঘর / pathokghar.com"
async function outroFrame() {
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b57d0"/><stop offset="1" stop-color="#0b2a5b"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`);
  const a = await T('আরও বই পড়ুন', { font: `${F_REG} 60`, color: '#dbe6fb', width: 900, align: 'centre' });
  const b = await T('পাঠক ঘর', { font: `${F_BOLD} 180`, color: '#facc15', width: 900, align: 'centre' });
  const c = await T('pathokghar.com', { font: `${F_LATIN} 54`, color: '#ffffff', width: 900, align: 'centre', wrap: 'none' });
  const y = Math.round((H - (a.h + 24 + b.h + 24 + c.h)) / 2);
  return sharp(bg).composite([centered(a, y), centered(b, y + a.h + 24), centered(c, y + a.h + b.h + 48)]).jpeg({ quality: 92 }).toBuffer();
}

// ── ffmpeg: ফ্রেমগুলো crossfade করে জোড়া (zoom নেই), ওপরে স্টোরি-স্টাইল প্রোগ্রেস বার, সঙ্গে মিউজিক ──
function renderVideo(frames, durs, music, out, nSlides) {
  const args = ['-y', '-v', 'error'];
  frames.forEach((f, i) => { if (f.list) args.push('-f', 'concat', '-safe', '0', '-i', f.list); else args.push('-framerate', String(FPS), '-loop', '1', '-t', String(durs[i] + 0.5), '-i', f); });
  const total = durs.reduce((a, b) => a + b, 0) - FADE * (durs.length - 1);
  if (music) args.push('-stream_loop', '-1', '-i', music);
  else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  const f = [];
  frames.forEach((_, i) => f.push(`[${i}:v]setsar=1,fps=${FPS},format=yuv420p[v${i}]`));
  let last = 'v0', acc = durs[0];
  for (let i = 1; i < frames.length; i++) {
    const off = (acc - FADE).toFixed(3);
    f.push(`[${last}][v${i}]xfade=transition=fade:duration=${FADE}:offset=${off}[x${i}]`);
    last = `x${i}`; acc = acc + durs[i] - FADE;
  }
  // প্রোগ্রেস বার: প্রতিটি স্লাইডের জন্য একটি অংশ; আগে ঝাপসা সাদা ট্র্যাক, তারপর সাদা ভরাট বাড়তে থাকে; শেষের স্লাইডে বার থাকে না
  const step = SLIDE_SEC - FADE, end = (nSlides * step).toFixed(3);
  const SW = Math.floor((W - PROG_X * 2 - PROG_GAP * (nSlides - 1)) / nSlides);
  for (let i = 0; i < nSlides; i++) {
    const x = PROG_X + i * (SW + PROG_GAP), st = (i * step).toFixed(3);
    f.push(`[${last}]drawbox=x=${x}:y=${PROG_Y}:w=${SW}:h=${PROG_H}:color=white@0.3:t=fill:enable='lt(t,${end})'[d${i}]`);
    f.push(`color=c=white:s=2x${PROG_H}:r=${FPS}:d=${(total + 1).toFixed(2)}[c${i}]`);
    f.push(`[c${i}]scale=w='max(2,2*trunc(${SW}*min(1,max(0,(t-${st})/${step}))/2))':h=${PROG_H}:eval=frame[p${i}]`);
    f.push(`[d${i}][p${i}]overlay=x=${x}:y=${PROG_Y}:enable='between(t,${st},${end})':eof_action=pass[o${i}]`);
    last = `o${i}`;
  }
  f.push(`[${last}]format=yuv420p[vout]`);
  const ai = frames.length;
  f.push(`[${ai}:a]atrim=0:${total.toFixed(2)},asetpts=N/SR/TB,aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0, total - 1.8).toFixed(2)}:d=1.8,volume=${music ? '0.85' : '1'}[a]`);
  args.push('-filter_complex', f.join(';'), '-map', '[vout]', '-map', '[a]', '-t', total.toFixed(2),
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

// ── dry-run: সাইটের feed থেকে র‍্যান্ডম ৮টি বই (কভার ডাউনলোড হওয়া বই নিয়ে) ──
const FEED_URL = process.env.BOOKS_FEED_URL || 'https://pathokghar.com/feed/books.xml';
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const xtag = (b, n) => { const m = b.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)); return m ? unescapeXml(m[1].trim()) : ''; };
function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const b = m[1], enc = b.match(/<enclosure\s+url="([^"]+)"/);
    return { title: xtag(b, 'title'), link: xtag(b, 'link'), desc: xtag(b, 'description').replace(/\s+/g, ' ').trim(), cover: enc ? unescapeXml(enc[1]) : '' };
  }).filter((x) => x.title && x.cover && x.desc);
}
async function randomBooks(n, hist) {
  let pool = [];
  try {
    const r = await fetch(FEED_URL, { headers: { 'User-Agent': 'pathokghar-post-bot/1.0' } });
    if (r.ok) pool = parseFeed(await r.text());
    else console.log(`⚠ feed HTTP ${r.status}`);
  } catch (e) { console.log('⚠ feed আনা যায়নি:', e.message); }
  if (pool.length < n) pool = pool.concat(hist.filter((h) => h.cover && h.desc && !pool.some((p) => p.link === h.link)));
  pool.sort(() => Math.random() - 0.5);
  const out = [];
  for (const b of pool) { // কভার ডাউনলোড না হলে পরেরটা
    if (out.length >= n) break;
    const buf = await fetchCover(b.cover);
    if (buf) out.push({ ...b, coverBuf: buf, reeled: false });
  }
  console.log(`dry-run: ${pool.length}টি বই থেকে র‍্যান্ডম ${out.length}টি নেওয়া হলো`);
  return out;
}

// ── main ──
if (!DRY_RUN && !IG_ID && !FB_ID) throw new Error('IG_ACCOUNT_ID বা FB_PAGE_ID কিছুই সেট নেই');
if (!DRY_RUN && !TOKEN) throw new Error('FB_PAGE_TOKEN সেট নেই');

const history = readJson(HISTORY_FILE, []);
let pending, recent = true;
if (DRY_RUN) { // dry-run: ইতিহাস যাই থাকুক, র‍্যান্ডম ৮টি বই থেকে
  pending = await randomBooks(MAX_SLIDES, history);
  if (!pending.length && fs.existsSync('images')) { // শেষ ভরসা: images/ থেকে নমুনা (পুরনো লেআউট)
    pending = fs.readdirSync('images').filter((f) => /\.jpg$/.test(f) && f !== 'preview.jpg').sort().slice(-MAX_SLIDES)
      .map((f) => ({ title: `(নমুনা) ${f}`, img: path.join('images', f), reeled: false }));
    console.log('dry-run: feed/history থেকে কিছু মেলেনি, images/ থেকে নমুনা নেওয়া হলো');
  }
} else {
  pending = history.filter((h) => !h.reeled && fs.existsSync(h.img));
  if (pending.length < NEED) {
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
for (let i = 0; i < items.length; i++) {
  const nn = String(i + 1).padStart(2, '0'), it = items[i];
  const why = it.coverBuf ? '' : !it.cover ? 'history.json-এ cover নেই' : !it.desc ? 'history.json-এ desc নেই' : '';
  const coverBuf = it.coverBuf || (!why ? await fetchCover(it.cover) : null);
  console.log(`স্লাইড ${nn}: ${coverBuf ? 'নতুন লেআউট ✓' : 'পুরনো লেআউট (' + (why || 'কভার ডাউনলোড হয়নি') + ')'} — ${it.title}`);
  if (coverBuf) { // নতুন লেআউট: আসল কভার + live-typing description + footer
    frames.push({ list: await readSlide(coverBuf, it.desc, `${WORK}/${nn}-type`, SLIDE_SEC + 0.5) });
  } else { // fallback: পুরনো ছবি-স্লাইড
    const f = `${WORK}/${nn}-slide.jpg`;
    fs.writeFileSync(f, await slideFrame(it.img)); frames.push(f);
  }
  durs.push(SLIDE_SEC);
}
const fz = `${WORK}/99-outro.jpg`; fs.writeFileSync(fz, await outroFrame()); frames.push(fz); durs.push(OUTRO_SEC);

const out = `${WORK}/reel.mp4`;
const secs = renderVideo(frames, durs, track && track.file, out, items.length);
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
