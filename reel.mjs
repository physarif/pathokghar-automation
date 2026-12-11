// reel.mjs — সব বইয়ের ভান্ডার (feed) থেকে র‍্যান্ডম ৬টি বই (একবার ব্যবহৃত বই তালিকায় থাকে, সব ফুরোলে নতুন চক্র) জুড়ে ৯:১৬ slide-video (Reel) বানিয়ে Instagram ও Facebook Page-এ পোস্ট
// শুরুতে ৩ সেকেন্ডের intro: তিন কভারের পাখা + ক্যাপশনের শিরোনামই দুই লাইনে (প্রথম লাইন সাদা, দ্বিতীয় লাইন হলুদ) + নিচে পাঠক ঘর ও লিংক
// প্রতি স্লাইড: গাঢ় নীল ব্যাকগ্রাউন্ডে মাঝখানে আসল কভার, নিচে মাঝখানে সাদা pathokghar.com ও তার নিচে হলুদ আন্ডারলাইন (ওপরে কোনো ব্র্যান্ড নেই)। history.json-এ cover না থাকলে পুরনো ছবি-স্লাইডে ফিরে যায়
// বই ও কভার আসে সাইটের feed/books.xml থেকে; ব্যবহৃত বইয়ের তালিকা ও শেষ চালানোর সময় reel-state.json-এ; মিউজিক আসে music/ ফোল্ডার থেকে (fetch-music workflow একবার চালিয়ে)
// প্রতিবার workflow চললেই একটি reel বানিয়ে পোস্ট হয় (সময়ের ব্যবধানের কোনো সীমা নেই; সময় ঠিক করে বাইরের scheduler)
import fs from 'fs';
import path from 'path';
import { execFileSync, execSync } from 'child_process';
import sharp from 'sharp';
import { tgEnabled, tgVideo } from './tg.mjs';

const GRAPH_VER = process.env.GRAPH_VERSION || 'v27.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VER}`;
const RUPLOAD = `https://rupload.facebook.com/video-upload/${GRAPH_VER}`;
const IG_ID = process.env.IG_ACCOUNT_ID;
const FB_ID = process.env.FB_PAGE_ID;
const TOKEN = process.env.FB_PAGE_TOKEN;
const DRY_RUN = process.env.DRY_RUN === '1';
const REPO = process.env.GITHUB_REPOSITORY;
const BRANCH = process.env.GITHUB_REF_NAME || 'main';
const MAX_SLIDES = 6, MIN_SLIDES = 3; // সর্বোচ্চ স্লাইড; কমপক্ষে কত বই পেলে reel হবে
const W = 1080, H = 1920, IMG_W = 1080, IMG_H = 1350, IMG_Y = 380, IMG_PAD = 20; // ছবি প্রায় পুরো চওড়া (১০৪০px), ওপর থেকে ৩৮০px-এ নিচের দিকে
const CAROUSEL = process.env.CAROUSEL !== '0'; // CAROUSEL=0 দিলে carousel পোস্ট বন্ধ
const CW = 1080, CH = 1350, CAR_TOP = 70, CAR_ZONE_H = 1040, CAR_MAX_W = 900, CAR_LINK_Y = 1215; // carousel ছবি ৪:৫; কভার বক্সের মাপ ও নিচের লিংকের উচ্চতা
const INTRO_SEC = 3, SLIDE_SEC = 6, OUTRO_SEC = 5, FADE = 0.25, FPS = 30;
// স্লাইড লেআউট: মাঝখানে বড় কভার, নিচে মাঝখানে লিংক ও হলুদ আন্ডারলাইন
// ── রঙের কম্বিনেশন: প্রতিটি reel-এ ৮টির একটি এলোমেলোভাবে বাছা হয় ──
// bg = ব্যাকগ্রাউন্ড, accent = হাইলাইট রং, onAccent = accent-এর ওপর লেখার রং, muted = হালকা সহায়ক লেখা
const PALETTES = [
  { bg: '#111827', accent: '#facc15', onAccent: '#3b2f00', muted: '#94a3b8' }, // নেভি + হলুদ
  { bg: '#0f2a2e', accent: '#ff7a59', onAccent: '#3a1204', muted: '#9bb8bc' }, // টিল + কোরাল
  { bg: '#2a1237', accent: '#5eead4', onAccent: '#05302b', muted: '#b9a3c9' }, // প্লাম + মিন্ট
  { bg: '#0f2a1d', accent: '#fbbf24', onAccent: '#3b2a00', muted: '#9db8a8' }, // ফরেস্ট + অ্যাম্বার
  { bg: '#18181b', accent: '#fb7185', onAccent: '#4c0519', muted: '#a1a1aa' }, // চারকোল + রোজ
  { bg: '#1e1b4b', accent: '#a3e635', onAccent: '#1a2e05', muted: '#a5a3d6' }, // ইন্ডিগো + লাইম
  { bg: '#3b0d1a', accent: '#fdba74', onAccent: '#431407', muted: '#c9a0aa' }, // মেরুন + পিচ
  { bg: '#0c2340', accent: '#38bdf8', onAccent: '#04283d', muted: '#8fb0d0' }, // ওশান + স্কাই
];
const PAL = PALETTES[Math.floor(Math.random() * PALETTES.length)];
const BG = PAL.bg;                                                    // ব্যাকগ্রাউন্ড
const COVER_TOP = 160, COVER_ZONE_H = 1340, COVER_MAX_W = 880;        // কভার এই বক্সে মাঝখানে বসে
const LINK_Y = 1610, LINK_SIZE = 50, UL_H = 7, UL_GAP = 10;           // নিচের লিংক: ওপরের দূরত্ব (ক্যাপশনের UI এড়াতে নিচ থেকে বেশ ওপরে), লেখার মাপ, আন্ডারলাইনের মোটা ও লেখা থেকে দূরত্ব
const ACCENT = PAL.accent, LINK_COLOR = '#ffffff';                     // আন্ডারলাইনের (accent) রঙ, লিংকের লেখার রঙ
const PROG_X = 36, PROG_Y = 30, PROG_H = 9, PROG_GAP = 12; // ওপরের স্টোরি-স্টাইল প্রোগ্রেস বার (ডেমো ১-এর মতো, ৩× স্কেলে)
const HISTORY_FILE = 'history.json', STATE_FILE = 'reel-state.json';
const WORK = process.env.REEL_WORK || 'reel-work';
const VID_DIR = 'video'; // তৈরি ভিডিও এখানে save হয় (dry run-এও)

