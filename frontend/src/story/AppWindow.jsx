import { LayoutGrid, ClipboardList, ChefHat, Package, ReceiptText, ChartColumn, Users, CupSoda, Check, Clock3, Printer, Smartphone } from 'lucide-react';

// A drawn replica of the product, not a screenshot: one window, one sidebar,
// and the main panel changes with the story. Sample data only.
const NAV = [['floor', 'Floor', LayoutGrid], ['orders', 'Orders', ClipboardList], ['kitchen', 'Kitchen', ChefHat], ['parcels', 'Parcels', Package], ['billing', 'Billing', ReceiptText], ['reports', 'Reports', ChartColumn], ['staff', 'Staff', Users]];

const TABLES = [
  ['T1', 2, 'free'], ['T2', 4, 'seated', '2 guests · 38m'], ['T3', 2, 'free'], ['T4', 6, 'focus'],
  ['T5', 4, 'seated', '4 guests · 12m'], ['T6', 4, 'booked', 'Priya · 7:30'], ['T7', 2, 'cleaning'], ['T8', 8, 'free'],
  ['T9', 4, 'seated', '3 guests · 51m'], ['T10', 2, 'free'], ['T11', 4, 'booked', 'Arun · 8:15'], ['T12', 6, 'free'],
];
const LABEL = { free: 'Available', seated: 'Occupied', booked: 'Reserved', cleaning: 'Cleaning' };

function Floor({ variant }) {
  // variant: 'open' (before service), 'turn' (table 4 paid → cleaning → available)
  return <div className="aw-floor">
    <header className="aw-head"><div><h4>Main hall</h4><span>12 tables · {variant === 'open' ? '2 bookings tonight' : '5 occupied'}</span></div>
      <div className="aw-legend"><i className="free"/>Available<i className="seated"/>Occupied<i className="booked"/>Reserved<i className="cleaning"/>Cleaning</div></header>
    <div className="aw-tables">{TABLES.map(([id, seats, state, note]) => {
      let s = state, n = note;
      if (variant === 'open') { if (state === 'seated' || state === 'cleaning') s = 'free'; if (id === 'T4') s = 'free'; n = s === 'booked' ? note : undefined; }
      if (variant === 'turn' && id === 'T6') { s = 'seated'; n = 'Priya · 4 guests'; }
      if (variant === 'turn' && id === 'T11') { s = 'seated'; n = 'Arun · 4 guests'; }
      const turn = variant === 'turn' && id === 'T4';
      return <div key={id} className={`aw-table ${turn ? 'turn' : s}`} data-seats={seats}>
        <b>{id}</b><small>{seats} seats</small>
        {turn ? <span className="aw-turn"><em className="p0">Paid · ₹1,330</em><em className="p1">Cleaning</em><em className="p2">Available</em></span>
          : <span>{n || LABEL[s] || 'Available'}</span>}
      </div>;
    })}</div>
  </div>;
}

function SharedTable() {
  return <div className="aw-shared">
    <header className="aw-head"><div><h4>Table 4 · long table</h4><span>6 seats</span></div><span className="aw-pill">Shared</span></header>
    <div className="aw-seatbar"><span>Seats in use</span><div>{Array.from({ length: 6 }, (_, i) => <i key={i} className={i < 3 ? 'a' : i < 5 ? 'b' : ''}/>)}</div><b><em className="p0">3</em><em className="p12">5</em> / 6</b></div>
    <div className="aw-groups">
      <article className="g-a"><header><b>Group A</b><span>Menon family</span></header><p>3 guests · seated 7:12 PM</p><footer>Own order · own bill</footer></article>
      <article className="g-b"><header><b>Group B</b><span>Walk-in</span></header><p>2 guests · seated 7:14 PM</p><footer>Own order · own bill</footer></article>
    </div>
    <p className="aw-note"><Check size={13}/> A 7th guest can’t be seated here — the table only has 6 chairs.</p>
  </div>;
}

