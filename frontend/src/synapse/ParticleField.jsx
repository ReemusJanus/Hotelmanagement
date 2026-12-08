import { useEffect, useRef } from 'react';

// Ambient violet point field around the hero star. 2D canvas, paused off-screen,
// one still frame for reduced motion. Scroll (--p on the pinned section) widens it.
export default function ParticleField({ reduced }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas.getContext('2d'), section = canvas.closest('[data-sy-pin]');
    const small = matchMedia('(max-width: 760px)').matches;
    const count = small ? 900 : 2400, pts = [];
    for (let i = 0; i < count; i++) {
      const shell = Math.random() < .7, r = shell ? .18 + Math.pow(Math.random(), .6) * .55 : Math.random() * 1.1;
      const t = Math.random() * Math.PI * 2, u = Math.acos(2 * Math.random() - 1);
      pts.push({ x: r * Math.sin(u) * Math.cos(t), y: r * Math.sin(u) * Math.sin(t) * .62, z: r * Math.cos(u), s: Math.random() * 1.4 + .3, h: 255 + Math.random() * 40 });
    }
    let w = 0, h = 0, dpr = 1, frame = 0, visible = true, mx = 0, my = 0, angle = 0;
    const size = () => { dpr = Math.min(2, devicePixelRatio || 1); w = canvas.clientWidth; h = canvas.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    const draw = () => {
      const p = Number(section.style.getPropertyValue('--p')) || 0;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, scale = Math.min(w, h) * (0.95 + p * 1.6), cos = Math.cos(angle), sin = Math.sin(angle);
      for (const q of pts) {
        const x = q.x * cos - q.z * sin, z = q.x * sin + q.z * cos + 2.2, f = 1 / z;
        const px = cx + (x + mx * .04 * z) * scale * f, py = cy + (q.y + my * .03 * z) * scale * f;
        if (px < -10 || py < -10 || px > w + 10 || py > h + 10) continue;
        const a = Math.min(1, f * 1.4) * (1 - p * .7);
        ctx.fillStyle = `hsla(${q.h},85%,${72 + f * 10}%,${a * .75})`;
        const s = q.s * f * 1.6; ctx.fillRect(px, py, s, s);
      }
    };
    const loop = () => { frame = 0; if (!visible) return; angle += .0016; draw(); frame = requestAnimationFrame(loop); };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !reduced && !frame) frame = requestAnimationFrame(loop); });
    const move = e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; };
    const onResize = () => { size(); draw(); };
    size(); draw();
    addEventListener('resize', onResize);
    if (!reduced) { io.observe(canvas); addEventListener('pointermove', move, { passive: true }); }
    return () => { cancelAnimationFrame(frame); io.disconnect(); removeEventListener('pointermove', move); removeEventListener('resize', onResize); };
  }, [reduced]);
  return <canvas ref={ref} className="sy-particles" aria-hidden="true"/>;
}