const F_REG = 'Noto Sans Bengali', F_BOLD = 'Noto Sans Bengali Bold', F_LATIN = 'DejaVu Sans';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => execSync(cmd, { stdio: 'inherit' });
// push: দূরের branch এগিয়ে গেলে (অন্য workflow-এর commit) rebase করে আবার চেষ্টা; ব্যর্থ হলে আসল git-এর বার্তা লগে দেখায়
function push() {
  for (let i = 1; i <= 4; i++) {
    try { execSync('git push', { stdio: 'pipe' }); return; }
    catch (e) {
      console.log(`⚠ git push ব্যর্থ (চেষ্টা ${i}/4):\n${String(e.stderr || e.message).trim()}`);
      if (i === 4) throw e;
      try { execSync(`git pull --rebase --autostash -X theirs origin ${BRANCH}`, { stdio: 'pipe' }); } catch (e2) { console.log(`⚠ git pull --rebase ব্যর্থ:\n${String(e2.stderr || e2.message).trim()}`); }
    }
  }
}
const hasStaged = () => { try { execSync('git diff --cached --quiet'); return false; } catch { return true; } };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };

// ── ক্যাপশন: ১২টি টাইটেল ঘুরে ঘুরে ({n} = বইয়ের সংখ্যা) ──
const TITLES = [
  '{n}টি বই, আপনার তালিকায় কোনটা আছে? 📚',
  'কোন বইটা আগে পড়বেন? কমেন্টে জানান 👇',
  'এই বইগুলোর কোনটা আপনি পড়েছেন?',
  'পড়ার মতো বই খুঁজছেন? এখান থেকে বেছে নিন',
  '{n}টি বই, একটি reel, সব বইপ্রেমীর জন্য ❤️',
  'যে বইগুলো আপনার শেলফে থাকা উচিত',
  'ঘুমানোর আগে ১০ পাতা, এই {n}টির যেকোনো একটা 🌙',
  'পরের বই কী পড়বেন ভাবছেন? এই তালিকা আপনার জন্য',
  'ক্লাসিক থেকে আধুনিক, বাছাই করা {n}টি বই ✨',
  'বইয়ের ঘ্রাণে ভরা একটা সন্ধ্যা ☕📖',
  'যে বন্ধু বই ভালোবাসে, তাকে ট্যাগ করুন 🏷️',
  'আপনার পরের প্রিয় বইটা হয়তো এখানেই আছে 💛',
];
const FIXED_TAGS = ['#পাঠকঘর', '#pathokghar', '#বাংলাবই', '#বইপ্রেমী'];
const TAG_POOL = ['#বইপড়ি', '#bookstagram', '#bengalibooks', '#বইরিভিউ', '#বইয়েরজগৎ', '#bookworm', '#readingtime', '#বাংলাসাহিত্য'];
const CAP_LIMIT = 1900; // IG সীমা ২২০০; নিরাপদ থাকতে ১৯০০

