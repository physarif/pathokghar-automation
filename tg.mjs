// tg.mjs — Telegram channel-এ ছবি/ভিডিও পোস্ট (Bot API)। TG_BOT_TOKEN ও TG_CHAT_ID সেট না থাকলে tgEnabled=false, কিছুই করে না
import fs from 'fs';

const TOKEN = process.env.TG_BOT_TOKEN, CHAT = process.env.TG_CHAT_ID; // CHAT: @channelusername অথবা -100xxxxxxxxxx
export const tgEnabled = !!(TOKEN && CHAT);
const CAP_LIMIT = 1000;   // Telegram-এ ছবি/ভিডিওর ক্যাপশন সর্বোচ্চ ১০২৪ অক্ষর
const MSG_LIMIT = 4000;   // সাধারণ মেসেজ সর্বোচ্চ ৪০৯৬ অক্ষর
const MAX_FILE = 49 * 1024 * 1024; // Bot API-র আপলোড সীমা ৫০MB

async function call(method, form) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`Telegram ${method} ব্যর্থ: ${j.description || 'HTTP ' + r.status}`);
  return j.result;
}

async function tgMessage(text) {
  for (let i = 0; i < text.length; i += MSG_LIMIT) {
    const f = new FormData();
    f.set('chat_id', CHAT); f.set('text', text.slice(i, i + MSG_LIMIT)); f.set('link_preview_options', JSON.stringify({ is_disabled: true }));
    await call('sendMessage', f);
  }
}

// ক্যাপশন ১০০০ অক্ষরে ঢুকলে মিডিয়ার সাথেই যায়; নইলে মিডিয়ায় শুধু প্রথম লাইন (টাইটেল), পুরো লেখা আলাদা মেসেজে
async function send(method, field, blob, filename, caption, extra = {}) {
  const fits = caption.length <= CAP_LIMIT;
  const f = new FormData();
  f.set('chat_id', CHAT);
  f.set('caption', fits ? caption : caption.split('\n')[0].slice(0, CAP_LIMIT));
  for (const [k, v] of Object.entries(extra)) f.set(k, String(v));
  f.set(field, blob, filename);
  await call(method, f);
  if (!fits) await tgMessage(caption.split('\n').slice(1).join('\n').trim());
}

export const tgPhoto = (buf, caption) => send('sendPhoto', 'photo', new Blob([buf], { type: 'image/jpeg' }), 'post.jpg', caption);

export async function tgVideo(file, caption, { width, height } = {}) {
  const buf = fs.readFileSync(file);
  if (buf.length > MAX_FILE) throw new Error(`ভিডিও ${(buf.length / 1048576).toFixed(1)}MB, Telegram bot-এর সীমা ৫০MB`);
  return send('sendVideo', 'video', new Blob([buf], { type: 'video/mp4' }), 'reel.mp4', caption, { supports_streaming: 'true', ...(width ? { width, height } : {}) });
}