const ROUND = [['Chicken Biryani', 2, 'k', 280], ['Paneer Tikka', 1, 'k', 220], ['Butter Naan', 4, 'k', 45], ['Fresh Lime Soda', 2, 'j', 70], ['Watermelon Juice', 1, 'j', 90]];
function Order() {
  return <div className="aw-order">
    <section className="aw-menu"><header className="aw-head"><div><h4>Table 4 · Group A</h4><span>Round 1 · taken by Ravi</span></div></header>
      <ul>{ROUND.map(([name, q, st, price]) => <li key={name}><span className={`dot ${st}`}/>{name}<b>×{q}</b><em>₹{q * price}</em></li>)}</ul>
      <button className="aw-send"><span className="p0">Send round 1</span><span className="p12"><Check size={14}/> Sent · 7:20 PM</span></button></section>
    <section className="aw-route">
      <div className="aw-ticket k"><header><ChefHat size={15}/> Kitchen</header><p>2 Chicken Biryani<br/>1 Paneer Tikka<br/>4 Butter Naan</p></div>
      <div className="aw-ticket j"><header><CupSoda size={15}/> Juice counter</header><p>2 Fresh Lime Soda<br/>1 Watermelon Juice</p></div>
    </section>
  </div>;
}

function Kitchen() {
  const col = (title, cls, children) => <div className={`aw-col ${cls}`}><h5>{title}</h5>{children}</div>;
  return <div className="aw-kitchen">
    <header className="aw-head"><div><h4>Kitchen</h4><span>5 open tickets</span></div><span className="aw-pill"><Clock3 size={12}/> avg 14 min</span></header>
    <div className="aw-cols">
      {col('New', 'new', <><div className="aw-kot">T9 · R2<small>2 Parotta, 1 Chicken 65</small></div></>)}
      {col('Preparing', 'prep', <><div className="aw-kot">T5 · R1<small>Veg Meals ×4</small></div></>)}
      {col('Ready', 'ready', <><div className="aw-kot">T2 · R3<small>Filter Coffee ×2</small></div></>)}
      <div className="aw-kot moving">T4 · R1<small>2 Biryani, Paneer Tikka, 4 Naan</small><span><em className="p0">New</em><em className="p1">Preparing · Chef Suresh</em><em className="p2">Ready · Ravi notified</em></span></div>
    </div>
  </div>;
}

function Parcel() {
  return <div className="aw-parcel">
    <header className="aw-head"><div><h4>Parcel #1042</h4><span>Phone order · Karthik</span></div><span className="aw-pill">Takeaway</span></header>
    <div className="aw-bill-lines"><span>Mutton Biryani ×2<b>₹640</b></span><span>Chicken 65 ×1<b>₹240</b></span><span className="muted">Packing charge<b>₹30</b></span><span className="total">Total<b>₹910</b></span></div>
    <ol className="aw-steps"><li className="s0">Received</li><li className="s1">Packed</li><li className="s2">Ready for pickup</li></ol>
  </div>;
}

function Bill() {
  return <div className="aw-billpay">
    <header className="aw-head"><div><h4>Bill · Table 4, Group A</h4><span>Requested by Ravi · 9:04 PM</span></div></header>
    <div className="aw-bill-lines"><span>Round 1 · 10 items<b>₹1,190</b></span><span>Round 2 · 2 Gulab Jamun<b>₹140</b></span><span className="total">Total<b>₹1,330</b></span></div>
    <div className="aw-split"><h5>Split payment</h5>
      <label><span>UPI</span><b><em className="p0">₹ —</em><em className="p12">₹800</em></b></label>
      <label><span>Cash</span><b><em className="p0">₹ —</em><em className="p12">₹530</em></b></label>
      <div className="aw-split-state"><em className="p0">Enter one amount — the other fills in</em><em className="p1">Adds up to ₹1,330</em><em className="p2"><Check size={14}/> Settled · 9:05 PM</em></div>
    </div>
  </div>;
}