function pickTitleIdx(st) {
  let ti; do { ti = Math.floor(Math.random() * TITLES.length); } while (TITLES.length > 1 && ti === st.lastTitle);
  return ti;
}
function buildCaption(items, track, ti) {
  const title = TITLES[ti].replace('{n}', bn(items.length));
  const tags = [...FIXED_TAGS, ...[...TAG_POOL].sort(() => Math.random() - 0.5).slice(0, 4)].join(' ');
  const cta = 'বিনামূল্যে পড়ুন pathokghar.com এ!';
  const credit = track ? `🎵 Music: "${track.title}" by ${track.artist} (${track.source}) — ${track.license}` : '';
  const fixed = [title, '', cta, '', tags, credit ? '\n' + credit : ''].join('\n');
  let list = items.map((b, i) => `${bn(i + 1)}. ${b.title}`);
  // ক্যাপশন বড় হলে তালিকা ছোট করা (শেষ থেকে বাদ)
  while (list.length > 1 && (fixed.length + list.join('\n').length) > CAP_LIMIT) list.pop();
  const caption = [title, '', list.join('\n'), '', cta, '', tags, credit ? '\n' + credit : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const tgCaption = [title, '', list.join('\n'), '', cta, credit ? '\n' + credit : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim(); // Telegram: হ্যাশট্যাগ ছাড়া
  return { caption, tgCaption };
}

// ── ফ্রেম আঁকা ──
async function T(text, { font, color = '#fff', width, align = 'left', spacing = 10, wrap = 'word' }) {
  const markup = `<span foreground="${color}">${esc(text)}</span>`;
  const r = await sharp({ text: { text: markup, font, width, rgba: true, wrap, align, spacing } }).png().toBuffer({ resolveWithObject: true });
  return { input: r.data, w: r.info.width, h: r.info.height };
}
const centered = (t, top) => ({ input: t.input, left: Math.round((W - t.w) / 2), top });

// পুরনো স্লাইড (fallback — cover না থাকলে): ছবিরই ঝাপসা বড় সংস্করণ ব্যাকগ্রাউন্ড + নিচের দিকে বড় কভার (কোনো zoom নেই, কভারে নাম-লেখক আগেই আছে)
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

// স্লাইড: গাঢ় ব্যাকগ্রাউন্ড + মাঝখানে আসল কভার (গোল কোণ) + নিচে মাঝখানে লিংক ও হলুদ আন্ডারলাইন
async function coverSlide(coverBuf) {
  const fg = await sharp(coverBuf).resize(COVER_MAX_W, COVER_ZONE_H, { fit: 'inside' }).ensureAlpha().toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height, RX = 14;
  const rounded = await sharp(fg.data).composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="${RX}" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const left = Math.round((W - cw) / 2), top = COVER_TOP + Math.round((COVER_ZONE_H - ch) / 2);
  const link = await T('pathokghar.com', { font: `${F_LATIN} ${LINK_SIZE}`, color: LINK_COLOR, width: 700, wrap: 'none' });
  const ul = Buffer.from(`<svg width="${link.w}" height="${UL_H}"><rect width="${link.w}" height="${UL_H}" rx="${UL_H / 2}" fill="${ACCENT}"/></svg>`);
  const lx = Math.round((W - link.w) / 2);
  return sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite([
    { input: rounded, left, top },
    { input: link.input, left: lx, top: LINK_Y },
    { input: ul, left: lx, top: LINK_Y + link.h + UL_GAP },
  ]).jpeg({ quality: 92 }).toBuffer();
}

// শেষের স্লাইড (ডিজাইন ৩): তিনটি কভার পাখার মতো সাজানো + "আরও বই পড়ুন" + "পাঠক ঘর" + নিচে হলুদ লিংক পিল
const OUT_COVER_W = 367, OUT_COVER_H = 550, OUT_ANGLE = 9;
async function fanCover(buf, border, cw = OUT_COVER_W, chh = OUT_COVER_H) {
  const bw = border ? 8 : 0;
  let img = await sharp(buf).resize(cw - 2 * bw, chh - 2 * bw, { fit: 'inside' }).toBuffer();
  if (bw) img = await sharp(img).extend({ top: bw, bottom: bw, left: bw, right: bw, background: '#fff4e0' }).toBuffer();
  const m = await sharp(img).metadata(), w = m.width, h = m.height;
  return { img: await sharp(img).ensureAlpha().composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="12" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer(), w, h };
}
// intro স্লাইড: ওপরে তিন কভারের পাখা, মাঝখানে ক্যাপশনের শিরোনাম (দুই লাইন, শেষ লাইন হলুদ), নিচে "পাঠক ঘর" ও লিংক
const INTRO_COVER_W = 330, INTRO_COVER_H = 495, INTRO_FAN_Y = 640;     // পাখার কভারের মাপ, পাখার কেন্দ্রের ওপরের দূরত্ব
const INTRO_TEXT_Y = 1000, INTRO_MAX_W = 940, INTRO_FONT_MAX = 104, INTRO_FONT_MIN = 60; // শিরোনামের শুরুর উচ্চতা, সর্বোচ্চ চওড়া, ফন্টের সীমা
const INTRO_BRAND_Y = 1470, INTRO_LINK_Y = 1575;                       // নিচের ব্র্যান্ড ও লিংকের উচ্চতা (ক্যাপশনের UI এড়াতে ওপরে)
const stripEmoji = (t) => t.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
function splitTwoLines(text) { // শব্দ ভেঙে দুই লাইন, দৈর্ঘ্য যতটা সম্ভব কাছাকাছি
  const w = text.split(' ');
  if (w.length < 2) return [text, ''];
  let best = 1, bd = Infinity;
  for (let k = 1; k < w.length; k++) {
    const d = Math.abs(w.slice(0, k).join(' ').length - w.slice(k).join(' ').length);
    if (d < bd) { bd = d; best = k; }
  }
  return [w.slice(0, best).join(' '), w.slice(best).join(' ')];
}
async function introFrame(covers, titleText) {
  const pool = covers.slice().sort(() => Math.random() - 0.5).slice(0, 3);
  const cy = INTRO_FAN_Y, A = 9;
  // [কভার, কেন্দ্র x, কেন্দ্র y, কোণ, বর্ডার]: আগে পেছনের দুটি, শেষে সামনের মাঝেরটি
  const slots = pool.length >= 3 ? [[pool[0], 0.35, cy + 25, -A, 0], [pool[1], 0.65, cy + 25, A, 0], [pool[2], 0.5, cy, 0, 1]]
    : pool.length === 2 ? [[pool[0], 0.4, cy + 20, -A, 0], [pool[1], 0.5, cy, 0, 1]] : pool.length === 1 ? [[pool[0], 0.5, cy, 0, 1]] : [];
  const layers = [];
  for (const [buf, cx, y, ang, border] of slots) {
    const c = await fanCover(buf, border, INTRO_COVER_W, INTRO_COVER_H);
    const r = await sharp(c.img).rotate(ang, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
    layers.push({ input: r.data, left: Math.round(W * cx - r.info.width / 2), top: Math.round(y - r.info.height / 2) });
  }
  const [l1, l2] = splitTwoLines(stripEmoji(titleText));
  let size = INTRO_FONT_MAX, a, b;
  for (;;) { // দুই লাইনই চওড়ায় ঢুকলে থামে
    a = await T(l1, { font: `${F_BOLD} ${size}`, color: '#ffffff', width: 2400, wrap: 'none' });
    b = l2 ? await T(l2, { font: `${F_BOLD} ${size}`, color: ACCENT, width: 2400, wrap: 'none' }) : null;
    if (Math.max(a.w, b ? b.w : 0) <= INTRO_MAX_W || size <= INTRO_FONT_MIN) break;
    size -= 4;
  }
  const gap = Math.round(size * 0.3);
  const brand = await T('পাঠক ঘর', { font: `${F_BOLD} 68`, color: ACCENT, width: 900, align: 'centre', wrap: 'none' });
  const link = await T('pathokghar.com', { font: `${F_LATIN} 38`, color: PAL.muted, width: 700, wrap: 'none' });
  const comp = [...layers, centered(a, INTRO_TEXT_Y)];
  if (b) comp.push(centered(b, INTRO_TEXT_Y + a.h + gap));
  comp.push(centered(brand, INTRO_BRAND_Y), centered(link, INTRO_LINK_Y));
  return sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite(comp).jpeg({ quality: 92 }).toBuffer();
}

async function outroFrame(covers) {
  if (!covers.length) return outroFrameLegacy();
  const pool = covers.slice().sort(() => Math.random() - 0.5).slice(0, 3);
  // [কভার, কেন্দ্র x, কেন্দ্র y, কোণ, বর্ডার]: প্রথমে পেছনের দুটি, শেষে সামনের মাঝেরটি
  const slots = pool.length >= 3 ? [[pool[0], 0.34, 0.12, -OUT_ANGLE, 0], [pool[1], 0.66, 0.12, OUT_ANGLE, 0], [pool[2], 0.5, 0.09, 0, 1]]
    : pool.length === 2 ? [[pool[0], 0.38, 0.11, -OUT_ANGLE, 0], [pool[1], 0.5, 0.09, 0, 1]] : [[pool[0], 0.5, 0.09, 0, 1]];
  const layers = [];
  for (const [buf, cx, ty, ang, border] of slots) {
    const c = await fanCover(buf, border);
    const r = await sharp(c.img).rotate(ang, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
    layers.push({ input: r.data, left: Math.round(W * cx - r.info.width / 2), top: Math.round(H * ty + c.h / 2 - r.info.height / 2) });
  }
  const a = await T('আরও বই পড়ুন', { font: `${F_REG} 54`, color: '#cbd5e1', width: 900, align: 'centre' });
  const b = await T('পাঠক ঘর', { font: `${F_BOLD} 150`, color: ACCENT, width: 900, align: 'centre' });
  const c = await T('pathokghar.com', { font: `${F_LATIN} 44`, color: PAL.onAccent, width: 700, wrap: 'none' });
  const PW = c.w + 120, PH = 120, PY = 1786 - PH, ay = Math.round(H * 0.55);
  const pill = Buffer.from(`<svg width="${PW}" height="${PH}"><rect width="${PW}" height="${PH}" rx="${PH / 2}" fill="${ACCENT}"/></svg>`);
  return sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite([
    ...layers, centered(a, ay), centered(b, ay + a.h + 8),
    { input: pill, left: Math.round((W - PW) / 2), top: PY }, { input: c.input, left: Math.round((W - c.w) / 2), top: PY + Math.round((PH - c.h) / 2) },
  ]).jpeg({ quality: 92 }).toBuffer();
}

// পুরনো শেষের স্লাইড (fallback — কোনো কভার না থাকলে): নীল গ্রেডিয়েন্টে "আরও বই পড়ুন / পাঠক ঘর / pathokghar.com"
async function outroFrameLegacy() {
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b57d0"/><stop offset="1" stop-color="#0b2a5b"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`);
  const a = await T('আরও বই পড়ুন', { font: `${F_REG} 60`, color: '#dbe6fb', width: 900, align: 'centre' });
  const b = await T('পাঠক ঘর', { font: `${F_BOLD} 180`, color: '#facc15', width: 900, align: 'centre' });
  const c = await T('pathokghar.com', { font: `${F_LATIN} 54`, color: '#ffffff', width: 900, align: 'centre', wrap: 'none' });
  const y = Math.round((H - (a.h + 24 + b.h + 24 + c.h)) / 2);
  return sharp(bg).composite([centered(a, y), centered(b, y + a.h + 24), centered(c, y + a.h + b.h + 48)]).jpeg({ quality: 92 }).toBuffer();
}

// ── Carousel ছবি: ১০৮০×১৩৫০ (৪:৫) — একই কভারের ঝাপসা বড় সংস্করণ ব্যাকগ্রাউন্ড, মাঝখানে মূল কভার, নিচে লিংক ও আন্ডারলাইন ──
async function carouselSlide(srcBuf) {
  const bg = await sharp(srcBuf).resize(CW, CH, { fit: 'cover' }).blur(50).modulate({ brightness: 0.7, saturation: 1.1 }).toBuffer();
  const fg = await sharp(srcBuf).resize(CAR_MAX_W, CAR_ZONE_H, { fit: 'inside' }).ensureAlpha().toBuffer({ resolveWithObject: true });
  const cw = fg.info.width, ch = fg.info.height, RX = 14;
  const rounded = await sharp(fg.data).composite([{ input: Buffer.from(`<svg width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="${RX}" fill="#fff"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const left = Math.round((CW - cw) / 2), top = CAR_TOP + Math.round((CAR_ZONE_H - ch) / 2);
  const shadow = await sharp(Buffer.from(`<svg width="${CW}" height="${CH}"><rect x="${left}" y="${top + 30}" width="${cw}" height="${ch}" rx="${RX}" fill="rgba(0,0,0,0.45)"/></svg>`)).blur(36).png().toBuffer();
  const link = await T('pathokghar.com', { font: `${F_LATIN} 44`, color: LINK_COLOR, width: 700, wrap: 'none' });
  const ul = Buffer.from(`<svg width="${link.w}" height="${UL_H}"><rect width="${link.w}" height="${UL_H}" rx="${UL_H / 2}" fill="${ACCENT}"/></svg>`);
  const lx = Math.round((CW - link.w) / 2);
  return sharp(bg).composite([
    { input: shadow, left: 0, top: 0 },
    { input: rounded, left, top },
    { input: link.input, left: lx, top: CAR_LINK_Y },
    { input: ul, left: lx, top: CAR_LINK_Y + link.h + UL_GAP },
  ]).jpeg({ quality: 92 }).toBuffer();
}

// ── ffmpeg: ফ্রেমগুলো crossfade করে জোড়া (zoom নেই), ওপরে স্টোরি-স্টাইল প্রোগ্রেস বার, সঙ্গে মিউজিক ──
function renderVideo(frames, durs, music, out, nSlides, introSec = 0) {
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
  const step = SLIDE_SEC - FADE, off0 = introSec ? introSec - FADE : 0, end = (off0 + nSlides * step).toFixed(3);
  const SW = Math.floor((W - PROG_X * 2 - PROG_GAP * (nSlides - 1)) / nSlides);
  for (let i = 0; i < nSlides; i++) {
    const x = PROG_X + i * (SW + PROG_GAP), st = (off0 + i * step).toFixed(3);
    f.push(`[${last}]drawbox=x=${x}:y=${PROG_Y}:w=${SW}:h=${PROG_H}:color=white@0.3:t=fill:enable='between(t,${off0.toFixed(3)},${end})'[d${i}]`);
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

// Instagram Carousel: প্রতিটি ছবির child container → সব FINISHED হলে CAROUSEL container (ক্যাপশনসহ) → publish
async function waitIgContainer(id, tries = 12, gap = 5000) {
  for (let i = 0; i < tries; i++) {
    const s = await graph(id, { fields: 'status_code,status' }, 'GET');
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('Instagram carousel প্রসেস ব্যর্থ: ' + (s.status || s.status_code));
    await sleep(gap);
  }
  throw new Error('Instagram carousel প্রসেস শেষ হয়নি (সময় ফুরিয়েছে)');
}
async function postInstagramCarousel(urls, caption) {
  const kids = [];
  for (const u of urls) kids.push((await graph(`${IG_ID}/media`, { image_url: u, is_carousel_item: 'true' })).id);
  for (const k of kids) await waitIgContainer(k);
  const c = await graph(`${IG_ID}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption });
  await waitIgContainer(c.id);
  return graph(`${IG_ID}/media_publish`, { creation_id: c.id });
}

// Facebook Page: Page-এ carousel নেই, তাই একই ক্যাপশনে একাধিক ছবির (multi-photo) পোস্ট — আগে unpublished ছবি আপলোড, তারপর /feed-এ attached_media
async function postFacebookCarousel(urls, message) {
  const ids = [];
  for (const u of urls) ids.push((await graph(`${FB_ID}/photos`, { url: u, published: 'false' })).id);
  const params = { message };
  ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  return graph(`${FB_ID}/feed`, params);
}

// carousel ব্যর্থ হলেও reel, state ও exit code প্রভাবিত হয় না
async function tryCarousel(name, urls, fn) {
  try { await Promise.all(urls.map(waitPublic)); await fn(); console.log(`${name} Carousel ✓`); }
  catch (e) { console.error(`${name} Carousel ✗ (reel হয়ে গেছে):`, e.message); }
}

// ── dry-run: সাইটের feed থেকে র‍্যান্ডম ৮টি বই (কভার ডাউনলোড হওয়া বই নিয়ে) ──
const FEED_URL = process.env.BOOKS_FEED_URL || 'https://pathokghar.com/feed/books.xml';
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const xtag = (b, n) => { const m = b.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)); return m ? unescapeXml(m[1].trim()) : ''; };
function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const b = m[1], enc = b.match(/<enclosure\s+url="([^"]+)"/);
    return { title: xtag(b, 'title'), link: xtag(b, 'link'), desc: xtag(b, 'description').replace(/\s+/g, ' ').trim(), cover: enc ? unescapeXml(enc[1]) : '' };
  }).filter((x) => x.title && x.cover);
}
const bookKey = (b) => b.link || b.title;
async function randomBooks(n, hist, used) {
  let pool = [];
  try {
    const r = await fetch(FEED_URL, { headers: { 'User-Agent': 'pathokghar-post-bot/1.0' } });
    if (r.ok) pool = parseFeed(await r.text());
    else console.log(`⚠ feed HTTP ${r.status}`);
  } catch (e) { console.log('⚠ feed আনা যায়নি:', e.message); }
  if (pool.length < n) pool = pool.concat(hist.filter((h) => h.cover && h.link && !pool.some((p) => p.link === h.link)));
  const shuffle = (a) => a.sort(() => Math.random() - 0.5);
  const fresh = shuffle(pool.filter((b) => !used.has(bookKey(b))));
  const freshKeys = new Set(fresh.map(bookKey));
  // নতুন (অব্যবহৃত) বই আগে; ৮টির কম পড়লে ব্যবহৃতগুলো থেকে ভরে নতুন চক্র শুরু
  const cands = fresh.concat(shuffle(pool.filter((b) => !freshKeys.has(bookKey(b)))));
  const items = [];
  for (const b of cands) { // কভার ডাউনলোড না হলে পরেরটা
    if (items.length >= n) break;
    const buf = await fetchCover(b.cover);
    if (buf) items.push({ ...b, coverBuf: buf });
  }
  const reset = items.some((b) => !freshKeys.has(bookKey(b)));
  console.log(`${pool.length}টি বইয়ের মধ্যে অব্যবহৃত ${fresh.length}টি; র‍্যান্ডম ${items.length}টি নেওয়া হলো${reset ? ' (সব বই ব্যবহার হয়ে গেছে, নতুন চক্র শুরু)' : ''}`);
  return { items, reset };
}

