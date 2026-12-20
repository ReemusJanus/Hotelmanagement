// Tabs opened before a deploy keep running the old app. Check for a newer build every
// 2 minutes and when the tab regains focus; then offer a one-tap reload (never forced,
// so an order being typed is not lost).
const SCRIPT = /\/assets\/index-[\w-]+\.js/;
let shown = false;
function current() {
  const tag = [...document.querySelectorAll('script[type="module"][src]')].find((s) => SCRIPT.test(s.src));
  return tag ? tag.src.match(SCRIPT)[0] : null;
}
async function latest() {
  const res = await fetch(`/?v=${Date.now()}`, { cache: 'no-store', credentials: 'same-origin' });
  if (!res.ok) return null;
  const match = (await res.text()).match(SCRIPT);
  return match ? match[0] : null;
}
function banner() {
  if (shown) return;
  shown = true;
  const bar = document.createElement('div');
  bar.className = 'app-update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>A new version of the app is available.</span>';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload now';
  button.addEventListener('click', () => window.location.reload());
  bar.append(button);
  document.body.append(bar);
}
export function watchForUpdates() {
  const running = current();
  if (!running) return; // dev server: no hashed bundle
  const check = () => { if (!shown && document.visibilityState === 'visible') latest().then((next) => { if (next && next !== running) banner(); }).catch(() => {}); };
  setInterval(check, 120000);
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
}
