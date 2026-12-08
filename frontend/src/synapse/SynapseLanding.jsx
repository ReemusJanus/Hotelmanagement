import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Plus, ClipboardCheck, BadgeCheck, LayoutGrid, KeyRound, Utensils } from 'lucide-react';
import { modules, questions } from '../landing/story-data';
import StoryBlock from '../story/StoryBlock';
import { useReducedMotion } from '../landing/useStoryProgress';
import ParticleField from './ParticleField';
import ChromeStar from './ChromeStar';
import './synapse.css';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const Spark = ({ size = 16 }) => <svg className="sy-spark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C12.9 7.4 16.6 11.1 24 12 16.6 12.9 12.9 16.6 12 24 11.1 16.6 7.4 12.9 0 12 7.4 11.1 11.1 7.4 12 0Z"/></svg>;

// Pastel field per role card / module tile: violet-led, a few cool and warm accents.
const roleArt = ['#5b21b6,#a78bfa', '#1e3a8a,#93c5fd', '#7c2d12,#fdba74', '#14532d,#86efac', '#312e81,#c4b5fd', '#18181b,#e4e4e7'];
// The people from the Friday-night story, by the role they log in as.
const crew = [
  ['Admin', 'Anitha runs the counter.', 'Sees the whole floor, settles bills — split or single — and closes the day.'],
  ['Waiter', 'Ravi stays with his tables.', 'Takes each round on his phone, knows when food is ready, asks for the bill.'],
  ['Chef', 'Suresh owns the pass.', 'Tickets arrive as New, move to Preparing, and go out Ready.'],
  ['Juice counter', 'Meena has her own queue.', 'Drinks reach her station directly — never shouted from the kitchen.'],
  ['Staff', 'Everyone checks in.', 'Attendance from the mobile app, and each person has their own PIN.'],
];
// From registration to the first service, in order.
const steps = [
  [ClipboardCheck, 'Register', 'Tell us about your restaurant and choose the modules you need.'],
  [BadgeCheck, 'Get approved', 'We review your details and give you your own Hotel ID and admin login.'],
  [LayoutGrid, 'Set up the floor', 'Add your tables, menu, prices and combos — your layout, your dishes.'],
  [KeyRound, 'Give your team PINs', 'Every waiter, chef and counter person signs in with their own PIN.'],
  [Utensils, 'Run tonight’s service', 'Open the floor and let the evening play out like the story above.'],
];
const tileArt = ['#4c1d95', '#1e40af', '#9a3412', '#166534', '#6d28d9', '#334155', '#7e22ce', '#0f766e', '#a16207'];
const tilePos = [[-26, 24, 0], [30, -26, -500], [-8, 18, -900], [36, 22, -1300], [-38, 20, -1700], [6, -24, -2100], [-26, -8, -2500], [28, 4, -2900], [0, 0, -3300]];