// ── main ──
if (!DRY_RUN && !IG_ID && !FB_ID) throw new Error('IG_ACCOUNT_ID বা FB_PAGE_ID কিছুই সেট নেই');
if (!DRY_RUN && !TOKEN) throw new Error('FB_PAGE_TOKEN সেট নেই');

const st = readJson(STATE_FILE, { lastTitle: -1, lastTrack: '', used: [], lastRun: '' });
const history = readJson(HISTORY_FILE, []);
let { items, reset } = await randomBooks(MAX_SLIDES, history, new Set(st.used || []));
if (!items.length && DRY_RUN && fs.existsSync('images')) { // dry-run-এর শেষ ভরসা: images/ থেকে নমুনা (পুরনো লেআউট)
  items = fs.readdirSync('images').filter((f) => /\.jpg$/.test(f) && f !== 'preview.jpg').sort().slice(-MAX_SLIDES)
    .map((f) => ({ title: `(নমুনা) ${f}`, img: path.join('images', f) }));
  console.log('dry-run: feed/history থেকে কিছু মেলেনি, images/ থেকে নমুনা নেওয়া হলো');
}
if (items.length < MIN_SLIDES && !(DRY_RUN && items.length)) { console.log(`reel হবে না: কভারসহ বই মিলল ${items.length}টি, দরকার কমপক্ষে ${MIN_SLIDES}টি`); process.exit(0); }

