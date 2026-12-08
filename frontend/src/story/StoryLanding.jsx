import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, CalendarDays, UtensilsCrossed, Boxes, Wallet, Smartphone, Palette, KeyRound, Building2 } from 'lucide-react';
import AppWindow from './AppWindow';
import { questions } from '../landing/story-data';
import { useReducedMotion } from '../landing/useStoryProgress';
import './story.css';

// One Friday night, in order. Index i pairs with SCREENS[i] in AppWindow.
export const CHAPTERS = [
  null, // hero
  { time: '6:58 PM', kicker: 'Before the doors open', title: 'Know your floor before the first guest does.', body: 'Every table shows where it stands — free, booked, seated or being cleaned. Priya’s 7:30 booking is already holding Table 6, so nobody gives it away to a walk-in.' },
  { time: '7:12 PM', kicker: 'Two groups, one long table', title: 'Seat guests the way your floor really works.', body: 'Put two groups on one long table, or share a big table between strangers. Each group keeps its own order and its own bill — and seat counts are checked, so you never promise a chair you don’t have.' },
  { time: '7:20 PM', kicker: 'The order', title: 'One order. Two stations. No running back and forth.', body: 'Ravi takes round one on his phone. Biryani and naan go to the kitchen, the lime sodas go to the juice counter — on their own. More naan later? That’s round two, on the same table.' },
  { time: '7:31 PM', kicker: 'The kitchen', title: 'The pass, finally in order.', body: 'The kitchen screen shows every ticket as New, Preparing or Ready. When food is ready the waiter knows, and the hand-over is confirmed on both sides — so plates don’t sit waiting.' },
  { time: '7:46 PM', kicker: 'A phone order comes in', title: 'Parcels without paper slips.', body: 'Takeaway gets its own number and its own queue. The packing charge is added for you, and the counter sees the moment it’s packed and ready to hand over.' },
  { time: '9:05 PM', kicker: 'The bill', title: '₹1,330. Part on UPI, the rest in cash.', body: 'The waiter asks for the bill from the table; the counter settles it. Type one amount and the other fills itself in — the bill only closes when the two add up.' },
  { time: '9:05 PM', kicker: 'The receipt', title: 'A receipt that looks like your restaurant.', body: 'Your name and logo on every bill, a subtle watermark if you want one, printed on your existing thermal printer at whatever paper width it takes. Split payments print line by line.' },
  { time: '9:08 PM', kicker: 'Table 4 turns over', title: 'From paid to ready, without a shout across the hall.', body: 'Once the bill is paid the table moves to Cleaning on its own. One tap when it’s wiped down, and it’s back on the floor — for the couple waiting at the door.' },
  { time: '11:40 PM', kicker: 'Closing time', title: 'Close the day knowing exactly how it went.', body: 'Sales, payment mix, expenses and supplier dues for the day, in one place. Stock that ran low was already requested by the kitchen. Export the month to CSV for your accountant.' },
  { time: 'Saturday, 9:00 AM', kicker: 'And the next day', title: 'Same team. Same screen. Every day.', body: 'Staff check in from the mobile app. Everyone logs in with their own PIN, and each role sees only what it needs — admin, waiter, chef or juice counter.' },
];

const EXTRAS = [
  [CalendarDays, 'Table bookings', 'Date, time, guests and phone number — held on the table.'],
  [UtensilsCrossed, 'Menu & combos', 'Prices, photos, availability. Hide a dish the moment it runs out.'],
  [Boxes, 'Stock & suppliers', 'Purchases, usage, waste and what you still owe each supplier.'],
  [Wallet, 'Expenses & income', 'Daily finance and a monthly revenue report you can export.'],
  [Smartphone, 'Mobile app', 'Waiter tools and staff attendance on the phone.'],
  [Palette, 'Your look', 'Choose a theme for your screens and design your printed bill.'],
  [KeyRound, 'Separate logins', 'Hotel ID + personal PIN for staff. Nobody shares one password.'],
  [Building2, 'More than one outlet', 'Each outlet gets its own Hotel ID and keeps its own data.'],
];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Reads chapter positions once per frame; React re-renders only when the
// chapter changes. Phase (0–2) and the hero tilt go straight to the DOM.
export function useStory(root, reduced) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = root.current, chapters = [...el.querySelectorAll('[data-ch]')], stage = el.querySelector('.st-stage'), hero = chapters[0];
    let frame = 0, last = 0, intro = 1, introTarget = 1, fit = 0;
    const box = stage.querySelector('.st-fit'), win = stage.querySelector('.st-window');
    const resize = () => { const r = box.getBoundingClientRect(); fit = Math.min(r.width / win.offsetWidth, r.height / win.offsetHeight); stage.style.setProperty('--fit', fit.toFixed(4)); };
    const read = () => {
      // On phones the window is pinned on top, so a chapter starts when its text appears just below it.
      const anchor = innerWidth < 900 ? stage.getBoundingClientRect().bottom + 24 : innerHeight * .55;
      let v = 0;
      chapters.forEach((c, i) => { const r = c.getBoundingClientRect(); if (r.top <= anchor) v = i + clamp((anchor - r.top) / r.height, 0, .999); });
      const idx = Math.min(chapters.length - 1, Math.floor(v));
      stage.dataset.phase = String(Math.min(2, Math.floor((v % 1) * 3)));
      if (idx !== last) { last = idx; setActive(idx); }
      const h = hero.getBoundingClientRect();
      introTarget = reduced ? 0 : clamp(1 + h.top / (h.height * .75));
    };
    const tick = () => {
      frame = 0; read();
      intro += (introTarget - intro) * (reduced ? 1 : .14);
      if (Math.abs(introTarget - intro) < .001) intro = introTarget; else frame = requestAnimationFrame(tick);
      stage.style.setProperty('--intro', intro.toFixed(4));
    };
    const kick = () => { if (!frame) frame = requestAnimationFrame(tick); };
    const onResize = () => { resize(); kick(); };
    addEventListener('scroll', kick, { passive: true }); addEventListener('resize', onResize);
    resize(); tick();
    return () => { cancelAnimationFrame(frame); removeEventListener('scroll', kick); removeEventListener('resize', onResize); };
  }, [root, reduced]);
  return active;
}