// Scroll sets a target per pinned section; a short eased loop moves each scene
// toward it, so wheel steps glide instead of jumping. Layout is read once per
// frame (before any writes) and React only re-renders when the nav theme flips.
// A section marked data-sy-covered keeps its last viewport of scroll for the
// next section to slide over it: --p is the scene, --cover is that hand-off.
function useScrollScenes(root, reduced) {
  const [theme, setTheme] = useState('dark');
  useEffect(() => {
    const el = root.current, sections = [...el.querySelectorAll('[data-sy-pin]')], themed = [...el.querySelectorAll('[data-sy-theme]')];
    const state = sections.map(() => ({ p: 0, c: 0, tp: 0, tc: 0 }));
    let frame = 0, current = 'dark', flowCenters = [];
    const flow = el.querySelector('.sy-flow-track');
    const measure = () => { flowCenters = flow ? [...flow.children].map(c => c.offsetLeft + c.offsetWidth / 2) : []; };
    const targets = () => {
      const vh = innerHeight;
      sections.forEach((sec, i) => {
        const r = sec.getBoundingClientRect(), hold = sec.hasAttribute('data-sy-covered') ? vh : 0;
        const span = Math.max(1, r.height - vh - hold);
        state[i].tp = reduced ? .5 : clamp(-r.top / span);
        state[i].tc = reduced || !hold ? 0 : clamp((-r.top - span) / hold);
      });
      let next = 'dark';
      for (const n of themed) { const r = n.getBoundingClientRect(); if (r.top <= 40 && r.bottom > 40) next = n.dataset.syTheme; }
      if (next !== current) { current = next; setTheme(next); }
    };
    const paint = (sec, p, c) => {
      sec.style.setProperty('--p', p.toFixed(4)); sec.style.setProperty('--cover', c.toFixed(4));
      const kind = sec.dataset.syPin;
      if (kind === 'roles') sec.querySelectorAll('.sy-role-card').forEach((card, i, all) => {
        const a = (i / all.length) * Math.PI * 2 - p * Math.PI * 2 * ((all.length - 1) / all.length);
        const z = Math.cos(a), x = Math.sin(a);
        card.style.transform = `translate(-50%,-50%) translate3d(${(x * 34).toFixed(3)}vw,0,${((z - .55) * 300).toFixed(1)}px) rotateY(${(x * -38).toFixed(2)}deg)`;
        card.style.opacity = String(z > .15 ? 1 : clamp(.5 + z * .6, .1));
      });
      if (kind === 'field') sec.querySelectorAll('.sy-tile').forEach(tile => {
        const z = Number(tile.dataset.z) + p * 3700;
        tile.style.transform = `translate(-50%,-50%) translate3d(${tile.dataset.x}vw,${tile.dataset.y}vh,${z.toFixed(1)}px)`;
        tile.style.opacity = String(z > 420 ? clamp(1 - (z - 420) / 260) : clamp((z + 3300) / 1400));
      });
      if (kind === 'flow' && flow) {
        const max = Math.max(0, flow.scrollWidth - innerWidth + 64), shift = p * max, mid = innerWidth / 2;
        flow.style.transform = `translate3d(${(-shift).toFixed(1)}px,0,0)`;
        [...flow.children].forEach((card, i) => card.style.setProperty('--d', clamp(Math.abs(flowCenters[i] - shift - mid) / innerWidth).toFixed(3)));
      }
    };
    const step = () => {
      frame = 0; let moving = false;
      sections.forEach((sec, i) => {
        const s = state[i], k = reduced ? 1 : .16;
        s.p += (s.tp - s.p) * k; s.c += (s.tc - s.c) * k;
        if (Math.abs(s.tp - s.p) < .0004) s.p = s.tp; else moving = true;
        if (Math.abs(s.tc - s.c) < .0004) s.c = s.tc; else moving = true;
        paint(sec, s.p, s.c);
      });
      if (moving) frame = requestAnimationFrame(step);
    };
    const kick = () => { targets(); if (!frame) frame = requestAnimationFrame(step); };
    const resize = () => { measure(); kick(); };
    addEventListener('scroll', kick, { passive: true }); addEventListener('resize', resize);
    measure(); targets(); state.forEach(s => { s.p = s.tp; s.c = s.tc; }); step();
    return () => { cancelAnimationFrame(frame); removeEventListener('scroll', kick); removeEventListener('resize', resize); };
  }, [root, reduced]);
  return theme;
}