const credits = readJson('music/credits.json', []).filter((c) => fs.existsSync(c.file));
const pool = credits.filter((c) => c.file !== st.lastTrack);
const track = credits.length ? pick(pool.length ? pool : credits) : null;
const titleIdx = pickTitleIdx(st); // ক্যাপশন ও intro একই শিরোনাম পায়
if (!track) console.log('⚠ music/ ফোল্ডারে ট্র্যাক নেই — reel নিঃশব্দ হবে (আগে Fetch Music workflow চালান)');

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
const frames = [], durs = [];
const outroCovers = [];
const carSrcs = []; // carousel-এর জন্য প্রতিটি বইয়ের ছবি (reel-এর স্লাইডের সমান সংখ্যা)
for (let i = 0; i < items.length; i++) {
  const nn = String(i + 1).padStart(2, '0'), it = items[i];
  const why = it.coverBuf ? '' : !it.cover ? 'history.json-এ cover নেই' : '';
  const coverBuf = it.coverBuf || (!why ? await fetchCover(it.cover) : null);
  console.log(`স্লাইড ${nn}: ${coverBuf ? 'নতুন লেআউট ✓' : 'পুরনো লেআউট (' + (why || 'কভার ডাউনলোড হয়নি') + ')'} — ${it.title}`);
  if (coverBuf) { // বড় কভার + নিচে লিংক ও হলুদ আন্ডারলাইন
    outroCovers.push(coverBuf);
    const f = `${WORK}/${nn}-slide.jpg`;
    fs.writeFileSync(f, await coverSlide(coverBuf)); frames.push(f);
  } else { // fallback: পুরনো ছবি-স্লাইড
    const f = `${WORK}/${nn}-slide.jpg`;
    fs.writeFileSync(f, await slideFrame(it.img)); frames.push(f);
  }
  carSrcs.push(coverBuf || fs.readFileSync(it.img));
  durs.push(SLIDE_SEC);
}
{ // intro শুরুতে বসে
  const fi = `${WORK}/00-intro.jpg`; fs.writeFileSync(fi, await introFrame(outroCovers, TITLES[titleIdx].replace('{n}', bn(items.length)))); frames.unshift(fi); durs.unshift(INTRO_SEC);
}
const fz = `${WORK}/99-outro.jpg`; fs.writeFileSync(fz, await outroFrame(outroCovers)); frames.push(fz); durs.push(OUTRO_SEC);