function Receipt() {
  return <div className="aw-receipt-wrap">
    <div className="aw-printer"><Printer size={16}/> Counter printer · 80 mm</div>
    <div className="aw-paper">
      <span className="aw-mono">HA</span>
      <b>HOTEL ANNAPOORNA</b><small>Anna Nagar, Chennai</small>
      <hr/><span>Table 4 · Bill #2219<i>9:05 PM</i></span><hr/>
      <span>Chicken Biryani ×2<i>560</i></span><span>Paneer Tikka ×1<i>220</i></span><span>Butter Naan ×4<i>180</i></span><span>Lime Soda ×2<i>140</i></span><span>Watermelon ×1<i>90</i></span><span>Gulab Jamun ×2<i>140</i></span>
      <hr/><span className="t">TOTAL<i>₹1,330</i></span><span>Paid · UPI<i>800</i></span><span>Paid · Cash<i>530</i></span><hr/><small>Thank you — see you soon</small>
    </div>
  </div>;
}

function Close() {
  const bars = [38, 52, 47, 61, 58, 83, 92];
  return <div className="aw-close">
    <header className="aw-head"><div><h4>Friday · day close</h4><span>Sample figures</span></div><span className="aw-pill">Export CSV</span></header>
    <div className="aw-kpis"><div><span>Sales</span><b>₹48,260</b></div><div><span>Paid bills</span><b>132</b></div><div><span>Expenses</span><b>₹9,140</b></div></div>
    <div className="aw-close-grid">
      <div className="aw-week"><h5>This week</h5><div>{bars.map((h, i) => <i key={i} style={{ '--h': `${h}%` }}/>)}</div><p>Mon<span>Fri</span></p></div>
      <div className="aw-mix"><h5>Payment mix</h5><div className="bar"><i style={{ '--w': '54%' }}/><i style={{ '--w': '31%' }}/><i style={{ '--w': '15%' }}/></div><p><span>UPI 54%</span><span>Cash 31%</span><span>Card 15%</span></p>
        <div className="aw-alert">Limes running low — kitchen request raised</div></div>
    </div>
  </div>;
}

function Staff() {
  const rows = [['Ravi', 'Waiter', '8:52 AM'], ['Suresh', 'Chef', '8:40 AM'], ['Meena', 'Juice counter', '9:01 AM'], ['Anitha', 'Admin', '8:30 AM']];
  return <div className="aw-staff">
    <header className="aw-head"><div><h4>Saturday · staff</h4><span>Checked in from the mobile app</span></div><span className="aw-pill"><Smartphone size={12}/> Mobile</span></header>
    <ul>{rows.map(([n, r, t]) => <li key={n}><span className="av">{n[0]}</span><div><b>{n}</b><small>{r} · own PIN</small></div><em>In · {t}</em></li>)}</ul>
  </div>;
}

export const SCREENS = [
  { nav: 'floor', time: '6:58 PM', node: <Floor variant="open"/> },
  { nav: 'floor', time: '6:58 PM', node: <Floor variant="open"/> },
  { nav: 'floor', time: '7:12 PM', node: <SharedTable/> },
  { nav: 'orders', time: '7:20 PM', node: <Order/> },
  { nav: 'kitchen', time: '7:31 PM', node: <Kitchen/> },
  { nav: 'parcels', time: '7:46 PM', node: <Parcel/> },
  { nav: 'billing', time: '9:05 PM', node: <Bill/> },
  { nav: 'billing', time: '9:05 PM', node: <Receipt/> },
  { nav: 'floor', time: '9:08 PM', node: <Floor variant="turn"/> },
  { nav: 'reports', time: '11:40 PM', node: <Close/> },
  { nav: 'staff', time: '9:00 AM', node: <Staff/> },
];

export default function AppWindow({ active }) {
  const nav = SCREENS[active].nav;
  return <div className="aw" aria-hidden="true">
    <div className="aw-bar"><span className="aw-dots"><i/><i/><i/></span><img src="/byteberrytech-logo.svg" alt="" width="18" height="18"/><b>Hotel Annapoorna</b><span className="aw-sample">sample data</span><span className="aw-clock">{SCREENS[active].time}</span><span className="aw-user">A</span></div>
    <div className="aw-body">
      <nav className="aw-side">{NAV.map(([id, label, Icon]) => <span key={id} className={id === nav ? 'on' : ''}><Icon size={16}/><em>{label}</em></span>)}</nav>
      <div className="aw-main">{SCREENS.map((s, i) => <div key={i} className="aw-screen" data-on={i === active}>{s.node}</div>)}</div>
    </div>
  </div>;
}