export default function SynapseLanding({ login, register }) {
  const root = useRef(null), reduced = useReducedMotion();
  const theme = useScrollScenes(root, reduced);
  return <main className="sy-site" ref={root} data-reduced={reduced}>
    <a className="sy-skip" href="#sy-top">Skip to content</a>
    <header className="sy-nav" data-theme={theme}>
      <a href="#sy-top" className="sy-nav-mark" aria-label="Byteberrytech home"><Spark size={15}/></a>
      <nav aria-label="Main navigation"><a href="#sy-story">The story</a><a href="#sy-roles">The crew</a><a href="#sy-field">Features</a><a href="#sy-flow">Get started</a><a href="#sy-faq">FAQ</a></nav>
      <button className="sy-nav-signin" onClick={login}>Sign in</button>
      <button className="sy-nav-cta" onClick={register}>Get started</button>
    </header>

    <section className="sy-hero" id="sy-top" data-sy-pin="hero" data-sy-covered data-sy-theme="dark">
      <div className="sy-sticky">
        <ParticleField reduced={reduced}/>
        <h1 className="sy-hero-words"><span className="sy-w1">Every table</span><span className="sy-w2">one rhythm</span></h1>
        <div className="sy-star" aria-hidden="true"><Spark size={170}/></div>
        <dl className="sy-stats">
          <div><dt>6:58 PM</dt><dd>Doors open</dd></div>
          <div><dt>9:05 PM</dt><dd>A bill split UPI + cash</dd></div>
          <div><dt>11:40 PM</dt><dd>The day, closed</dd></div>
        </dl>
        <div className="sy-hero-copy">
          <p>Byteberrytech keeps your floor, kitchen, juice counter and billing in step — from the first booking to the last receipt.</p>
          <p>Scroll down and follow one Friday night at a restaurant that runs on it.</p>
          <div><button className="sy-btn" onClick={register}>Get started <ArrowRight size={16}/></button><a className="sy-btn-ghost" href="#sy-story">Watch the night</a></div>
        </div>
        <span className="sy-scroll-hint">Scroll</span>
      </div>
    </section>

    <StoryBlock reduced={reduced}/>

    <section className="sy-roles" id="sy-roles" data-sy-pin="roles" data-sy-covered data-sy-theme="dark">
      <div className="sy-sticky">
        <span className="sy-eyebrow">The people behind Friday night</span>
        <div className="sy-role-stage"><h2 className="sy-giant">Meet Friday’s crew</h2>{crew.map(([name, title, copy], i) => <article className="sy-role-card" key={name} style={{ '--art': `linear-gradient(160deg,${roleArt[i]})` }}>
          <header><span>{String(i + 1).padStart(2, '0')}</span><small>byteberrytech</small></header>
          <div><span className="sy-chip">{name}</span><h3>{title}</h3><p>{copy}</p></div>
        </article>)}</div>
        <button className="sy-btn sy-btn-dark" onClick={register}>Give your team their screens <ArrowRight size={16}/></button>
      </div>
    </section>

    <section className="sy-field" id="sy-field" data-sy-pin="field" data-sy-theme="dark">
      <div className="sy-sticky">
        <div className="sy-field-title"><span className="sy-eyebrow">Between services</span><h2>Everything else<br/><em>in the box.</em></h2></div>
        <div className="sy-field-space">{modules.map(([group, title, copy], i) => <article key={title} className="sy-tile" data-x={tilePos[i][0]} data-y={tilePos[i][1]} data-z={tilePos[i][2]} style={{ '--tone': tileArt[i] }}>
          <small>{group}</small><h3>{title}</h3><p>{copy}</p>
        </article>)}</div>
      </div>
    </section>

    <section className="sy-flow" id="sy-flow" data-sy-pin="flow" data-sy-theme="dark">
      <div className="sy-sticky">
        <div className="sy-flow-head"><span className="sy-eyebrow">Your first Friday night</span><h2>From sign-up<br/><em>to your first service.</em></h2></div>
        <div className="sy-flow-track">{steps.map(([Icon, title, copy], i) => <article className="sy-flow-card" key={title} style={{ '--hue': `${268 - i * 22}deg` }}>
          <header><span className="sy-num">Step {i + 1}</span><Icon size={16}/></header>
          <div className="sy-flow-orb" aria-hidden="true"/>
          <h3>{title}</h3><p>{copy}</p>
        </article>)}</div>
      </div>
    </section>

    <section className="sy-faq" id="sy-faq" data-sy-theme="dark">
      <div><span className="sy-eyebrow">A little clarity</span><h2>Real capabilities.<br/><em>Clear expectations.</em></h2></div>
      <div className="sy-questions">{questions.map(([q, a]) => <details key={q}><summary>{q}<Plus size={18}/></summary><p>{a}</p></details>)}</div>
    </section>

    <section className="sy-cta-wrap" data-sy-theme="dark">
      <div className="sy-cta" data-sy-theme="dark">
        <div className="sy-cta-copy">
          <h2>Your next<br/>Friday night,<br/><em>on Byteberrytech</em></h2>
          <p>Tables, kitchen, juice counter, parcels and billing in step — and every person on your team with the one screen they need.</p>
          <button className="sy-btn" onClick={register}>Get started <ArrowRight size={16}/></button>
          <small>Register your business · Approved setup with your own Hotel ID</small>
        </div>
        <ChromeStar reduced={reduced}/>
      </div>
      <footer className="sy-footer">
        <div className="sy-footer-brand"><Spark size={26}/><strong>Byteberrytech</strong><span>Hospitality, connected.</span></div>
        <nav aria-label="Footer"><div><b>Product</b><a href="#sy-field">Workspace</a><a href="#sy-flow">Service flow</a><a href="#sy-roles">Roles</a></div><div><b>Account</b><button onClick={login}>Sign in</button><button onClick={register}>Register</button></div><div><b>Help</b><a href="#sy-faq">Questions</a></div></nav>
        <div className="sy-footer-base"><span>© {new Date().getFullYear()} Byteberrytech</span><span>Built for the people behind every service <ArrowUpRight size={13}/></span></div>
      </footer>
    </section>
  </main>;
}
