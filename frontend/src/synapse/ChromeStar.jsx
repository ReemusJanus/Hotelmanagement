import { useEffect, useRef, useState } from 'react';

// Chrome four-point star for the closing panel. three.js loads only when the panel
// nears the viewport on a capable screen; otherwise an SVG star stands in.
export default function ChromeStar({ reduced }) {
  const wrap = useRef(null), canvas = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let engine, disposed = false, started = false;
    const capable = () => !reduced && matchMedia('(min-width: 900px)').matches && !navigator.connection?.saveData;
    const io = new IntersectionObserver(async ([e]) => {
      engine?.setVisible(e.isIntersecting);
      if (!e.isIntersecting || started || !capable()) return;
      started = true;
      try {
        const { createChromeStar } = await import('./chrome-star-engine');
        if (disposed) return;
        engine = createChromeStar(canvas.current, wrap.current);
        engine.setVisible(true); setReady(true);
      } catch { setReady(false); }
    }, { rootMargin: '300px' });
    io.observe(wrap.current);
    return () => { disposed = true; io.disconnect(); engine?.dispose(); };
  }, [reduced]);
  return <div className="sy-chrome" ref={wrap} aria-hidden="true">
    <canvas ref={canvas} style={{ visibility: ready ? 'visible' : 'hidden' }}/>
    {!ready && <svg className="sy-chrome-fallback" viewBox="0 0 24 24"><defs><linearGradient id="syChrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f5f3ff"/><stop offset=".45" stopColor="#a78bfa"/><stop offset=".7" stopColor="#2e1065"/><stop offset="1" stopColor="#ddd6fe"/></linearGradient></defs><path fill="url(#syChrome)" d="M12 0C12.9 7.4 16.6 11.1 24 12 16.6 12.9 12.9 16.6 12 24 11.1 16.6 7.4 12.9 0 12 7.4 11.1 11.1 7.4 12 0Z"/></svg>}
  </div>;
}