const out = `${WORK}/reel.mp4`;
const secs = renderVideo(frames, durs, track && track.file, out, items.length, INTRO_SEC);
const { caption, tgCaption } = buildCaption(items, track, titleIdx);
console.log(`reel: ${items.length}টি স্লাইড, ${secs.toFixed(1)} সেকেন্ড, মিউজিক: ${track ? track.title : 'নেই'}, ${(fs.statSync(out).size / 1048576).toFixed(1)}MB`);
console.log('\n--- ক্যাপশন ---\n' + caption);

// carousel ছবি বানানো (ব্যর্থ হলেও reel চলবে)
const CAR_DIR = 'carousel';
let carFiles = [];
if (CAROUSEL) {
  try { for (const b of carSrcs) carFiles.push(await carouselSlide(b)); console.log(`carousel: ${carFiles.length}টি ছবি (১০৮০×১৩৫০)`); }
  catch (e) { carFiles = []; console.error('⚠ carousel ছবি বানানো যায়নি, শুধু reel হবে:', e.message); }
}

// ভিডিও repo-র video/ ফোল্ডারে commit → Instagram-এর পাবলিক raw URL-এর জন্যও লাগে। প্রতিটি ভিডিও আলাদা নামে থেকে যায় (পোস্ট: reel-<সময়>.mp4, dry run: reel-preview-<সময়>.mp4), কিছু মোছা হয় না
sh('git config user.name "github-actions"'); sh('git config user.email "actions@github.com"');
fs.mkdirSync(VID_DIR, { recursive: true });
const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2'); // যেমন 20261201-213045: প্রতিটি ভিডিওর নাম আলাদা
if (DRY_RUN) {
  const pv = `${VID_DIR}/reel-preview-${stamp}.mp4`;
  fs.copyFileSync(out, pv);
  sh(`git add ${pv}`);
  if (carFiles.length) { // carousel-এর নমুনাও save হয় (পোস্ট হয় না)
    fs.mkdirSync(CAR_DIR, { recursive: true });
    carFiles.forEach((b, i) => { const f = `${CAR_DIR}/preview-${stamp}-${String(i + 1).padStart(2, '0')}.jpg`; fs.writeFileSync(f, b); sh(`git add ${f}`); });
  }
  if (hasStaged()) { sh(`git commit -m "reel preview (dry run): ${stamp}"`); push(); }
  console.log(`\n${pv} repo-তে save হয়েছে (পোস্ট হয়নি, history.json বদলায়নি)`);
  process.exit(0);
}

