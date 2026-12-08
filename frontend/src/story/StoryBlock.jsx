import { useRef } from 'react';
import AppWindow from './AppWindow';
import { CHAPTERS, useStory } from './StoryLanding';
import './story.css';

// The Friday-night story as a section of the Synapse page: chapters scroll on
// the left while one pinned app window follows along on the right.
export default function StoryBlock({ reduced }) {
  const root = useRef(null);
  const active = useStory(root, reduced);
  return <section className="st-site sy-story-sheet" id="sy-story" ref={root} data-sy-theme="dark" aria-label="One Friday night with Byteberrytech">
    <div className="st-story">
      <div className="st-chapters">
        <div className="st-hero st-intro" data-ch="0">
          <p className="st-overline">One Friday night</p>
          <h2>Follow a real service at Hotel Annapoorna — and watch the app keep up.</h2>
          <p className="st-lede">From the first booking at 6:58 PM to the last receipt, every step below is something Byteberrytech does today.</p>
        </div>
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
  </section>;
}