export default function StoryLanding({ login, register }) {
  const root = useRef(null), reduced = useReducedMotion();
  const active = useStory(root, reduced);
  const jump = i => document.querySelector(`[data-ch="${i}"]`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  return <main className="st-site" ref={root} data-reduced={reduced}>
    <a className="st-skip" href="#story">Skip to content</a>
    <header className="st-nav">
      <a className="st-brand" href="#top" aria-label="Byteberrytech home"><img src="/byteberrytech-logo.svg" alt="" width="30" height="30"/><span>Byteberrytech</span></a>
      <nav aria-label="Main navigation"><a href="#story">How it works</a><a href="#features">Features</a><a href="#start">Getting started</a><a href="#faq">FAQ</a></nav>
      <div className="st-nav-actions"><button className="st-link" onClick={login}>Sign in</button><button className="st-btn st-btn-sm" onClick={register}>Get started</button></div>
    </header>

    <div className="st-story" id="story">
      <div className="st-chapters">
        <section className="st-hero" data-ch="0" id="top">
          <p className="st-overline">Restaurant operations software</p>
          <h1>Your whole restaurant, on one calm screen.</h1>
          <p className="st-lede">Tables, waiters, kitchen, juice counter, parcels and billing stay in step — so the night runs on the system, not on shouting.</p>
          <div className="st-actions"><button className="st-btn" onClick={register}>Get started <ArrowRight size={16}/></button><button className="st-btn-ghost" onClick={() => jump(1)}>See a Friday night</button></div>
          <ul className="st-facts"><li>Works in the browser</li><li>Mobile app for staff</li><li>Prints to your thermal printer</li></ul>
        </section>
        {CHAPTERS.slice(1).map((c, n) => { const i = n + 1; return <section key={i} className="st-chapter" data-ch={i} data-on={i === active} aria-labelledby={`ch-${i}`}>
          <p className="st-time"><span>{c.time}</span>{c.kicker}</p>
          <h2 id={`ch-${i}`}>{c.title}</h2>
          <p>{c.body}</p>
        </section>; })}
      </div>
      <aside className="st-stage" aria-label="Illustration of the Byteberrytech app">
        <div className="st-fit"><div className="st-window"><AppWindow active={active}/></div></div>
        <ol className="st-progress" aria-hidden="true">{CHAPTERS.map((c, i) => i ? <li key={i} data-on={i === active} data-done={i < active}/> : null)}</ol>
      </aside>
    </div>

    <section className="st-features" id="features">
      <div className="st-section-head"><h2>Also in the box</h2><p>The quieter parts that keep a restaurant running between services.</p></div>
      <ul>{EXTRAS.map(([Icon, t, d]) => <li key={t}><Icon size={20} strokeWidth={1.6}/><div><h3>{t}</h3><p>{d}</p></div></li>)}</ul>
    </section>

    <section className="st-start" id="start">
      <div className="st-section-head"><h2>Getting started</h2><p>No hardware to buy. Bring the phones and printer you already have.</p></div>
      <ol>
        <li><span>1</span><h3>Register your restaurant</h3><p>Tell us about your business and pick the modules you need.</p></li>
        <li><span>2</span><h3>We review and set you up</h3><p>Once approved you get your own Hotel ID and an admin login.</p></li>
        <li><span>3</span><h3>Add your team and menu</h3><p>Give each person a PIN, add tables and dishes — and run tonight’s service.</p></li>
      </ol>
    </section>

    <section className="st-faq" id="faq">
      <div className="st-section-head"><h2>Questions owners ask</h2></div>
      <div>{questions.map(([q, a]) => <details key={q}><summary>{q}<Plus size={18}/></summary><p>{a}</p></details>)}</div>
    </section>

    <section className="st-cta">
      <h2>Run your next Friday night on Byteberrytech.</h2>
      <p>Register today. We’ll review your details and set up your Hotel ID.</p>
      <div className="st-actions"><button className="st-btn" onClick={register}>Get started <ArrowRight size={16}/></button><button className="st-btn-ghost" onClick={login}>Sign in</button></div>
    </section>

    <footer className="st-footer">
      <a className="st-brand" href="#top"><img src="/byteberrytech-logo.svg" alt="" width="26" height="26"/><span>Byteberrytech</span></a>
      <nav aria-label="Footer"><a href="#story">How it works</a><a href="#features">Features</a><a href="#faq">FAQ</a><button onClick={login}>Sign in</button></nav>
      <small>© {new Date().getFullYear()} Byteberrytech · Made for restaurants in India</small>
    </footer>
  </main>;
}