const vidPath = `${VID_DIR}/reel-${stamp}.mp4`;
fs.copyFileSync(out, vidPath);
sh(`git add ${vidPath}`);
const carPaths = carFiles.map((_, i) => `${CAR_DIR}/${stamp}-${String(i + 1).padStart(2, '0')}.jpg`);
if (carPaths.length) { fs.mkdirSync(CAR_DIR, { recursive: true }); carPaths.forEach((f, i) => { fs.writeFileSync(f, carFiles[i]); sh(`git add ${f}`); }); }
sh(`git commit -m "reel: ${stamp}"`); push();

let ok = false, failed = false, igOk = false, fbOk = false;
if (IG_ID) {
  try {
    const url = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${vidPath}`;
    await waitPublic(url);
    await postInstagramReel(url, caption); ok = true; igOk = true; console.log('Instagram Reel ✓');
  } catch (e) { failed = true; console.error('Instagram Reel ✗', e.message); }
}
if (FB_ID) {
  try { await postFacebookReel(out, caption); ok = true; fbOk = true; console.log('Facebook Reel ✓'); }
  catch (e) { failed = true; console.error('Facebook Reel ✗', e.message); }
}

// reel যে প্ল্যাটফর্মে গেছে সেখানেই একই ক্যাপশনে carousel (ব্যর্থ হলেও বাকি কিছুতে প্রভাব নেই)
if (carPaths.length >= 2) {
  const carUrls = carPaths.map((f) => `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${f}`);
  if (IG_ID && igOk) await tryCarousel('Instagram', carUrls, () => postInstagramCarousel(carUrls, caption));
  if (FB_ID && fbOk) await tryCarousel('Facebook', carUrls, () => postFacebookCarousel(carUrls, caption));
}

if (tgEnabled) { // Telegram channel (ব্যর্থ হলেও বাকি কিছুতে প্রভাব নেই)
  try { await tgVideo(out, tgCaption, { width: W, height: H }); console.log('Telegram Reel ✓'); }
  catch (e) { console.error('Telegram Reel ✗', e.message); }
}

if (ok) { // অন্তত একটিতে গেলে বইগুলো "ব্যবহৃত" তালিকায় ওঠে, আর শেষ চালানোর সময় লেখা হয়
  const keys = items.map(bookKey);
  const usedNext = reset ? keys : [...new Set([...(st.used || []), ...keys])];
  fs.writeFileSync(STATE_FILE, JSON.stringify({ lastTitle: titleIdx, lastTrack: track ? track.file : '', used: usedNext, lastRun: new Date().toISOString() }, null, 2));
  sh(`git add ${STATE_FILE}`);
  if (hasStaged()) { sh('git commit -m "update reel state"'); push(); }
}
if (failed) process.exit(1);
