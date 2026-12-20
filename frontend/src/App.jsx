import BillReceipt from './ThermalReceipt';
import {openPrinter} from './thermal-print.mjs';
import {isJuiceItem} from './production-routing.js';
import { createPortal } from "react-dom";
import LandingStory from "./synapse/SynapseLanding";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  Menu as MenuIcon,
  UtensilsCrossed,
  ChefHat,
  Armchair,
  Package,
  ReceiptText,
  Users,
  LogOut,
  Bell,
  Search,
  Clock3,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Minus,
  X,
  ArrowRight,
  CalendarDays,
  Settings,
  TrendingUp,
  CreditCard,
  Banknote,
  Printer,
  Trash2,
  Building2,
  Wallet,
  ArrowDownUp,
  Boxes,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Gauge,
  PieChart,
  CupSoda,
  CircleAlert,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Pencil,
  Split,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
  ArrowLeft,
  SlidersHorizontal,
} from "lucide-react";
import "./signin.css";
import { api, apiForm, resolvePortalLogin, masterLogin, submitCompanyRegistration, getOnboardingStatus, completeCompanyRegistration, saveReport, persistSession, clearPersistedSession, restorePersistedSession, tokenExpiry } from "./api";
import AttendancePanel from "./AttendancePanel";
import { AdminDashboard, StationDashboard } from "./Dashboard";
import { TemplateProvider, useTemplate } from "./templates/TemplateProvider";
import { shellLayouts } from "./templates/layouts";
import { DataTable, SearchField, WorkspaceSkeleton, useNow, usePreference } from "./ui";
import { ApprovalQueue, AssignTemplate, ConsoleSearch, MasterAppearance, MasterDashboard, TenantAudit, TenantDirectory, TenantTemplates } from "./master/Console";
import { resolveTemplate } from "./templates/registry.js";

const money = (n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n || 0);
const exportCsv = (name, rows) => {
  const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`,
    csv = rows.map((row) => row.map(escape).join(",")).join("\n"),
    blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
    link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  saveReport(name,"\ufeff"+csv).catch(error=>console.error("Report storage failed",error));
};
const elapsed = (iso) =>
  `${Math.max(1, Math.floor((Date.now() - new Date(iso)) / 60000))} min`;
function useLiveUpdates(enabled, database, onChange) {
  useEffect(() => {
    if (!enabled || !database) return;
    let socket, retryTimer, refreshTimer, stopped = false, retries = 0, opened = false;
    const scheduleRefresh = (message) => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => onChange(message), 80);
    };
    const connect = () => {
      clearTimeout(retryTimer);
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const token = sessionStorage.getItem("knockout-access-token") || "";
      const current = new WebSocket(`${protocol}//${location.host}/ws?database=${encodeURIComponent(database)}&token=${encodeURIComponent(token)}`);
      socket = current;
      current.onopen = () => {
        retries = 0;
        // After a drop (sleep, Wi-Fi, server restart), fetch whatever changed while disconnected.
        if (opened) scheduleRefresh();
        opened = true;
      };
      current.onmessage = (event) => {
        try { const message = JSON.parse(event.data); if (message.type === "state.changed") scheduleRefresh(message); } catch {}
      };
      current.onclose = () => {
        if (!stopped && socket === current) retryTimer = setTimeout(connect, Math.min(1000 * 2 ** retries++, 15000));
      };
    };
    // A sleeping tablet can keep a dead socket that never reports closing: replace it and catch up.
    const revive = () => {
      if (stopped || document.visibilityState === "hidden") return;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) { retries = 0; connect(); }
      scheduleRefresh();
    };
    const onVisible = () => { if (document.visibilityState === "visible") revive(); };
    connect();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", revive);
    window.addEventListener("online", revive);
    // Safety net while the screen is on: new orders show within 15 s even if live messages are lost.
    const fallback = setInterval(() => { if (document.visibilityState !== "hidden") { if (socket?.readyState !== WebSocket.OPEN && socket?.readyState !== WebSocket.CONNECTING) { retries = 0; connect(); } onChange(); } }, 15000);
    return () => {
      stopped = true; clearTimeout(retryTimer); clearTimeout(refreshTimer); clearInterval(fallback);
      document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", revive); window.removeEventListener("online", revive);
      socket?.close();
    };
  }, [enabled, database, onChange]);
}
const AppearancePanel = lazy(() => import("./templates/AppearancePanel"));
const TemplateManager = lazy(() => import("./templates/TemplateManager"));
const TemplatePreview = lazy(() => import("./templates/TemplatePreview"));
export default function App() {
  if (location.pathname === "/template-preview") return <Suspense fallback={null}><TemplatePreview Shell={Shell} Tables={TableCard} Ticket={KitchenTicket}/></Suspense>;
  const portalRole = import.meta.env.VITE_PORTAL_ROLE || "admin";
  return portalRole === "superadmin" ? (
    <SuperAdminApp />
  ) : (
    <CompanyApp portalRole={portalRole} />
  );
}
function CompanyApp() {
  const [user, setUser] = useState(() => {
    restorePersistedSession();
    try {
      return JSON.parse(
        sessionStorage.getItem("knockout-portal-user") || "null",
      );
    } catch {
      return null;
    }
  });
  const [data, setData] = useState(null),
    [notice, setNotice] = useState(""), [dataError,setDataError]=useState("");
  const requestVersion=useRef(0),account=useRef(user);
  account.current=user;
  const refresh = useCallback(async () => {
    const identity=account.current, version=++requestVersion.current;
    if(!identity)return;
    try {
      const [state,session]=await Promise.all([api('/state'),api('/session')]);
      if(version!==requestVersion.current || account.current?.companyDatabase!==identity.companyDatabase)return;
      if(state.companyDatabase!==identity.companyDatabase)throw new Error('Tenant identity mismatch. Sign in again.');
      setData(state);setDataError('');
      setUser(current=>{if(!current)return current;const updated={...current,modules:session.modules,template:session.template??null,templateNotice:session.templateNotice??null};sessionStorage.setItem('knockout-portal-user',JSON.stringify(updated));return updated});
    } catch(error) {
      if(version===requestVersion.current && account.current?.companyDatabase===identity.companyDatabase)setDataError(error.message);
    }
  }, []);
  useEffect(() => {
    if (user && !["superadmin","applicant"].includes(user.role)) {
      refresh();
    }
  }, [user?.id, user?.role, refresh]);
  const handleLiveChange = useCallback((message) => {
    if(message?.action === "staff_requested" && user?.role === "admin")toast("New staff request · review Pending Approvals in Staff Management");
    if(message?.action === "staff_reviewed" && user?.role === "chef" && Number(message.requestedBy)===Number(user.id))toast(`Your staff request was ${message.decision}`);
    if (message?.action === "item_unavailable") {
      const loc = message.tableNumber ? `Table ${message.tableNumber}` : (message.orderType === "parcel" ? `Parcel #${message.orderId}` : `Order #${message.orderId}`);
      toast(`⚠️ Kitchen Alert · ${loc}: "${message.itemName}" is Out of Stock / Not Available!`);
    }
    if (message?.resource === "company.template-request" && user?.role === "admin") toast(`Your template request was ${message.decision}`);
    if (message?.resource === "company.template") toast("Your workspace design was updated");
    if (message?.resource === "company.modules" && message.modules) {
      setUser((current) => {
        if (!current) return current;
        const updated = {...current, modules: message.modules};
        sessionStorage.setItem("knockout-portal-user", JSON.stringify(updated));
        return updated;
      });
      if ((user?.role === "chef" && message.modules.kitchen === false) || (user?.role === "juicer" && message.modules.juicer === false)) {
        window.dispatchEvent(new CustomEvent("knockout:session-revoked", {detail:{message:"This portal was disabled by Byteberrytech Master."}}));
        return;
      }
    }
    refresh();
  }, [refresh, user?.role, user?.id]);
  useLiveUpdates(Boolean(user && !["superadmin","applicant"].includes(user.role)), user?.companyDatabase || "knockout", handleLiveChange);
  const login = (u) => {
    requestVersion.current++;account.current=u;setData(null);setDataError("");
    if(u.companyDatabase)localStorage.setItem("knockout-company-db", u.companyDatabase);
    localStorage.setItem("knockout-portal-role", u.role);
    sessionStorage.setItem("knockout-portal-user", JSON.stringify(u));
    setUser(u);
  };
  const logout = () => {
    requestVersion.current++;account.current=null;setDataError("");
    sessionStorage.removeItem("knockout-portal-user");
    sessionStorage.removeItem("knockout-access-token");
    clearPersistedSession();
    orderDrafts.clear();
    setUser(null);
    setData(null);
  };
  useEffect(() => {
    const revoke = (event) => {
      logout();
      setNotice(event.detail?.message || "Your company access has been disabled.");
    };
    window.addEventListener("knockout:session-revoked", revoke);
    return () => window.removeEventListener("knockout:session-revoked", revoke);
  }, []);
  // Keep the login for its 6 hours (across tab/browser restarts), then sign out on the dot.
  useEffect(() => {
    if (!user || ["superadmin", "applicant"].includes(user.role)) return;
    persistSession(user);
    const expiresAt = tokenExpiry(sessionStorage.getItem("knockout-access-token"));
    if (!expiresAt) return;
    const expire = () => window.dispatchEvent(new CustomEvent("knockout:session-revoked", { detail: { message: "Your 6-hour login has ended. Please sign in again." } }));
    const check = () => { if (Date.now() >= expiresAt) expire(); };
    // Timers sleep with a locked tablet, so re-check whenever the screen comes back.
    const timer = setTimeout(expire, Math.min(Math.max(expiresAt - Date.now(), 0), 2147000000));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [user]);
  useEffect(() => {
    const updateProfile = (event) => setUser(event.detail);
    window.addEventListener("knockout:profile-updated", updateProfile);
    return () => window.removeEventListener("knockout:profile-updated", updateProfile);
  }, []);
  const [noticeTone,setNoticeTone]=useState("success"),noticeTimer=useRef(null);
  const toast = useCallback((m, tone = "success") => {
    clearTimeout(noticeTimer.current);
    setNoticeTone(tone);
    setNotice(m);
    noticeTimer.current = setTimeout(() => setNotice(""), tone === "error" ? 6000 : 3200);
  }, []);
  if (!user) return <Login onLogin={login} notice={notice} />;
  if (user.role === "applicant") return <ApplicantOnboarding user={user} logout={logout}/>;
  if (user.role === "superadmin")
    return <SuperAdminApp authenticatedUser={user} onLogout={logout} />;
  const skeleton = <WorkspaceSkeleton label="Opening your portal…" neutral={user.template === undefined}/>;
  if (!data && !dataError) return user.template === undefined ? skeleton : <TemplateProvider tenant={user.companyDatabase} config={user.template} pending={<WorkspaceSkeleton label="Opening your portal…" neutral/>}>{skeleton}</TemplateProvider>;
  if (!data)
    return (
      <div className="loading">
        <span className="logo">B</span>
        <p role={dataError?"alert":"status"}>{dataError?`Unable to load company data: ${dataError}`:"Opening your portal…"}</p>
        {dataError?<button className="primary" onClick={refresh}>Retry</button>:null}
      </div>
    );
  return (
    <TemplateProvider tenant={user.companyDatabase} config={user.template ?? null} pending={<WorkspaceSkeleton label="Opening your portal…" neutral/>}>
      {dataError?<div role="alert" className="dashboard-data-error">Unable to refresh company data: {dataError}. Showing the last successful update. <button onClick={refresh}>Retry</button></div>:null}
      {user.role === "admin" ? (
        <Admin
          data={data}
          refresh={refresh}
          user={user}
          logout={logout}
          toast={toast}
        />
      ) : user.role === "waiter" ? (
        <Waiter
          data={data}
          refresh={refresh}
          user={user}
          logout={logout}
          toast={toast}
        />
      ) : user.role === "chef" ? (
        <Chef
          data={data}
          refresh={refresh}
          user={user}
          logout={logout}
          toast={toast}
        />
      ) : (
        <Juicer data={data} refresh={refresh} user={user} logout={logout} toast={toast} />
      )}
      <Toast notice={notice} tone={noticeTone}/>
      <ConfirmHost/>
    </TemplateProvider>
  );
}

function PublicLanding(props) { return <LandingStory {...props}/>; }

function Login({ onLogin, notice = "" }) {
  // After a sign-out with a reason (e.g. the 6-hour login ended), open the sign-in form and show why.
  const routeFromPath = () => notice ? "login" : location.pathname.startsWith("/login") ? "login" : location.pathname === "/register" ? "register" : "landing";
  const accessFromPath = () => location.pathname === "/login/super-admin" ? "master" : "hotel";
  const [mode,setMode]=useState(routeFromPath),[access,setAccess]=useState(accessFromPath),[hotelId,setHotelId]=useState(""),[pin, setPin] = useState(""),
    [error, setError] = useState(notice),
    [busy, setBusy] = useState(false),
    [verified, setVerified] = useState(false),
    [username, setUsername] = useState(""), [password, setPassword] = useState(""), [showPassword, setShowPassword] = useState(false),
    input = useRef(null), loginPage = useRef(null), pinRow = useRef(null), hotelInput = useRef(null), autoJumped = useRef(0);
  const applicant = access === "applicant";
  useEffect(() => {
    if (mode !== "login") return;
    const viewport = window.visualViewport;
    let frame, originalScroll = null;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const page = loginPage.current;
        if (!page) return;
        const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
        page.style.setProperty('--login-keyboard-inset', `${inset}px`);
        if (inset > 100 && originalScroll === null) originalScroll = window.scrollY;
        if (inset < 50 && originalScroll !== null) {
          window.scrollTo({top:originalScroll, behavior:'instant'});
          originalScroll = null;
        }
        const active = document.activeElement;
        if (!page.contains(active) || active.tagName !== 'INPUT') return;
        const target = active === input.current ? pinRow.current : active;
        const rect = target?.getBoundingClientRect();
        if (!rect) return;
        const top = (viewport?.offsetTop || 0) + 16;
        const bottom = (viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - 24;
        const delta = rect.bottom > bottom ? rect.bottom - bottom : rect.top < top ? rect.top - top : 0;
        if (delta) window.scrollBy({top:delta, behavior:'instant'});
      });
    };
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
    };
  }, [mode]);
  useEffect(() => {
    const update = () => { setMode(routeFromPath()); setAccess(accessFromPath()); setError(""); };
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  useEffect(() => {
    if (access === "master" || busy) return;
    if ((applicant ? pin.length === 6 : hotelId.length === 4 && pin.length === 6)) { const timer = setTimeout(() => submit(), 450); return () => clearTimeout(timer); }
  }, [hotelId, pin, access]);
  function finishLogin(user) {
    setVerified(true);
    setTimeout(() => { history.replaceState({}, "", "/"); onLogin(user); }, 500);
  }
  async function submit(e) {
    e?.preventDefault();
    if (busy || pin.length !== 6 || (!applicant && hotelId.length !== 4)) return;
    setBusy(true);
    setError("");
    try {
      finishLogin(await resolvePortalLogin(applicant ? "" : hotelId, pin));
    } catch (e) {
      setError(e.message);
      setPin("");
      setTimeout(() => input.current?.focus(), 100);
    } finally {
      setBusy(false);
    }
  }
  async function submitMaster(e) {
    e.preventDefault();
    if (busy || !username.trim() || !password) return;
    setBusy(true);
    setError("");
    try {
      finishLogin(await masterLogin(username.trim(), password));
    } catch (e) {
      setError(e.message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  }
  function switchAccess(next) {
    history.pushState({}, "", next === "master" ? "/login/super-admin" : "/login");
    setAccess(next); setError(""); setPin(""); setPassword("");
    setTimeout(() => (next === "hotel" ? hotelInput.current : next === "applicant" ? input.current : null)?.focus(), 60);
  }
  function navigate(next) {
    const path = next === "login" ? "/login" : next === "register" ? "/register" : "/";
    history.pushState({}, "", path);
    setMode(next);
    setAccess("hotel");
  }
  if(mode==="landing")return <PublicLanding login={()=>navigate("login")} register={()=>navigate("register")}/>;
  if(mode==="register")return <PublicCompanyRegistration back={()=>navigate("landing")}/>;
  const pinBoxes = (
    <div ref={pinRow} className="web-otp-grid six-digit signin-pin" onClick={() => input.current?.focus()}>
      {[0, 1, 2, 3, 4, 5].map((_, index) => (
        <span key={index} className={`${pin.length === index ? "active" : ""} ${pin.length > index ? "filled" : ""}`}>
          <b>{pin[index] ? "•" : ""}</b>
          {pin.length === index && !verified ? <u /> : null}
        </span>
      ))}
      <input ref={input} className="web-otp-input" aria-label="Six-digit access PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} onKeyDown={(e) => { if (e.key === "Tab" && !e.shiftKey && !pin && Date.now() - autoJumped.current < 2000) { e.preventDefault(); autoJumped.current = 0; } }} inputMode="numeric" autoComplete="one-time-code" maxLength="6" autoFocus={applicant} />
    </div>
  );
  return (
    <main ref={loginPage} className={`web-auth otp-entry signin-premium ${access === "master" ? "is-master" : ""}`}>
      <div className="signin-shell">
        <aside className="signin-aside" aria-hidden="true">
          <div className="signin-brand"><span className="signin-logo">B</span><div><b>Byteberrytech</b><small>Hospitality OS</small></div></div>
          <div className="signin-pitch">
            <h2>Every table, kitchen and bill — in one calm place.</h2>
            <ul>
              <li><UtensilsCrossed size={17} /> Live table sessions &amp; shared tables</li>
              <li><ChefHat size={17} /> Kitchen and juice station in real time</li>
              <li><ReceiptText size={17} /> Premium thermal bills, split payments</li>
            </ul>
          </div>
          <small className="signin-foot"><ShieldCheck size={14} /> Encrypted session · Each hotel's data kept separate</small>
        </aside>
        <section className={`signin-card ${verified ? "verified" : ""}`}>
          <header className="signin-mobile-brand"><span className="signin-logo">B</span><b>Byteberrytech</b></header>
          {verified ? (
            <div className="signin-verified"><CheckCircle2 size={44} /><h1>Access verified</h1><p>Opening your workspace…</p></div>
          ) : access === "master" ? (
            <form className="signin-form" onSubmit={submitMaster}>
              <span className="signin-badge master"><ShieldCheck size={14} /> SUPER ADMIN CONSOLE</span>
              <h1>Super Admin sign in</h1>
              <p>Use your console username and password. Hotel PINs don't work here.</p>
              <label className="signin-field"><span>Username</span><div><UserRound size={18} /><input className="signin-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" autoFocus maxLength="80" placeholder="your.username" /></div></label>
              <label className="signin-field"><span>Password</span><div><LockKeyhole size={18} /><input className="signin-input" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength="200" placeholder="••••••••••••" /><button type="button" className="signin-eye" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
              {error ? <div className="web-otp-error" role="alert">{error}</div> : null}
              <button className="signin-primary" disabled={busy || !username.trim() || !password}>{busy ? "Signing in…" : <>Sign in to console <ArrowRight size={17} /></>}</button>
              <button type="button" className="signin-back" onClick={() => switchAccess("hotel")}><ArrowLeft size={15} /> Back to hotel staff sign in</button>
            </form>
          ) : (
            <form className="signin-form" onSubmit={submit}>
              <span className="signin-badge">{applicant ? "NEW HOTEL REGISTRATION" : "HOTEL STAFF SIGN IN"}</span>
              <h1>{applicant ? "Continue registration" : "Welcome back"}</h1>
              <p>{applicant ? "Enter the temporary 6-digit PIN you received when you applied." : "Enter your 4-digit Hotel ID and your personal 6-digit PIN."}</p>
              {!applicant ? (
                <label className="hotel-id-field signin-field"><span>Hotel ID</span><div><Building2 size={18} /><input className="signin-input" ref={hotelInput} value={hotelId} onChange={(e)=>{const next=e.target.value.replace(/\D/g,"").slice(0,4);setHotelId(next);// The 4th digit moves straight to the PIN; a Tab pressed out of habit right after is absorbed.
 if(next.length===4&&hotelId.length<4){autoJumped.current=Date.now();setTimeout(()=>input.current?.focus(),0);}}} inputMode="numeric" maxLength="4" placeholder="e.g. 1234" autoFocus/></div></label>
              ) : null}
              <div className="signin-field"><span>{applicant ? "Temporary PIN" : "PIN"}</span>{pinBoxes}</div>
              {busy ? <div className="otp-spinner" /> : null}
              {error ? <div className="web-otp-error" role="alert">{error}</div> : null}
              {applicant ? (
                <button type="button" className="signin-back" onClick={() => switchAccess("hotel")}><ArrowLeft size={15} /> Back to hotel staff sign in</button>
              ) : (
                <>
                  <div className="signin-divider"><span>or</span></div>
                  <button type="button" className="signin-switch" onClick={() => switchAccess("master")}><ShieldCheck size={18} /><span><b>Access the management portal</b><small>Username &amp; password</small></span><ArrowRight size={16} /></button>
                  <button type="button" className="signin-switch signin-switch-new" onClick={() => switchAccess("applicant")}><KeyRound size={18} /><span><b>Registered a new hotel?</b><small>Continue with your temporary PIN</small></span><ArrowRight size={16} /></button>
                </>
              )}
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

function PublicCompanyRegistration({ back }) {
  const[form,setForm]=useState({companyName:"",adminName:"",email:"",phone:"",packageCode:"starter",periodMonths:1}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[submitted,setSubmitted]=useState(null);
  async function submit(event){event.preventDefault();setBusy(true);setError("");try{setSubmitted(await submitCompanyRegistration(form))}catch(err){setError(err.message)}finally{setBusy(false)}}
  const plans={starter:{name:"Starter",copy:"Tables, billing, menu and kitchen"},growth:{name:"Growth",copy:"Adds bookings, parcels and stock"},complete:{name:"Complete",copy:"Every Byteberrytech module"}};
  return <main className="web-auth public-registration-page"><header className="otp-web-brand"><span className="logo">B</span><b>Byteberrytech</b><small>NEW TENANT APPLICATION</small></header><section className="public-registration-card">{submitted?<div className="registration-success"><span><CheckCircle2/></span><span className="eyebrow">APPLICATION #{submitted.id}</span><h1>Sent for approval</h1><p>Your request is saved in the Master waiting list. We sent a temporary onboarding PIN to your email and mobile. Use it <b>without a Hotel ID</b> to follow approval and finish setup.</p><div className="temporary-pin-card"><small>TEMPORARY ONBOARDING PIN</small><strong>{submitted.temporaryPin}</strong><span>Development preview · delivery is recorded in the notification outbox</span></div><button className="primary wide" onClick={()=>{history.pushState({},"","/login");location.reload()}}>Continue to temporary login</button><button className="secondary wide" onClick={back}>Return to landing page</button></div>:<><button className="web-back registration-back" onClick={back}><ChevronLeft/>Back to landing page</button><span className="eyebrow">TENANT REGISTRATION · STEP 1</span><h1>Choose how your business runs</h1><p>Tell us who you are, select a package and subscription period. No tenant database is created until approval, completed setup and payment.</p><form className="public-registration-form" onSubmit={submit}><label>HOTEL / BUSINESS NAME<input value={form.companyName} onChange={(e)=>setForm({...form,companyName:e.target.value})} placeholder="Example: Grand Palm Café" required/></label><label>ADMINISTRATOR NAME<input value={form.adminName} onChange={(e)=>setForm({...form,adminName:e.target.value})} placeholder="Full name" required/></label><label>ADMIN EMAIL<input type="email" value={form.email} onChange={(e)=>setForm({...form,email:e.target.value})} placeholder="admin@business.com" required/></label><label>PHONE NUMBER<input value={form.phone} onChange={(e)=>setForm({...form,phone:e.target.value})} placeholder="9876543210" inputMode="tel" required/></label><fieldset className="registration-packages full"><legend>SELECT PACKAGE</legend>{Object.entries(plans).map(([key,plan])=><button type="button" key={key} className={form.packageCode===key?"selected":""} onClick={()=>setForm({...form,packageCode:key})}><b>{plan.name}</b><small>{plan.copy}</small>{form.packageCode===key?<CheckCircle2/>:null}</button>)}</fieldset><fieldset className="registration-period full"><legend>SUBSCRIPTION PERIOD</legend>{[[1,"1 month"],[6,"6 months · 5% saving"],[12,"1 year · 10% saving"]].map(([months,label])=><button type="button" key={months} className={form.periodMonths===months?"selected":""} onClick={()=>setForm({...form,periodMonths:months})}>{label}</button>)}</fieldset><div className="registration-process full"><span><b>1</b>Waiting list</span><i/><span><b>2</b>Master approval</span><i/><span><b>3</b>Setup & payment</span><i/><span><b>4</b>Workspace</span></div>{error?<div className="form-error full">{error}</div>:null}<button className="primary wide full" disabled={busy}>{busy?"Sending application…":"Submit for approval"}</button></form></>}</section></main>;
}

function ApplicantOnboarding({user,logout}){
  const[status,setStatus]=useState(null),[form,setForm]=useState({businessType:"Restaurant",address:"",gstNumber:"",paymentReference:""}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[complete,setComplete]=useState(null);
  const moduleNames={tables:"Tables & Waiters",bookings:"Table Bookings",billing:"Orders & Billing",parcels:"Parcel Orders",menu:"Food & Photos",stock:"Stock Management",finance:"Finance Management",staff:"Staff Management",kitchen:"Chef Portal",juicer:"Juicer Portal"};
  const refresh=useCallback(()=>getOnboardingStatus(user.id,user.temporaryPin).then(setStatus).catch(err=>setError(err.message)),[user.id,user.temporaryPin]);
  useEffect(()=>{refresh();const timer=setInterval(refresh,10000);return()=>clearInterval(timer)},[refresh]);
  async function finish(event){event.preventDefault();setBusy(true);setError("");try{setComplete(await completeCompanyRegistration({...form,id:user.id,pin:user.temporaryPin}))}catch(err){setError(err.message)}finally{setBusy(false)}}
  if(complete)return <main className="web-auth public-registration-page"><section className="public-registration-card registration-success"><span><CheckCircle2/></span><span className="eyebrow">WORKSPACE ACTIVATED</span><h1>Welcome to Byteberrytech</h1><p>Your isolated tenant database and first Administrator account have now been created.</p><div className="credential-result"><span>HOTEL ID <b>{complete.hotelId}</b></span><span>NEW ADMIN PIN <b>{complete.adminPin}</b></span></div><p>Permanent credentials were queued to your email and mobile. Your temporary PIN is now disabled.</p><button className="primary wide" onClick={logout}>Login with permanent credentials</button></section></main>;
  return <main className="web-auth public-registration-page"><header className="otp-web-brand"><span className="logo">B</span><b>Byteberrytech</b><small>SECURE ONBOARDING</small></header><section className="public-registration-card onboarding-card">{!status?<div className="approval-wait"><span className="otp-spinner"/><h1>Opening your application</h1>{error?<div className="form-error">{error}</div>:null}</div>:status.status==='pending'?<div className="approval-wait applicant-waiting-view"><span className="approval-pulse"><Clock3/></span><span className="eyebrow">APPLICATION #{user.id}</span><h1>Waiting for approval</h1><p>Your application has reached Byteberrytech Master. This page updates automatically after it is reviewed.</p><div className="applicant-details"><span><small>BUSINESS</small><b>{status.companyName}</b></span><span><small>ADMINISTRATOR</small><b>{status.adminName}</b></span><span><small>EMAIL</small><b>{status.email}</b></span><span><small>MOBILE</small><b>{status.phone}</b></span><span><small>PACKAGE</small><b>{status.packageCode}</b></span><span><small>SUBSCRIPTION</small><b>{status.periodMonths} month{status.periodMonths>1?'s':''}</b></span></div><div className="applicant-module-list"><small>SELECTED MODULES</small><div>{(status.selectedModules||[]).map(key=><span key={key}><CheckCircle2/>{moduleNames[key]||key}</span>)}</div></div>{error?<div className="form-error">{error}</div>:null}</div>:status.status==='rejected'?<div className="approval-wait"><AlertTriangle/><h1>Application not approved</h1><p>{status.reviewNote||"Contact Byteberrytech support for more information."}</p></div>:<><button className="web-back registration-back" onClick={logout}><ChevronLeft/>Exit onboarding</button><span className="eyebrow">APPROVED · COMPLETE REGISTRATION</span><h1>Set up {status.companyName}</h1><p>Complete the company profile and confirm payment. Your tenant database is created only after this step succeeds.</p><div className="onboarding-summary"><span><small>PACKAGE</small><b>{status.packageCode}</b></span><span><small>PERIOD</small><b>{status.periodMonths} month{status.periodMonths>1?'s':''}</b></span><span><small>MODULES</small><b>{status.selectedModules.length}</b></span><span><small>TOTAL WITH GST</small><b className="bill-amount">{money(status.total)}</b></span></div><form className="public-registration-form" onSubmit={finish}><label>BUSINESS TYPE<select value={form.businessType} onChange={e=>setForm({...form,businessType:e.target.value})}><option>Restaurant</option><option>Café</option><option>Hotel</option><option>Cloud Kitchen</option><option>Food Court</option></select></label><label>GST NUMBER (OPTIONAL)<input value={form.gstNumber} onChange={e=>setForm({...form,gstNumber:e.target.value})}/></label><label className="full">BUSINESS ADDRESS<textarea value={form.address} onChange={e=>setForm({...form,address:e.target.value})} required/></label><label className="full">PAYMENT REFERENCE<input value={form.paymentReference} onChange={e=>setForm({...form,paymentReference:e.target.value})} placeholder="Transaction / payment reference" required/><small>Payment gateway reference confirms the selected package purchase.</small></label>{error?<div className="form-error full">{error}</div>:null}<button className="primary wide full" disabled={busy}>{busy?"Creating secure workspace…":`Pay ${money(status.total)} & activate workspace`}</button></form></>}</section></main>;
}

function SuperAdminApp({ authenticatedUser = null, onLogout = null }) {
  const [user, setUser] = useState(
      () =>
        authenticatedUser ||
        (() => {
          try {
            return JSON.parse(
              sessionStorage.getItem("knockout-master-user") || "null",
            );
          } catch {
            return null;
          }
        })(),
    ),
    [data, setData] = useState(null),
    [masterAction, setMasterAction] = useState(null),
    [pinUser, setPinUser] = useState(null),
    [changingLogin, setChangingLogin] = useState(false),
    [selectedCompanyId, setSelectedCompanyId] = useState(null),
    [selectedRegistrationId,setSelectedRegistrationId]=useState(null),
    [companySection, setCompanySection] = useState("overview"),
    [masterPage,setMasterPage]=useState("dashboard"),[range,setRange]=usePreference("knockout-master-range","30d"),[templateFilter,setTemplateFilter]=useState(""),[assigning,setAssigning]=useState(null),[collapsed,setCollapsed]=usePreference("knockout-master-sidebar",false),[appearance,setAppearance]=useState(undefined),
    [companyFilter, setCompanyFilter] = useState("all"),
    [reviewBusy,setReviewBusy]=useState(null),
    [actionBusy, setActionBusy] = useState(false),
    [notice, setNotice] = useState("");
  const refresh = useCallback(
    () =>
      api("/state")
        .then((next)=>{setData(next);setAppearance((current)=>current===undefined?next.appearance??null:current)})
        .catch((e) => setNotice(e.message)),
    [],
  );
  useEffect(() => {
    if (user) {
      refresh();
    }
  }, [user, refresh]);
  useLiveUpdates(Boolean(user), "master", refresh);
  const [noticeTone,setNoticeTone]=useState("success"),noticeTimer=useRef(null);
  const toast = (message, tone = "success") => {
    clearTimeout(noticeTimer.current);
    setNoticeTone(tone);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(""), tone === "error" ? 6000 : 3500);
  };
  async function status(company) {
    if (company.status === "active" && !(await confirmAction({title:`Suspend ${company.companyName}?`,message:"Everyone at this company loses access until it is activated again.",confirmLabel:"Suspend company",cancelLabel:"Cancel"}))) return;
    try {
      await api(`/companies/${company.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: company.status === "active" ? "suspended" : "active",
        }),
      });
      await refresh();
      toast(
        `${company.companyName} ${company.status === "active" ? "suspended" : "activated"}`,
      );
    } catch (e) {
      toast(e.message, "error");
    }
  }
  async function toggleDirectBilling(company, enabled) {
    try {
      await api(`/companies/${company.id}/direct-billing`, {method:"PATCH",body:JSON.stringify({enabled})});
      await refresh();
      toast(`Direct billing ${enabled ? "turned on" : "turned off"} for ${company.companyName}`);
    } catch (e) { toast(e.message, "error"); }
  }
  async function toggleModule(company, module, enabled) {
    try {
      await api(`/companies/${company.id}/modules`, {method:"PATCH",body:JSON.stringify({module,enabled})});
      await refresh();
      toast(`${module} module ${enabled ? "enabled" : "disabled"} for ${company.companyName}`);
    } catch (e) { toast(e.message, "error"); }
  }
  async function setInvoiceStatus(invoice, status) {
    try {
      await api(`/saas-invoices/${invoice.id}/status`, {method:"PATCH",body:JSON.stringify({status})});
      await refresh();
      toast(`${invoice.companyName} invoice marked ${status}`);
    } catch (e) { toast(e.message, "error"); }
  }
  async function confirmMasterAction(typed = "") {
    const action = masterAction;
    if (!action || actionBusy) return;
    setActionBusy(true);
    try {
      {
        await api(`/companies/${action.company.id}`, {
          method: "DELETE",
          body: JSON.stringify({ companyName: typed }),
        });
        toast(`${action.company.companyName} and its database were deleted`);
      }
      setMasterAction(null);
      await refresh();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setActionBusy(false);
    }
  }
  async function reviewRegistration(request,status){setReviewBusy(request.id);try{await api(`/company-registrations/${request.id}/${status}`,{method:"POST",body:JSON.stringify({reviewNote:status==="reject"?"Application declined by Byteberrytech Master":"Approved by Byteberrytech Master"})});await refresh();toast(status==="approve"?`${request.companyName} approved · applicant can now complete setup and payment`:`${request.companyName} registration rejected`)}catch(error){toast(error.message, "error")}finally{setReviewBusy(null)}}
  if (!user)
    return (
      <MasterLogin
        login={(value) => {
          if(value.accessToken)sessionStorage.setItem("knockout-access-token",value.accessToken);
          sessionStorage.setItem("knockout-master-user", JSON.stringify(value));
          setUser(value);
        }}
      />
    );
  if (!data && !notice) return <WorkspaceSkeleton label="Opening Byteberrytech Master…"/>;
  if (!data)
    return (
      <div className="loading">
        <span className="logo">B</span>
        <p role={notice?"alert":"status"}>{notice?`Unable to load Master data: ${notice}`:"Opening Byteberrytech Master…"}</p>{notice?<button className="primary" onClick={refresh}>Retry</button>:null}
      </div>
    );
  const companies = data.companies || [],
    registrationRequests=data.registrationRequests||[],pendingRegistrations=registrationRequests.filter((request)=>request.status==="pending"),
    selectedRegistration=registrationRequests.find(request=>request.id===selectedRegistrationId)||null,
    selectedCompany = companies.find((company) => company.id === selectedCompanyId) || null;
  const logoutMaster = () => {
    sessionStorage.removeItem("knockout-master-user");
    sessionStorage.removeItem("knockout-access-token");
    if (onLogout) onLogout();
    else setUser(null);
  };
  const open={
    page:(id)=>{setMasterPage(id);setSelectedCompanyId(null);setSelectedRegistrationId(null)},
    company:(id,section="overview")=>{setSelectedRegistrationId(null);setSelectedCompanyId(id);setCompanySection(section)},
    registration:(id)=>{setSelectedCompanyId(null);setSelectedRegistrationId(id)},
  };
  const go={...open,tenants:(filter="all",template="")=>{setCompanyFilter(filter);setTemplateFilter(template);open.page("tenants")},approvals:()=>open.page("approvals"),templates:()=>open.page("templates"),billing:()=>open.page("billing"),appearance:()=>open.page("appearance")};
  const pages=[["dashboard","Dashboard",LayoutDashboard],["tenants","Tenants",Building2],["approvals","Approvals",Clock3],["billing","SaaS Billing",CreditCard],["templates","Tenant Templates",Palette],["appearance","My Appearance",Sparkles]];
  const waiting=pendingRegistrations.length+(data.pendingTemplateRequests||0);
  const masterNotices=[
    ...(pendingRegistrations.length?[{title:`${pendingRegistrations.length} registration${pendingRegistrations.length===1?"":"s"} waiting`,detail:"Review new tenant applications",page:"approvals"}]:[]),
    ...(data.pendingTemplateRequests?[{title:`${data.pendingTemplateRequests} template request${data.pendingTemplateRequests===1?"":"s"}`,detail:"Admins are waiting for a decision",page:"approvals"}]:[]),
    ...companies.filter(company=>!company.online).map(company=>({title:`${company.companyName} database unavailable`,detail:"Open the tenant to check it",page:`company:${company.id}`})),
    ...companies.filter(company=>company.online&&!company.adminLoginActive).map(company=>({title:`${company.companyName} has no active Admin`,detail:"Open users to restore access",page:`company:${company.id}`})),
  ];
  const openNotice=(page)=>page.startsWith("company:")?open.company(Number(page.slice(8))):open.page(page);
  // Masthead, rail and text shells need tenant navigation parts; the console keeps a sidebar with the same tokens.
  const layout=["floating","split"].includes(resolveTemplate(appearance).shell)?resolveTemplate(appearance).shell:"sidebar";
  const navButton=(id,label,Icon,badge)=><button key={id} className={!selectedCompany&&!selectedRegistration&&masterPage===id?"active":""} aria-current={!selectedCompany&&!selectedRegistration&&masterPage===id?"page":undefined} title={collapsed?label:undefined} onClick={()=>open.page(id)}><Icon size={18}/><span className="nav-label">{label}</span>{badge?<span className="nav-count-badge">{badge}</span>:null}</button>;
  return (
    <TemplateProvider tenant={`master:${user.id}`} config={appearance===undefined?(user.appearance??null):appearance} pending={<WorkspaceSkeleton label="Opening Byteberrytech Master…"/>}>
    <div className={`shell master-shell layout-${layout} ${collapsed?"sidebar-collapsed":""}`}>
      <aside>
        <div className="brand">
          <span className="logo">B</span>
          <div>
            <b>Byteberrytech</b>
            <small>MASTER CONTROL</small>
          </div>
        </div>
        <ResponsiveNavigation title="Master Admin"><nav aria-label="Master navigation">
          {navButton("dashboard","Dashboard",LayoutDashboard)}
          {navButton("tenants","Tenants",Building2)}
          {navButton("approvals","Approvals",Clock3,waiting)}
          {navButton("billing","SaaS Billing",CreditCard)}
          {navButton("templates","Tenant Templates",Palette,data.pendingTemplateRequests)}
          {navButton("appearance","My Appearance",Sparkles)}
          <div className="master-company-nav">
            <small>TENANTS</small>
            {companies.map((company) => <button key={company.id} className={selectedCompany?.id === company.id ? "active" : ""} onClick={() => open.company(company.id)}><Building2 size={17}/><span>{company.companyName}<small>{company.staffCount} users</small></span></button>)}
          </div>
        </nav></ResponsiveNavigation>
        <button type="button" className="sidebar-toggle" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} aria-pressed={collapsed} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}<span className="nav-label">{collapsed?"":"Collapse"}</span></button>
        <div className="mobile-header-account">
          <NoticeCentre notices={masterNotices} open={openNotice}/>
          <span className="mobile-header-name" title={user.name || "Master Admin"}>{user.name?.trim().split(/\s+/)[0] || "Master"}</span>
          <button type="button" onClick={() => setChangingLogin(true)} aria-label="Change Super Admin login" title="Change login"><KeyRound size={18}/></button>
          <button type="button" onClick={logoutMaster} aria-label="Logout" title="Logout"><LogOut size={18}/></button>
        </div>
      </aside>
      <main>
        <header>
          <ConsoleSearch data={data} pages={pages} go={go}/>
          <div className="master-header-actions">
            <NoticeCentre notices={masterNotices} open={openNotice}/>
            <div className="header-user">
              <span className="header-avatar">BT</span>
              <span className="header-user-copy"><b>{user.name || "Byteberrytech Master"}</b><small>Super Admin</small></span>
              <button onClick={() => setChangingLogin(true)} title="Change login" aria-label="Change Super Admin login"><KeyRound size={17}/></button>
              <button onClick={logoutMaster} title="Logout" aria-label="Logout"><LogOut size={17}/></button>
            </div>
          </div>
        </header>
        <div className="page">
          {selectedRegistration ? <MasterRegistrationDetail request={selectedRegistration} busy={reviewBusy} review={reviewRegistration} back={()=>setSelectedRegistrationId(null)}/> : selectedCompany ? <>
            <PageHead kicker="COMPANY WORKSPACE" title={selectedCompany.companyName} sub={`All details and controls for the isolated ${selectedCompany.databaseName} database.`} action={<div className="console-row-actions"><button className="secondary" onClick={() => setAssigning(selectedCompany)}><Palette size={15}/> Template</button><button className="secondary" onClick={() => status(selectedCompany)}>{selectedCompany.status==="active"?"Suspend":"Activate"}</button><button className="secondary" onClick={() => open.page("tenants")}><ChevronLeft size={15}/> All tenants</button></div>}/>
            <div className="company-detail-tabs"><div>{[["overview","Overview",LayoutDashboard],["users","Users",Users],["controls","Configuration",Settings],["templates","Templates",Palette],["activity","Activity",Clock3],["revenue","SaaS Billing",CreditCard]].map(([id,label,Icon])=><button key={id} className={companySection===id?"active":""} onClick={()=>setCompanySection(id)}><Icon size={15}/>{label}{id==="users"?<b>{selectedCompany.users?.length||0}</b>:null}</button>)}</div><span><i className={selectedCompany.online ? "online" : ""}/>{selectedCompany.online ? "Database online" : "Database unavailable"}</span></div>
            {companySection === "overview" ? <CompanyWorkspaceOverview company={selectedCompany} invoice={(data.invoices||[]).find((invoice)=>invoice.companyId===selectedCompany.id)} subscription={(data.subscriptions||[]).find((item)=>item.companyId===selectedCompany.id)} usage={(data.usage||[]).find((item)=>item.companyId===selectedCompany.id)} openUsers={()=>setCompanySection("users")} openRevenue={()=>setCompanySection("revenue")}/> : null}
            {companySection === "users" ? <MasterUsers company={selectedCompany} changePin={setPinUser}/> : null}
            {companySection === "revenue" ? <MasterBilling invoices={(data.invoices||[]).filter((invoice)=>invoice.companyId===selectedCompany.id)} companies={[selectedCompany]} setStatus={setInvoiceStatus}/> : null}
            {companySection === "controls" ? <CompanyControls company={selectedCompany} status={status} toggleModule={toggleModule} toggleDirectBilling={toggleDirectBilling} setMasterAction={setMasterAction}/> : null}
            {companySection === "templates" ? <TenantTemplates company={selectedCompany} refreshKey={data} assign={setAssigning}/> : null}
            {companySection === "activity" ? <TenantAudit company={selectedCompany} refreshKey={data}/> : null}
          </> : masterPage === "approvals" ? <>
          <PageHead kicker="APPROVAL QUEUE" title="Approvals" sub="New tenant registrations and Admin template change requests, in one place."/>
          <ApprovalQueue data={data} openRegistration={open.registration} toast={toast} confirm={confirmAction} refreshKey={data} refresh={refresh}/>
          </> : masterPage === "tenants" ? <>
          <PageHead kicker="TENANT MANAGEMENT" title="Tenants" sub="Every company on the platform, with status, contact, template and usage."/>
          <TenantDirectory data={data} filter={companyFilter} setFilter={setCompanyFilter} template={templateFilter} setTemplate={setTemplateFilter} open={(id)=>open.company(id)} status={status} assign={setAssigning}/>
          </> : masterPage === "appearance" ? <>
          <PageHead kicker="YOUR CONSOLE" title="My Appearance" sub="Pick any template for your own Superadmin console. Tenants are not affected."/>
          <MasterAppearance current={appearance===undefined?user.appearance:appearance} apply={(next)=>{setAppearance(next);try{sessionStorage.setItem("knockout-master-user",JSON.stringify({...user,appearance:next}))}catch{}}} toast={toast}/>
          </> : masterPage === "templates" ? <><PageHead kicker="TENANT APPEARANCE" title="UI Templates" sub="Choose how each company’s workspace looks. Changes apply without a new release."/><Suspense fallback={<p role="status" className="panel">Loading templates…</p>}><TemplateManager toast={toast} confirm={confirmAction} refreshKey={data}/></Suspense>
          </> : masterPage === "billing" ? <>
          <PageHead kicker="SUBSCRIPTIONS" title="Monthly SaaS Billing" sub="Invoices and module pricing for every company."/>
          <MasterBilling invoices={data.invoices||[]} companies={companies} setStatus={setInvoiceStatus}/>
          </> : <>
          <PageHead kicker="SUPERADMIN CONSOLE" title="Platform overview" sub="Live tenants, approvals and service health across Byteberrytech."/>
          <MasterDashboard data={data} range={range} setRange={setRange} go={go} refreshKey={data}/>
          </>}
        </div>
        <footer className="powered-by-knockout">Powered by <b>Byteberrytech</b></footer>
      </main>
      {masterAction ? (
        <MasterActionModal
          action={masterAction}
          busy={actionBusy}
          close={() => !actionBusy && setMasterAction(null)}
          confirm={confirmMasterAction}
        />
      ) : null}
      {changingLogin ? <MasterLoginModal user={user} close={() => setChangingLogin(false)} /> : null}
      {pinUser ? (
        <MasterPinModal
          entry={pinUser}
          close={() => setPinUser(null)}
          refresh={refresh}
          toast={toast}
        />
      ) : null}
      {assigning ? <AssignTemplate company={assigning} close={()=>setAssigning(null)} toast={toast} done={refresh}/> : null}
      <Toast notice={notice} tone={noticeTone}/>
      <ConfirmHost/>
    </div>
    </TemplateProvider>
  );
}

function MasterRegistrationRequests({ requests,open }) {
  const pending=requests.filter((request)=>request.status==="pending"),history=requests.filter((request)=>request.status!=="pending").slice(0,5);
  return <section className="panel master-registration-queue"><header><div><span className="eyebrow">MASTER APPROVAL REQUIRED</span><h2>Tenant waiting list</h2><p>Select an application to open its complete review page.</p></div><span className={pending.length?"has-pending":""}><b>{pending.length}</b><small>Awaiting review</small></span></header>{pending.length?<div className="registration-request-list">{pending.map((request)=><button className="registration-request-row" key={request.id} onClick={()=>open(request)}><span className="registration-company-icon"><Building2/></span><span><h3>{request.companyName}</h3><code>{request.packageCode} · {request.periodMonths} month{request.periodMonths>1?'s':''}</code><p>Requested {new Date(request.createdAt).toLocaleString("en-IN")}</p></span><span className="registration-admin-details"><small>FIRST ADMINISTRATOR</small><b>{request.adminName}</b><span>{request.email} · {request.phone}</span></span><span className="registration-open-action">Review details<ArrowRight/></span></button>)}</div>:<div className="registration-empty"><CheckCircle2/><span><b>No registrations awaiting approval</b><small>New public applications appear here automatically.</small></span></div>}{history.length?<details><summary>Recent decisions ({history.length})</summary><div className="registration-history">{history.map((request)=><button key={request.id} onClick={()=>open(request)}><Status status={request.status}/><b>{request.companyName}</b><small>{request.packageCode} · {request.completedAt?'Registration complete':request.status==='approved'?'Waiting for setup/payment':'Reviewed'}</small></button>)}</div></details>:null}</section>;
}

function MasterRegistrationDetail({request,busy,review,back}){
  const names={tables:"Tables & Waiters",bookings:"Table Bookings",billing:"Orders & Billing",parcels:"Parcel Orders",menu:"Food & Photos",stock:"Stock Management",finance:"Finance Management",staff:"Staff Management",kitchen:"Chef Portal",juicer:"Juicer Portal"};
  return <div className="registration-detail-page"><PageHead kicker="TENANT APPLICATION" title={request.companyName} sub={`Application #${request.id} · submitted ${new Date(request.createdAt).toLocaleString('en-IN')}`} action={<button className="secondary" onClick={back}><ChevronLeft/>Waiting list</button>}/><section className="panel registration-detail-card"><header><div><span className="registration-company-icon"><Building2/></span><div><small>APPLICATION STATUS</small><Status status={request.status}/></div></div><span>{request.periodMonths} month subscription</span></header><div className="registration-detail-grid"><article><small>BUSINESS DETAILS</small><p><span>Business name</span><b>{request.companyName}</b></p><p><span>Application ID</span><b>#{request.id}</b></p><p><span>Submitted</span><b>{new Date(request.createdAt).toLocaleString('en-IN')}</b></p></article><article><small>FIRST ADMINISTRATOR</small><p><span>Name</span><b>{request.adminName}</b></p><p><span>Email</span><b>{request.email}</b></p><p><span>Mobile</span><b>{request.phone}</b></p></article><article><small>SELECTED PACKAGE</small><p><span>Package</span><b className="capitalize">{request.packageCode}</b></p><p><span>Billing period</span><b>{request.periodMonths} month{request.periodMonths>1?'s':''}</b></p><p><span>Tenant database</span><b>Not created yet</b></p></article></div><div className="registration-detail-modules"><small>PACKAGE MODULES</small><div>{(request.selectedModules||[]).map(key=><span key={key}><CheckCircle2/>{names[key]||key}</span>)}</div></div>{request.reviewNote?<div className="registration-review-note"><small>MASTER REVIEW NOTE</small><p>{request.reviewNote}</p></div>:null}{request.status==='pending'?<footer><button disabled={busy===request.id} onClick={()=>review(request,'reject')}>Reject application</button><button className="primary" disabled={busy===request.id} onClick={()=>review(request,'approve')}><CheckCircle2/>{busy===request.id?'Processing…':'Approve application'}</button></footer>:<footer><Status status={request.status}/><span>{request.completedAt?'Tenant registration completed':request.status==='approved'?'Applicant can now continue setup and payment':'Application review completed'}</span></footer>}</section></div>;
}

function MasterActionModal({ action, busy, close, confirm }) {
  const [typed, setTyped] = useState(""),
    company = action.company,
    matches = typed === company.companyName;
  return (
    <Modal close={close} hideClose={busy}>
      <div className="master-action-icon danger">
        <Trash2 size={24} />
      </div>
      <span className="eyebrow">
        PERMANENT COMPANY DELETION
      </span>
      <h2>
        Delete {company.companyName}?
      </h2>
      <p>
        This permanently removes <b>{company.companyName}</b>, database{" "}
        <code>{company.databaseName}</code>, and all company data. This cannot be undone.
      </p>
      <label className="master-confirm-input">
          TYPE <b>{company.companyName}</b> TO CONFIRM
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={company.companyName}
            disabled={busy}
          />
      </label>
      <div className="master-action-buttons">
        <button onClick={close} disabled={busy}>
          Cancel
        </button>
        <button
          className="danger"
          onClick={() => confirm(typed)}
          disabled={busy || !matches}
        >
          {busy
            ? "Please wait…"
            : "Delete company"}
        </button>
      </div>
    </Modal>
  );
}

function CompanyWorkspaceOverview({ company, invoice, subscription, usage, openUsers, openRevenue }) {
  return <div className="company-workspace-overview">
    <div className="stats master-stats">
      <Stat icon={TrendingUp} label="Monthly SaaS bill" value={money(invoice?.total||0)} note={`${invoice?.status==='paid'?'Subscription collected':'Subscription payment due'}`}/>
      <Stat icon={ReceiptText} label="Active orders" value={company.activeOrders} note="Current live workload"/>
      <Stat icon={Users} label="Users logged in" value={usage?.uniqueUsers||0} note={`${usage?.totalLogins||0} successful logins tracked`}/>
      <Stat icon={AlertTriangle} label="Low stock" value={company.lowStock} note="Items requiring attention" tone="warning"/>
    </div>
    <div className="company-workspace-grid">
      <section className="panel company-profile-panel"><PanelHead title="Company profile" sub="Tenant identity, usage and subscription"/><div className="company-profile-facts"><p><span>Company</span><b>{company.companyName}</b></p><p><span>Hotel ID</span><code>{company.hotelId}</code></p><p><span>CY-DB</span><code>{company.cyDb||company.databaseName}</code></p><p><span>Administrator</span><b>{company.adminName}</b></p><p><span>Last login</span><b>{usage?.lastLogin?new Date(usage.lastLogin).toLocaleString('en-IN'):'No login recorded'}</b></p><p><span>Status</span><Status status={company.status}/></p><p><span>Subscription</span><b>{subscription?`${subscription.packageCode} · ${subscription.status}`:'Legacy tenant'}</b></p><p><span>Expires</span><b>{subscription?new Date(subscription.expiresAt).toLocaleDateString('en-IN'):'—'}</b></p></div></section>
      <aside className="company-workspace-actions"><button onClick={openUsers}><Users/><span><b>Company users</b><small>Manage {company.users?.length || 0} declared accounts</small></span><ArrowRight/></button><button onClick={openRevenue}><CreditCard/><span><b>SaaS billing</b><small>Open module invoice and monthly report</small></span><ArrowRight/></button></aside>
    </div>
  </div>;
}

function CompanyControls({ company, status, toggleModule, toggleDirectBilling, setMasterAction }) {
  const labels={tables:"Tables",bookings:"Table Bookings",billing:"Orders & Billing",parcels:"Parcel Orders",menu:"Food & Photos",stock:"Stock Management",finance:"Finance Management",staff:"Staff Management",kitchen:"Chef Portal",juicer:"Juicer Portal"};
  return <section className="panel company-controls-panel"><span className="eyebrow">COMPANY ADMINISTRATION</span><h2>Access and lifecycle controls</h2><p>Module changes are delivered live by socket to <b>{company.companyName}</b> · Hotel ID <b>{company.hotelId}</b>.</p><div className="company-module-grid">{Object.entries(labels).map(([key,label])=><label key={key}><span><b>{label}</b><small>{company.modules?.[key]!==false?"Module available":key==="juicer"?"Module disabled · juice orders go to the Chef":"Module disabled"}</small></span><input type="checkbox" checked={company.modules?.[key]!==false} onChange={(event)=>toggleModule(company,key,event.target.checked)}/><i/></label>)}</div><div className="company-workflow"><span className="eyebrow">ORDER WORKFLOW</span><div className="company-module-grid company-workflow-grid"><label><span><b>Direct billing for table orders</b><small>{company.directBilling ? "On: table orders skip the Chef / Juicer and go straight to the bill; the waiter can send the bill at once. Parcel orders still go to the Chef / Juicer." : "Off: all orders go to the Chef / Juicer screens before billing (standard)."}</small></span><input type="checkbox" aria-label="Direct billing for table orders" checked={!!company.directBilling} onChange={(event)=>toggleDirectBilling(company,event.target.checked)}/><i/></label></div></div><div className="company-control-grid"><article><Building2/><div><b>Company status</b><small>{company.status === "active" ? "Suspend all company portal access" : "Restore company portal access"}</small></div><button onClick={()=>status(company)}>{company.status === "active" ? "Suspend company" : "Activate company"}</button></article><article className="danger"><Trash2/><div><b>Delete company</b><small>Remove the company and its isolated database permanently</small></div>{company.databaseName==="knockout"?<span>Primary company protected</span>:<button onClick={()=>setMasterAction({type:"company",company})}>Delete company</button>}</article></div></section>;
}

function MasterUsers({ company, changePin }) {
  const rows = (company.users || []).map((user) => ({ company, user, isMaster: false }));
  return (
    <section className="master-users-panel">
      <div>
        <span className="eyebrow">ACCESS DIRECTORY</span>
        <h2>{company.companyName} users</h2>
        <p>
          Admin, Waiter, Chef, and Juicer accounts declared under this company only.
          Six-digit PINs are unique inside this hotel. The same PIN may be reused by another Hotel ID.
        </p>
      </div>
      <div className="table-scroll">
        <DataTable className="master-users-table" search="Search users">
          <thead>
            <tr>
              <th>User</th>
              <th>Designation</th>
              <th>6-digit PIN</th>
              <th>Status</th>
              <th>Recovery</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ company, user, isMaster }) => (
              <tr key={`${company.id}-${user.id}`}>
                <td>
                  <b>{user.name}</b>
                  <small>{user.phone || "Secure Byteberrytech account"}</small>
                </td>
                <td>
                  <span className={`designation ${user.role}`}>
                    {user.role}
                  </span>
                </td>
                <td>
                  <code className="master-user-pin">{user.pin}</code>
                </td>
                <td>
                  <span
                    className={user.active ? "user-active" : "user-inactive"}
                  >
                    {user.active ? "Active" : "Inactive"}
                  </span>
                </td>
                <td>
                  <button
                    className="change-pin-btn"
                    onClick={() => changePin({ company, user, isMaster })}
                  >
                    Change PIN
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        {!rows.length ? <div className="master-users-empty"><Users/><b>No company users yet</b><small>Create staff from this company’s Admin portal.</small></div> : null}
      </div>
    </section>
  );
}

/** Super Admin changes their own console username and password. */
function MasterLoginModal({ user, close }) {
  const [username, setUsername] = useState(user.username || ""), [password, setPassword] = useState(""), [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  const mismatch = confirm && password !== confirm, valid = username.trim().length >= 3 && password.length >= 12 && password === confirm;
  async function save(e) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError("");
    try { await api(`/master-users/${user.id}/login`, { method: "PATCH", body: JSON.stringify({ username: username.trim(), password }) }); setDone(true); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return (
    <Modal close={close} hideClose={busy}>
      <div className="master-action-icon"><KeyRound size={24} /></div>
      <span className="eyebrow">SUPER ADMIN LOGIN</span>
      <h2>{done ? "Login updated" : "Change username & password"}</h2>
      {done ? (<><p>Use the new username and password next time you sign in as Super Admin.</p><div className="master-action-buttons"><button className="primary" onClick={close}>Done</button></div></>) : (
        <form onSubmit={save}>
          <p>Passwords need at least 12 characters. A long phrase is easiest to remember.</p>
          <label className="master-confirm-input">USERNAME<input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoComplete="username" autoCapitalize="none" maxLength="80" disabled={busy} autoFocus /></label>
          <label className="master-confirm-input">NEW PASSWORD<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength="200" disabled={busy} /></label>
          <label className="master-confirm-input">CONFIRM PASSWORD<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" maxLength="200" disabled={busy} /></label>
          {mismatch ? <div className="form-error">Passwords don't match.</div> : password && password.length < 12 ? <div className="form-error">At least 12 characters.</div> : null}
          {error ? <div className="form-error">{error}</div> : null}
          <div className="master-action-buttons">
            <button type="button" onClick={close} disabled={busy}>Cancel</button>
            <button className="primary" disabled={!valid || busy}>{busy ? "Saving…" : "Save login"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
function MasterPinModal({ entry, close, refresh, toast }) {
  const [pin, setPin] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    { company, user, isMaster } = entry;
  async function save(e) {
    e.preventDefault();
    if (pin.length !== 6) return;
    setBusy(true);
    setError("");
    try {
      await api(
        isMaster
          ? `/master-users/${user.id}/pin`
          : `/companies/${company.id}/users/${user.id}/pin`,
        { method: "PATCH", body: JSON.stringify({ pin }) },
      );
      await refresh();
      toast(`${user.name}'s PIN changed successfully`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close} hideClose={busy}>
      <div className="master-action-icon">
        <CreditCard size={24} />
      </div>
      <span className="eyebrow">FORGOT PIN RECOVERY</span>
      <h2>Change user PIN</h2>
      <p>
        Set a new globally unique six-digit PIN for <b>{user.name}</b>,{" "}
        {user.role} at <b>{company.companyName}</b>.
      </p>
      <div className="current-pin-line">
        <span>Current PIN / password</span>
        <code>{user.pin}</code>
      </div>
      <form onSubmit={save}>
        <label className="master-confirm-input">
          NEW 6-DIGIT PIN
          <input
            value={pin}
            onChange={(e) =>
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            placeholder="••••••"
            inputMode="numeric"
            type="password"
            autoFocus
            disabled={busy}
          />
        </label>
        {error ? <div className="form-error">{error}</div> : null}
        <div className="master-action-buttons">
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || pin.length !== 6}>
            {busy ? "Updating…" : "Change PIN"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function MasterBilling({ invoices, companies, setStatus }) {
  const months=[...new Set((invoices||[]).map((invoice)=>invoice.billingMonth))].sort().reverse(),[month,setMonth]=useState(months[0]||new Date().toISOString().slice(0,7)),rows=(invoices||[]).filter((invoice)=>invoice.billingMonth===month&&companies.some((company)=>company.id===invoice.companyId)),subtotal=rows.reduce((sum,row)=>sum+row.subtotal,0),tax=rows.reduce((sum,row)=>sum+row.tax,0),total=rows.reduce((sum,row)=>sum+row.total,0),paid=rows.filter((row)=>row.status==='paid').reduce((sum,row)=>sum+row.total,0);
  const exportReport=()=>exportCsv(`byteberrytech-saas-billing-${month}.csv`,[["Byteberrytech SaaS monthly billing report",month],["Company","Hotel ID","Enabled modules","Subtotal","GST","Total","Status"],...rows.map((row)=>[row.companyName,row.hotelId,(row.lineItems||[]).map((item)=>item.name).join(" + "),row.subtotal,row.tax,row.total,row.status]),[],["Summary"],["Subtotal",subtotal],["GST",tax],["Invoiced",total],["Collected",paid],["Outstanding",total-paid]]);
  return <section className="master-revenue-panel master-billing-panel">
    <header className="master-billing-head"><div><span className="eyebrow">BYTEBERRYTECH COMPANY REVENUE</span><h2>Monthly SaaS billing</h2><p>Subscription invoices are generated from each tenant’s activated Byteberrytech modules. Hotel food sales are not included.</p></div><div><label>Billing month<select value={month} onChange={(event)=>setMonth(event.target.value)}>{months.map((value)=><option key={value} value={value}>{new Date(`${value}-01T12:00:00`).toLocaleDateString("en-IN",{month:"long",year:"numeric"})}</option>)}</select></label><button className="secondary" onClick={exportReport} disabled={!rows.length}><FileDown size={15}/> Export monthly report</button></div></header>
    <MasterPricingSlab/>
    <div className="stats master-stats master-billing-stats"><Stat icon={ReceiptText} label="Invoices" value={rows.length} note={`${rows.filter((row)=>row.status==='due').length} awaiting payment`}/><Stat icon={TrendingUp} label="SaaS revenue" value={money(total)} note="Module fees including GST"/><Stat icon={CheckCircle2} label="Collected" value={money(paid)} note="Paid tenant invoices"/><Stat icon={Wallet} label="Outstanding" value={money(total-paid)} note="Subscription fees due" tone={total-paid>0?"warning":""}/></div>
    {rows.length?<div className="master-revenue-scroll"><table className="master-revenue-table master-billing-table"><thead><tr><th>Tenant</th><th>Activated modules</th><th>Subtotal</th><th>GST</th><th>Total</th><th>Payment</th></tr></thead><tbody>{rows.map((invoice)=><tr key={invoice.id}><th>{invoice.companyName}<small>Hotel ID {invoice.hotelId}</small></th><td><div className="invoice-module-chips">{(invoice.lineItems||[]).map((item)=><span key={item.key}>{item.name}<b className="bill-amount">{money(item.price)}</b></span>)}</div></td><td><b className="bill-amount">{money(invoice.subtotal)}</b></td><td><b className="bill-amount">{money(invoice.tax)}</b><small>{invoice.taxRate}% GST</small></td><td><strong className="bill-amount">{money(invoice.total)}</strong></td><td><button className={`invoice-status ${invoice.status}`} onClick={()=>setStatus(invoice,invoice.status==='paid'?'due':'paid')}>{invoice.status==='paid'?<CheckCircle2 size={14}/>:<Clock3 size={14}/>} {invoice.status==='paid'?'Paid':'Mark paid'}</button></td></tr>)}</tbody><tfoot><tr><th colSpan="4">Monthly Byteberrytech revenue</th><td><strong className="bill-amount">{money(total)}</strong><small>{money(paid)} collected</small></td><td><b className="bill-amount">{money(total-paid)} due</b></td></tr></tfoot></table></div>:<div className="master-revenue-empty">No subscription invoices are available for this month.</div>}
  </section>;
}
function MasterPricingSlab(){
  const[pricing,setPricing]=useState(null),[editing,setEditing]=useState(false),[busy,setBusy]=useState("");
  useEffect(()=>{api('/module-pricing').then(setPricing).catch(()=>{})},[]);
  async function save(key){setBusy(key);try{await api(`/module-pricing/${key}`,{method:'PATCH',body:JSON.stringify({price:Number(pricing[key].price)})});setEditing(false)}finally{setBusy("")}}
  if(!pricing)return null;
  return <section className="master-pricing-slab"><header><div><span className="eyebrow">MASTER PRICING</span><h3>Module pricing slab</h3><p>Monthly prices used for new packages and unpaid SaaS invoices.</p></div><button className="secondary" onClick={()=>setEditing(value=>!value)}>{editing?'Finish editing':'Edit pricing'}</button></header><div>{Object.entries(pricing).map(([key,item])=><label key={key}><span><b>{item.name}</b><small>Per tenant / month</small></span>{editing?<span className="pricing-input">₹<input type="number" min="0" step="1" value={item.price} onChange={event=>setPricing({...pricing,[key]:{...item,price:event.target.value}})}/><button disabled={busy===key} onClick={()=>save(key)}>{busy===key?'Saving…':'Save'}</button></span>:<strong className="bill-amount">{money(item.price)}</strong>}</label>)}</div></section>;
}
function MasterLogin({ login }) {
  const [pin, setPin] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      login(
        await api("/login", { method: "POST", body: JSON.stringify({ pin }) }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="master-login">
      <section>
        <span className="logo">B</span>
        <span className="eyebrow">BYTEBERRYTECH MASTER</span>
        <h1>
          One master.
          <br />
          Every company.
        </h1>
        <p>Secure multi-company administration and database provisioning.</p>
        <form onSubmit={submit}>
          <input
            value={pin}
            onChange={(e) =>
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            placeholder="6-digit Master PIN"
            type="password"
            inputMode="numeric"
            autoFocus
          />
          {error ? <div className="form-error">{error}</div> : null}
          <button className="primary wide" disabled={busy || pin.length !== 6}>
            {busy ? "Verifying…" : "Open Master Control"}
          </button>
        </form>
      </section>
    </main>
  );
}
function CompanyRegistration({ close, refresh, toast }) {
  const [form, setForm] = useState({
      companyName: "",
      adminName: "",
      email: "",
      phone: "",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const database = `tenant_${form.companyName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")}`;
  async function register(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api("/companies", {
        method: "POST",
        body: JSON.stringify(form),
      });
      await refresh();
      toast(
        `${result.companyName} created · Hotel ID ${result.hotelId} · Admin PIN ${result.adminPin}`,
      );
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">NEW TENANT REGISTRATION</span>
      <h2>Register a hotel or café</h2>
      <p>
        A dedicated company workspace and initial Admin account will be created
        automatically.
      </p>
      <form className="modal-form" onSubmit={register}>
        <label>
          Hotel / business name
          <input
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            required
          />
        </label>
        <div className="database-preview">
          <Building2 size={17} />
          <span>Database to create</span>
          <code>{form.companyName.trim() ? database : "—"}</code>
        </div>
        <div className="database-preview"><Settings size={17}/><span>Login credentials</span><code>Generated automatically</code></div>
        <label>
          Admin name
          <input
            value={form.adminName}
            onChange={(e) => setForm({ ...form, adminName: e.target.value })}
            required
          />
        </label>
        <div className="form-grid">
          <label>
            Phone
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
        </div>
        <label>
          Email
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        {error ? <div className="form-error">{error}</div> : null}
        <button
          className="primary wide"
          disabled={busy}
        >
          {busy ? "Creating database…" : "Register & create database"}
        </button>
      </form>
    </Modal>
  );
}

const portalNav = {
  admin: [
    ["overview", "Overview", LayoutDashboard],
    ["tables", "Tables", Armchair],
    ["bookings", "Table Bookings", CalendarDays],
    ["orders", "Orders & Billing", ReceiptText],
    ["parcels", "Parcel Orders", Package],
    ["menu", "Food & Photos", UtensilsCrossed],
    ["stock", "Stock Management", Boxes],
    ["finance", "Finance Management", Wallet],
    ["staff", "Staff", Users],
    ["settings", "Settings", Settings],
  ],
  waiter: [
    ["overview", "Overview", LayoutDashboard],
    // ["attendance", "Check In / Out", Clock3], // Temporarily disabled; retain for later.
    ["floor", "Tables", Armchair],
    ["orders", "My Orders", ReceiptText],
  ],
  chef: [
    ["overview", "Overview", LayoutDashboard],
    // ["attendance", "Check In / Out", Clock3], // Temporarily disabled; retain for later.
    ["team", "Chef Management", Users],
    ["stock-booking", "Book Kitchen Stock", Boxes],
    ["dishes", "Dishes", UtensilsCrossed],
    ["kitchen", "Table Orders", ChefHat],
    ["parcels", "Parcel Queue", Package],
    ["ready", "Ready to Serve", CheckCircle2],
    ["preparation-history", "Preparation History", Clock3],
  ],
  juicer: [
    ["overview", "Overview", LayoutDashboard],
    // ["attendance", "Check In / Out", Clock3], // Temporarily disabled; retain for later.
    ["juices", "Juices", CupSoda],
    ["queue", "Table Orders", Armchair],
    ["parcel-queue", "Parcel Queue", Package],
    ["ready", "Ready Juices", CheckCircle2],
    ["preparation-history", "Preparation History", Clock3],
  ],
};
function ResponsiveNavigation({children,actions,title="Navigation"}) {
  const [open,setOpen]=useState(false);
  useEffect(()=>{const desktop=window.matchMedia('(min-width:1100px)');const resized=()=>{if(desktop.matches)setOpen(false)};desktop.addEventListener('change',resized);return()=>desktop.removeEventListener('change',resized)},[]);
  return <div className="responsive-navigation">
    <button type="button" className="responsive-menu-toggle" aria-label="Menu" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><MenuIcon size={22}/></button>
    <div className="responsive-menu-items">{children}</div>
    {open&&<Modal label="Navigation menu" className="mobile-navigation-drawer" close={()=>setOpen(false)}><div className="mobile-navigation-heading"><span className="eyebrow">WORKSPACE</span><h2>{title}</h2><p>Choose where you want to go</p></div><div onClick={event=>{if(event.target.closest('button'))setOpen(false)}}>{children}{actions&&<div className="mobile-navigation-account"><span className="eyebrow">YOUR ACCOUNT</span>{actions}</div>}</div></Modal>}
  </div>;
}

// Most-used destinations per role; everything else stays in the menu drawer.
const primaryTabs = {
  admin: ["overview", "tables", "orders", "parcels", "stock"],
  waiter: ["overview", "floor", "orders"],
  chef: ["kitchen", "parcels", "ready", "dishes", "overview"],
  juicer: ["queue", "parcel-queue", "ready", "juices", "overview"],
};
const tabLabels = { overview: "Home", orders: "Orders", parcels: "Parcels", stock: "Stock", kitchen: "Tables", queue: "Tables", "parcel-queue": "Parcels", ready: "Ready" };
function NoticeCentre({ notices, open }) {
  const [shown,setShown]=useState(false),root=useRef(null);
  useEffect(()=>{
    if(!shown)return;
    const outside=event=>{if(!root.current?.contains(event.target))setShown(false)},escape=event=>{if(event.key==="Escape"){setShown(false);root.current?.querySelector("button")?.focus()}};
    document.addEventListener("mousedown",outside);document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("mousedown",outside);document.removeEventListener("keydown",escape)};
  },[shown]);
  return <div className="notice-centre" ref={root}>
    <button type="button" aria-label={notices.length?`Notifications, ${notices.length} need attention`:"Notifications"} aria-expanded={shown} onClick={()=>setShown(!shown)}><Bell size={18}/>{notices.length?<i aria-hidden="true">{notices.length}</i>:null}</button>
    {shown?<div className="notice-panel" role="region" aria-label="Notifications"><h3>Needs attention</h3>{notices.length?notices.map(notice=><button type="button" key={notice.title} onClick={()=>{setShown(false);open(notice.page)}}><span><b>{notice.title}</b><small>{notice.detail}</small></span><ArrowRight size={16}/></button>):<p><CheckCircle2 size={18}/> You are all caught up.</p>}</div>:null}
  </div>;
}
function QuickJump({ nav, open }) {
  const [query,setQuery]=useState(""),[focused,setFocused]=useState(false),input=useRef(null);
  useEffect(()=>{const key=event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"&&input.current?.offsetParent){event.preventDefault();input.current.focus()}};document.addEventListener("keydown",key);return()=>document.removeEventListener("keydown",key)},[]);
  const matches=nav.filter(([,label])=>label.toLowerCase().includes(query.trim().toLowerCase()));
  const go=id=>{open(id);setQuery("");input.current?.blur()};
  return <div className="global-search" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setFocused(false)}}>
    <Search size={16}/>
    <input ref={input} value={query} onFocus={()=>setFocused(true)} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&query.trim()&&matches[0])go(matches[0][0]);if(event.key==="Escape"){setQuery("");input.current.blur()}}} placeholder="Go to a screen…" aria-label="Go to a screen"/>
    {focused&&query.trim()?<div className="quick-results">{matches.length?matches.map(([id,label,Icon])=><button type="button" key={id} onMouseDown={event=>event.preventDefault()} onClick={()=>go(id)}><Icon size={16}/>{label}</button>):<p>No matching screen</p>}</div>:null}
  </div>;
}
function Toast({ notice, tone }) {
  const [last,setLast]=useState("");
  useEffect(()=>{if(notice)setLast(notice)},[notice]);
  return <div role={tone==="error"?"alert":"status"} aria-live={tone==="error"?"assertive":"polite"} className={`toast ${tone} ${notice ? "show" : ""}`}>{tone==="error"?<CircleAlert size={18} aria-hidden="true"/>:<CheckCircle2 size={18} aria-hidden="true"/>}<span>{notice||<span aria-hidden="true">{last}</span>}</span></div>;
}
// Promise-based confirmation used for every destructive action.
let askConfirmation = null;
function confirmAction(options) { return askConfirmation ? askConfirmation(options) : Promise.resolve(window.confirm(options.title)); }
/** Asks a question with several answers. Resolves to the chosen value, or null when the dialog is closed. */
function chooseAction(options) { return askConfirmation ? askConfirmation(options) : Promise.resolve(null); }
function ConfirmHost() {
  const [request,setRequest]=useState(null);
  useEffect(()=>{const ask=options=>new Promise(resolve=>setRequest({...options,resolve}));askConfirmation=ask;return()=>{if(askConfirmation===ask)askConfirmation=null}},[]);
  if(!request)return null;
  const finish=answer=>{request.resolve(answer);setRequest(null)};
  if(request.choices)return <Modal close={()=>finish(null)} className="confirm-dialog choice-dialog" label={request.title}>
    {request.icon?<span className="confirm-icon choice-icon">{request.icon}</span>:null}<h2>{request.title}</h2>{request.message?<p>{request.message}</p>:null}
    <div className="confirm-actions">{request.choices.map(c=><button key={String(c.value)} type="button" className={c.primary?"primary":"secondary"} onClick={()=>finish(c.value)}>{c.label}</button>)}</div>
  </Modal>;
  return <Modal close={()=>finish(false)} className="confirm-dialog" label={request.title} hideX>
    <span className="confirm-icon"><AlertTriangle size={22}/></span><h2>{request.title}</h2><p>{request.message}</p>
    <div className="confirm-actions"><button type="button" className="secondary" onClick={()=>finish(false)}>{request.cancelLabel||"Keep it"}</button><button type="button" className="danger" onClick={()=>finish(true)}>{request.confirmLabel||"Delete"}</button></div>
  </Modal>;
}

function Shell({ role, user, page, setPage, logout, children, settings, navBadges = {}, notices = [] }) {
  const [profileOpen,setProfileOpen]=useState(false),[profile,setProfile]=useState(user);
  useEffect(()=>{if(window.matchMedia('(max-width:1099px)').matches)window.scrollTo({top:0,left:0,behavior:'instant'})},[page]);
  const navModule={tables:"tables",floor:"tables",bookings:"bookings",orders:"billing",parcels:"parcels",menu:"menu",stock:"stock",finance:"finance",staff:"staff",team:"staff","stock-booking":"stock",dishes:"menu",kitchen:"kitchen",ready:"kitchen",juices:"juicer",queue:"juicer","parcel-queue":"juicer"};
  const visibleNav=portalNav[role].filter(([id])=>!navModule[id]||user.modules?.[navModule[id]]!==false);
  useEffect(() => {
    if (!visibleNav.some(([id]) => id === page)) setPage("overview");
  }, [page, setPage, user.modules]);
  async function openProfile(){setProfileOpen(true);try{setProfile(await api("/profile"))}catch{/* Keep the signed-in identity visible if loading fails. */}}
  const [collapsed,setCollapsed]=usePreference("knockout-sidebar-collapsed",false);
  const current=visibleNav.find(([id])=>id===page);
  const primaryNav=visibleNav.filter(([id])=>primaryTabs[role].includes(id)).sort((a,b)=>primaryTabs[role].indexOf(a[0])-primaryTabs[role].indexOf(b[0]));
  const headerActions = (<div className="header-actions">
            <NoticeCentre notices={notices} open={setPage}/>
            <div className="header-user">
              <button className="header-profile" onClick={openProfile} title="Open my profile">
                <span className="header-avatar">{profile.profileImageUrl?<img src={profile.profileImageUrl} alt=""/>:profile.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}</span>
                <span className="header-user-copy"><b>{profile.name}</b><small>{role} · Edit profile</small></span>
              </button>
              <button className="header-logout" onClick={logout} title="Logout" aria-label="Logout"><LogOut size={17}/></button>
            </div>
          </div>);
  const template = useTemplate(), Layout = shellLayouts[template.shell] || shellLayouts.sidebar;
  const groupOf = (id) => ["menu","stock","finance","staff","team","stock-booking","dishes","juices"].includes(id) ? "Manage" : ["settings","preparation-history"].includes(id) ? "More" : "Service";
  const navGroups = ["Service","Manage","More"].map((group) => [group, visibleNav.filter(([id]) => groupOf(id) === group)]).filter(([, items]) => items.length);
  const nav = (<nav aria-label={`${role} navigation`}>
          {navGroups.map(([group, items]) => <div className="nav-group" key={group}><small className="nav-group-title">{group}</small>{items.map(([id, label, Icon]) => (
            <button
              key={id}
              className={page === id ? "active" : ""}
              aria-current={page === id ? "page" : undefined}
              onClick={() => setPage(id)}
              title={collapsed ? label : undefined}
            >
              <Icon size={18} />
              <span className="nav-label">{label}</span>
              {navBadges[id] > 0 ? (
                <span className="nav-count-badge">{navBadges[id]}</span>
              ) : null}
            </button>
          ))}</div>)}
        </nav>);
  const parts = {
    brand: <div className="brand">
          <span className="logo restaurant-sidebar-logo"><RestaurantLogo url={settings?.logoUrl} fallback="B"/></span>
          <div>
            <b>{user.companyName || "Your hotel"}</b>
            <small>{role} portal</small>
            <span className="mobile-page-title" aria-hidden="true">{current?.[1]}</span>
          </div>
        </div>,
    nav,
    navigation: <ResponsiveNavigation title={user.companyName || "Your hotel"}>{nav}</ResponsiveNavigation>,
    toggle: <button type="button" className="sidebar-toggle" aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)} title={collapsed?"Expand sidebar":"Collapse sidebar"}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}<span className="nav-label">{collapsed?"Expand sidebar":"Collapse"}</span></button>,
    account: <div className="mobile-header-account">
          <NoticeCentre notices={notices} open={setPage}/>
          <button type="button" className="mobile-header-name" onClick={openProfile} title={profile.name} aria-label={`Open profile for ${profile.name}`}>{profile.name?.trim().split(/\s+/)[0] || "Profile"}</button>
          <button type="button" onClick={logout} aria-label="Logout" title="Logout"><LogOut size={18}/></button>
        </div>,
    title: <div className="topbar-title"><small>{user.companyName || "Your hotel"}</small><b>{current?.[1]}</b></div>,
    wordmark: <div className="masthead-brand"><span className="logo restaurant-sidebar-logo"><RestaurantLogo url={settings?.logoUrl} fallback="B"/></span><b>{user.companyName || "Your hotel"}</b></div>,
    search: <QuickJump nav={visibleNav} open={setPage}/>,
    actions: headerActions,
    footer: <footer className="powered-by-knockout">Powered by <b>Byteberrytech</b></footer>,
    tabbar: <nav className="mobile-tabbar" aria-label="Quick navigation">
        {primaryNav.map(([id,label,Icon])=><button type="button" key={id} className={page===id?"active":""} aria-current={page===id?"page":undefined} aria-label={`${label}${navBadges[id]>0?`, ${navBadges[id]} active`:""}`} onClick={()=>setPage(id)}><span><Icon size={21}/>{navBadges[id]>0?<i>{navBadges[id]>99?"99+":navBadges[id]}</i>:null}</span><small>{tabLabels[id]||label}</small></button>)}
      </nav>,
    overlay: profileOpen?<ProfileEditor user={profile} close={()=>setProfileOpen(false)} saved={(updated)=>{const next={...user,...updated};setProfile(next);sessionStorage.setItem("knockout-portal-user",JSON.stringify(next));window.dispatchEvent(new CustomEvent("knockout:profile-updated",{detail:next}));setProfileOpen(false)}}/>:null,
  };
  return <Layout parts={parts} shellClass={`shell layout-${template.shell} role-${role} ${role === "waiter" ? "waiter-layout" : ""} ${collapsed && template.shell === "sidebar" ? "sidebar-collapsed" : ""}`}>{children}</Layout>;
}

function ProfileEditor({user,close,saved}){
  const[form,setForm]=useState({name:user.name||"",phone:user.phone||"",email:user.email||""}),[image,setImage]=useState(null),[preview,setPreview]=useState(user.profileImageUrl||""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  function choose(file){if(!file)return;if(!file.type.startsWith("image/")){setError("Choose a JPG, PNG, or WebP image");return}if(file.size>5*1024*1024){setError("Profile photo must be smaller than 5 MB");return}setError("");setImage(file);setPreview(URL.createObjectURL(file))}
  async function submit(event){event.preventDefault();setBusy(true);setError("");try{const body=new FormData();body.append("name",form.name);body.append("phone",form.phone);body.append("email",form.email);if(image)body.append("image",image);const updated=await apiForm("/profile",body,{method:"PATCH"});saved({...form,...updated,profileImageUrl:updated.profileImageUrl||preview})}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <Modal close={close} hideClose={busy}><div className="profile-editor-head"><label className="profile-photo-picker"><span>{preview?<img src={preview} alt="Profile preview"/>:form.name.split(" ").map(part=>part[0]).join("").slice(0,2)}</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>choose(event.target.files[0])}/><small>Change photo</small></label><div><span className="eyebrow">MY ACCOUNT</span><h2>Edit your profile</h2><p>{String(user.role||"").toUpperCase()} portal identity</p></div></div><form className="modal-form" onSubmit={submit}><label>FULL NAME<input required value={form.name} onChange={event=>setForm({...form,name:event.target.value})}/></label><div className="form-grid"><label>MOBILE NUMBER<input value={form.phone} onChange={event=>setForm({...form,phone:event.target.value})} inputMode="tel" placeholder="9876543210"/></label><label>EMAIL ADDRESS<input type="email" value={form.email} onChange={event=>setForm({...form,email:event.target.value})} placeholder="name@company.com"/></label></div>{error?<div className="form-error">{error}</div>:null}<button className="primary wide" disabled={busy}>{busy?"Saving profile…":"Save profile"}</button></form></Modal>
}
function PageHead({ kicker, title, sub, action }) {
  return (
    <div className="page-head">
      <div>
        <span className="eyebrow">{kicker}</span>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}
function Stat({ icon: Icon, label, value, note, tone = "" }) {
  return (
    <div className={`stat ${tone}`}>
      <span>
        <Icon size={18} />
      </span>
      <div>
        <small>{label}</small>
        <b>{value}</b>
        <em>{note}</em>
      </div>
    </div>
  );
}
function ThemeSelect({ value, onChange, options, placeholder = "Choose an option", disabled = false, className = "" }) {
  const [open, setOpen] = useState(false), root = useRef(null), normalized = options.map((option) => typeof option === "string" ? { value: option, label: option } : option), selected = normalized.find((option) => String(option.value) === String(value));
  useEffect(() => {
    const close = (event) => !root.current?.contains(event.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(()=>{
    if(!open)return;
    const viewport=window.visualViewport;
    const position=()=>{
      const menu=root.current?.querySelector('.theme-select-menu');if(!menu)return;
      const rect=root.current.getBoundingClientRect(),bounds=root.current.closest('.modal')?.getBoundingClientRect(),viewTop=viewport?.offsetTop||0;
      const top=Math.max(viewTop,bounds?.top||viewTop),bottom=Math.min(viewTop+(viewport?.height||innerHeight),bounds?.bottom||Infinity);
      const below=bottom-rect.bottom-12,above=rect.top-top-12,flip=below<160&&above>below;
      menu.style.top=flip?'auto':'calc(100% + 4px)';menu.style.bottom=flip?'calc(100% + 4px)':'auto';
      menu.style.maxHeight=`${Math.max(44,Math.min(260,flip?above:below))}px`;
    };
    position();viewport?.addEventListener('resize',position);window.addEventListener('resize',position);
    return()=>{viewport?.removeEventListener('resize',position);window.removeEventListener('resize',position)};
  },[open]);
  function handleKeys(event) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); root.current.querySelector("button")?.focus(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!open) { setOpen(true); requestAnimationFrame(() => root.current?.querySelector('[role="option"]:not(:disabled)')?.focus()); return; }
    const items = [...root.current.querySelectorAll('[role="option"]:not(:disabled)')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }
  return <div ref={root} onKeyDown={handleKeys} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} className={`theme-select ${open ? "open" : ""} ${disabled ? "disabled" : ""} ${className}`}>
    <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}><span className={selected ? "" : "placeholder"}>{selected?.label || placeholder}</span><ChevronRight size={15}/></button>
    {open ? <div className="theme-select-menu" role="listbox">{normalized.map((option) => <button type="button" role="option" aria-selected={String(option.value) === String(value)} className={String(option.value) === String(value) ? "selected" : ""} disabled={option.disabled} key={String(option.value)} onClick={() => { onChange(option.value); setOpen(false); root.current.querySelector("button")?.focus(); }}><span>{option.label}</span>{option.note ? <small>{option.note}</small> : null}{String(option.value) === String(value) ? <CheckCircle2 size={14}/> : null}</button>)}</div> : null}
  </div>;
}

function Admin({ data, refresh, user, logout, toast }) {
  const [page, setPage] = useState("overview"), [booking, setBooking] = useState(false);
  const pendingStockRequests = (data.stockRequests || []).filter((request) => request.status !== "resolved"), lowStock = (data.inventory || []).filter((item) => item.quantity <= item.min);
  const pendingStaff = (data.staffRequests || []).filter((r) => r.approvalStatus === "pending"), billing = data.orders.filter((o) => o.status === "billing_requested");
  const [settingsTab, setSettingsTab] = useState("business"), [payIntent, setPayIntent] = useState(null);
  const openPage = (next) => { if (next === "appearance") { setSettingsTab("appearance"); setPage("settings"); } else setPage(next); };
  const notices = [
    user.templateNotice && { title: `Template request ${user.templateNotice.status}`, detail: `${user.templateNotice.templateName} · open Appearance`, page: "appearance" },
    billing.length && { title: `${billing.length} table${billing.length === 1 ? "" : "s"} waiting to pay`, detail: billing.some(hasParcel) ? `Parcel to hand over · ${billing.filter(hasParcel).length === 1 ? "1 bill" : `${billing.filter(hasParcel).length} bills`}` : billing.length === 1 ? "Take payment now" : "Take payment, oldest first", page: "tables", action: () => { setPayIntent([...billing].sort((a, b) => a.id - b.id)[0].id); setPage("tables"); } },
    pendingStaff.length && { title: `${pendingStaff.length} pending staff approval${pendingStaff.length === 1 ? "" : "s"}`, detail: "Review chef requests", page: "staff" },
    pendingStockRequests.length && { title: `${pendingStockRequests.length} kitchen stock request${pendingStockRequests.length === 1 ? "" : "s"}`, detail: "Chef requested replenishment", page: "stock" },
    lowStock.length && { title: `${lowStock.length} low-stock item${lowStock.length === 1 ? "" : "s"}`, detail: "At or below minimum level", page: "stock" },
  ].filter(Boolean);
  return (
    <>
      <Shell
        notices={notices}
        role="admin"
        settings={data.settings}
        user={user}
        page={page}
        setPage={openPage}
        logout={logout}
      >
        {page === "overview" && <AdminDashboard data={data} setPage={openPage} user={user} notices={notices} />}{" "}
        {page === "tables" && (
          <AdminTables data={data} refresh={refresh} toast={toast} user={user} payIntent={payIntent} clearPayIntent={() => setPayIntent(null)} />
        )}{" "}
        {page === "bookings" && <Bookings data={data} refresh={refresh} toast={toast} open={(date) => setBooking(date || true)} />}{" "}
        {page === "orders" && <AdminOrders data={data} />}{" "}
        {page === "parcels" && (
          <ParcelPanel
            data={data}
            refresh={refresh}
            user={user}
            toast={toast}
          />
        )}{" "}
        {page === "menu" && (
          <MenuManager data={data} refresh={refresh} toast={toast} />
        )}{" "}
        {page === "stock" && (
          <Stock data={data} refresh={refresh} toast={toast} user={user} />
        )}{" "}
        {page === "finance" && (
          <DailyFinance
            data={data}
            refresh={refresh}
            toast={toast}
            user={user}
          />
        )}{" "}
        {page === "staff" && (
          <StaffManagement data={data} refresh={refresh} toast={toast} />
        )}{" "}
        {page === "settings" && (
          <><div className="menu-tabs settings-tabs" role="group" aria-label="Settings sections"><button type="button" className={settingsTab === "business" ? "active" : ""} aria-pressed={settingsTab === "business"} onClick={() => setSettingsTab("business")}>Business & Billing</button><button type="button" className={settingsTab === "appearance" ? "active" : ""} aria-pressed={settingsTab === "appearance"} onClick={() => setSettingsTab("appearance")}>Appearance & Templates</button></div>
          {settingsTab === "appearance" ? <><PageHead kicker="ADMIN SETTINGS" title="Appearance & Templates" sub="Choose how your workspace looks for Admin, Waiter, Chef and Juicer."/><Suspense fallback={<p role="status" className="panel">Loading templates…</p>}><AppearancePanel toast={toast} confirm={confirmAction} refresh={refresh} refreshKey={data}/></Suspense></> : <SettingsPanel data={data} refresh={refresh} toast={toast} />}</>
        )}
        {booking ? <BookingModal data={data} initialDate={typeof booking === "string" ? booking : undefined} close={() => setBooking(false)} refresh={refresh} toast={toast} /> : null}
      </Shell>
    </>
  );
}
function PanelHead({ title, sub, action }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}
function orderDepartmentProgress(order, data, wantsJuice) {
  if (!order) return null;
  const lines = order.items
    .map((line) => ({
      ...line,
      menu: data.menu.find((item) => item.id === line.menuId),
    }))
    .filter(
      (line) =>
        (isJuiceItem(line.menu)) ===
        wantsJuice,
    );
  if (!lines.length) return null;
  const status = lines.every((line) => ["collected","received"].includes(line.handoffStatus)) ? "collected" : lines.every((line) => line.itemStatus === "ready")
    ? "ready"
    : lines.every((line) => (line.itemStatus || "new") === "new")
      ? "new"
      : "preparing";
  const names = lines.map((line) => `${line.qty}× ${line.menu?.name || "Menu item"}${line.portion ? ` (${line.portion})` : ""}`);
  return {
    key: wantsJuice ? "juice" : "dish",
    label: wantsJuice ? "Juice station" : "Kitchen dishes",
    status,
    count: lines.reduce((sum, line) => sum + line.qty, 0),
    names,
  };
}
function AdminTables({ data, refresh, toast, user, payIntent, clearPayIntent }) {
  const [selected, setSelected] = useState(null),
    [creating, setCreating] = useState(false),
    [editing, setEditing] = useState(null),
    [billOrder, setBillOrder] = useState(null),
    [payOrder, setPayOrder] = useState(null),
    [statusFilter, setStatusFilter] = useState("all"),
    table = data.tables.find((t) => t.id === selected);
  const filteredTables = statusFilter === "all" ? data.tables : data.tables.filter((t) => t.status === statusFilter);
  useEffect(() => {
    if (!payIntent) return;
    const due = data.orders.find((o) => o.id === payIntent && o.status === "billing_requested" && o.paymentStatus !== "paid");
    if (due) setPayOrder(due);
    clearPayIntent?.();
  }, [payIntent]);
  return (
    <>
      <PageHead
        kicker="FLOOR MANAGEMENT"
        title="All Tables"
        sub="Add or edit table details and inspect their live service status."
        action={
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Add table
          </button>
        }
      />
      <TableSummary data={data} activeFilter={statusFilter} onFilterChange={setStatusFilter} />
      <div className="table-grid">
        {filteredTables.map((t) => (
          <TableCard
            key={t.id}
            table={t}
            order={data.orders.find((o) => o.id === t.orderId)}
            data={data}
            onClick={() => setSelected(t.id)}
            onEdit={() => setEditing(t)}
            onMarkClean={async (tbl) => { try { const message = await markTableClean(tbl); await refresh(); toast(message); } catch (e) { toast(e.message, "error"); } }}
            onBill={(order) => activeTableSessions(data,t.id).length>1?setSelected(t.id):setBillOrder(order)}
            onPay={(order) => activeTableSessions(data,t.id).length>1?setSelected(t.id):setPayOrder(order)}
          />
        ))}
      </div>
      {table ? (
        <TableSessionHub adminMode
          table={table}
          order={data.orders.find((o) => o.id === table.orderId)}
          data={data}
          close={() => setSelected(null)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
      {editing ? <TableEditor table={editing} close={() => setEditing(null)} refresh={refresh} toast={toast}/> : null}
      {creating ? (
        <TableEditor
          close={() => setCreating(false)}
          refresh={refresh}
          toast={toast}
        />
      ) : null}
      {billOrder ? (
        <Modal close={() => setBillOrder(null)} wide>
          <span className="eyebrow">DINE-IN BILL</span>
          <h2>
            Table {data.tables.find((t) => t.id === billOrder.tableId)?.number} · Bill #{billNumber(billOrder)}
          </h2>
          <div className="table-bill-preview">
            <BillReceipt
              table={data.tables.find((t) => t.id === billOrder.tableId)}
              order={billOrder}
              data={data}
              bill={calculateBill(billOrder, data)}
            />
            <aside>
              <Printer size={30} />
              <span className="eyebrow">READY TO PRINT</span>
              <h3 className="bill-amount">{money(calculateBill(billOrder, data).total)}</h3>
              <p>Review the complete table bill and print a copy for the customer.</p>
              <button className="primary wide" onClick={openPrinter}>
                <Printer size={17} /> Print bill
              </button>
              {billOrder.status === "billing_requested" ? (
                <button
                  className="secondary wide"
                  onClick={() => {
                    setBillOrder(null);
                    setPayOrder(billOrder);
                  }}
                >
                  Continue to payment <ArrowRight size={16} />
                </button>
              ) : null}
            </aside>
          </div>
        </Modal>
      ) : null}
      {payOrder ? (
        <AdminBillPopup
          order={payOrder}
          table={data.tables.find((t) => t.id === payOrder.tableId)}
          data={data}
          refresh={refresh}
          toast={toast}
          close={() => setPayOrder(null)}
        />
      ) : null}
    </>
  );
}
function TableSummary({ data, activeFilter = "all", onFilterChange }) {
  const current = activeFilter || "all";
  const handleClick = (status) => {
    if (!onFilterChange) return;
    onFilterChange(current === status ? "all" : status);
  };
  return (
    <div className="summary-strip">
      {["available", "occupied", "reserved", "cleaning"].map((s) => (
        <button
          key={s}
          type="button"
          className={`summary-strip-btn ${current === s ? "active" : ""}`}
          onClick={() => handleClick(s)}
          title={`Filter by ${s} tables`}
        >
          <i className={s} />
          <b>{data.tables.filter((t) => t.status === s).length}</b>
          <span>{s}</span>
        </button>
      ))}
      <button
        type="button"
        className={`summary-strip-btn ${current === "all" ? "active" : ""}`}
        onClick={() => handleClick("all")}
        title="Show all tables"
      >
        <Armchair size={17} />
        <b>{data.tables.length}</b>
        <span>Total tables</span>
      </button>
    </div>
  );
}
function TableCard({ table, order, data, onClick, onBill, onPay, onEdit, onWaiterAction, onSeatGuests, onMarkClean }) {
  useNow();
  const idle =
      table.status === "cleaning" ? "Cleaning in progress" : "Clean & ready",
    paymentRequested = order?.status === "billing_requested",
    kitchenStatus = order
      ? {
          new: { key: "kitchen-new", label: "New order" },
          preparing: { key: "kitchen-preparing", label: "Preparing" },
          ready: { key: "kitchen-ready", label: "Ready to serve" },
          collected: { key: "kitchen-collected", label: "Collected" },
          received: { key: "kitchen-received", label: "Order received" },
          served: { key: "kitchen-served", label: "Served" },
          billing_requested: {
            key: "payment-requested",
            label: hasParcel(order) ? "Payment requested · Parcel" : "Payment requested",
          },
        }[order.status]
      : null,
    emptyGroup = !!order && !order.items?.length,
    groups = activeTableSessions(data, table.id),
    seats = tableSeats(data, table),
    canSeatMore = !!onSeatGuests && groups.length > 0 && !table.activeBookingId && table.status !== "cleaning",
    canMarkClean = !!onMarkClean && table.status === "cleaning" && !groups.length && !table.orderId,
    upcoming = upcomingBooking(data, table.id),
    nextStep = onWaiterAction && activeTableSessions(data, table.id).length === 1 ? waiterNextAction(order) : null,
    visibleStatus = groups.length > 1 && !paymentRequested ? { key: "occupied", label: "Shared" } : emptyGroup ? { key: "occupied", label: "Seated" } : kitchenStatus || {
      key: table.status,
      label: table.status,
    },
    departments = order
      ? [
          orderDepartmentProgress(order, data, false),
          orderDepartmentProgress(order, data, true),
        ].filter(Boolean)
      : [],
    ageMinutes = order
      ? Math.max(0, Math.floor((Date.now() - new Date(order.createdAt)) / 60000))
      : 0,
    needsAttention =
      ageMinutes >= 20 && departments.some((item) => item.status !== "ready");
  return (
    <article
      className={`table-card ${table.status} ${kitchenStatus?.key || ""}`}
    >
      <button className="table-card-main" onClick={onClick}>
        <div>
          <span className="table-number">
            T{String(table.number).padStart(2, "0")}
          </span>
          <em className={`table-status-badge ${visibleStatus.key}`}>
            <i />
            {visibleStatus.label}
          </em>
        </div>
        {paymentRequested ? (
          <div className="table-payment-alert">
            <Bell size={15} /> {hasParcel(order) ? "Billing requested · parcel to hand over" : "Waiter sent this table for billing"}
          </div>
        ) : null}
        {order?.items?.some((it) => {
          const isNew = (order.status || "new") === "new" && (it.itemStatus || "new") === "new";
          if (!isNew) return false;
          const m = data.menu.find((x) => x.id === it.menuId);
          return !m?.available || it.note?.includes("[NOT AVAILABLE]");
        }) ? (
          <div className="table-unavailable-alert">
            <AlertTriangle size={13} /> Kitchen: Dish Out of Stock
          </div>
        ) : null}
        {groups.length > 1 ? (
          <span className="table-card-groups" aria-label={`${groups.length} groups at this table`}>
            {groups.map((group) => <span key={group.id} className={`table-card-group ${group.status}`}><b>{group.guestName || "Walk-in Guest"} · #{group.id}</b><small>{group.guestCount || 1} guest{(group.guestCount || 1) === 1 ? "" : "s"} · {groupStatusLabel(group)}</small></span>)}
          </span>
        ) : null}
        {groups.length <= 1 && emptyGroup ? <div className="table-empty-group"><UtensilsCrossed size={14}/> No items yet · tap to order</div> : null}
        {groups.length <= 1 && order && !paymentRequested && !emptyGroup ? (
          <div className="table-production-monitor">
            <div className="table-production-head">
              <span>Live preparation</span>
              {needsAttention ? <b><Clock3 size={11}/> Needs attention</b> : null}
            </div>
            {departments.map((department) => (
              <div className={`table-production-row ${department.key} ${department.status}`} key={department.key}>
                <span className="production-icon">
                  {department.key === "juice" ? <CupSoda size={14}/> : <ChefHat size={14}/>}
                </span>
                <span className="production-copy">
                  <small>{department.label} · {department.count} item{department.count === 1 ? "" : "s"}</small>
                  <b>{department.names.slice(0, 2).join(" · ")}{department.names.length > 2 ? ` +${department.names.length - 2} more` : ""}</b>
                </span>
                <em>{department.status}</em>
              </div>
            ))}
          </div>
        ) : null}
        <h3>
          {groups.length > 1 ? `${groups.length} groups` : table.status === "reserved"
            ? "Reserved table"
            : table.guestName ||
              (table.status === "cleaning" ? "Being cleaned" : "Ready for guests")}
        </h3>
        <p>
          <Users size={13} />
          <span className="table-card-capacity">{groups.length ? `${seats.taken} of ${table.seats} seats taken · ${seats.free ? `${seats.free} free` : seats.taken > table.seats ? "over capacity" : "full"}` : `${table.seats} seats`} · {table.area}</span>
        </p>
        {upcoming && table.status !== "reserved" ? <p className="table-card-upcoming"><CalendarDays size={13}/><span>Booked {bookingTimeLabel(upcoming.bookingTime)} · {upcoming.guestName || "Guest"}{upcoming.guestCount ? ` · ${upcoming.guestCount}` : ""}</span></p> : null}
        {groups.length > 1 ? (
          <footer>
            <Clock3 size={13} />
            {elapsed([...groups].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0].createdAt)}
            <b>{groups.length} bills</b>
          </footer>
        ) : order ? (
          <footer>
            <Clock3 size={13} />
            {elapsed(order.createdAt)}
            <b>#{billNumber(order)}</b>
          </footer>
        ) : table.activeBookingId ? (
          <footer><CheckCircle2 size={13}/> Guest seated · Take order</footer>
        ) : table.bookingTime ? (
          <footer>
            <CalendarDays size={13} />
            {table.bookingTime}
            <b>Booked</b>
          </footer>
        ) : (
          <footer>
            <CheckCircle2 size={13} />
            {idle}
          </footer>
        )}
      </button>
      {onEdit || nextStep || canSeatMore || canMarkClean || (order && (onBill || (paymentRequested && onPay))) ? (
        <div className={`table-card-actions ${paymentRequested ? "urgent" : ""}`}>
          {canMarkClean ? <button type="button" className="mark-clean" onClick={() => onMarkClean(table)}><CheckCircle2 size={14}/> Mark clean</button> : null}
          {canSeatMore ? <button type="button" className="seat-more" onClick={() => onSeatGuests(table)}><Plus size={14}/> New group{seats.free ? ` · ${seats.free} free` : ""}</button> : null}
          {nextStep ? <button type="button" className={nextStep.kind === "bill" ? "pay" : "deliver"} onClick={() => onWaiterAction(order, nextStep.kind)}>{nextStep.kind === "deliver" ? <CheckCircle2 size={14}/> : <ReceiptText size={14}/>} {nextStep.label}</button> : null}
          {onEdit ? <button type="button" className="table-edit" aria-label={`Edit Table ${table.number}`} onClick={onEdit}><Pencil size={14}/> Edit</button> : null}
          {order && onBill ? (
            <button onClick={() => onBill(order)}>
              <Printer size={14} /> Bill / Print
            </button>
          ) : null}
          {order && paymentRequested && onPay ? (
            <button className="pay" onClick={() => onPay(order)}>
              <Wallet size={14} /> Pay
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
function AdminTableDetails({ table, order, data, close, refresh, toast, user }) {
  const [billing, setBilling] = useState(false),
    [paying, setPaying] = useState(false);
  const lines =
      order?.items.map((i) => ({
        ...i,
        menu: data.menu.find((m) => m.id === i.menuId),
      })) || [],
    subtotal = lines.reduce((sum, i) => sum + unitPrice(i, i.menu) * i.qty, 0),
    departments = order
      ? [orderDepartmentProgress(order, data, false), orderDepartmentProgress(order, data, true)].filter(Boolean)
      : [];
  async function remove() {
    if (!(await confirmAction({title:`Delete Table ${table.number}?`,message:"The table is removed from the Admin and Waiter floor views. Past orders are kept.",confirmLabel:"Delete table"}))) return;
    try {
      await api(`/tables/${table.id}`, { method: "DELETE" });
      await refresh();
      toast(`Table ${table.number} deleted`);
      close();
    } catch (e) {
      toast(e.message, "error");
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">LIVE TABLE STATUS</span><button type="button" className="secondary" onClick={close}>All groups</button>
      <div className="table-detail-title">
        <div>
          <h2>Table {table.number}</h2>{order&&<p>{order.guestName||'Walk-in Guest'} · Bill #{billNumber(order)} · {order.guestCount||1} guests</p>}
          <p>
            {table.area} · {table.seats} seats
          </p>
        </div>
        <Status status={table.status} />
      </div>
      <div className="table-detail-grid">
        <div>
          <small>Current status</small>
          <b>{table.status === "cleaning" ? "Under cleaning" : table.status}</b>
        </div>
        <div>
          <small>{table.status === "reserved" ? "Reservation" : "Guest"}</small>
          <b>{table.status === "reserved" ? "Reserved table" : table.guestName || "No guest assigned"}</b>
        </div>
        <div>
          <small>Reservation time</small>
          <b>{table.bookingTime || "Not reserved"}</b>
        </div>
        <div>
          <small>Active order</small>
          <b>{order ? `Bill #${billNumber(order)}` : "None"}</b>
        </div>
      </div>
      {hasParcel(order) ? <div className="takeaway-banner" role="status"><Package size={20}/><div><b>Takeaway — hand over the parcel</b><small>{order.items.some((i) => i.takeaway) ? "Items marked Parcel are packed to take away." : "The waiter says this guest has a parcel to collect."}</small></div></div> : null}
      {order ? (
        <section className="table-order-detail">
          <div className="panel-head">
            <div>
              <h2>Current order</h2>
              <p>
                Kitchen status: {order.status} · Waiter: {order.waiter}
              </p>
            </div>
            <Status status={order.status} />
          </div>
          <div className="table-detail-production">
            {departments.map((department) => <div className={`${department.key} ${department.status}`} key={department.key}><span>{department.key === "juice" ? <CupSoda size={16}/> : <ChefHat size={16}/>}<b>{department.label}</b></span><em>{department.status}</em><p>{department.names.join(" · ")}</p></div>)}
          </div>
          {lines.map((i, index) => (
            <div className="detail-line" key={`${i.menuId}-${index}`}>
              <span>
                {i.qty} × {i.menu?.name || "Menu item"}<PortionTag portion={i.portion}/><ChangedCombo line={i} dish={i.menu}/>
              </span>
              <b className="bill-amount">{money(unitPrice(i, i.menu) * i.qty)}</b>
            </div>
          ))}
          <div className="detail-total">
            <span>Current subtotal</span>
            <b className="bill-amount">{money(subtotal)}</b>
          </div>
          <div className="table-detail-bill-actions">
            <button className="secondary" onClick={() => setBilling(true)}>
              <Printer size={14} /> Bill / Print
            </button>
            {order.status === "billing_requested" ? (
              <button className="primary" onClick={() => setPaying(true)}>
                <Wallet size={14} /> Pay bill
              </button>
            ) : null}
            <DeleteGroupButton order={order} refresh={refresh} toast={toast}/>
          </div>
        </section>
      ) : (
        <div className="empty-table-detail">
          <CheckCircle2 size={28} />
          <h3>
            {table.status === "cleaning"
              ? "Cleaning team is preparing this table"
              : "No active order"}
          </h3>
          <p>This status is updated live from the Waiter portal.</p>
          {table.status !== "cleaning" ? <small>Table orders are created from the Waiter portal.</small> : null}
        </div>
      )}
      <button className="delete-table-btn" disabled={!!order} onClick={remove}>
        <Trash2 size={15} /> Delete table
      </button>
      {billing ? (
        <Modal close={() => setBilling(false)} wide>
          <BillReceipt table={table} order={order} data={data} bill={calculateBill(order, data)} />
        </Modal>
      ) : null}
      {paying ? (
        <AdminBillPopup
          order={order}
          table={table}
          data={data}
          refresh={refresh}
          toast={toast}
          close={() => {
            setPaying(false);
            close();
          }}
        />
      ) : null}
    </Modal>
  );
}
function TableEditor({ table, close, refresh, toast }) {
  const [form, setForm] = useState(table ? {number:table.number,seats:table.seats,area:table.area} : { number: "", seats: 4, area: "Main Hall" }),
    [error, setError] = useState(""), [saving,setSaving] = useState(false);
  const saveLock=useRef(false);
  async function save(e) {
    e.preventDefault();
    if(saveLock.current)return;saveLock.current=true;setSaving(true);
    setError("");
    try {
      await api(table ? `/tables/${table.id}` : "/tables", { method: table ? "PATCH" : "POST", body: JSON.stringify({...form,...(table?{previous:{number:table.number,seats:table.seats,area:table.area}}:{})}) });
      await refresh();
      toast(`Table ${form.number} ${table ? "updated" : "added"}`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {saveLock.current=false;setSaving(false);}
  }
  return (
    <Modal close={close} hideClose={saving}>
      <span className="eyebrow">FLOOR SETUP</span>
      <h2>{table ? "Edit table details" : "Add a table"}</h2>
      <p>{table ? "Update the table number, seats and service area." : "Create a new table for Admin and Waiter floor views."}</p>
      <form className="modal-form" onSubmit={save}>
        <div className="form-grid">
          <label>
            Table number
            <input
              required
              type="number"
              min="1"
              max="2147483647"
              disabled={saving}
              value={form.number}
              onChange={(e) => setForm({ ...form, number: e.target.value })}
            />
          </label>
          <label>
            Number of seats
            <input
              required
              type="number"
              min="1"
              max="2147483647"
              disabled={saving}
              value={form.seats}
              onChange={(e) => setForm({ ...form, seats: e.target.value })}
            />
          </label>
        </div>
        <label>
          Service area
          <input
            required
            maxLength={80}
            disabled={saving}
            value={form.area}
            onChange={(e) => setForm({ ...form, area: e.target.value })}
            placeholder="Main Hall, Terrace, Rooftop…"
          />
        </label>
        {error ? <div className="form-error" role="alert">{error}</div> : null}
        <button className="primary wide" disabled={saving}>
          {saving ? "Saving…" : table ? "Save changes" : "Add table"}
        </button>
      </form>
    </Modal>
  );
}
function OperationsCalendar({ orders, kicker, title, sub, label, onSelect, action }) {
  const today = new Date(), [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1)),
    year = month.getFullYear(), monthIndex = month.getMonth(), days = new Date(year, monthIndex + 1, 0).getDate(),
    leading = new Date(year, monthIndex, 1).getDay(), cells = [...Array(leading).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const keyFor = (day) => `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return <>
    <PageHead kicker={kicker} title={title} sub={sub} action={action}/>
    <section className="finance-calendar operations-calendar">
      <header><div><span>{label}</span><h2>{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2></div><div>
        <button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={18}/></button>
        <button className="calendar-today" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button>
        <button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={18}/></button>
      </div></header>
      <div className="finance-weekdays">{["SUN","MON","TUE","WED","THU","FRI","SAT"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="finance-month-grid">{cells.map((day, index) => {
        if (!day) return <span className="calendar-blank" key={`blank-${index}`}/>;
        const key = keyFor(day), daily = orders.filter((order) => dateKey(order.createdAt) === key),
          paid = daily.filter((order) => order.paymentStatus === "paid"), revenue = paid.reduce((sum, order) => sum + Number(order.total || 0), 0),
          open = daily.filter((order) => !["completed","cancelled"].includes(order.status)).length, isToday = key === dateKey(today), weekend = index % 7 === 0 || index % 7 === 6;
        return <button key={key} className={`${daily.length ? "has-activity" : ""} ${isToday ? "is-today" : ""} ${weekend ? "weekend" : ""}`} onClick={() => onSelect(key)}>
          <header><b>{day}</b><span className="mobile-calendar-weekday">{new Date(year, monthIndex, day).toLocaleDateString("en-IN", {weekday:"short"})}</span><em>{daily.length ? `${daily.length} ${daily.length === 1 ? "ORDER" : "ORDERS"}` : weekend ? "W/E" : "OPEN"}</em></header>
          {daily.length ? <div className="order-day-data"><strong className="bill-amount">{revenue ? money(revenue) : `${daily.length} order${daily.length === 1 ? "" : "s"}`}</strong><small>{paid.length} paid · {open} active</small><p>{daily.slice(0, 3).map((order) => <span key={order.id}>#{billNumber(order)}</span>)}</p></div> : <div className="calendar-no-data"><ReceiptText size={19}/><small>No orders</small></div>}
        </button>;
      })}</div>
      <footer><span><i className="activity"/> Orders recorded</span><span><i className="today"/> Today</span><span><i/> No orders</span></footer>
    </section>
  </>;
}
function DailyOrderCards({ orders, data }) {
  const [receipt, setReceipt] = useState(null), [query, setQuery] = useState(""), [filter, setFilter] = useState("all");
  const needle = query.trim().toLowerCase(), kindOf = (order) => order.status === "cancelled" ? "cancelled" : order.paymentStatus === "paid" ? "paid" : "open";
  const visible = orders.filter((order) => (filter === "all" || kindOf(order) === filter) && (!needle || `#${billNumber(order)} #${order.id} ${order.guestName || ""} ${order.waiter || ""} ${order.orderType === "parcel" ? "parcel" : `table ${data.tables.find((t) => t.id === order.tableId)?.number || ""}`} ${order.items.map((line) => data.menu.find((m) => m.id === line.menuId)?.name || "").join(" ")}`.toLowerCase().includes(needle)));
  return <>
    {orders.length ? <div className="list-toolbar"><SearchField value={query} onChange={setQuery} label="Search order, guest, table or dish"/><div className="category-row" role="group" aria-label="Filter orders">{[["all","All"],["open","Open"],["paid","Paid"],["cancelled","Cancelled"]].map(([id,label]) => <button type="button" key={id} className={filter === id ? "active" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <b>{id === "all" ? orders.length : orders.filter((order) => kindOf(order) === id).length}</b></button>)}</div></div> : null}
    {orders.length && !visible.length ? <div className="empty-state"><Search/><h3>No matching orders</h3><p>Clear the search or choose another filter.</p></div> : null}
    <div className="daily-order-grid">{visible.map((order) => {
      const table = data.tables.find((item) => item.id === order.tableId), bill = calculateBill(order, data), itemCount = order.items.reduce((sum, item) => sum + item.qty, 0);
      return <article className={`order-history-card ${order.status}`} key={order.id}>
        <header><div><span>{order.orderType === "parcel" ? "PARCEL" : `TABLE ${table?.number || "—"}`}{order.orderType !== "parcel" && hasParcel(order) ? <em className="parcel-tag">PARCEL</em> : null}</span><h2>#{billNumber(order)}</h2></div><Status status={order.paymentStatus === "paid" ? "paid" : order.status}/></header>
        <h3>{order.guestName || "Walk-in Guest"}</h3><p>{order.waiter || "Admin"} · {new Date(order.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</p>
        <div className="order-history-items">{order.items.map((item, index) => <span key={`${item.menuId}-${index}`}><b>{item.qty}×</b> {data.menu.find((food) => food.id === item.menuId)?.name || "Menu item"}<PortionTag portion={item.portion}/></span>)}</div>
        <footer><span>{itemCount} items</span><strong className="bill-amount">{money(order.total || bill.total)}</strong></footer>
        {order.cancellations?.length>0&&<details><summary>Cancellation history ({order.cancellations.length})</summary>{order.cancellations.map(event=><p key={event.id}>{event.actor_name} · {new Date(event.created_at).toLocaleString()} · {event.whole_order?'Order cancelled':'Item cancellation'} · {event.reason}<br/>{event.items.map((item,i)=><span key={i}>{item.quantity}× {item.name}{i<event.items.length-1?', ':''}</span>)}</p>)}</details>}
        {(order.paymentStatus === "paid" || order.status === "completed") ? <button className="parcel-receipt-button" onClick={() => setReceipt({ order, table, bill })}><Printer size={14}/> View / print bill</button> : null}
      </article>;
    })}</div>
    {!orders.length ? <div className="empty-state"><ReceiptText/><h3>No orders for this date</h3><p>Orders created on this date will appear here.</p></div> : null}
    {receipt ? <Modal close={() => setReceipt(null)} wide><BillReceipt table={receipt.table} order={receipt.order} data={data} bill={receipt.bill}/></Modal> : null}
  </>;
}
function AdminOrders({ data }) {
  const [selectedDate, setSelectedDate] = useState(null), daily = selectedDate ? data.orders.filter((order) => dateKey(order.createdAt) === selectedDate) : [];
  if (!selectedDate) return <OperationsCalendar orders={data.orders} kicker="SALES & SERVICE" title="Orders & Billing Calendar" sub="Select a date to view its dine-in and parcel orders, bills, payments and totals." label="ALL SALES ORDERS" onSelect={setSelectedDate}/>;
  return <>
    <PageHead kicker="DAILY SALES & SERVICE" title={new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} sub={`${daily.length} order${daily.length === 1 ? "" : "s"} created on this date.`} action={<button className="secondary" onClick={() => setSelectedDate(null)}><ChevronLeft size={15}/> Calendar</button>}/>
    <DailyOrderCards orders={daily} data={data}/>
  </>;
}
function FoodManager({ data, refresh, toast }) {
  const [uploading, setUploading] = useState(null);
  async function upload(item, file) {
    if (!file) return;
    setUploading(item.id);
    try {
      const form = new FormData();
      form.append("image", file);
      await apiForm(`/menu/${item.id}/image`, form);
      await refresh();
      toast(`${item.name} photo saved to MinIO`);
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setUploading(null);
    }
  }
  async function remove(item) {
    await api(`/menu/${item.id}/image`, { method: "DELETE" });
    await refresh();
    toast("Food photo removed");
  }
  return (
    <>
      <PageHead
        kicker="MENU ASSET LIBRARY"
        title="Food & Photos"
        sub="Upload food photography to the Byteberrytech MinIO library."
      />
      <div className="food-grid">
        {liveMenu(data.menu).map((item) => (
          <article className="food-card" key={item.id}>
            <div className="food-photo">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={item.name} />
              ) : (
                <span>{item.icon}</span>
              )}
              <em>{item.category}</em>
            </div>
            <div className="food-info">
              <h3>{item.name}</h3>
              <b className="bill-amount">{money(item.price)}</b>
              <div>
                <label className="upload-btn">
                  {uploading === item.id ? "Uploading…" : "Upload photo"}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploading === item.id}
                    onChange={(e) => upload(item, e.target.files[0])}
                  />
                </label>
                {item.imageUrl && (
                  <button onClick={() => remove(item)}>Remove</button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
function MenuManager({ data, refresh, toast }) {
  const [tab, setTab] = useState("dishes"),
    [editor, setEditor] = useState(null),
    [uploading, setUploading] = useState(null),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("All");
  const scoped = liveMenu(data.menu).filter((i) =>
    tab === "combos" ? i.isCombo : !i.isCombo,
  ), categories = ["All", ...new Set(scoped.map((i) => i.category).filter(Boolean))], needle = query.trim().toLowerCase();
  const list = scoped.filter((i) => (category === "All" || i.category === category) && (!needle || `${i.name} ${i.category} ${i.description || ""}`.toLowerCase().includes(needle)));
  const [removing, setRemoving] = useState(null);
  const [toggling, setToggling] = useState(null);
  async function toggleCombo(item) {
    setToggling(item.id);
    try {
      await api(`/menu/${item.id}/availability`, { method: "PATCH", body: JSON.stringify({ available: !item.available }) });
      await refresh();
      toast(item.available ? `${item.name} marked completed · hidden from the Waiter` : `${item.name} is available again`);
    } catch (e) { toast(e.message, "error"); } finally { setToggling(null); }
  }
  async function removeCombo(item) {
    if (!(await confirmAction({title:`Delete ${item.name}?`,message:"The combo is removed from the menu and can no longer be ordered. Past bills keep showing it.",confirmLabel:"Delete combo"}))) return;
    setRemoving(item.id);
    try {
      const result = await api(`/combos/${item.id}`, { method: "DELETE" });
      await refresh();
      toast(result?.archived ? `${item.name} removed from the menu · kept on past bills` : `${item.name} deleted`);
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setRemoving(null);
    }
  }
  async function upload(item, file) {
    if (!file) return;
    setUploading(item.id);
    const form = new FormData();
    form.append("image", file);
    try {
      await apiForm(`/menu/${item.id}/image`, form);
      await refresh();
      toast("Photo saved to MinIO");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setUploading(null);
    }
  }
  return (
    <>
      <PageHead
        kicker="MENU MANAGEMENT"
        title="Dishes & Combo Offers"
        sub="Add and customize every dish, juice, price, photo, and combo."
        action={
          <button
            className="primary"
            onClick={() =>
              setEditor({
                type: tab === "combos" ? "combo" : "dish",
                item: null,
              })
            }
          >
            <Plus size={15} /> Add {tab === "combos" ? "combo" : "dish"}
          </button>
        }
      />
      <div className="menu-tabs">
        <button
          className={tab === "dishes" ? "active" : ""}
          onClick={() => { setTab("dishes"); setCategory("All"); }}
        >
          Dishes & Juices <b>{liveMenu(data.menu).filter((i) => !i.isCombo).length}</b>
        </button>
        <button
          className={tab === "combos" ? "active" : ""}
          onClick={() => { setTab("combos"); setCategory("All"); }}
        >
          Combo Offers <b>{liveMenu(data.menu).filter((i) => i.isCombo).length}</b>
        </button>
      </div>
      <div className="list-toolbar"><SearchField value={query} onChange={setQuery} label={tab === "combos" ? "Search combos" : "Search dishes and juices"}/>{categories.length > 2 ? <div className="category-row" role="group" aria-label="Filter by category">{categories.map((name) => <button type="button" key={name} className={category === name ? "active" : ""} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}</div> : null}</div>
      {!list.length ? <div className="empty-state"><UtensilsCrossed/><h3>{scoped.length ? "Nothing matches your search" : tab === "combos" ? "No combo offers yet" : "Your menu is empty"}</h3><p>{scoped.length ? "Try another name or category." : "Use the button above to add the first one."}</p></div> : null}
      <div className="food-grid">
        {list.map((item) => (
          <article className="food-card" key={item.id}>
            <div className="food-photo">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={item.name} />
              ) : (
                <span>{item.icon}</span>
              )}
              <em>{item.category}</em>
              {!item.available && (
                <strong className="unavailable">{item.isCombo ? "Completed" : "Unavailable"}</strong>
              )}
            </div>
            <div className="food-info">
              <h3>{item.name}</h3>
              <p>{item.description || "No description added"}</p>
              {item.isCombo && (
                <div className="combo-parts">
                  {item.components.map((c, index) => (
                    <span key={`${c.menuId ?? c.name}-${index}`}>
                      {c.quantity}× {c.name}
                    </span>
                  ))}
                </div>
              )}
              <b className="bill-amount">{money(item.price)}</b>
              <div>
                <button
                  onClick={() =>
                    setEditor({ type: item.isCombo ? "combo" : "dish", item })
                  }
                >
                  Customize
                </button>
                <label className="upload-btn">
                  {uploading === item.id ? "Uploading…" : "Photo"}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => upload(item, e.target.files[0])}
                  />
                </label>
                {item.isCombo ? <button type="button" className={item.available ? "secondary combo-complete" : "primary combo-complete"} disabled={toggling === item.id} onClick={() => toggleCombo(item)} aria-label={`${item.available ? "Mark completed" : "Make available"} ${item.name}`}>{item.available ? <><CheckCircle2 size={14}/> Mark completed</> : "Make available"}</button> : null}
                {item.isCombo ? <button type="button" className="danger-text combo-delete" disabled={removing === item.id} onClick={() => removeCombo(item)} aria-label={`Delete combo ${item.name}`}><Trash2 size={14}/> {removing === item.id ? "Deleting…" : "Delete"}</button> : null}
              </div>
            </div>
          </article>
        ))}
      </div>
      {editor?.type === "dish" && (
        <DishEditor
          item={editor.item}
          close={() => setEditor(null)}
          refresh={refresh}
          toast={toast}
        />
      )}{" "}
      {editor?.type === "combo" && (
        <ComboEditor
          item={editor.item}
          dishes={data.menu.filter((i) => !i.isCombo)}
          close={() => setEditor(null)}
          refresh={refresh}
          toast={toast}
        />
      )}
    </>
  );
}
function DishEditor({ item, close, refresh, toast }) {
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), saveLock = useRef(false);
  const [form, setForm] = useState({
    name: item?.name || "",
    category: item?.category || "Mains",
    description: item?.description || "",
    price: item?.price || "",
    icon: item?.icon || "🍽️",
    available: item?.available ?? true,
  });
  async function save(e) {
    e.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true; setSaving(true); setError("");
    try {
      await api(item ? `/menu/${item.id}` : "/menu", {
        method: item ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      await refresh();
      toast(item ? "Dish customized" : "New dish added");
      close();
    } catch (err) {
      setError(err.message);
    } finally { saveLock.current = false; setSaving(false); }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">
        {item ? "CUSTOMIZE ITEM" : "NEW MENU ITEM"}
      </span>
      <h2>{item ? "Edit dish or juice" : "Add a dish or juice"}</h2>
      <form className="modal-form" onSubmit={save}>
        <label>
          Food name
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Category
            <ThemeSelect
              value={form.category}
              onChange={(category) => setForm({ ...form, category })}
              options={["Starters", "Mains", "Desserts", "Beverages", "Juices", "Sides", "Specials"]}
            />
          </label>
          <label>
            Icon
            <input
              value={form.icon}
              onChange={(e) => setForm({ ...form, icon: e.target.value })}
            />
          </label>
        </div>
        <label>
          Description
          <input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Ingredients or short description"
          />
        </label>
        <label>
          Amount / selling price
          <input
            required
            min="0"
            type="number"
            value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })}
          />
        </label>
        <label className="toggle-field">
          <input
            type="checkbox"
            checked={form.available}
            onChange={(e) => setForm({ ...form, available: e.target.checked })}
          />{" "}
          Available for ordering
        </label>
        {error ? <div className="form-error" role="alert">{error}</div> : null}
        <button className="primary wide" disabled={saving}>
          {saving ? "Saving…" : item ? "Save customization" : "Add to menu"}
        </button>
      </form>
    </Modal>
  );
}
function ComboEditor({ item, dishes, close, refresh, toast }) {
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), saveLock = useRef(false);
  const [form, setForm] = useState({
      name: item?.name || "",
      description: item?.description || "",
      price: item?.price || "",
      icon: item?.icon || "🎁",
    }),
    [parts, setParts] = useState(
      item?.components?.filter((c) => !c.custom).map((c) => ({
        menuId: c.menuId,
        quantity: c.quantity,
      })) || [],
    ),
    // Extras that are part of this combo only and are not dishes on the menu (e.g. a dip or a soft drink).
    [extras, setExtras] = useState(item?.components?.filter((c) => c.custom).map((c) => ({ name: c.name, quantity: c.quantity })) || []),
    [extraName, setExtraName] = useState(""),
    [extraQty, setExtraQty] = useState(1);
  function addExtra() {
    const name = extraName.trim().replace(/\s+/g, " ");
    if (!name) return;
    setExtras((list) => [...list, { name: name.slice(0, 80), quantity: Math.min(100, Math.max(1, +extraQty || 1)) }]);
    setExtraName(""); setExtraQty(1);
  }
  function toggle(id) {
    setParts((p) =>
      p.some((x) => x.menuId === id)
        ? p.filter((x) => x.menuId !== id)
        : [...p, { menuId: id, quantity: 1 }],
    );
  }
  function qty(id, value) {
    setParts((p) =>
      p.map((x) =>
        x.menuId === id ? { ...x, quantity: Math.max(1, +value || 1) } : x,
      ),
    );
  }
  async function save(e) {
    e.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true; setSaving(true); setError("");
    try {
      await api(item ? `/combos/${item.id}` : "/combos", {
        method: item ? "PUT" : "POST",
        body: JSON.stringify({ ...form, components: [...parts, ...extras] }),
      });
      await refresh();
      toast(item ? "Combo customized" : "Combo offer created");
      close();
    } catch (err) {
      setError(err.message);
    } finally { saveLock.current = false; setSaving(false); }
  }
  return (
    <Modal close={close} wide>
      <span className="eyebrow">COMBO BUILDER</span>
      <h2>{item ? "Customize combo offer" : "Create a combo offer"}</h2>
      <form className="modal-form" onSubmit={save}>
        <div className="form-grid">
          <label>
            Combo name
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Family Feast Combo"
            />
          </label>
          <label>
            Combo amount
            <input
              required
              min="0"
              type="number"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
          </label>
          <label>
            Icon
            <input
              value={form.icon}
              onChange={(e) => setForm({ ...form, icon: e.target.value })}
            />
          </label>
          <label>
            Description
            <input
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
            />
          </label>
        </div>
        <h3 className="builder-title">Select dishes and juices</h3>
        <div className="combo-builder">
          {dishes.map((d) => {
            const selected = parts.find((x) => x.menuId === d.id);
            return (
              <div className={selected ? "selected" : ""} key={d.id}>
                <button type="button" onClick={() => toggle(d.id)}>
                  <span>{d.icon}</span>
                  <div>
                    <b>{d.name}</b>
                    <small>
                      {d.category} · {money(d.price)}
                    </small>
                  </div>
                  <CheckCircle2 size={16} />
                </button>
                {selected && (
                  <label>
                    Qty
                    <input
                      type="number"
                      min="1"
                      value={selected.quantity}
                      onChange={(e) => qty(d.id, e.target.value)}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
        <h3 className="builder-title">Extra items (not on the menu)</h3>
        <p className="combo-extra-help">For things that come with this combo but are not sold separately, like a dip, salad or soft drink.</p>
        <div className="combo-extra-add">
          <input value={extraName} maxLength={80} placeholder="e.g. Mayonnaise dip" aria-label="Extra item name" onChange={(e) => setExtraName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addExtra(); } }}/>
          <input type="number" min="1" max="100" value={extraQty} aria-label="Extra item quantity" onChange={(e) => setExtraQty(e.target.value)}/>
          <button type="button" className="secondary" disabled={!extraName.trim()} onClick={addExtra}><Plus size={14}/> Add item</button>
        </div>
        {extras.length ? <ul className="combo-extra-list">{extras.map((x, i) => <li key={`${x.name}-${i}`}><span>{x.quantity}× {x.name}</span><small>Not on the menu</small><button type="button" aria-label={`Remove ${x.name}`} onClick={() => setExtras((list) => list.filter((_, j) => j !== i))}><Trash2 size={14}/></button></li>)}</ul> : null}
        <div className="combo-footer">
          <span>{parts.length + extras.length} different items selected</span>
          {error ? <div className="form-error" role="alert">{error}</div> : null}<button className="primary" disabled={!(parts.length + extras.length) || saving}>
            {saving ? "Saving…" : item ? "Save combo" : "Create combo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
const rupees = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** "Cash ₹300 + Card / UPI ₹200" for a split, otherwise the single method. */
const paymentLabel = (o) => o?.paymentMethod === "Split" && Array.isArray(o.paymentSplit) ? o.paymentSplit.map((p) => `${p.method} ${rupees(p.amount)}`).join(" + ") : o?.paymentMethod || "";
/** [method, amount] pairs, so reports count each part of a split under its own method. */
const paymentParts = (o) => o.paymentMethod === "Split" && Array.isArray(o.paymentSplit) ? o.paymentSplit.map((p) => [p.method, Number(p.amount)]) : [[o.paymentMethod || "Unspecified", Number(o.total || 0)]];
/** Part Cash, part Card / UPI. Type either amount; the other fills in so the two always add up to the bill. */
/** Cash tendered → change to give back. Amounts are handled in paise to avoid rounding errors. */
function cashQuickAmounts(total) {
  const t = Math.round(Number(total || 0) * 100) / 100, out = [t];
  for (const step of [10, 50, 100, 500, 2000]) { const v = Math.ceil(t / step) * step; if (v > t && !out.includes(v)) out.push(v); }
  return out.slice(0, 5);
}
function CashChangeFields({ total, text, setText, autoFocus = true }) {
  const totalPaise = Math.round(Number(total || 0) * 100), received = Number(text);
  const ok = text.trim() !== "" && Number.isFinite(received) && received >= 0 && Math.abs(Math.round(received * 100) - received * 100) < 1e-6;
  const diff = ok ? Math.round(received * 100) - totalPaise : null;
  return <div className="cash-change">
    <div className="cash-change-row"><span>Bill amount</span><b className="bill-amount">{money(total)}</b></div>
    <label className="cash-change-input">Cash received from customer (₹)
      <input type="number" inputMode="decimal" min="0" step="0.01" autoFocus={autoFocus} value={text} placeholder={String(Number(total || 0))} aria-label="Cash received from customer" onChange={(event) => setText(event.target.value)}/>
    </label>
    <div className="cash-quick" role="group" aria-label="Quick amounts">{cashQuickAmounts(total).map((v, i) => <button type="button" key={v} className={ok && Math.round(received * 100) === Math.round(v * 100) ? "active" : ""} onClick={() => setText(String(v))}>{i === 0 ? "Exact" : money(v)}</button>)}</div>
    <div className={`cash-change-result ${diff === null ? "" : diff >= 0 ? "give" : "short"}`} aria-live="polite">
      {diff === null ? <><span>Balance to give back</span><b>—</b></> : diff >= 0 ? <><span>Balance to give back</span><b className="bill-amount">{money(diff / 100)}</b></> : <><span>Still to collect</span><b className="bill-amount">{money(-diff / 100)}</b></>}
    </div>
  </div>;
}
function cashChangeReady(total, text) {
  const received = Number(text);
  return text.trim() !== "" && Number.isFinite(received) && Math.abs(Math.round(received * 100) - received * 100) < 1e-6 && Math.round(received * 100) >= Math.round(Number(total || 0) * 100);
}
function CashChangeModal({ total, busy = false, onConfirm, close }) {
  const [text, setText] = useState("");
  const ready = cashChangeReady(total, text), change = ready ? (Math.round(Number(text) * 100) - Math.round(Number(total || 0) * 100)) / 100 : 0;
  return <Modal close={() => !busy && close()} className="cash-change-modal" label="Cash payment">
    <span className="eyebrow">CASH PAYMENT</span>
    <h2>How much did the customer pay?</h2>
    <CashChangeFields total={total} text={text} setText={setText}/>
    <button type="button" className="primary wide" disabled={!ready || busy} aria-busy={busy} onClick={() => onConfirm({ received: Number(text), change })}>
      {busy ? "Recording…" : ready ? (change > 0 ? `Record cash · give back ${money(change)}` : "Record cash · no balance") : "Enter the cash received"}
    </button>
    <button type="button" className="secondary wide" disabled={busy} onClick={close}>Back</button>
  </Modal>;
}
function SplitPayment({ total, disabled, busy, onPay, startOpen = false, actionPrefix = "Record", onBack }) {
  const [open, setOpen] = useState(startOpen), [side, setSide] = useState("cash"), [text, setText] = useState("");
  const totalCents = Math.round(Number(total || 0) * 100), typed = Number(text);
  const typedOk = text.trim() !== "" && Number.isFinite(typed) && Math.abs(Math.round(typed * 100) - typed * 100) < 1e-6;
  const typedCents = typedOk ? Math.round(typed * 100) : NaN,
    cashCents = side === "cash" ? typedCents : totalCents - typedCents,
    valid = typedOk && cashCents > 0 && cashCents < totalCents,
    cash = cashCents / 100, card = (totalCents - cashCents) / 100;
  if (!open)
    return (
      <button className="pay-card split-pay" disabled={disabled || totalCents < 2} onClick={() => setOpen(true)}>
        <Split />
        <span>
          <b>Split payment</b>
          <small>Part Cash, part Card / UPI</small>
        </span>
        <ArrowRight />
      </button>
    );
  const field = (key, label) => (
    <label>
      <span>{label}</span>
      <input inputMode="decimal" aria-label={`${label} amount`} autoFocus={key === "cash"} value={side === key ? text : valid ? String(key === "cash" ? cash : card) : ""} onChange={(e) => { setSide(key); setText(e.target.value.replace(/[^0-9.]/g, "")); }} placeholder="0" />
    </label>
  );
  return (
    <div className="split-pay-box">
      <div className="split-pay-head"><b>Split payment</b><small>Bill total {rupees(total)}</small></div>
      <div className="split-pay-fields">{field("cash", "Cash")}{field("card", "Card / UPI")}</div>
      {text.trim() !== "" && !valid && <p className="form-error">Enter an amount between ₹0 and {rupees(total)}, with up to 2 decimals.</p>}
      <button className="primary wide" disabled={!valid || busy || disabled} aria-busy={busy} onClick={() => onPay([{ method: "Cash", amount: cash }, { method: "Card / UPI", amount: card }])}>
        {busy ? "Recording…" : actionPrefix === "Record" ? (valid ? `Record Cash ${rupees(cash)} + Card / UPI ${rupees(card)}` : "Record split payment") : valid ? `${actionPrefix} · Cash ${rupees(cash)} + Card / UPI ${rupees(card)}` : `${actionPrefix} · split payment`}
      </button>
      <button className="ghost wide" disabled={busy} onClick={() => { setText(""); if (onBack) onBack(); else setOpen(false); }}>Back to single payment</button>
    </div>
  );
}
function ParcelPanel({ data, refresh, user, toast }) {
  const [creating, setCreating] = useState(false),
    [paying, setPaying] = useState(null),
    [prepaying, setPrepaying] = useState(null), [adding, setAdding] = useState(null), [editing, setEditing] = useState(null),
    [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const todayKey = dateKey(new Date()),
    canCreateParcel = selectedDate === todayKey,
    allParcels = data.orders.filter((o) => o.orderType === "parcel"),
    parcels = selectedDate ? allParcels.filter((order) => dateKey(order.createdAt) === selectedDate) : allParcels;
  async function collect(order, method, parcelCharge) {
    try {
      const result = await api(`/orders/${order.id}/finalize`, {
        method: "POST",
        body: JSON.stringify({ ...(Array.isArray(method) ? { payments: method } : { paymentMethod: method }), ...(parcelCharge === undefined ? {} : { parcelCharge }) }),
      });
      await refresh();
      toast(
        `Parcel · Bill #${billNumber(order)} completed${order.paymentStatus === "paid" ? " — already paid" : ` by ${Array.isArray(method) ? paymentLabel({ paymentMethod: "Split", paymentSplit: method }) : method}`}${result?.bill?.total !== undefined ? ` · ${money(result.bill.total)}` : ""}`,
      );
      return result;
    } catch (e) {
      toast(e.message, "error");
      throw e;
    }
  }
  async function markPaid(order, method) {
    try {
      await api(`/orders/${order.id}/mark-paid`, {
        method: "POST",
        body: JSON.stringify(Array.isArray(method) ? { payments: method } : { paymentMethod: method }),
      });
      await refresh();
      setPrepaying(null);
      toast(`Parcel · Bill #${billNumber(order)} marked paid by ${Array.isArray(method) ? paymentLabel({ paymentMethod: "Split", paymentSplit: method }) : method}`);
    } catch (e) {
      toast(e.message, "error");
    }
  }
  if (!selectedDate) return <>
    <OperationsCalendar orders={allParcels} kicker="TAKEAWAY OPERATIONS" title="Parcel Orders Calendar" sub="Select a date to open its parcel orders, payment status, bills and kitchen progress." label="PARCEL ORDER HISTORY" onSelect={setSelectedDate}/>
  </>;
  return (
    <>
      <PageHead
        kicker="TAKEAWAY OPERATIONS"
        title={new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        sub={`${parcels.length} parcel order${parcels.length === 1 ? "" : "s"} created on this date.`}
        action={
          <div className="booking-head-actions"><button className="secondary" onClick={() => setSelectedDate(null)}><ChevronLeft size={15}/> Calendar</button>{canCreateParcel ? <button className="primary" onClick={() => setCreating(true)}><Plus size={15}/> New parcel order</button> : null}</div>
        }
      />
      <div className="parcel-flow">
        <span>
          <b>1</b>Admin takes order
        </span>
        <ArrowRight />
        <span>
          <b>2</b>Chef prepares
        </span>
        <ArrowRight />
        <span>
          <b>3</b>Ready returns here
        </span>
        <ArrowRight />
        <span>
          <b>4</b>Handoff & payment
        </span>
      </div>
      <div className="parcel-grid">
        {parcels.map((o) => (
          <article className={`parcel-card ${o.status}`} key={o.id}>
            <header>
              <div>
                <span>PARCEL</span>
                <h2>#{billNumber(o)}</h2>
              </div>
              <Status status={o.paymentStatus === "paid" ? "paid" : o.status} />
            </header>
            <h3 className="parcel-customer-name"><UserRound size={16} aria-hidden="true" />{o.guestName}</h3>
            <p>
              {o.customerPhone || "No phone number"} · {elapsed(o.createdAt)}
            </p>
            <div className="parcel-items">
              {o.items.map((i, index) => (
                <span key={`${i.menuId}-${index}`}>
                  <b>{i.qty}×</b>{" "}
                  {data.menu.find((m) => m.id === i.menuId)?.name}<PortionTag portion={i.portion}/><ChangedCombo line={i} dish={data.menu.find((m) => m.id === i.menuId)}/>
                </span>
              ))}
            </div>
            {o.paymentStatus === "paid" && o.status !== "completed" ? (
              <div className="parcel-paid-note">
                <CheckCircle2 size={14} /> Already paid · {paymentLabel(o)}
              </div>
            ) : null}
            {o.paymentStatus !== "paid" && paidEarlier(o) > 0 && o.status !== "completed" ? (
              <div className="parcel-balance-note">
                <span>Paid earlier <b className="bill-amount">{money(paidEarlier(o))}</b></span>
                <span>Balance to collect <b className="bill-amount">{money(balanceDue(o, calculateBill(o, data).total))}</b></span>
              </div>
            ) : null}
            {canCreateParcel && !["completed", "cancelled"].includes(o.status) ? (
              <div className="parcel-item-actions">
                <button className="parcel-receipt-button parcel-add-items" onClick={() => setAdding(o)}>
                  <Plus size={14} /> Add items
                </button>
                <button className="parcel-receipt-button parcel-add-items" onClick={() => setEditing(o)}>
                  <SlidersHorizontal size={14} /> Edit items
                </button>
              </div>
            ) : null}
            {!["completed", "ready", "collected", "cancelled"].includes(o.status) ? (
              <button className="parcel-receipt-button" onClick={() => setPaying(o)}>
                <Printer size={14} /> View / print bill
              </button>
            ) : null}
            {o.status !== "completed" && o.paymentStatus !== "paid" ? (
              <button
                className="parcel-mark-paid"
                onClick={() => setPrepaying(o)}
              >
                <Banknote size={14} /> Mark as paid now
              </button>
            ) : null}
            {["ready","collected"].includes(o.status) ? (
              <button className="primary wide" onClick={() => setPaying(o)}>
                Complete parcel handoff
              </button>
            ) : null}
            {o.status === "completed" && (
              <>
                <div className="parcel-done">
                  <CheckCircle2 size={16} /> Parcel completed · {paymentLabel(o)}
                </div>
                <button
                  className="parcel-receipt-button"
                  onClick={() => setPaying(o)}
                >
                  <Printer size={14} /> View / print bill
                </button>
              </>
            )}
          </article>
        ))}
      </div>
      {!parcels.length && (
        <div className="empty-state">
          <Package />
          <h3>No parcel orders</h3>
          <p>Create the first parcel order from this panel.</p>
        </div>
      )}
      {editing && data.orders.find((x) => x.id === editing.id) ? (
        <ParcelEditItems key={editing.id} order={data.orders.find((x) => x.id === editing.id)} data={data} close={() => setEditing(null)} refresh={refresh} toast={toast}/>
      ) : null}
      {adding && canCreateParcel && (
        <ParcelBuilder
          key={adding.id}
          addTo={data.orders.find((x) => x.id === adding.id) || adding}
          data={data}
          user={user}
          close={() => setAdding(null)}
          refresh={refresh}
          toast={toast}
        />
      )}
      {creating && canCreateParcel && (
        <ParcelBuilder
          data={data}
          user={user}
          close={() => setCreating(false)}
          refresh={refresh}
          toast={toast}
        />
      )}{" "}
      {prepaying && (
        <ParcelPaymentModal
          order={prepaying}
          data={data}
          title="Mark parcel as paid"
          copy="Record payment now while the parcel is being prepared."
          action={markPaid}
          close={() => setPrepaying(null)}
        />
      )}{" "}
      {paying && (
        <ParcelHandoffModal
          order={paying}
          data={data}
          complete={collect}
          close={() => setPaying(null)}
        />
      )}
    </>
  );
}
function ParcelHandoffModal({ order: initialOrder, data, complete, close }) {
  const [finalNumbering, setFinalNumbering] = useState(null), [cashAsk, setCashAsk] = useState(false);
  const baseOrder = finalNumbering ? {...initialOrder, ...finalNumbering} : initialOrder;
  const alreadyComplete = baseOrder.status === "completed";
  const alreadyPaid = baseOrder.paymentStatus === "paid";
  const locked = alreadyPaid || alreadyComplete || Boolean(finalNumbering);
  const [step, setStep] = useState(alreadyComplete ? "complete" : "bill"),
    [paymentMethod, setPaymentMethod] = useState(baseOrder.paymentMethod || ""),
    [finishing, setFinishing] = useState(false),
    [chargeText, setChargeText] = useState(String(Number(baseOrder.parcelCharges) || 0)),
    [savingCharge, setSavingCharge] = useState(false),
    [chargeError, setChargeError] = useState(""),
    [savedCharge, setSavedCharge] = useState(Number(baseOrder.parcelCharges) || 0);
  const chargeValue = chargeText.trim() === "" ? 0 : Number(chargeText),
    chargeValid = Number.isFinite(chargeValue) && chargeValue >= 0 && chargeValue <= 100000 && Math.round(chargeValue * 100) === chargeValue * 100;
  // Before payment the preview follows the field; after payment the stored amounts are final.
  const order = locked ? baseOrder : {...baseOrder, parcelCharges: chargeValid ? chargeValue : savedCharge, total: null};
  const bill = useMemo(() => calculateBill(order, data), [order, data]), earlier = paidEarlier(baseOrder), due = balanceDue(baseOrder, bill.total);
  /** Saves the charge (idempotent: the server stores one value, never adds). */
  const saving = useRef(null);
  function saveCharge() {
    if (locked) return Promise.resolve(true);
    if (!chargeValid) { setChargeError("Enter an amount of ₹0 or more, with up to 2 decimals."); return Promise.resolve(false); }
    setChargeError("");
    // Blur and button clicks can fire together; they share one request for the same value.
    if (saving.current?.value === chargeValue) return saving.current.promise;
    if (chargeValue === savedCharge) return Promise.resolve(true);
    setSavingCharge(true);
    const promise = api(`/orders/${baseOrder.id}/parcel-charge`, { method: "PUT", body: JSON.stringify({ parcelCharge: chargeValue }) })
      .then(() => { setSavedCharge(chargeValue); return true; })
      .catch((e) => { setChargeError(e.message); return false; })
      .finally(() => { saving.current = null; setSavingCharge(false); });
    saving.current = { value: chargeValue, promise };
    return promise;
  }

  const finishLock = useRef(false);
  // One tap on the payment received records it and completes the parcel; the server stays idempotent on retries.
  async function finish(method) {
    if (finishLock.current || (!alreadyPaid && !method)) return;
    finishLock.current = true;
    try {
      if (!(await saveCharge())) return;
      setPaymentMethod(method);
      setFinishing(true);
      await complete(order, alreadyPaid ? order.paymentMethod : method, locked ? undefined : chargeValue);
      close();
    } catch {
      // The parent displays the API error as an application toast.
    } finally {
      finishLock.current = false;
      setFinishing(false);
    }
  }

  return (
    <Modal close={close} wide hideClose={finishing}>
      <div className="parcel-handoff-head">
        <div>
          <span className="eyebrow">
            {step === "complete" ? "PARCEL COMPLETED" : "PARCEL HANDOFF"}
          </span>
          <h2>Parcel · Bill #{billNumber(order)}</h2>
          {order.billNumber ? <p>Bill No #{order.billNumber} · {order.guestName}</p> : <p>{order.guestName}</p>}
        </div>
      </div>

      <div className="parcel-handoff-layout">
        <BillReceipt order={order} data={data} bill={bill} />
        <aside className="parcel-handoff-actions">
          {step === "bill" && (
            <>
              <span className="parcel-step-label">CHECK BILL & COLLECT PAYMENT</span>
              <h3 className="bill-amount">{money(bill.total)}</h3>
              {earlier > 0 && !alreadyPaid ? <div className="parcel-balance-note"><span>Paid earlier <b className="bill-amount">{money(earlier)}</b></span><span>Balance to collect <b className="bill-amount">{money(due)}</b></span></div> : null}
              <label className="parcel-charge-field">
                <span>Parcel Charge (₹)</span>
                <input type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={chargeText} disabled={locked || finishing} aria-invalid={Boolean(chargeError) || !chargeValid} aria-describedby="parcel-charge-help" onChange={(event) => { setChargeText(event.target.value); setChargeError(""); }} onBlur={saveCharge}/>
                <small id="parcel-charge-help" className={chargeError || !chargeValid ? "form-error" : ""}>{chargeError || (!chargeValid ? "Enter an amount of ₹0 or more, with up to 2 decimals." : locked ? "Locked after payment." : bill.parcelCharges ? `Food ${money(bill.subtotal)} + parcel charge ${money(bill.parcelCharges)}` : "Optional. Leave 0 for no parcel charge.")}</small>
              </label>
              <button className="secondary wide" disabled={!chargeValid || finishing} onClick={async (event) => { const button = event.currentTarget; if (await saveCharge()) openPrinter({ currentTarget: button }); }}>
                <Printer size={17} /> Print bill
              </button>
              {alreadyPaid ? (
                <>
                  <div className="already-paid">
                    <CheckCircle2 size={25} />
                    <div>
                      <b>Already paid</b>
                      <small>{paymentLabel(order)} was recorded earlier.</small>
                    </div>
                  </div>
                  {["ready", "collected"].includes(baseOrder.status) ? (
                    <button className="primary wide parcel-complete-button" disabled={finishing} onClick={() => finish(order.paymentMethod)}>
                      {finishing ? "Completing…" : "Hand over parcel"} {!finishing && <CheckCircle2 size={16} />}
                    </button>
                  ) : (
                    <p className="parcel-pay-hint">The parcel is still being prepared. Hand it over from this card once it is ready.</p>
                  )}
                </>
              ) : !["ready", "collected"].includes(baseOrder.status) ? (
                <p className="parcel-pay-hint">Print the bill for the customer now. The parcel is still being prepared: record the payment with “Mark as paid now” on the card, or when you hand it over.</p>
              ) : (
                <>
                  <p className="parcel-pay-hint">Tap how the customer paid. This records the payment and completes the parcel.</p>
                  {[["Cash", Banknote, "Cash received", "cash"], ["Card / UPI", CreditCard, "Card / UPI received", "digital payment"]].map(([method, Icon, label, kind]) => (
                    <button key={method} className={`pay-card parcel-pay-now ${paymentMethod === method && finishing ? "selected" : ""}`} disabled={finishing || !chargeValid} aria-busy={finishing && paymentMethod === method} onClick={() => method === "Cash" ? setCashAsk(true) : finish(method)}>
                      <Icon />
                      <span>
                        <b>{finishing && paymentMethod === method ? "Completing…" : label}</b>
                        <small>Record {money(due)} {kind} and complete</small>
                      </span>
                      <ArrowRight />
                    </button>
                  ))}
                  <SplitPayment total={due} disabled={finishing || !chargeValid} busy={finishing && Array.isArray(paymentMethod)} onPay={finish} />
                  {cashAsk ? <CashChangeModal total={due} busy={finishing} close={() => setCashAsk(false)} onConfirm={({ change }) => { setCashAsk(false); finish("Cash", change); }}/> : null}
                </>
              )}
            </>
          )}

          {step === "complete" && (
            <div className="parcel-final-state">
              <CheckCircle2 size={38} />
              <span>PAYMENT COMPLETE</span>
              <h3 className="bill-amount">{money(bill.total)}</h3>
              <p>
                Parcel · Bill #{billNumber(order)} was completed by {Array.isArray(paymentMethod) ? paymentLabel({ paymentMethod: "Split", paymentSplit: paymentMethod }) : paymentLabel(order) || paymentMethod}.
              </p>
              <button className="primary wide" onClick={openPrinter}>
                <Printer size={17} /> Print final bill
              </button>
              <button className="secondary wide" onClick={close}>
                Close
              </button>
            </div>
          )}
        </aside>
      </div>
    </Modal>
  );
}
function ParcelPaymentModal({ order, data, title, copy, action, close }) {
  const [busy, setBusy] = useState(false), [cashAsk, setCashAsk] = useState(false), total = data ? balanceDue(order, calculateBill(order, data).total) : 0;
  return (
    <Modal close={close}>
      <span className="eyebrow">PARCEL PAYMENT</span>
      <h2>
        {title} · Bill #{billNumber(order)}
      </h2>
      <p>{copy}</p>
      <button
        className="pay-card cash-first"
        onClick={() => data ? setCashAsk(true) : action(order, "Cash")}
      >
        <Banknote />
        <span>
          <b>Cash</b>
          <small>Cash payment received</small>
        </span>
        <ArrowRight />
      </button>
      <button className="pay-card" onClick={() => action(order, "Card / UPI")}>
        <CreditCard />
        <span>
          <b>Card / UPI</b>
          <small>Digital payment received</small>
        </span>
        <ArrowRight />
      </button>
      {data ? <SplitPayment total={total} busy={busy} onPay={async (parts) => { setBusy(true); try { await action(order, parts); } finally { setBusy(false); } }} /> : null}
      {cashAsk ? <CashChangeModal total={total} busy={busy} close={() => setCashAsk(false)} onConfirm={async () => { setBusy(true); try { await action(order, "Cash"); } finally { setBusy(false); setCashAsk(false); } }}/> : null}
    </Modal>
  );
}
/** Amount already collected on a parcel that later got more items. */
function paidEarlier(order) {
  return Math.round((order?.priorPayment?.parts || []).reduce((sum, part) => sum + Number(part.amount || 0) * 100, 0)) / 100;
}
/** What is still to collect on this bill. */
function balanceDue(order, total) {
  return Math.max(0, Math.round((Number(total || 0) - paidEarlier(order)) * 100) / 100);
}
/** Change quantities or remove parcel items the kitchen has not started. */
function ParcelEditItems({ order, data, close, refresh, toast }) {
  const [qtys, setQtys] = useState(() => Object.fromEntries(order.items.map((i) => [i.lineId, Number(i.qty)]))),
    [reason, setReason] = useState(""), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const locked = (i) => (i.itemStatus || "new") !== "new" || (i.handoffStatus || "pending") !== "pending";
  const changed = order.items.filter((i) => qtys[i.lineId] !== Number(i.qty));
  const left = order.items.filter((i) => qtys[i.lineId] > 0);
  const current = calculateBill(order, data).total;
  const next = calculateBill({ ...order, items: left.map((i) => ({ ...i, qty: qtys[i.lineId] })) }, data).total;
  const paid = order.paymentStatus === "paid" ? current : paidEarlier(order);
  const refund = paid > 0 && next < paid ? Math.round((paid - next) * 100) / 100 : 0, due = Math.max(0, Math.round((next - paid) * 100) / 100);
  const set = (i, q) => setQtys((x) => ({ ...x, [i.lineId]: Math.max(0, Math.min(1000, q)) }));
  async function save() {
    if (!changed.length || !left.length || saving) return;
    setSaving(true); setError("");
    try {
      const result = await api(`/parcels/${order.id}/items`, { method: "PUT", body: JSON.stringify({ items: changed.map((i) => ({ lineId: i.lineId, qty: qtys[i.lineId] })), reason }) });
      await refresh();
      toast(result?.refund > 0 ? `Bill #${billNumber(order)} updated · give back ${money(result.refund)} to the customer` : result?.balanceDue > 0 && paid > 0 ? `Bill #${billNumber(order)} updated · collect the balance ${money(result.balanceDue)}` : `Bill #${billNumber(order)} updated · ${money(result?.bill?.total ?? next)}`);
      close();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  return <Modal close={() => !saving && close()} className="parcel-edit-modal" label="Edit parcel items">
    <span className="eyebrow">EDIT PARCEL ORDER</span>
    <h2>Edit items · Bill #{billNumber(order)}</h2>
    <p className="parcel-add-for">{order.guestName} · reduce or remove items the customer no longer wants. Items the kitchen has started are locked.</p>
    <ul className="parcel-edit-list">{order.items.map((i) => {
      const m = data.menu.find((x) => x.id === i.menuId), q = qtys[i.lineId], lock = locked(i);
      return <li key={i.lineId} className={`${q === 0 ? "removed" : ""} ${lock ? "locked" : ""}`}>
        <span className="parcel-edit-name"><b>{m?.name || "Menu item"}</b><PortionTag portion={i.portion}/><ChangedCombo line={i} dish={m}/><small>{money(unitPrice(i, m))} each · Round {i.batchNo || 1}{lock ? " · kitchen started" : ""}</small></span>
        {lock ? <span className="parcel-edit-qty"><b>{q}</b></span> : <span className="parcel-edit-qty">
          <button type="button" aria-label={`Fewer ${m?.name}`} disabled={q === 0} onClick={() => set(i, q - 1)}>{q === 1 ? <Trash2 size={13}/> : <Minus size={13}/>}</button>
          <b>{q}</b>
          <button type="button" aria-label={`More ${m?.name}`} onClick={() => set(i, q + 1)}><Plus size={13}/></button>
          {q > 0 ? <button type="button" className="danger-text" aria-label={`Remove ${m?.name}`} onClick={() => set(i, 0)}>Remove</button> : <button type="button" onClick={() => set(i, Number(i.qty))}>Undo</button>}
        </span>}
      </li>;
    })}</ul>
    <div className="cart-total"><span>Bill now</span><b className="bill-amount">{money(current)}</b></div>
    <div className="cart-total parcel-grand-total"><span>New bill total</span><b className="bill-amount">{money(next)}</b></div>
    {paid > 0 ? <div className="parcel-balance-note"><span>Already paid <b className="bill-amount">{money(paid)}</b></span>{refund > 0 ? <span>Give back to customer <b className="bill-amount">{money(refund)}</b></span> : due > 0 ? <span>Balance to collect <b className="bill-amount">{money(due)}</b></span> : <span>Nothing to give back</span>}</div> : null}
    <label className="parcel-edit-reason">Reason (optional)<input maxLength={500} value={reason} placeholder="e.g. Customer does not want the juice" onChange={(e) => setReason(e.target.value)}/></label>
    {!left.length ? <p className="form-error" role="alert">A parcel needs at least one item. To drop the whole order, delete the parcel instead.</p> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <button type="button" className="primary wide" disabled={!changed.length || !left.length || saving} onClick={save}>{saving ? "Saving…" : changed.length ? "Save changes" : "No changes yet"}</button>
  </Modal>;
}
function ParcelBuilder({ data, user, close, refresh, toast, addTo = null }) {
  const [sending, setSending] = useState(false), sendLock = useRef(false);
  // Packing charge asked right under the bill; 0 means no charge.
  const [chargeText, setChargeText] = useState("0");
  const [cart, setCart] = useState([]),
    [cat, setCat] = useState("All"),
    [query, setQuery] = useState(""),
    [customer, setCustomer] = useState(""),
    [phone, setPhone] = useState(""),
    [paymentMethod, setPaymentMethod] = useState(""), [cashText, setCashText] = useState(""), [triedSend, setTriedSend] = useState(false);
  const nameOk = !!addTo || customer.trim().length > 0, nameMissing = triedSend && !nameOk;
  const categories = ["All", ...new Set(liveMenu(data.menu).map((m) => m.category))];
  const visibleMenu = useMemo(() => {
    const q = query.trim().toLowerCase();
    return liveMenu(data.menu).filter((m) => {
      const matchCat = cat === "All" || m.category === cat;
      const matchQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.category && m.category.toLowerCase().includes(q));
      return matchCat && matchQuery;
    });
  }, [data.menu, cat, query]);
  function add(id) {
    setCart((c) => {
      const found = c.find((i) => i.menuId === id);
      return found ? c.map((i) => (i.menuId === id ? { ...i, qty: Math.min(i.qty + 1, 1000) } : i)) : [...c, { menuId: id, qty: 1, note: "" }];
    });
  }
  function change(id, delta) {
    setCart((c) =>
      c
        .map((i) => (i.menuId === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0),
    );
  }
  function customize(id, patch) {
    setCart((c) => c.map((i) => (i.menuId === id ? { ...i, ...patch } : i)));
  }
  async function send(payments) {
    if (!nameOk) { setTriedSend(true); return; }
    if (sendLock.current || !chargeValid || !cartValid) return;
    const split = Array.isArray(payments);
    sendLock.current = true; setSending(true);
    if (addTo) {
      try {
        const result = await api(`/parcels/${addTo.id}/items`, { method: "POST", body: JSON.stringify({ items: cart.map(orderLinePayload) }) });
        await refresh();
        toast(result?.paidEarlier > 0 ? `Added to Bill #${billNumber(addTo)} · collect the balance ${money(result.balanceDue)}` : `Added to Bill #${billNumber(addTo)} and sent to Chef`);
        close();
      } catch (e) {
        toast(e.message, "error");
      } finally { sendLock.current = false; setSending(false); }
      return;
    }
    try {
      await api("/parcels", {
        method: "POST",
        body: JSON.stringify({
          customerName: customer.trim(),
          customerPhone: phone,
          adminName: user.name,
          items: cart.map(orderLinePayload),
          parcelCharge: chargeValue,
          ...(split ? { payments } : { paymentMethod: paymentMethod && paymentMethod !== "Split" ? paymentMethod : null }),
        }),
      });
      await refresh();
      toast(
        split
          ? `Parcel paid by ${paymentLabel({ paymentMethod: "Split", paymentSplit: payments })} and sent to Chef`
          : paymentMethod
          ? `Parcel paid by ${paymentMethod} and sent to Chef`
          : "Parcel sent to Chef — payment due at handoff",
      );
      close();
    } catch (e) {
      toast(e.message, "error");
    } finally { sendLock.current = false; setSending(false); }
  }
  const foodTotal = cart.reduce((sum, i) => sum + unitPrice(i, data.menu.find((m) => m.id === i.menuId)) * i.qty, 0), cartValid = cart.every((i) => validCustomPrice(i.customPrice)),
    chargeValue = chargeText.trim() === "" ? 0 : Number(chargeText),
    chargeValid = Number.isFinite(chargeValue) && chargeValue >= 0 && chargeValue <= 100000 && Math.round(chargeValue * 100) === chargeValue * 100,
    grandTotal = Math.round((foodTotal + (chargeValid ? chargeValue : 0)) * 100) / 100;
  return (
    <Modal close={close} wide>
      <span className="eyebrow">{addTo ? "ADD TO PARCEL ORDER" : "NEW PARCEL ORDER"}</span>
      <h2>{addTo ? `Add items · Bill #${billNumber(addTo)}` : "Take a parcel order"}</h2>
      {addTo ? <p className="parcel-add-for">{addTo.guestName}{addTo.paymentStatus === "paid" || paidEarlier(addTo) ? " · already paid: the extra items are added as a balance to collect" : ""}</p> : <div className="parcel-customer">
        <label className={`parcel-name-field ${nameMissing ? "missing" : ""}`}>
          <span>Customer name <b aria-hidden="true">*</b></span>
          <input
            placeholder="Customer name (required)"
            aria-label="Customer name"
            aria-required="true"
            aria-invalid={nameMissing}
            required
            maxLength={120}
            autoFocus
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
          />
          {nameMissing ? <small className="form-error" role="alert">Enter the customer name before sending the parcel.</small> : null}
        </label>
        <input
          placeholder="Phone number (optional)"
          aria-label="Phone number (optional)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </div>}
      <div className="order-builder">
        <div className="order-builder-menu">
          <div className="menu-search-bar">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search menu items…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="menu-search-clear"
                onClick={() => setQuery("")}
                title="Clear search"
              >
                <X size={13} />
              </button>
            ) : null}
          </div>
          <div className="category-row">
            {categories.map((c) => (
              <button
                className={cat === c ? "active" : ""}
                onClick={() => setCat(c)}
                key={c}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="menu-list">
            {visibleMenu.length ? (
              visibleMenu.map((m) => (
                <button key={m.id} disabled={!m.available} className={`${cart.some((item) => item.menuId === m.id) ? "selected-food" : ""} ${!m.available ? "dish-disabled" : ""}`} onClick={() => add(m.id)}>
                  <span>
                    {m.imageUrl ? <img src={m.imageUrl} alt="" /> : m.icon}
                  </span>
                  <div>
                    <b>{m.name}</b>
                    <small>{m.category}</small>
                  </div>
                  <strong>{!m.available ? "Unavailable" : cart.some((item) => item.menuId === m.id) ? <><CheckCircle2 size={14}/> ×{cart.find((item) => item.menuId === m.id).qty} · add</> : money(m.price)}</strong>
                </button>
              ))
            ) : (
              <div className="menu-empty-search">
                <UtensilsCrossed size={24} />
                <p>No dishes found for "{query}"{cat !== "All" ? ` in ${cat}` : ""}</p>
                <div className="menu-empty-actions">
                  {cat !== "All" ? (
                    <button type="button" onClick={() => setCat("All")}>
                      Search all categories
                    </button>
                  ) : null}
                  <button type="button" onClick={() => { setQuery(""); setCat("All"); }}>
                    Clear search
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        <aside className="order-cart">
          <h3>Parcel basket</h3>
          <p>Items will be sent directly to Chef</p>
          <div className="cart-lines">
            {cart.map((i) => {
              const m = data.menu.find((x) => x.id === i.menuId);
              return (
                <div key={i.menuId}>
                  <div>
                    <b>{m.name}</b>
                    <small>{money(unitPrice(i, m))} each{String(i.customPrice ?? "").trim() && validCustomPrice(i.customPrice) ? ` (menu ${money(m.price)})` : ""}</small>
                    <LineCustomizer line={i} menuItem={m} menu={data.menu} onChange={(patch) => customize(i.menuId, patch)}/>
                  </div>
                  <span>
                    <button onClick={() => change(i.menuId, -1)}>
                      <Minus size={12} />
                    </button>
                    {i.qty}
                    <button onClick={() => change(i.menuId, 1)}>
                      <Plus size={12} />
                    </button>
                  </span>
                  <strong className="bill-amount">{money(unitPrice(i, m) * i.qty)}</strong>
                </div>
              );
            })}
          </div>
          <div className="cart-total">
            <span>Subtotal</span>
            <b className="bill-amount">{money(foodTotal)}</b>
          </div>
          {addTo ? (() => {
            const current = calculateBill(addTo, data).total, earlier = addTo.paymentStatus === "paid" ? current : paidEarlier(addTo), newTotal = Math.round((current + foodTotal) * 100) / 100;
            return <>
              <div className="cart-total"><span>Bill so far</span><b className="bill-amount">{money(current)}</b></div>
              <div className="cart-total parcel-grand-total"><span>New bill total</span><b className="bill-amount">{money(newTotal)}</b></div>
              {earlier > 0 ? <div className="parcel-balance-note"><span>Paid earlier <b className="bill-amount">{money(earlier)}</b></span><span>Balance to collect <b className="bill-amount">{money(Math.max(0, newTotal - earlier))}</b></span></div> : null}
              <button className="primary wide" disabled={!cart.length || sending || !cartValid} onClick={() => send()}>
                {sending ? "Adding…" : "Add to parcel & send to kitchen"} <ChefHat size={15} />
              </button>
            </>;
          })() : <>
          <label className="parcel-charge-field">
            <span>Parcel charge (₹)</span>
            <input type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={chargeText} disabled={sending} aria-invalid={!chargeValid} onFocus={(event) => event.target.select()} onChange={(event) => setChargeText(event.target.value)}/>
            <small className={chargeValid ? "" : "form-error"}>{chargeValid ? "Leave 0 for no parcel charge." : "Enter an amount of ₹0 or more, with up to 2 decimals."}</small>
          </label>
          <div className="cart-total parcel-grand-total">
            <span>Total</span>
            <b className="bill-amount">{money(grandTotal)}</b>
          </div>
          <div className="parcel-payment-choice">
            <small>PAYMENT STATUS</small>
            <button
              className={!paymentMethod ? "selected" : ""}
              onClick={() => setPaymentMethod("")}
            >
              Pay on handoff
            </button>
            <button
              className={paymentMethod === "Cash" ? "selected" : ""}
              onClick={() => setPaymentMethod("Cash")}
            >
              Cash paid
            </button>
            <button
              className={paymentMethod === "Card / UPI" ? "selected" : ""}
              onClick={() => setPaymentMethod("Card / UPI")}
            >
              Card / UPI paid
            </button>
            <button
              className={paymentMethod === "Split" ? "selected" : ""}
              onClick={() => setPaymentMethod("Split")}
            >
              Split paid
            </button>
          </div>
          {paymentMethod === "Cash" && cart.length ? <CashChangeFields total={grandTotal} text={cashText} setText={setCashText} autoFocus={false}/> : null}
          {paymentMethod === "Split" ? (
            <SplitPayment
              total={grandTotal}
              disabled={!cart.length || !chargeValid || !cartValid}
              busy={sending}
              startOpen
              actionPrefix="Send to kitchen"
              onBack={() => setPaymentMethod("")}
              onPay={send}
            />
          ) : (
            <button
              className="primary wide"
              disabled={!cart.length || sending || !chargeValid || !cartValid}
              onClick={() => send()}
            >
              {sending ? "Sending…" : "Send parcel to kitchen"} <ChefHat size={15} />
            </button>
          )}
          </>}
        </aside>
      </div>
    </Modal>
  );
}
function Status({ status }) {
  return (
    <span className={`status ${status}`}>
      {status === "chef" ? "Chef" : String(status ?? "").replaceAll("_", " ")}
    </span>
  );
}
function Stock({ data, refresh, toast, user }) {
  const [editing, setEditing] = useState(null),
    [moving, setMoving] = useState(null),
    [tab, setTab] = useState("inventory"),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("all"),
    [health, setHealth] = useState("all"),
    [movementFilter, setMovementFilter] = useState("all");
  const low = data.inventory.filter((i) => i.quantity <= i.min),
    value = data.inventory.reduce((s, i) => s + i.quantity * i.cost, 0),
    transactions = data.inventoryTransactions || [],
    purchases = transactions
      .filter((x) => x.movementType === "purchase")
      .reduce((s, x) => s + Math.abs(x.quantity) * (x.unitCost || 0), 0),
    cutoff = Date.now() - 30 * 86400000,
    recent = transactions.filter((x) => new Date(x.createdAt).getTime() >= cutoff),
    usageCost = recent
      .filter((x) => x.movementType === "usage")
      .reduce((s, x) => s + Math.abs(x.quantity) * (x.unitCost || 0), 0),
    wasteCost = recent
      .filter((x) => x.movementType === "waste")
      .reduce((s, x) => s + Math.abs(x.quantity) * (x.unitCost || 0), 0),
    todayKey = dateKey(new Date()),
    todayMovements = transactions.filter((x) => dateKey(x.createdAt) === todayKey),
    todayReceived = todayMovements.filter((x) => x.movementType === "purchase").reduce((s, x) => s + Math.abs(x.quantity), 0),
    todayUsed = todayMovements.filter((x) => x.movementType === "usage").reduce((s, x) => s + Math.abs(x.quantity), 0),
    todayWaste = todayMovements.filter((x) => x.movementType === "waste").reduce((s, x) => s + Math.abs(x.quantity), 0),
    categories = [...new Set(data.inventory.map((i) => i.category).filter(Boolean))].sort(),
    visibleInventory = data.inventory.filter((item) => {
      const matchesText = `${item.name} ${item.category}`.toLowerCase().includes(query.toLowerCase()),
        matchesCategory = category === "all" || item.category === category,
        state = item.quantity === 0 ? "out" : item.quantity <= item.min ? "low" : "healthy";
      return matchesText && matchesCategory && (health === "all" || health === state);
    }),
    filteredTransactions = transactions.filter((x) =>
      movementFilter === "all" ? true : x.movementType === movementFilter,
    ),
    planning = data.inventory
      .map((item) => {
        const consumed = recent
            .filter((x) => x.inventoryId === item.id && ["usage", "waste"].includes(x.movementType))
            .reduce((s, x) => s + Math.abs(x.quantity), 0),
          dailyUse = consumed / 30,
          daysCover = dailyUse > 0 ? item.quantity / dailyUse : null,
          reorderQty = Math.max(0, item.min * 2 - item.quantity);
        return { ...item, consumed, dailyUse, daysCover, reorderQty, reorderCost: reorderQty * item.cost };
      })
      .sort((a, b) => (a.daysCover ?? 9999) - (b.daysCover ?? 9999)),
    reorderItems = planning.filter((x) => x.quantity <= x.min || (x.daysCover !== null && x.daysCover <= 7)),
    reorderCost = reorderItems.reduce((s, x) => s + x.reorderCost, 0);
  const stockRequests = data.stockRequests || [];
  async function updateRequest(request, status) {
    try { await api(`/stock-requests/${request.id}/status`, { method:"PATCH", body:JSON.stringify({status}) }); await refresh(); toast(`${request.itemName} request marked ${status}`); }
    catch (error) { toast(error.message, "error"); }
  }
  const exportMovements = () =>
    exportCsv(`knockout-stock-${new Date().toISOString().slice(0, 10)}.csv`, [
      ["Date", "Item", "Category", "Movement", "Quantity", "Unit", "Unit cost", "Value", "Note", "Recorded by"],
      ...filteredTransactions.map((entry) => {
        const item = data.inventory.find((x) => x.id === entry.inventoryId);
        return [entry.createdAt, item?.name, item?.category, entry.movementType, entry.quantity, item?.unit, entry.unitCost, Math.abs(entry.quantity) * (entry.unitCost || 0), entry.note, entry.createdBy];
      }),
    ]);
  return (
    <>
      <PageHead
        kicker="INVENTORY OPERATIONS"
        title="Stock Management"
        sub="Track every ingredient, purchase, consumption, adjustment, and waste movement."
        action={
          <button className="primary" onClick={() => setEditing({})}>
            <Plus size={15} /> Add stock item
          </button>
        }
      />
      <div className="stats">
        <Stat
          icon={Boxes}
          label="Stock Items"
          value={data.inventory.length}
          note={`${new Set(data.inventory.map((i) => i.category)).size} categories`}
        />
        <Stat
          icon={AlertTriangle}
          label="Low / Out of Stock"
          value={low.length}
          note="Purchase action required"
          tone="warning"
        />
        <Stat
          icon={Banknote}
          label="Inventory Value"
          value={money(value)}
          note="Quantity × unit cost"
        />
        <Stat
          icon={ShoppingCart}
          label="Recorded Purchases"
          value={money(purchases)}
          note="From stock movement history"
        />
        <Stat
          icon={ArrowDownUp}
          label="30-day Consumption"
          value={money(usageCost)}
          note="Kitchen usage at recorded cost"
        />
        <Stat
          icon={AlertTriangle}
          label="30-day Waste"
          value={money(wasteCost)}
          note="Spoilage and wastage cost"
          tone="warning"
        />
        <Stat
          icon={Gauge}
          label="Reorder Estimate"
          value={money(reorderCost)}
          note={`${reorderItems.length} items need attention`}
          tone={reorderItems.length ? "warning" : undefined}
        />
      </div>
      <section className="stock-daily-desk">
        <div><span className="eyebrow">TODAY'S STOCK DESK</span><h3>Daily inventory movement</h3><p>{todayMovements.length} movements recorded today</p></div>
        <span className="stock-daily-number received"><b>+{todayReceived.toFixed(2)}</b><small>Received</small></span>
        <span className="stock-daily-number used"><b>−{todayUsed.toFixed(2)}</b><small>Used</small></span>
        <span className="stock-daily-number waste"><b>−{todayWaste.toFixed(2)}</b><small>Wasted</small></span>
        <div className="stock-urgent-actions"><small>{low.length ? `${low.length} urgent items` : "Stock healthy"}</small>{low.slice(0,3).map((item)=><button key={item.id} onClick={()=>setMoving(item)}><Plus size={12}/>{item.name}</button>)}</div>
      </section>
      {stockRequests.length ? <section className="panel admin-stock-requests"><PanelHead title="Chef stock requests" sub="Kitchen replenishment notifications and purchase progress"/><div>{stockRequests.map((request)=><article className={request.status} key={request.id}><span><Bell/><i/></span><div><b>{request.itemName}</b><small>{request.requestedBy} requested {request.requestedQuantity} {request.unit} · Current {request.currentQuantity} {request.unit}</small><p>{request.note || "Kitchen stock is approaching its minimum level."}</p></div><Status status={request.status}/><time>{new Date(request.createdAt).toLocaleString("en-IN")}</time><div className="request-actions">{request.status==="pending"?<button onClick={()=>updateRequest(request,"ordered")}>Mark ordered</button>:null}{request.status!=="resolved"?<button onClick={()=>updateRequest(request,"resolved")}>Resolve</button>:null}</div></article>)}</div></section>:null}
      <div className="inventory-tabs">
        <button
          className={tab === "inventory" ? "active" : ""}
          onClick={() => setTab("inventory")}
        >
          Current inventory
        </button>
        <button
          className={tab === "activity" ? "active" : ""}
          onClick={() => setTab("activity")}
        >
          Movement history
        </button>
        <button
          className={tab === "planning" ? "active" : ""}
          onClick={() => setTab("planning")}
        >
          Reorder & forecasting
        </button>
      </div>
      {tab === "inventory" ? (
        <>
          <div className="stock-toolbar">
            <label><Search size={15}/><input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search item or category…"/></label>
            <ThemeSelect value={category} onChange={setCategory} options={[{value:"all",label:"All categories"},...categories.map((x)=>({value:x,label:x}))]}/>
            <ThemeSelect value={health} onChange={setHealth} options={[{value:"all",label:"All stock levels"},{value:"healthy",label:"Healthy"},{value:"low",label:"Low stock"},{value:"out",label:"Out of stock"}]}/>
            <span>{visibleInventory.length} items shown</span>
          </div>
          <div className="stock-grid">
          {visibleInventory.map((item) => {
            const ratio = item.min ? item.quantity / item.min : 2,
              status =
                item.quantity === 0
                  ? "Out of stock"
                  : ratio <= 1
                    ? "Low stock"
                    : "Healthy";
            return (
              <article
                className={`stock-card ${ratio <= 1 ? "low" : ""}`}
                key={item.id}
              >
                <header>
                  <span>{item.category || "General"}</span>
                  <em>{status}</em>
                </header>
                <h2>{item.name}</h2>
                <div className="stock-quantity">
                  <b>{item.quantity}</b>
                  <span>
                    {item.unit}
                    <small>minimum {item.min}</small>
                  </span>
                </div>
                <div className="stock-meter">
                  <i style={{ width: `${Math.min(100, ratio * 50)}%` }} />
                </div>
                <footer>
                  <span>
                    <small>Unit cost</small>
                    <b className="bill-amount">{money(item.cost)}</b>
                  </span>
                  <span>
                    <small>Stock value</small>
                    <b className="bill-amount">{money(item.quantity * item.cost)}</b>
                  </span>
                </footer>
                <div className="stock-actions">
                  <button onClick={() => setEditing(item)}>Edit details</button>
                  <button onClick={() => setMoving(item)}>
                    <ArrowDownUp size={13} /> Record movement
                  </button>
                </div>
              </article>
            );
          })}
          </div>
          {!visibleInventory.length?<div className="empty-state"><Search/><h3>No matching stock items</h3><p>Try changing the search or stock-level filter.</p></div>:null}
        </>
      ) : tab === "activity" ? (
        <section className="panel">
          <div className="stock-history-tools">
            <div>{["all","purchase","usage","waste","adjustment"].map((x)=><button key={x} className={movementFilter===x?"active":""} onClick={()=>setMovementFilter(x)}>{x}</button>)}</div>
            <button className="secondary" onClick={exportMovements}><FileDown size={14}/> Export CSV</button>
          </div>
          <div className="table-scroll">
            <DataTable search="Search stock rows">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Stock item</th>
                  <th>Movement</th>
                  <th>Quantity</th>
                  <th>Unit cost</th>
                  <th>Note / Admin</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.map((entry) => {
                  const item = data.inventory.find(
                    (x) => x.id === entry.inventoryId,
                  );
                  return (
                    <tr key={entry.id}>
                      <td>
                        {new Date(entry.createdAt).toLocaleString("en-IN")}
                      </td>
                      <td>
                        <b>{item?.name || "Removed item"}</b>
                      </td>
                      <td>
                        <Status status={entry.movementType} />
                      </td>
                      <td
                        className={
                          entry.quantity < 0 ? "amount-out" : "amount-in"
                        }
                      >
                        {entry.quantity > 0 ? "+" : ""}
                        {entry.quantity} {item?.unit}
                      </td>
                      <td>{money(entry.unitCost)}</td>
                      <td>
                        {entry.note || "—"}
                        <small>{entry.createdBy}</small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </div>
          {!filteredTransactions.length ? (
            <div className="empty-state">
              <ArrowDownUp />
              <h3>No stock movements yet</h3>
            </div>
          ) : null}
        </section>
      ) : (
        <div className="stock-planning-grid">
          <section className="panel">
            <PanelHead title="Smart reorder plan" sub="Items below minimum level or with seven days of estimated cover" />
            <div className="table-scroll"><DataTable search="Search stock rows"><thead><tr><th>Item</th><th>On hand</th><th>30-day usage</th><th>Days cover</th><th>Suggested order</th><th>Estimated cost</th><th></th></tr></thead><tbody>{reorderItems.map((item)=><tr key={item.id}><td><b>{item.name}</b><small>{item.category}</small></td><td className={item.quantity<=item.min?"amount-out":""}>{item.quantity} {item.unit}</td><td>{item.consumed.toFixed(2)} {item.unit}</td><td>{item.daysCover===null?"No usage data":`${Math.max(0,item.daysCover).toFixed(1)} days`}</td><td><b>{item.reorderQty.toFixed(2)} {item.unit}</b></td><td>{money(item.reorderCost)}</td><td><button className="mini-action" onClick={()=>setMoving(item)}>Add stock</button></td></tr>)}</tbody></DataTable></div>
            {!reorderItems.length?<div className="empty-state"><CheckCircle2/><h3>Stock levels are healthy</h3><p>No item currently needs a suggested reorder.</p></div>:null}
          </section>
          <aside className="panel stock-risk-summary"><PanelHead title="Inventory health" sub="Operational signals from the last 30 days"/><div><span>Current stock value <b className="bill-amount">{money(value)}</b></span><span>Suggested reorder <b className="bill-amount">{money(reorderCost)}</b></span><span>Kitchen consumption <b className="bill-amount">{money(usageCost)}</b></span><span>Waste cost <b className="amount-out">{money(wasteCost)}</b></span><span>Waste / consumption <b>{usageCost?`${((wasteCost/usageCost)*100).toFixed(1)}%`:"—"}</b></span></div></aside>
        </div>
      )}
      {editing ? (
        <StockEditor
          item={editing.id ? editing : null}
          close={() => setEditing(null)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
      {moving ? (
        <StockMovement
          item={moving}
          close={() => setMoving(null)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
    </>
  );
}
function StockEditor({ item, close, refresh, toast, user }) {
  const [form, setForm] = useState(
      item
        ? {
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unit: item.unit,
            min: item.min,
            cost: item.cost,
          }
        : { name: "", category: "", quantity: 0, unit: "kg", min: 0, cost: 0 },
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(item ? `/inventory/${item.id}` : "/inventory", {
        method: item ? "PUT" : "POST",
        body: JSON.stringify({ ...form, createdBy: user.name }),
      });
      await refresh();
      toast(item ? "Stock item updated" : "Stock item created");
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">STOCK CATALOG</span>
      <h2>{item ? "Edit stock item" : "Add stock item"}</h2>
      <form className="modal-form" onSubmit={save}>
        <label>
          Ingredient / item name
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Category
            <input
              required
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </label>
          <label>
            Unit
            <ThemeSelect
              value={form.unit}
              onChange={(unit) => setForm({ ...form, unit })}
              options={["kg", "g", "L", "ml", "pcs", "pack"]}
            />
          </label>
        </div>
        {!item ? (
          <label>
            Opening quantity
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </label>
        ) : null}
        <div className="form-grid">
          <label>
            Minimum level
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.min}
              onChange={(e) => setForm({ ...form, min: e.target.value })}
            />
          </label>
          <label>
            Unit cost
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.cost}
              onChange={(e) => setForm({ ...form, cost: e.target.value })}
            />
          </label>
        </div>
        {error ? <div className="form-error">{error}</div> : null}
        <button className="primary wide" disabled={busy}>
          {busy ? "Saving…" : "Save stock item"}
        </button>
      </form>
    </Modal>
  );
}
function StockMovement({ item, close, refresh, toast, user }) {
  const [form, setForm] = useState({
      movementType: "purchase",
      quantity: "",
      unitCost: item.cost,
      note: "",
      adjustmentDirection: 1,
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/inventory/${item.id}/movements`, {
        method: "POST",
        body: JSON.stringify({ ...form, createdBy: user.name }),
      });
      await refresh();
      toast(`${item.name} stock movement recorded`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">STOCK MOVEMENT</span>
      <h2>{item.name}</h2>
      <p>
        Current stock: {item.quantity} {item.unit}
      </p>
      <form className="modal-form" onSubmit={save}>
        <label>
          Movement type
          <ThemeSelect
            value={form.movementType}
            onChange={(movementType) => setForm({ ...form, movementType })}
            options={[{value:"purchase",label:"Purchase / stock in"},{value:"usage",label:"Kitchen usage"},{value:"waste",label:"Waste / spoilage"},{value:"adjustment",label:"Manual adjustment"}]}
          />
        </label>
        {form.movementType === "adjustment" ? (
          <label>
            Adjustment direction
            <ThemeSelect
              value={form.adjustmentDirection}
              onChange={(adjustmentDirection) => setForm({ ...form, adjustmentDirection: Number(adjustmentDirection) })}
              options={[{value:1,label:"Increase stock"},{value:-1,label:"Decrease stock"}]}
            />
          </label>
        ) : null}
        <div className="form-grid">
          <label>
            Quantity ({item.unit})
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </label>
          <label>
            Unit cost
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unitCost}
              onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
            />
          </label>
        </div>
        <label>
          Notes
          <input
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            placeholder="Invoice, supplier, reason…"
          />
        </label>
        {error ? <div className="form-error">{error}</div> : null}
        <button className="primary wide" disabled={busy}>
          Record movement
        </button>
      </form>
    </Modal>
  );
}
function Finance({ data, refresh, toast, user }) {
  const [creating, setCreating] = useState(false),
    entries = data.financeEntries || [],
    sales = data.orders
      .filter((o) => o.paymentStatus === "paid")
      .reduce((s, o) => s + Number(o.total || 0), 0),
    income = entries
      .filter((x) => x.entryType === "income")
      .reduce((s, x) => s + x.amount, 0),
    expenses = entries
      .filter((x) => x.entryType === "expense")
      .reduce((s, x) => s + x.amount, 0),
    net = sales + income - expenses;
  async function remove(entry) {
    if (!(await confirmAction({title:"Delete this finance entry?",message:`“${entry.description}” (${money(entry.amount)}) will be removed from the ledger.`,confirmLabel:"Delete entry"}))) return;
    try {
      await api(`/finance/${entry.id}`, { method: "DELETE" });
      await refresh();
      toast("Finance entry deleted");
    } catch (e) {
      toast(e.message, "error");
    }
  }
  return (
    <>
      <PageHead
        kicker="FINANCIAL CONTROL"
        title="Finance Management"
        sub="Track restaurant sales, additional income, operating expenses, and net cash position."
        action={
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Add finance entry
          </button>
        }
      />
      <div className="stats finance-stats">
        <Stat
          icon={TrendingUp}
          label="Order Revenue"
          value={money(sales)}
          note="All paid dine-in and parcel bills"
        />
        <Stat
          icon={ArrowDownUp}
          label="Other Income"
          value={money(income)}
          note="Manual income entries"
        />
        <Stat
          icon={Wallet}
          label="Expenses"
          value={money(expenses)}
          note="Recorded operating costs"
          tone="warning"
        />
        <Stat
          icon={Banknote}
          label="Net Balance"
          value={money(net)}
          note="Revenue + income − expenses"
        />
      </div>
      <div className="finance-grid">
        <section className="panel">
          <PanelHead
            title="Finance ledger"
            sub="Manual income and expense entries"
          />
          <div className="table-scroll">
            <DataTable search="Search finance entries">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Category / Description</th>
                  <th>Payment</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {new Date(entry.entryDate).toLocaleDateString("en-IN")}
                    </td>
                    <td>
                      <Status status={entry.entryType} />
                    </td>
                    <td>
                      <b>{entry.category}</b>
                      <small>{entry.description}</small>
                    </td>
                    <td>{entry.paymentMethod}</td>
                    <td>{entry.reference || "—"}</td>
                    <td
                      className={
                        entry.entryType === "expense"
                          ? "amount-out"
                          : "amount-in"
                      }
                    >
                      {entry.entryType === "expense" ? "-" : "+"}
                      {money(entry.amount)}
                    </td>
                    <td>
                      <button
                        className="icon-delete" aria-label={`Delete ${entry.description}`}
                        onClick={() => remove(entry)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {!entries.length ? (
            <div className="empty-state">
              <Wallet />
              <h3>No finance entries</h3>
              <p>
                Paid order revenue is already included. Add rent, purchases,
                utilities, or other income here.
              </p>
            </div>
          ) : null}
        </section>
        <aside className="panel finance-summary">
          <PanelHead title="Cash position" sub="Current recorded totals" />
          <div>
            <span>
              Paid order sales<b className="bill-amount">{money(sales)}</b>
            </span>
            <span>
              Additional income<b className="amount-in">+{money(income)}</b>
            </span>
            <span>
              Operating expenses<b className="amount-out">−{money(expenses)}</b>
            </span>
            <span className="finance-net">
              Net balance<b className="bill-amount">{money(net)}</b>
            </span>
          </div>
        </aside>
      </div>
      {creating ? (
        <FinanceEntry
          close={() => setCreating(false)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
    </>
  );
}
function FinanceEntry({ close, refresh, toast, user }) {
  const today = new Date().toISOString().slice(0, 10),
    [form, setForm] = useState({
      entryType: "expense",
      category: "Purchases",
      description: "",
      amount: "",
      paymentMethod: "Cash",
      entryDate: today,
      reference: "",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/finance", {
        method: "POST",
        body: JSON.stringify({ ...form, createdBy: user.name }),
      });
      await refresh();
      toast("Finance entry recorded");
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">FINANCE LEDGER</span>
      <h2>Add finance entry</h2>
      <form className="modal-form" onSubmit={save}>
        <div className="form-grid">
          <label>
            Entry type
            <ThemeSelect
              value={form.entryType}
              onChange={(entryType) => setForm({ ...form, entryType })}
              options={[{value:"expense",label:"Expense"},{value:"income",label:"Income"}]}
            />
          </label>
          <label>
            Category
            <input
              required
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </label>
        </div>
        <label>
          Description
          <input
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Amount
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </label>
          <label>
            Payment method
            <ThemeSelect
              value={form.paymentMethod}
              onChange={(paymentMethod) => setForm({ ...form, paymentMethod })}
              options={["Cash", "Card / UPI", "Bank Transfer"]}
            />
          </label>
        </div>
        <div className="form-grid">
          <label>
            Date
            <input
              required
              type="date"
              value={form.entryDate}
              onChange={(e) => setForm({ ...form, entryDate: e.target.value })}
            />
          </label>
          <label>
            Reference
            <input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
            />
          </label>
        </div>
        {error ? <div className="form-error">{error}</div> : null}
        <button className="primary wide" disabled={busy}>
          Save finance entry
        </button>
      </form>
    </Modal>
  );
}

const dateKey = (value) => {
  if (!value) return "";
  const d = new Date(value),
    pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
function DailyFinance(props) {
  const [selectedDate, setSelectedDate] = useState(null);
  return selectedDate ? (
    <DailyFinanceDetails
      {...props}
      initialDate={selectedDate}
      onBack={() => setSelectedDate(null)}
    />
  ) : (
    <FinanceCalendar data={props.data} selectDate={setSelectedDate} />
  );
}
function FinanceCalendar({ data, selectDate }) {
  const today = new Date(),
    [month, setMonth] = useState(
      () => new Date(today.getFullYear(), today.getMonth(), 1),
    ),
    year = month.getFullYear(),
    monthIndex = month.getMonth(),
    days = new Date(year, monthIndex + 1, 0).getDate(),
    leading = new Date(year, monthIndex, 1).getDay(),
    entries = data.financeEntries || [],
    purchases = data.supplierPurchases || [],
    payments = data.supplierPayments || [],
    cells = [
      ...Array(leading).fill(null),
      ...Array.from({ length: days }, (_, i) => i + 1),
    ];
  while (cells.length % 7) cells.push(null);
  const keyFor = (day) =>
      `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    metrics = (day) => {
      const key = keyFor(day),
        bills = data.orders.filter(
          (o) => o.paymentStatus === "paid" && dateKey(o.completedAt) === key,
        ),
        sales = bills.reduce((s, o) => s + Number(o.total || 0), 0),
        expense = entries
          .filter(
            (x) => x.entryType === "expense" && dateKey(x.entryDate) === key,
          )
          .reduce((s, x) => s + x.amount, 0),
        dealerPaid = payments
          .filter((x) => dateKey(x.paymentDate) === key)
          .reduce((s, x) => s + x.amount, 0),
        bought = purchases
          .filter((x) => dateKey(x.purchaseDate) === key)
          .reduce((s, x) => s + x.totalAmount, 0);
      return {
        bills: bills.length,
        sales,
        spent: expense + dealerPaid,
        bought,
        activity: bills.length || expense || dealerPaid || bought,
      };
    },
    monthMetrics = Array.from({ length: days }, (_, i) => metrics(i + 1)),
    monthSales = monthMetrics.reduce((s, x) => s + x.sales, 0),
    monthSpent = monthMetrics.reduce((s, x) => s + x.spent, 0),
    monthPurchases = monthMetrics.reduce((s, x) => s + x.bought, 0),
    monthBills = monthMetrics.reduce((s, x) => s + x.bills, 0);
  return (
    <>
      <PageHead
        kicker="FINANCIAL CALENDAR"
        title="Choose a finance date"
        sub="Select a day to open its bills, spending, purchases, dealer payments, and daily calculation."
      />
      <div className="monthly-report-selector"><div><span className="eyebrow">OVERALL REVENUE REPORT</span><b>Select any month to review the complete business performance</b></div><label>REPORT MONTH<input type="month" value={`${year}-${String(monthIndex+1).padStart(2,"0")}`} onChange={(event)=>{const [nextYear,nextMonth]=event.target.value.split("-").map(Number);if(nextYear&&nextMonth)setMonth(new Date(nextYear,nextMonth-1,1));}}/></label></div>
      <div className="finance-month-summary">
        <DailyKpi icon={ReceiptText} label="Monthly bills" value={monthBills} amount={monthSales} tone="income" />
        <DailyKpi icon={Wallet} label="Cash paid out" value={money(monthSpent)} note="Expenses and dealer payments" tone="expense" />
        <DailyKpi icon={ShoppingCart} label="Purchase invoices" value={money(monthPurchases)} note="Products bought this month" />
        <DailyKpi icon={TrendingUp} label="Monthly net cash" value={money(monthSales-monthSpent)} note="Paid bills minus cash outflow" tone={monthSales-monthSpent>=0?"income":"expense"} />
      </div>
      <MonthlyRevenueReport data={data} year={year} monthIndex={monthIndex}/>
      <section className="finance-calendar">
        <header>
          <div>
            <span>FINANCE RECORDS</span>
            <h2>
              {month.toLocaleDateString("en-IN", {
                month: "long",
                year: "numeric",
              })}
            </h2>
          </div>
          <div>
            <button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>
              <ChevronLeft size={18} />
            </button>
            <button
              className="calendar-today"
              onClick={() =>
                setMonth(new Date(today.getFullYear(), today.getMonth(), 1))
              }
            >
              Today
            </button>
            <button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
              <ChevronRight size={18} />
            </button>
          </div>
        </header>
        <div className="finance-weekdays">
          {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        <div className="finance-month-grid">
          {cells.map((day, index) => {
            if (!day)
              return <span className="calendar-blank" key={`blank-${index}`} />;
            const item = metrics(day),
              key = keyFor(day),
              isToday = key === dateKey(today),
              weekend = index % 7 === 0 || index % 7 === 6;
            return (
              <button
                key={key}
                className={`${item.activity ? "has-activity" : ""} ${isToday ? "is-today" : ""} ${weekend ? "weekend" : ""}`}
                onClick={() => selectDate(key)}
              >
                <header>
                  <b>{day}</b><span className="mobile-calendar-weekday">{new Date(year, monthIndex, day).toLocaleDateString("en-IN", {weekday:"short"})}</span>
                  <em>{item.activity ? "REC" : weekend ? "W/E" : "OPEN"}</em>
                </header>
                {item.activity ? (
                  <div className="calendar-day-data">
                    <strong className="bill-amount">{money(item.sales - item.spent)}</strong>
                    <small>Net cash</small>
                    <p>
                      <span>{item.bills} bills</span>
                      <span>{money(item.spent)} spent</span>
                    </p>
                    {item.bought > 0 ? (
                      <u>{money(item.bought)} products</u>
                    ) : null}
                  </div>
                ) : (
                  <div className="calendar-no-data">
                    <CalendarDays size={19} />
                    <small>No records</small>
                  </div>
                )}
              </button>
            );
          })}
        </div>
        <footer>
          <span>
            <i className="activity" /> Financial records
          </span>
          <span>
            <i className="today" /> Today
          </span>
          <span>
            <i /> No records
          </span>
        </footer>
      </section>
    </>
  );
}

function MonthlyRevenueReport({ data, year, monthIndex }) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
    orders = data.orders.filter((order) => order.paymentStatus === "paid" && dateKey(order.completedAt).startsWith(prefix)),
    entries = (data.financeEntries || []).filter((entry) => dateKey(entry.entryDate).startsWith(prefix)),
    payments = (data.supplierPayments || []).filter((payment) => dateKey(payment.paymentDate).startsWith(prefix)),
    revenue = orders.reduce((sum, order) => sum + Number(order.total || 0), 0),
    income = entries.filter((entry) => entry.entryType === "income").reduce((sum, entry) => sum + Number(entry.amount || 0), 0),
    expenses = entries.filter((entry) => entry.entryType === "expense").reduce((sum, entry) => sum + Number(entry.amount || 0), 0),
    dealerPayments = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    net = revenue + income - expenses - dealerPayments,
    days = new Date(year, monthIndex + 1, 0).getDate(),
    daily = Array.from({ length: days }, (_, index) => {
      const key = `${prefix}-${String(index + 1).padStart(2, "0")}`,
        rows = orders.filter((order) => dateKey(order.completedAt) === key),
        total = rows.reduce((sum, order) => sum + Number(order.total || 0), 0);
      return { key, bills: rows.length, total };
    }),
    paymentMix = Object.entries(orders.reduce((result, order) => { for (const [method, amount] of paymentParts(order)) result[method] = (result[method] || 0) + amount; return result; }, {})),
    maxRevenue = Math.max(1, ...daily.map((day) => day.total));
  const exportMonth = () => exportCsv(`knockout-revenue-${prefix}.csv`, [
    ["Byteberrytech monthly revenue report", prefix], ["Metric", "Amount"], ["Bill revenue", revenue], ["Other income", income], ["Operating expenses", expenses], ["Dealer payments", dealerPayments], ["Net cash", net], ["Paid bills", orders.length], [], ["Date", "Bills", "Revenue"], ...daily.map((day) => [day.key, day.bills, day.total]), [], ["Payment method", "Revenue"], ...paymentMix,
  ]);
  return <section className="panel monthly-revenue-report">
    <header><div><span className="eyebrow">MONTHLY PERFORMANCE</span><h2>{new Date(year,monthIndex,1).toLocaleDateString("en-IN",{month:"long",year:"numeric"})} revenue report</h2><p>Complete paid-bill revenue, inflow, outflow, and daily sales performance.</p></div><button className="secondary" onClick={exportMonth}><FileDown size={14}/> Export monthly CSV</button></header>
    <div className="monthly-report-kpis"><span><small>Overall revenue</small><b className="bill-amount">{money(revenue)}</b><em>{orders.length} completed bills</em></span><span><small>Average bill</small><b className="bill-amount">{money(orders.length?revenue/orders.length:0)}</b><em>Per paid order</em></span><span><small>Total cash outflow</small><b className="amount-out">{money(expenses+dealerPayments)}</b><em>Expenses + dealers</em></span><span><small>Net business cash</small><b className={net>=0?"amount-in":"amount-out"}>{money(net)}</b><em>Revenue + income − outflow</em></span></div>
    <div className="monthly-report-body"><div className="monthly-bars">{daily.map((day)=><button key={day.key} title={`${day.key}: ${money(day.total)} from ${day.bills} bills`}><i style={{height:`${Math.max(day.total?5:1,(day.total/maxRevenue)*100)}%`}}/><small>{Number(day.key.slice(-2))}</small></button>)}</div><aside><h3>Payment collection</h3>{paymentMix.map(([method,amount])=><span key={method}><b>{method}</b><em>{revenue?`${((amount/revenue)*100).toFixed(1)}%`:"0%"}</em><strong className="bill-amount">{money(amount)}</strong></span>)}{!paymentMix.length?<p>No paid bills in this month.</p>:null}</aside></div>
  </section>;
}
function DailyFinanceDetails({
  data,
  refresh,
  toast,
  user,
  initialDate,
  onBack,
}) {
  const date = initialDate,
    [tab, setTab] = useState("daily"),
    [creatingEntry, setCreatingEntry] = useState(false),
    [creatingPurchase, setCreatingPurchase] = useState(false),
    [paying, setPaying] = useState(null),
    entries = data.financeEntries || [],
    purchases = data.supplierPurchases || [],
    payments = data.supplierPayments || [];
  const dailyBills = data.orders.filter(
      (o) => o.paymentStatus === "paid" && dateKey(o.completedAt) === date,
    ),
    billTotal = dailyBills.reduce((s, o) => s + Number(o.total || 0), 0),
    dailyEntries = entries.filter((x) => dateKey(x.entryDate) === date),
    generalExpense = dailyEntries
      .filter((x) => x.entryType === "expense")
      .reduce((s, x) => s + x.amount, 0),
    otherIncome = dailyEntries
      .filter((x) => x.entryType === "income")
      .reduce((s, x) => s + x.amount, 0),
    dailyPurchases = purchases.filter((x) => dateKey(x.purchaseDate) === date),
    purchasedTotal = dailyPurchases.reduce((s, x) => s + x.totalAmount, 0),
    dailyPayments = payments.filter((x) => dateKey(x.paymentDate) === date),
    dealerPaid = dailyPayments.reduce((s, x) => s + x.amount, 0),
    dailyOutflow = generalExpense + dealerPaid,
    totalDue = purchases.reduce(
      (sum, p) =>
        sum +
        Math.max(
          0,
          p.totalAmount -
            payments
              .filter((x) => x.purchaseId === p.id)
              .reduce((s, x) => s + x.amount, 0),
        ),
      0,
    ),
    netCash = billTotal + otherIncome - dailyOutflow;
  const reportEnd = new Date(`${date}T23:59:59`),
    reportStart = new Date(reportEnd.getTime() - 29 * 86400000),
    inReportRange = (value) => {
      const d = new Date(value);
      return d >= reportStart && d <= reportEnd;
    },
    reportOrders = data.orders.filter((o) => o.paymentStatus === "paid" && inReportRange(o.completedAt)),
    reportEntries = entries.filter((x) => inReportRange(`${dateKey(x.entryDate)}T12:00:00`) && dateKey(x.entryDate) >= dateKey(reportStart)),
    reportPayments = payments.filter((x) => inReportRange(`${dateKey(x.paymentDate)}T12:00:00`) && dateKey(x.paymentDate) >= dateKey(reportStart)),
    reportSales = reportOrders.reduce((s,o)=>s+Number(o.total||0),0),
    reportIncome = reportEntries.filter((x)=>x.entryType==="income").reduce((s,x)=>s+x.amount,0),
    reportExpense = reportEntries.filter((x)=>x.entryType==="expense").reduce((s,x)=>s+x.amount,0),
    reportDealerPaid = reportPayments.reduce((s,x)=>s+x.amount,0),
    reportNet = reportSales+reportIncome-reportExpense-reportDealerPaid,
    paymentMix = Object.entries(reportOrders.reduce((acc,o)=>{for(const [key,amount] of paymentParts(o))acc[key]=(acc[key]||0)+amount;return acc},{})).sort((a,b)=>b[1]-a[1]),
    expenseMix = Object.entries(reportEntries.filter((x)=>x.entryType==="expense").reduce((acc,x)=>{acc[x.category]=(acc[x.category]||0)+x.amount;return acc},{})).sort((a,b)=>b[1]-a[1]),
    dailyTrend = Array.from({length:30},(_,index)=>{const d=new Date(reportStart.getTime()+index*86400000),key=dateKey(d),sales=reportOrders.filter((o)=>dateKey(o.completedAt)===key).reduce((s,o)=>s+Number(o.total||0),0),expense=reportEntries.filter((x)=>dateKey(x.entryDate)===key&&x.entryType==="expense").reduce((s,x)=>s+x.amount,0)+reportPayments.filter((x)=>dateKey(x.paymentDate)===key).reduce((s,x)=>s+x.amount,0);return{key,sales,expense,net:sales-expense}}),
    maxTrend=Math.max(1,...dailyTrend.map((x)=>Math.max(x.sales,x.expense)));
  const purchaseRows = purchases.map((p) => {
    const paid = payments
      .filter((x) => x.purchaseId === p.id)
      .reduce((s, x) => s + x.amount, 0);
    return { ...p, paid, due: Math.max(0, p.totalAmount - paid) };
  });
  async function removePurchase(purchase) {
    if (!(await confirmAction({title:"Delete this purchase?",message:`The ${money(purchase.totalAmount)} purchase from ${purchase.supplierName} will be removed.`,confirmLabel:"Delete purchase"}))) return;
    try {
      await api(`/supplier-purchases/${purchase.id}`, { method: "DELETE" });
      await refresh();
      toast("Supplier purchase deleted");
    } catch (e) {
      toast(e.message, "error");
    }
  }
  function exportDailyReport(){
    exportCsv(`knockout-finance-${date}.csv`,[
      ["Byteberrytech finance report",date],["Metric","Amount"],["Bill revenue",billTotal],["Other income",otherIncome],["General expenses",generalExpense],["Dealer payments",dealerPaid],["Net cash",netCash],[],["Bills"],["Bill","Type","Customer","Payment","Total","Completed"],...dailyBills.map((o)=>[o.id,o.orderType,o.guestName,o.paymentMethod,o.total,o.completedAt]),[],["Income and expenses"],["Date","Type","Category","Description","Payment","Reference","Amount"],...dailyEntries.map((x)=>[dateKey(x.entryDate),x.entryType,x.category,x.description,x.paymentMethod,x.reference,x.amount])
    ]);
  }
  return (
    <>
      <div className="daily-finance-head">
        <PageHead
          kicker="DAILY FINANCIAL CONTROL"
          title="Finance Management"
          sub="Daily bills, spending, product purchases, dealer payments, and outstanding balances."
        />
        <div className="selected-finance-date">
          <button onClick={onBack}>
            <ChevronLeft size={15} /> Back to calendar
          </button>
          <label>
            SELECTED DATE
            <strong>
              {new Date(date + "T00:00:00").toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </strong>
          </label>
          <button onClick={exportDailyReport}><FileDown size={15}/> Export report</button>
        </div>
      </div>
      <div className="daily-finance-tabs">
        <button
          className={tab === "daily" ? "active" : ""}
          onClick={() => setTab("daily")}
        >
          Daily closing
        </button>
        <button
          className={tab === "purchases" ? "active" : ""}
          onClick={() => setTab("purchases")}
        >
          Products & dealers
        </button>
        <button
          className={tab === "ledger" ? "active" : ""}
          onClick={() => setTab("ledger")}
        >
          Income & expenses
        </button>
        <button className={tab === "analytics" ? "active" : ""} onClick={() => setTab("analytics")}>
          30-day analytics
        </button>
      </div>
      {tab === "daily" ? (
        <>
          <div className="daily-kpis">
            <DailyKpi
              icon={ReceiptText}
              label="Bills completed"
              value={dailyBills.length}
              amount={billTotal}
              tone="income"
            />
            <DailyKpi
              icon={Wallet}
              label="Spent today"
              value={money(dailyOutflow)}
              note="Expenses + dealer payments"
              tone="expense"
            />
            <DailyKpi
              icon={ShoppingCart}
              label="Products purchased"
              value={money(purchasedTotal)}
              note={`${dailyPurchases.length} purchase invoices`}
            />
            <DailyKpi
              icon={Building2}
              label="Paid to shops / dealers"
              value={money(dealerPaid)}
              note={`${dailyPayments.length} payments today`}
            />
            <DailyKpi
              icon={AlertTriangle}
              label="Total still payable"
              value={money(totalDue)}
              note="All unpaid dealer balances"
              tone="due"
            />
            <DailyKpi
              icon={TrendingUp}
              label="Daily net cash"
              value={money(netCash)}
              note="Bills + income − cash outflow"
              tone={netCash >= 0 ? "income" : "expense"}
            />
          </div>
          <div className="daily-close-grid">
            <section className="panel">
              <PanelHead
                title="Completed bills"
                sub={`${dailyBills.length} bills completed on ${new Date(date + "T00:00:00").toLocaleDateString("en-IN", { dateStyle: "long" })}`}
              />
              <div className="table-scroll">
                <DataTable search="Search this table">
                  <thead>
                    <tr>
                      <th>Bill</th>
                      <th>Type / Table</th>
                      <th>Customer</th>
                      <th>Payment</th>
                      <th>Completed</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyBills.map((order) => (
                      <tr key={order.id}>
                        <td>
                          <b>#{billNumber(order)}</b>
                        </td>
                        <td>
                          {order.orderType === "parcel"
                            ? "Parcel"
                            : `Table ${data.tables.find((t) => t.id === order.tableId)?.number || "—"}`}
                        </td>
                        <td>{order.guestName}</td>
                        <td>{paymentLabel(order)}</td>
                        <td>
                          {new Date(order.completedAt).toLocaleTimeString(
                            "en-IN",
                            { hour: "2-digit", minute: "2-digit" },
                          )}
                        </td>
                        <td className="amount-in">{money(order.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </div>
              {!dailyBills.length ? (
                <div className="mini-empty">
                  No bills completed for this date.
                </div>
              ) : null}
            </section>
            <aside className="panel daily-breakdown">
              <PanelHead
                title="Daily calculation"
                sub="How today's balance is calculated"
              />
              <div>
                <span>
                  Completed bill income
                  <b className="amount-in">+{money(billTotal)}</b>
                </span>
                <span>
                  Other recorded income
                  <b className="amount-in">+{money(otherIncome)}</b>
                </span>
                <span>
                  General expenses
                  <b className="amount-out">−{money(generalExpense)}</b>
                </span>
                <span>
                  Paid to dealers
                  <b className="amount-out">−{money(dealerPaid)}</b>
                </span>
                <span className="daily-total">
                  Net cash for date<b className="bill-amount">{money(netCash)}</b>
                </span>
              </div>
              <button
                className="secondary wide"
                onClick={() => setTab("purchases")}
              >
                View dealer balances <ArrowRight size={14} />
              </button>
            </aside>
          </div>
        </>
      ) : tab === "purchases" ? (
        <>
          <div className="finance-actions">
            <button
              className="primary"
              onClick={() => setCreatingPurchase(true)}
            >
              <Plus size={14} /> Add product purchase
            </button>
            <span>
              Total purchased:{" "}
              <b className="bill-amount">{money(purchases.reduce((s, x) => s + x.totalAmount, 0))}</b>
            </span>
            <span>
              Total paid:{" "}
              <b className="bill-amount">{money(payments.reduce((s, x) => s + x.amount, 0))}</b>
            </span>
            <span className="amount-out">
              Still payable: <b className="bill-amount">{money(totalDue)}</b>
            </span>
          </div>
          <section className="panel">
            <div className="table-scroll">
              <DataTable search="Search this table">
                <thead>
                  <tr>
                    <th>Date / Invoice</th>
                    <th>Shop or dealer</th>
                    <th>Products / Description</th>
                    <th>Purchase total</th>
                    <th>Paid</th>
                    <th>Still due</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseRows.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <b>
                          {new Date(p.purchaseDate).toLocaleDateString("en-IN")}
                        </b>
                        <small>{p.invoiceNumber || "No invoice number"}</small>
                      </td>
                      <td>
                        <b>{p.supplierName}</b>
                      </td>
                      <td>
                        {p.description}
                        <small>{p.notes}</small>
                      </td>
                      <td>{money(p.totalAmount)}</td>
                      <td className="amount-in">{money(p.paid)}</td>
                      <td className={p.due > 0 ? "amount-out" : "amount-in"}>
                        {p.due > 0 ? money(p.due) : "Fully paid"}
                      </td>
                      <td>
                        <div className="row-actions">
                          {p.due > 0 ? (
                            <button onClick={() => setPaying(p)}>
                              Pay dealer
                            </button>
                          ) : null}
                          <button aria-label={`Delete purchase from ${p.supplierName}`} onClick={() => removePurchase(p)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
            {!purchases.length ? (
              <div className="empty-state">
                <ShoppingCart />
                <h3>No product purchases recorded</h3>
                <p>
                  Add an invoice and record how much was paid or remains due.
                </p>
              </div>
            ) : null}
          </section>
        </>
      ) : tab === "ledger" ? (
        <>
          <div className="finance-actions">
            <button className="primary" onClick={() => setCreatingEntry(true)}>
              <Plus size={14} /> Add income / expense
            </button>
          </div>
          <section className="panel">
            <div className="table-scroll">
              <DataTable search="Search this table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Payment</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {new Date(x.entryDate).toLocaleDateString("en-IN")}
                      </td>
                      <td>
                        <Status status={x.entryType} />
                      </td>
                      <td>{x.category}</td>
                      <td>
                        {x.description}
                        <small>{x.reference}</small>
                      </td>
                      <td>{x.paymentMethod}</td>
                      <td
                        className={
                          x.entryType === "expense" ? "amount-out" : "amount-in"
                        }
                      >
                        {x.entryType === "expense" ? "-" : "+"}
                        {money(x.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
          </section>
        </>
      ) : (
        <>
          <div className="daily-kpis">
            <DailyKpi icon={ReceiptText} label="30-day revenue" value={money(reportSales)} note={`${reportOrders.length} paid bills`} tone="income"/>
            <DailyKpi icon={Banknote} label="Other income" value={money(reportIncome)} note="Non-order income" tone="income"/>
            <DailyKpi icon={Wallet} label="Operating expense" value={money(reportExpense)} note="Manual expenses" tone="expense"/>
            <DailyKpi icon={Building2} label="Dealer payments" value={money(reportDealerPaid)} note="Supplier cash outflow" tone="expense"/>
            <DailyKpi icon={TrendingUp} label="Net cash generated" value={money(reportNet)} note="All inflow minus cash outflow" tone={reportNet>=0?"income":"expense"}/>
            <DailyKpi icon={Gauge} label="Average bill value" value={money(reportOrders.length?reportSales/reportOrders.length:0)} note="Revenue per completed order"/>
          </div>
          <div className="finance-analytics-grid">
            <section className="panel"><PanelHead title="30-day cashflow trend" sub={`Ending ${new Date(date+'T12:00:00').toLocaleDateString('en-IN',{dateStyle:'long'})}`}/><div className="cashflow-chart">{dailyTrend.map((day)=><div className="cashflow-day" key={day.key} title={`${day.key}: revenue ${money(day.sales)}, outflow ${money(day.expense)}`}><div><i className="income-bar" style={{height:`${Math.max(2,(day.sales/maxTrend)*100)}%`}}/><i className="expense-bar" style={{height:`${Math.max(2,(day.expense/maxTrend)*100)}%`}}/></div><span>{new Date(day.key+'T12:00:00').getDate()}</span></div>)}</div><div className="chart-legend"><span><i className="income"/>Revenue</span><span><i className="expense"/>Cash outflow</span></div></section>
            <aside className="panel analytics-breakdown"><PanelHead title="Payment mix" sub="Collected bill revenue by method"/><div>{paymentMix.map(([label,amount])=><span key={label}><b>{label}</b><em>{reportSales?`${((amount/reportSales)*100).toFixed(1)}%`:"0%"}</em><strong className="bill-amount">{money(amount)}</strong></span>)}{!paymentMix.length?<p>No paid bills in this period.</p>:null}</div></aside>
          </div>
          <div className="finance-analytics-grid secondary-row">
            <section className="panel analytics-breakdown"><PanelHead title="Expense categories" sub="Where operating money was spent"/><div>{expenseMix.map(([label,amount])=><span key={label}><b>{label}</b><em>{reportExpense?`${((amount/reportExpense)*100).toFixed(1)}%`:"0%"}</em><strong className="amount-out">{money(amount)}</strong></span>)}{!expenseMix.length?<p>No operating expenses in this period.</p>:null}</div></section>
            <aside className="panel stock-risk-summary"><PanelHead title="Business health" sub="Decision indicators for this period"/><div><span>Net cash margin <b>{reportSales?`${((reportNet/reportSales)*100).toFixed(1)}%`:"—"}</b></span><span>Average daily revenue <b className="bill-amount">{money(reportSales/30)}</b></span><span>Average daily outflow <b className="bill-amount">{money((reportExpense+reportDealerPaid)/30)}</b></span><span>Outstanding dealers <b className="amount-out">{money(totalDue)}</b></span><span>Cashflow status <b className={reportNet>=0?"amount-in":"amount-out"}>{reportNet>=0?"Positive":"Negative"}</b></span></div></aside>
          </div>
        </>
      )}
      {creatingEntry ? (
        <FinanceEntry
          close={() => setCreatingEntry(false)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
      {creatingPurchase ? (
        <SupplierPurchaseForm
          date={date}
          close={() => setCreatingPurchase(false)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
      {paying ? (
        <DealerPaymentForm
          purchase={paying}
          date={date}
          close={() => setPaying(null)}
          refresh={refresh}
          toast={toast}
          user={user}
        />
      ) : null}
    </>
  );
}
function DailyKpi({ icon: Icon, label, value, amount, note, tone = "" }) {
  return (
    <article className={`daily-kpi ${tone}`}>
      <span>
        <Icon size={19} />
      </span>
      <div>
        <small>{label}</small>
        <b>{value}</b>
        {amount !== undefined ? <em className="bill-amount">{money(amount)}</em> : <em>{note}</em>}
      </div>
    </article>
  );
}
function SupplierPurchaseForm({ date, close, refresh, toast, user }) {
  const [form, setForm] = useState({
      supplierName: "",
      invoiceNumber: "",
      description: "",
      purchaseDate: date,
      totalAmount: "",
      paidAmount: 0,
      paymentMethod: "Cash",
      reference: "",
      notes: "",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const due = Math.max(
    0,
    Number(form.totalAmount || 0) - Number(form.paidAmount || 0),
  );
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/supplier-purchases", {
        method: "POST",
        body: JSON.stringify({ ...form, createdBy: user.name }),
      });
      await refresh();
      toast(`Purchase saved · ${money(due)} still payable`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">PRODUCT PURCHASE</span>
      <h2>Add shop / dealer invoice</h2>
      <form className="modal-form" onSubmit={save}>
        <label>
          Shop or dealer name
          <input
            required
            value={form.supplierName}
            onChange={(e) => setForm({ ...form, supplierName: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Invoice number
            <input
              value={form.invoiceNumber}
              onChange={(e) =>
                setForm({ ...form, invoiceNumber: e.target.value })
              }
            />
          </label>
          <label>
            Purchase date
            <input
              required
              type="date"
              value={form.purchaseDate}
              onChange={(e) =>
                setForm({ ...form, purchaseDate: e.target.value })
              }
            />
          </label>
        </div>
        <label>
          Products / description
          <input
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Rice, vegetables, beverages…"
          />
        </label>
        <div className="form-grid">
          <label>
            Total invoice amount
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={form.totalAmount}
              onChange={(e) =>
                setForm({ ...form, totalAmount: e.target.value })
              }
            />
          </label>
          <label>
            Amount paid now
            <input
              type="number"
              min="0"
              step="0.01"
              max={form.totalAmount || undefined}
              value={form.paidAmount}
              onChange={(e) => setForm({ ...form, paidAmount: e.target.value })}
            />
          </label>
        </div>
        <div className="payment-balance">
          <span>Still to give dealer</span>
          <b className="bill-amount">{money(due)}</b>
        </div>
        <div className="form-grid">
          <label>
            Payment method
            <ThemeSelect
              value={form.paymentMethod}
              onChange={(paymentMethod) => setForm({ ...form, paymentMethod })}
              options={["Cash", "Card / UPI", "Bank Transfer", "Credit"]}
            />
          </label>
          <label>
            Payment reference
            <input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
            />
          </label>
        </div>
        <label>
          Notes
          <input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {error ? <div className="form-error">{error}</div> : null}
        <button className="primary wide" disabled={busy}>
          {busy ? "Saving purchase…" : "Save purchase invoice"}
        </button>
      </form>
    </Modal>
  );
}
function DealerPaymentForm({ purchase, date, close, refresh, toast, user }) {
  const [form, setForm] = useState({
      amount: purchase.due,
      paymentMethod: "Cash",
      paymentDate: date,
      reference: "",
      notes: "",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/supplier-purchases/${purchase.id}/payments`, {
        method: "POST",
        body: JSON.stringify({ ...form, createdBy: user.name }),
      });
      await refresh();
      toast(`Payment recorded for ${purchase.supplierName}`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">DEALER PAYMENT</span>
      <h2>Pay {purchase.supplierName}</h2>
      <div className="payment-balance">
        <span>Outstanding balance</span>
        <b className="bill-amount">{money(purchase.due)}</b>
      </div>
      <form className="modal-form" onSubmit={save}>
        <label>
          Amount to pay
          <input
            required
            type="number"
            min="0.01"
            max={purchase.due}
            step="0.01"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Payment date
            <input
              required
              type="date"
              value={form.paymentDate}
              onChange={(e) =>
                setForm({ ...form, paymentDate: e.target.value })
              }
            />
          </label>
          <label>
            Payment method
            <ThemeSelect
              value={form.paymentMethod}
              onChange={(paymentMethod) => setForm({ ...form, paymentMethod })}
              options={["Cash", "Card / UPI", "Bank Transfer"]}
            />
          </label>
        </div>
        <label>
          Reference
          <input
            value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })}
          />
        </label>
        <label>
          Notes
          <input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {error ? <div className="form-error">{error}</div> : null}
        <button className="primary wide" disabled={busy}>
          Record dealer payment
        </button>
      </form>
    </Modal>
  );
}
function Staff({ data }) {
  return (
    <>
      <PageHead
        kicker="TEAM MANAGEMENT"
        title="Staff & Access"
        sub="People with access to your management portals."
      />
      <div className="staff-grid">
        {data.users.map((u) => (
          <div className="panel staff-card" key={u.id}>
            <span>
              {u.name
                .split(" ")
                .map((x) => x[0])
                .join("")}
            </span>
            <h3>{u.name}</h3>
            <Status status={u.role} />
            <p>Active today · Portal access enabled</p>
          </div>
        ))}
      </div>
    </>
  );
}
function StaffRequests({ requests = [], admin = false, refresh, toast }) {
 const [review,setReview]=useState(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function submit(){if(busy)return;setBusy(true);setError("");try{await api(`/staff/requests/${review.kind}/${review.id}/review`,{method:"POST",body:JSON.stringify({decision:review.decision,reason})});await refresh();toast(`Staff request ${review.decision}`);setReview(null)}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <section className="panel staff-approval-panel"><PanelHead title={admin?`Pending Approvals (${requests.filter(r=>r.approvalStatus==="pending").length})`:"My staff requests"} sub={admin?"Review chef requests before activation. Decisions are retained for audit.":"Your requests and the Admin’s decisions."}/>
 <div className="staff-request-list">{requests.map(r=><article key={`${r.kind}-${r.id}`} className="staff-request"><div><h3>{r.name}</h3><p>{r.role} · {r.kind==="account"?"Portal account":"Kitchen employee"}</p><p>{r.phone||"No contact provided"}</p><small>Requested by {r.requestedByName} · {new Date(r.requestedAt).toLocaleString("en-IN")}</small>{r.rejectionReason&&<p>Reason: {r.rejectionReason}</p>}</div><div><Status status={r.approvalStatus==="pending"?"Pending Approval":r.approvalStatus}/>{admin&&r.approvalStatus==="pending"&&<div className="page-actions"><button className="primary" onClick={()=>{setReason("");setError("");setReview({...r,decision:"approved"})}}>Approve</button><button className="secondary" onClick={()=>{setReason("");setError("");setReview({...r,decision:"rejected"})}}>Reject</button></div>}</div></article>)}</div>
 {!requests.length&&<p>No staff requests.</p>}
 {review&&<Modal close={()=>!busy&&setReview(null)}><h2>{review.decision==="approved"?"Approve":"Reject"} {review.name}?</h2><p>{review.decision==="approved"?"The staff record will become active. Kitchen requests receive a separate Chef login; its PIN is available to Admin in Staff Accounts.":"The staff record will remain inactive and this decision will be retained."}</p>{review.decision==="rejected"&&<label>Rejection reason (optional)<textarea maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>}{error&&<p className="form-error" role="alert">{error}</p>}<button className="primary" disabled={busy} onClick={submit}>{busy?"Saving…":"Confirm decision"}</button></Modal>}
 </section>;
}
function StaffManagement({ data, refresh, toast }) {
  const [editor, setEditor] = useState(null),
    [tab, setTab] = useState("team"), [query, setQuery] = useState("");
  const shifts = data.attendance || [],
    active = (userId) => shifts.find((s) => s.userId === userId && !s.checkOut),
    today = shifts.filter(
      (s) => new Date(s.checkIn).toDateString() === new Date().toDateString(),
    );
  const duration = (s) => {
    const ms = new Date(s.checkOut || Date.now()) - new Date(s.checkIn),
      h = Math.floor(ms / 3600000),
      m = Math.floor((ms % 3600000) / 60000);
    return `${h}h ${m}m`;
  };
  async function toggle(staff) {
    const shift = active(staff.id),
      note = "";
    await api(`/staff/${staff.id}/${shift ? "check-out" : "check-in"}`, {
      method: "POST",
      body: JSON.stringify({ notes: note }),
    });
    await refresh();
    toast(`${staff.name} checked ${shift ? "out" : "in"}`);
  }
  return (
    <>
      <PageHead
        kicker="PEOPLE & ATTENDANCE"
        title="Staff Management"
        sub="Staff logins, check-in/out, working hours, and attendance history."
        action={
          <button className="primary" onClick={() => setEditor({})}>
            <Plus size={15} /> Add staff login
          </button>
        }
      />
      <StaffRequests requests={data.staffRequests||[]} admin refresh={refresh} toast={toast}/>
      <div className="stats">
        <Stat
          icon={Users}
          label="Total Team"
          value={data.users.filter((u) => u.active).length + (data.kitchenStaff || []).filter((u) => u.active && !u.userId).length}
          note={`${data.users.filter((u) => u.active).length} portal accounts · ${(data.kitchenStaff || []).filter((u) => u.active && !u.userId).length} kitchen employees`}
        />
        <Stat
          icon={CheckCircle2}
          label="On Duty Now"
          value={data.users.filter((u) => active(u.id)).length}
          note="Currently checked in"
        />
        <Stat
          icon={Clock3}
          label="Hours Today"
          value={`${(today.reduce((sum, s) => sum + (new Date(s.checkOut || Date.now()) - new Date(s.checkIn)), 0) / 3600000).toFixed(1)}h`}
          note={`${today.length} recorded shifts`}
        />
        <Stat
          icon={LogOut}
          label="Checked Out"
          value={today.filter((s) => s.checkOut).length}
          note="Completed today"
        />
      </div>
      <div className="menu-tabs">
        <button
          className={tab === "team" ? "active" : ""}
          onClick={() => setTab("team")}
        >
          Staff Accounts
        </button>
        <button
          className={tab === "kitchen" ? "active" : ""}
          onClick={() => setTab("kitchen")}
        >
          Kitchen Team ({(data.kitchenStaff || []).length})
        </button>
        <button
          className={tab === "history" ? "active" : ""}
          onClick={() => setTab("history")}
        >
          Working Time History
        </button>
      </div>
      {tab === "team" && data.users.length > 4 ? <div className="list-toolbar"><SearchField value={query} onChange={setQuery} label="Search staff by name, role or phone"/></div> : null}
      {tab === "team" ? (
        <div className="staff-work-grid">
          {data.users.filter(staff=>!staff.approvalStatus||staff.approvalStatus==="approved").filter(staff=>`${staff.name} ${staff.role} ${staff.phone||""}`.toLowerCase().includes(query.trim().toLowerCase())).map((staff) => {
            const shift = active(staff.id);
            return (
              <article
                className={`staff-work-card role-${staff.role} ${shift ? "on-duty" : ""}`}
                key={staff.id}
              >
                <header>
                  <span>
                    {staff.name
                      .split(" ")
                      .map((x) => x[0])
                      .join("")
                      .slice(0, 2)}
                  </span>
                  <div>
                    <small className="account-type">PORTAL ACCOUNT</small>
                    <h3>{staff.name}</h3>
                    <Status status={staff.role} />
                  </div>
                  <button onClick={() => setEditor(staff)}>Edit details</button>
                </header>
                <div className="staff-details">
                  <p>
                    <span>Login PIN</span>
                    <b>{staff.pin}</b>
                  </p>
                  <p>
                    <span>Phone</span>
                    <b>{staff.phone || "Not added"}</b>
                  </p>
                  <p>
                    <span>Pay</span>
                    <b className="bill-amount">
                      {money(staff.payRate)} / {staff.payType}
                    </b>
                  </p>
                </div>
                {shift ? (
                  <div className="live-shift">
                    <i />
                    <span>
                      <b>
                        Checked in{" "}
                        {new Date(shift.checkIn).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </b>
                      <small>Working for {duration(shift)}</small>
                    </span>
                  </div>
                ) : (
                  <div className="off-shift">
                    <Clock3 size={15} /> Not checked in
                  </div>
                )}
                <div className="admin-monitor-note">
                  {shift
                    ? "On duty — controlled by staff portal"
                    : "Waiting for staff check-in"}
                </div>
              </article>
            );
          })}
        </div>
      ) : tab === "kitchen" ? (
        <AdminKitchenTeam
          staff={(data.kitchenStaff || []).filter(x=>!x.approvalStatus||x.approvalStatus==="approved")}
          refresh={refresh}
          toast={toast}
        />
      ) : (
        <section className="panel">
          <div className="table-scroll">
            <DataTable search="Search working time">
              <thead>
                <tr>
                  <th>Staff</th>
                  <th>Role</th>
                  <th>Check in</th>
                  <th>Check out</th>
                  <th>Working time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <b>{s.name}</b>
                    </td>
                    <td>
                      <Status status={s.role} />
                    </td>
                    <td>{new Date(s.checkIn).toLocaleString("en-IN")}</td>
                    <td>
                      {s.checkOut
                        ? new Date(s.checkOut).toLocaleString("en-IN")
                        : "—"}
                    </td>
                    <td>
                      <b>{duration(s)}</b>
                    </td>
                    <td>
                      <Status status={s.checkOut ? "completed" : "on-duty"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        </section>
      )}
      {editor && (
        <StaffEditor
          staff={editor.id ? editor : null}
          users={data.users}
          close={() => setEditor(null)}
          refresh={refresh}
          toast={toast}
        />
      )}
    </>
  );
}
function KitchenMemberCard({ member, edit, remove }) {
  return (
    <article className={`kitchen-member-card ${member.active ? "" : "inactive"}`}>
      <header>
        <span>{member.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span>
        <div><small>KITCHEN EMPLOYEE</small><h3>{member.name}</h3><b>{member.designation}</b></div>
        <Status status={member.active ? "active" : "inactive"} />
      </header>
      <div className="chef-card-speciality"><ChefHat size={15} /><span><small>Specialization</small><b>{member.specialization || "General kitchen"}</b></span></div>
      <div className="chef-card-facts">
        <span><small>Phone</small><b>{member.phone || "Not added"}</b></span>
        <span><small>Pay</small><b className="bill-amount">{money(member.payRate)} / {member.payType}</b></span>
        <span><small>Joined</small><b>{member.joinedOn ? new Date(member.joinedOn).toLocaleDateString("en-IN") : "Not added"}</b></span>
        <span><small>Added by</small><b>{member.createdBy || "Head Chef"}</b></span>
      </div>
      {member.notes && <p className="chef-card-note">{member.notes}</p>}
      {(edit||remove)&&<footer>{edit&&<button onClick={edit}>Edit details</button>}{remove&&<button className="danger" onClick={remove}><Trash2 size={13} /> Remove</button>}</footer>}
    </article>
  );
}
function AdminKitchenTeam({ staff, refresh, toast }) {
  const [editor, setEditor] = useState(null);
  async function remove(member) {
    if (!(await confirmAction({title:`Remove ${member.name}?`,message:"They will no longer appear in the kitchen team.",confirmLabel:"Remove"}))) return;
    try {
      await api(`/kitchen-staff/${member.id}`, { method: "DELETE" });
      await refresh();
      toast(`${member.name} removed from the kitchen team`);
    } catch (error) {
      toast(error.message, "error");
    }
  }
  return (
    <section className="admin-kitchen-team">
      <PanelHead
        title="Kitchen Team"
        sub="Approved chef requests receive a linked Chef login. Existing employee records remain unchanged."
        action={<button className="primary" onClick={() => setEditor({})}><Plus size={14} /> Add chef</button>}
      />
      <div className="kitchen-team-grid admin-chef-grid">
        {staff.map((member) => <KitchenMemberCard key={member.id} member={member} edit={() => setEditor(member)} remove={() => remove(member)} />)}
        {!staff.length && <div className="empty-state"><ChefHat /><h3>No kitchen employees</h3><p>The Head Chef can add them from Chef Management.</p></div>}
      </div>
      {editor && <KitchenStaffEditor member={editor.id ? editor : null} user={{ name: "Admin" }} close={() => setEditor(null)} refresh={refresh} toast={toast} />}
    </section>
  );
}
function StaffEditor({ staff, users, close, refresh, toast }) {
  const [saving, setSaving] = useState(false), saveLock = useRef(false);
  const [form, setForm] = useState({
      name: staff?.name || "",
      role: staff?.role || "waiter",
      pin: staff?.pin || "",
      phone: staff?.phone || "",
      payType: staff?.payType || "monthly",
      payRate: staff?.payRate || 0,
      active: staff?.active ?? true,
    }),
    [error, setError] = useState(""),
    [deleteArmed, setDeleteArmed] = useState(false),
    [deleting, setDeleting] = useState(false);
  const roleExists = (role) =>
    users.some((user) => user.role === role && user.id !== staff?.id);
  async function save(e) {
    e.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true; setSaving(true);
    setError("");
    try {
      const result = await api(staff ? `/staff/${staff.id}` : "/staff", {
        method: staff ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      await refresh();
      toast(staff ? "Staff login updated" : `Staff login created · Generated PIN ${result.pin}`);
      close();
    } catch (e) {
      setError(e.message);
    } finally { saveLock.current = false; setSaving(false); }
  }
  async function removeStaff() {
    setDeleting(true);
    setError("");
    try {
      await api(`/staff/${staff.id}`, { method: "DELETE" });
      await refresh();
      toast(`${staff.name} removed from Staff Management`);
      close();
    } catch (e) {
      setError(e.message);
      setDeleteArmed(false);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">STAFF LOGIN</span>
      <h2>{staff ? "Customize staff" : "Add staff member"}</h2>
      <p>{staff ? "Update this account and its login access." : "A unique six-digit login PIN will be generated automatically."}</p>
      <form className="modal-form" onSubmit={save}>
        <label>
          Full name
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label className="choice-field">
            Designation
            <div className="theme-choice-grid role-choices">
              {[
                ["waiter", "Waiter", "Multiple accounts"],
                ["chef", "Chef", "Separate staff accounts"],
                ["admin", "Admin", "Single company login"],
                ...(staff?.role === "juicer" ? [["juicer", "Juicer", "Created by Head Chef · managed by Admin"]] : []),
              ].map(([value, label, note]) => {
                const disabled = ["admin","juicer"].includes(value) && roleExists(value);
                return <button type="button" key={value} disabled={disabled} className={form.role === value ? "selected" : ""} onClick={() => setForm({ ...form, role: value })}><span>{label}</span><small>{disabled ? "Already created · unavailable" : note}</small>{disabled ? <CheckCircle2 size={14}/> : null}</button>;
              })}
            </div>
          </label>
          {staff ? <label>
            6-digit login PIN
            <input
              required
              pattern="[0-9]{6}"
              maxLength="6"
              inputMode="numeric"
              value={form.pin}
              onChange={(e) =>
                setForm({
                  ...form,
                  pin: e.target.value.replace(/\D/g, "").slice(0, 6),
                })
              }
              placeholder="6 digits"
            />
          </label> : <div className="database-preview"><Settings size={17}/><span>Login PIN</span><code>Generated after creation</code></div>}
          <label>
            Phone
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <label className="choice-field">
            Pay type
            <div className="theme-choice-grid pay-choices">
              {[['daily','Daily'],['monthly','Monthly']].map(([value,label])=><button type="button" key={value} className={form.payType===value?'selected':''} onClick={()=>setForm({...form,payType:value})}>{label}</button>)}
            </div>
          </label>
        </div>
        <label>
          {form.payType === "daily" ? "Daily salary amount" : "Monthly salary amount"}
          <input
            type="number"
            min="0"
            value={form.payRate}
            onChange={(e) => setForm({ ...form, payRate: e.target.value })}
          />
        </label>
        {staff && (
          <label className="toggle-field">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />{" "}
            Login account active
          </label>
        )}
        {error && <div className="form-error">{error}</div>}
        <button className="primary wide" disabled={saving}>
          {saving ? "Saving…" : staff ? "Save staff changes" : "Create staff login"}
        </button>
        {staff && staff.role !== "admin" && !deleteArmed && <button type="button" className="staff-delete-button" onClick={() => setDeleteArmed(true)}><Trash2 size={15}/> Delete staff</button>}
        {staff && staff.role !== "admin" && deleteArmed && <div className="staff-delete-confirm"><b>Delete {staff.name}?</b><p>The login will be removed and its PIN can be reused. Attendance history will be preserved.</p><div><button type="button" className="secondary" onClick={() => setDeleteArmed(false)}>Cancel</button><button type="button" className="danger" disabled={deleting} onClick={removeStaff}>{deleting ? "Deleting…" : "Confirm delete"}</button></div></div>}
        {staff?.role === "admin" && <div className="protected-account-note">Primary Admin login is protected from deletion.</div>}
      </form>
    </Modal>
  );
}
function RestaurantLogo({url, className, fallback=null}) {
  const [failed,setFailed]=useState(null);
  return url && failed !== url ? <img src={url} alt="Restaurant logo" className={className} onError={()=>setFailed(url)}/> : fallback;
}

function SettingsPanel({ data, refresh, toast }) {
  const [s, setS] = useState(data.settings), [file,setFile]=useState(null), [removeLogo,setRemoveLogo]=useState(false), [preview,setPreview]=useState(''), [saving,setSaving]=useState(false), [saveError,setSaveError]=useState('');
  const fileInput=useRef(null), savingRef=useRef(false);
  useEffect(()=>{if(!file){setPreview('');return}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url)},[file]);
  function selectLogo(event){
    const selected=event.target.files?.[0];event.target.value='';if(!selected)return;
    if(!['image/png','image/jpeg','image/webp'].includes(selected.type)){setSaveError('Use a PNG, JPEG or WebP logo.');return}
    if(selected.size>2*1024*1024){setSaveError('Logo must be 2 MB or smaller.');return}
    setSaveError('');setFile(selected);setRemoveLogo(false);
  }
  async function save() {
    if(savingRef.current)return;savingRef.current=true;setSaving(true);setSaveError('');
    try {
      const form=new FormData();
      for(const key of ['hotelName','currency','taxRate','cgstRate','serviceCharge'])form.set(key,String(s[key]));
      form.set('timezone',s.timezone||'');
      form.set('showLogoOnBill',String(s.showLogoOnBill!==false));form.set('showLogoWatermark',String(!!s.showLogoWatermark));form.set('removeLogo',String(removeLogo));
      if(file)form.set('logo',file);
      const result=await apiForm('/settings',form,{method:'PUT'});
      setS(result.settings);await refresh();setFile(null);setRemoveLogo(false);toast('Business settings saved');
    } catch(error){setSaveError(error.message)} finally {savingRef.current=false;setSaving(false)}
  }
  return (
    <>
      <PageHead
        kicker="ADMIN SETTINGS"
        title="Business & Billing"
        sub="Configuration shared by every portal."
        action={
          <button className="primary" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        }
      />
      <section className="panel settings-form">
        <h2>Restaurant details</h2>
        <div className="form-grid">
          <label>
            Business name
            <input
              value={s.hotelName}
              onChange={(e) => setS({ ...s, hotelName: e.target.value })}
            />
          </label>
          <label>
            Currency
            <input value={s.currency} disabled />
          </label>
          <label>Business time zone<input value={s.timezone||''} placeholder="Server default (Asia/Kolkata unless configured)" onChange={e=>setS({...s,timezone:e.target.value})}/><small>IANA zone, for example Asia/Kolkata. Revenue uses local midnight boundaries.</small></label>
          <fieldset className="restaurant-logo-settings" disabled={saving}>
            <legend>Restaurant Logo</legend>
            <div className="restaurant-logo-controls">
              <span className="logo restaurant-logo-preview"><RestaurantLogo url={removeLogo?'':preview||s.logoUrl} fallback="B"/></span>
              <div><input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={selectLogo}/>
                <button type="button" className="secondary" onClick={()=>fileInput.current?.click()}>{!removeLogo&&(file||s.logoUrl)?'Change Logo':'Upload Logo'}</button>
                {!removeLogo&&(file||s.logoUrl)?<button type="button" className="secondary" onClick={()=>{setFile(null);setRemoveLogo(true)}}>Remove Logo</button>:null}
                <p>PNG, JPG/JPEG or WebP · Maximum 2 MB</p>
              </div>
            </div>
            <label><input type="checkbox" checked={s.showLogoOnBill!==false} onChange={e=>setS({...s,showLogoOnBill:e.target.checked})}/>Show Logo on Bill</label>
            <label><input type="checkbox" checked={!!s.showLogoWatermark} onChange={e=>setS({...s,showLogoWatermark:e.target.checked})}/>Show Logo Watermark</label>
            <small>Watermarks are for browser/PDF printing. Disable them for thermal printers if readability is reduced.</small>
          </fieldset>
          {saveError?<div role="alert" className="form-error">{saveError}</div>:null}
          {/* GST settings are temporarily disabled; retain for later use.
          <label>
            GST rate (%)
            <input
              type="number"
              value={s.taxRate}
              onChange={(e) => setS({ ...s, taxRate: +e.target.value })}
            />
          </label>
          <label>
            CGST rate (%)
            <input type="number" value={s.cgstRate} onChange={(e) => setS({ ...s, cgstRate: +e.target.value })} />
          </label>
          */}
          {/* Service tax setting is temporarily disabled; retain for later use.
          <label>
            Service tax (%)
            <input type="number" value={s.serviceCharge} onChange={(e) => setS({ ...s, serviceCharge: +e.target.value })} />
          </label>
          */}
        </div>
      </section>
    </>
  );
}

function Waiter({ data, refresh, user, logout, toast }) {
  const billLock = useRef(false);
  async function markCleanFromFloor(table) {
    try { const message = await markTableClean(table); await refresh(); toast(message); }
    catch (e) { toast(e.message, "error"); await refresh().catch(() => {}); }
  }
  async function waiterActionFromFloor(order, kind) {
    if (billLock.current) return;
    billLock.current = true;
    const number = data.tables.find((t) => t.id === order.tableId)?.number ?? "";
    try {
      if (kind === "deliver") await markDelivered(order); else if (!(await requestBillFor(order))) return;
      await refresh();
      toast(kind === "deliver" ? `Order delivered to Table ${number}` : `Bill for Table ${number} sent to Admin`);
    } catch (e) {
      toast(e.message, "error");
      await refresh().catch(() => {});
    } finally {
      billLock.current = false;
    }
  }
  const [page, setPage] = useState("overview"),
    [selected, setSelected] = useState(null),
    [startNewGroup, setStartNewGroup] = useState(false),
    [statusFilter, setStatusFilter] = useState("all"),
    [tableQuery, setTableQuery] = useState(""),
    [dismissedAlerts, setDismissedAlerts] = useState([]);
  const table = data.tables.find((t) => t.id === selected);
  const filteredTables = useMemo(() => {
    const needle = tableQuery.trim().toLowerCase();
    return data.tables.filter((t) => (!statusFilter || statusFilter === "all" || t.status === statusFilter) && (!needle || `${t.number} t${String(t.number).padStart(2, "0")} table ${t.number} ${t.area} ${t.guestName || ""}`.toLowerCase().includes(needle)));
  }, [data.tables, statusFilter, tableQuery]);
  const dismissAlert = (alert) => {
    setDismissedAlerts((prev) => [...prev, `${alert.orderId}-${alert.menuId}`]);
  };
  const unavailableAlerts = useMemo(() => {
    const list = [];
    (data.orders || []).filter((o) => (o.status || "new") === "new").forEach((o) => {
      const t = data.tables.find((tbl) => tbl.id === o.tableId);
      (o.items || []).forEach((it) => {
        const isNewItem = (it.itemStatus || "new") === "new";
        if (!isNewItem) return;
        const m = data.menu.find((x) => x.id === it.menuId);
        if (!m?.available || it.note?.includes("[NOT AVAILABLE]")) {
          if (!list.some(existing => existing.orderId === o.id && existing.menuId === it.menuId)) {
            list.push({
              orderId: o.id,
              tableId: o.tableId,
              menuId: it.menuId,
              tableNumber: t?.number || o.id,
              itemName: m?.name || "Dish",
              qty: it.qty,
            });
          }
        }
      });
    });
    return list;
  }, [data.orders, data.menu, data.tables]);
  const readyRounds = data.orders.filter((o) => o.status === "ready" && o.orderType !== "parcel");
  const notices = [
    readyRounds.length && { title: `${readyRounds.length} order${readyRounds.length === 1 ? "" : "s"} ready to serve`, detail: readyRounds.slice(0, 3).map((o) => `Table ${data.tables.find((t) => t.id === o.tableId)?.number ?? "—"}`).join(", "), page: "floor" },
    unavailableAlerts.length && { title: `${unavailableAlerts.length} dish${unavailableAlerts.length === 1 ? "" : "es"} out of stock`, detail: "Tell the guests before preparation starts", page: "floor" },
  ].filter(Boolean);
  return (
    <Shell
      notices={notices}
      role="waiter"
      user={user}
      page={page}
      setPage={setPage}
      logout={logout}
    >
      {page === "overview" && <StationDashboard role="waiter" data={data} user={user} setPage={setPage} openTable={(id) => { setPage("floor"); setSelected(id); }} rowAction={(order) => { const next = activeTableSessions(data, order.tableId).length === 1 ? waiterNextAction(order) : null; return next ? <button type="button" className={`dash-row-action ${next.kind}`} onClick={() => waiterActionFromFloor(order, next.kind)}>{next.kind === "deliver" ? <CheckCircle2 size={14}/> : <ReceiptText size={14}/>} {next.label}</button> : null; }} />}{" "}
      {/* Temporarily disabled; retain for later:
      {page === "attendance" && <AttendancePanel user={user} toast={toast} />}
      */}{" "}
      {page === "floor" && (
        <>
          <PageHead
            kicker="WAITER FLOOR VIEW"
            title="Tables & Service"
            sub="Select a table to take an order or generate its bill."
          />
          <TableSummary
            data={data}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
          <div className="list-toolbar"><SearchField value={tableQuery} onChange={setTableQuery} label="Find table, guest or area"/></div>
          {unavailableAlerts.filter((a) => !dismissedAlerts.includes(`${a.orderId}-${a.menuId}`)).length > 0 ? (
            <div className="waiter-kitchen-alerts">
              {unavailableAlerts
                .filter((a) => !dismissedAlerts.includes(`${a.orderId}-${a.menuId}`))
                .map((a, idx) => (
                  <div key={`${a.orderId}-${a.menuId}-${idx}`} className="waiter-kitchen-alert-card">
                    <AlertTriangle size={18} className="alert-icon" />
                    <div className="alert-info">
                      <strong>Kitchen Alert: Table {a.tableNumber}</strong>
                      <span><b>{a.itemName}</b> (QTY {a.qty}) was marked <em>Not Available / Out of Stock</em> by the kitchen. Please notify the guests!</span>
                    </div>
                    <div className="alert-card-actions">
                      <button className="alert-action-btn" onClick={() => setSelected(a.tableId)}>
                        Open Table {a.tableNumber}
                      </button>
                      <button
                        type="button"
                        className="alert-dismiss-btn"
                        onClick={() => dismissAlert(a)}
                        title="Dismiss alert"
                        aria-label="Dismiss alert"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          ) : null}
          {!filteredTables.length ? <div className="empty-state"><Armchair/><h3>No tables match</h3><p>Change the search or choose another status.</p></div> : null}
          <div className="table-grid waiter-grid">
            {filteredTables.map((t) => (
              <TableCard
                key={t.id}
                table={t}
                data={data}
                order={data.orders.find((o) => o.id === t.orderId)}
                onClick={() => { setStartNewGroup(false); setSelected(t.id); }}
                onWaiterAction={waiterActionFromFloor}
                onSeatGuests={(tbl) => { setStartNewGroup(true); setSelected(tbl.id); }}
                onMarkClean={markCleanFromFloor}
              />
            ))}
          </div>
        </>
      )}
      {page === "orders" && <WaiterOrders data={data} user={user} />}{" "}
      {table && (
        <TableDrawer
          key={`${table.id}-${startNewGroup}`}
          startNew={startNewGroup}
          table={table}
          data={data}
          user={user}
          close={() => { setStartNewGroup(false); setSelected(null); }}
          refresh={refresh}
          toast={toast}
        />
      )}{" "}
    </Shell>
  );
}
const bookingMinutes = (time) => {
  const [hour, minute] = String(time || "00:00").split(":").map(Number);
  return hour * 60 + minute;
};
const bookingTimeLabel = (time) => {
  const [hour, minute] = String(time || "00:00").split(":").map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
};
function Bookings({ data, open, refresh, toast }) {
  const today = new Date(), bookings = data.bookings || [],
    [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1)),
    [selectedDate, setSelectedDate] = useState(null),
    year = month.getFullYear(), monthIndex = month.getMonth(),
    days = new Date(year, monthIndex + 1, 0).getDate(),
    leading = new Date(year, monthIndex, 1).getDay(),
    cells = [...Array(leading).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const keyFor = (day) => `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    selectedBookings = selectedDate ? bookings.filter((booking) => booking.bookingDate === selectedDate) : [];
  async function cancelBooking(id) {
    if (!(await confirmAction({title:"Cancel this booking?",message:"The table and time slot become available to other guests.",confirmLabel:"Cancel booking",cancelLabel:"Keep booking"}))) return;
    try { await api(`/bookings/${id}`, { method: "DELETE" }); await refresh(); toast("Booking cancelled and the time slot released"); }
    catch (error) { toast(error.message, "error"); }
  }
  if (selectedDate) return <>
    <PageHead
      kicker="RESERVATION SCHEDULE"
      title={new Date(`${selectedDate}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      sub={`${selectedBookings.length} confirmed booking${selectedBookings.length === 1 ? "" : "s"} for this date.`}
      action={<div className="booking-head-actions"><button className="secondary" onClick={() => setSelectedDate(null)}><ChevronLeft size={15}/> Calendar</button><button className="primary" onClick={() => open(selectedDate)}><Plus size={15}/> Add booking</button></div>}
    />
    <section className="panel booking-day-panel">
      {selectedBookings.length ? <div className="booking-list">{selectedBookings.map((booking) => <div key={booking.id}>
        <span><CalendarDays size={18}/></span>
        <div><b>Table {booking.tableNumber}</b><small>{booking.seats} seats · {booking.area} · {booking.customerPhone}</small></div>
        <div className="booking-slot"><strong>{bookingTimeLabel(booking.bookingTime)}</strong><small>{booking.durationMinutes} minutes</small></div>
        <span className={`sms-delivery ${booking.notificationStatus}`}><Bell size={12}/>{booking.notificationStatus === "sent" ? "SMS sent" : booking.notificationStatus === "failed" ? "SMS failed" : "SMS queued"}</span>
        <button className="booking-cancel" aria-label={`Cancel booking for table ${booking.tableNumber}`} onClick={() => cancelBooking(booking.id)}><Trash2 size={14}/></button>
      </div>)}</div> : <div className="empty-state"><CalendarDays/><h3>No bookings for this date</h3><p>Select Add booking to lock a table and time.</p></div>}
    </section>
  </>;
  return <>
    <PageHead kicker="RESERVATION CALENDAR" title="Choose a booking date" sub="Select a date to view its reservations or lock a new table time." action={<button className="primary" onClick={() => open(dateKey(today))}><Plus size={15}/> Add booking</button>}/>
    <section className="finance-calendar booking-calendar">
      <header><div><span>TABLE RESERVATIONS</span><h2>{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2></div><div>
        <button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={18}/></button>
        <button className="calendar-today" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button>
        <button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={18}/></button>
      </div></header>
      <div className="finance-weekdays">{["SUN","MON","TUE","WED","THU","FRI","SAT"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="finance-month-grid">{cells.map((day,index) => {
        if (!day) return <span className="calendar-blank" key={`blank-${index}`}/>;
        const key=keyFor(day), daily=bookings.filter((booking) => booking.bookingDate === key), isToday=key===dateKey(today), weekend=index%7===0||index%7===6;
        return <button key={key} className={`${daily.length ? "has-activity" : ""} ${isToday ? "is-today" : ""} ${weekend ? "weekend" : ""}`} onClick={() => setSelectedDate(key)}>
          <header><b>{day}</b><span className="mobile-calendar-weekday">{new Date(year, monthIndex, day).toLocaleDateString("en-IN", {weekday:"short"})}</span><em>{daily.length ? `${daily.length} BOOKED` : weekend ? "W/E" : "OPEN"}</em></header>
          {daily.length ? <div className="booking-day-data"><strong>{daily.length} reservation{daily.length===1?"":"s"}</strong>{daily.slice(0,2).map((booking) => <small key={booking.id}>T{booking.tableNumber} · {bookingTimeLabel(booking.bookingTime)}</small>)}{daily.length>2?<small>+{daily.length-2} more</small>:null}</div> : <div className="calendar-no-data"><CalendarDays size={19}/><small>No bookings</small></div>}
        </button>;
      })}</div>
      <footer><span><i className="activity"/> Confirmed booking</span><span><i className="today"/> Today</span><span><i/> Available date</span></footer>
    </section>
  </>;
}
function WaiterOrders({ data, user }) {
  const [selectedDate, setSelectedDate] = useState(null),
    firstName = String(user?.name || "").trim().split(/\s+/)[0].toLowerCase(),
    mine = data.orders.filter((order) => {
      if (order.orderType === "parcel") return false;
      const waiter = String(order.waiter || "").toLowerCase();
      return !firstName || waiter.includes(firstName);
    }),
    daily = selectedDate ? mine.filter((order) => dateKey(order.createdAt) === selectedDate) : [];
  if (!selectedDate) return <OperationsCalendar orders={mine} kicker="MY SERVICE" title="My Orders Calendar" sub="Select a date to review your table orders and their kitchen and payment status." label="WAITER TABLE ORDERS" onSelect={setSelectedDate}/>;
  return <>
    <PageHead
      kicker="DAILY TABLE SERVICE"
      title={new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      sub={`${daily.length} table order${daily.length === 1 ? "" : "s"} handled on this date.`}
      action={<button className="secondary" onClick={() => setSelectedDate(null)}><ChevronLeft size={15}/> Calendar</button>}
    />
    <DailyOrderCards orders={daily} data={data}/>
  </>;
}
function BookingModal({ data, close, refresh, toast, initialDate }) {
  const [form, setForm] = useState({
      tableId: "",
      customerPhone: "",
      guestName: "", guestCount: "", notes: "",
      bookingDate: initialDate || dateKey(new Date()),
      bookingTime: "18:00",
      durationMinutes: 90,
    }),
    [error, setError] = useState(""), [busy, setBusy] = useState(false),
    bookings = data.bookings || [],
    requestedStart = bookingMinutes(form.bookingTime), requestedEnd = requestedStart + Number(form.durationMinutes),
    guests = Number(form.guestCount) || 0,
    // Mirrors the server: an occupied table cannot take a booking that starts within the next hour.
    startsSoon = new Date(`${form.bookingDate}T${form.bookingTime || "00:00"}:00`).getTime() - Date.now() < 60 * 60000,
    tableOptions = [...data.tables].sort((a, b) => a.number - b.number).map((table) => {
      const conflicts = bookings.filter((booking) => booking.tableId === table.id && booking.bookingDate === form.bookingDate && bookingMinutes(booking.bookingTime) < requestedEnd && bookingMinutes(booking.bookingTime) + Number(booking.durationMinutes) > requestedStart);
      const occupied = startsSoon && (activeTableSessions(data, table.id).length > 0 || !!table.activeBookingId), small = guests > Number(table.seats);
      return { value: table.id, number: table.number, seats: table.seats, note: conflicts.length ? `Booked ${conflicts.map((booking) => bookingTimeLabel(booking.bookingTime)).join(", ")}` : occupied ? "Occupied now" : small ? `Only ${table.seats} seats` : table.area, disabled: conflicts.length > 0 || occupied || small };
    }),
    freeCount = tableOptions.filter((option) => !option.disabled).length;
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await api("/bookings", { method: "POST", body: JSON.stringify(form) });
      await refresh();
      toast(result.notificationStatus === "sent" ? "Booking confirmed · SMS sent to customer" : result.notificationStatus === "failed" ? "Booking confirmed · SMS delivery failed" : "Booking confirmed · SMS queued (gateway configuration required)");
      close();
    } catch (e) {
      setError(e.message);
    } finally { setBusy(false); }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">NEW RESERVATION</span>
      <h2>Book a table</h2>
      <p>The selected table and overlapping time are locked across Admin and Waiter.</p>
      <form className="modal-form" onSubmit={submit}>
        <label>Customer name<input required maxLength={120} value={form.guestName} onChange={e=>setForm({...form,guestName:e.target.value})}/></label>
        <fieldset className="booking-guests"><legend>Number of guests (optional)</legend><div className="guest-chips">{[1,2,3,4,5,6,7,8].map((n) => <button type="button" key={n} className={`guest-chip${String(form.guestCount) === String(n) ? " active" : ""}`} aria-pressed={String(form.guestCount) === String(n)} aria-label={`${n} guest${n === 1 ? "" : "s"}`} onClick={() => setForm({ ...form, guestCount: String(form.guestCount) === String(n) ? "" : String(n), tableId: "" })}>{n}</button>)}<input type="number" min="1" max="200" aria-label="Other guest count" placeholder="9+" value={Number(form.guestCount) > 8 ? form.guestCount : ""} onChange={e=>setForm({...form,guestCount:e.target.value,tableId:""})}/></div></fieldset>
        <label>Reservation notes (optional)<textarea maxLength={1000} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
        <label>Customer mobile number<input type="tel" required placeholder="Example: +91 7904951736" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}/></label>
        <div className="booking-form-grid">
          <label>Booking date<input type="date" min={dateKey(new Date())} required value={form.bookingDate} onChange={(e) => setForm({ ...form, bookingDate: e.target.value, tableId: "" })}/></label>
          <label>Booking time<input type="time" required value={form.bookingTime} onChange={(e) => setForm({ ...form, bookingTime: e.target.value, tableId: "" })}/></label>
        </div>
        <label>Reservation duration<ThemeSelect value={form.durationMinutes} onChange={(durationMinutes) => setForm({ ...form, durationMinutes: Number(durationMinutes), tableId: "" })} options={[60,90,120,150,180].map((minutes) => ({ value: minutes, label: `${minutes} minutes`, note: `Table locked until ${bookingTimeLabel(String(Math.floor((requestedStart+minutes)/60)%24).padStart(2,"0")+":"+String((requestedStart+minutes)%60).padStart(2,"0"))}` }))}/></label>
        <fieldset className="booking-tables"><legend>Table for this time · {freeCount} free</legend>
          <div className="booking-table-chips">{tableOptions.map((option) => <button type="button" key={option.value} disabled={option.disabled} aria-pressed={String(form.tableId) === String(option.value)} className={`booking-table-chip${String(form.tableId) === String(option.value) ? " active" : ""}`} onClick={() => setForm({ ...form, tableId: option.value })}><b>T{String(option.number).padStart(2, "0")}</b><small>{option.seats} seats</small><em>{option.note}</em></button>)}</div>
          {!freeCount ? <small className="form-error">No table fits this time and guest count. Change the time or guests.</small> : null}
        </fieldset>
        {error && <div className="form-error">{error}</div>}
        <button className="primary wide" disabled={!form.tableId || !form.customerPhone || busy}>{busy ? "Locking table…" : "Confirm booking & send SMS"}</button>
      </form>
    </Modal>
  );
}
const dialogStack=[];
let savedBodyOverflow='';
function Modal({ close, children, wide = false, hideClose = false, hideX = false, closeLeft = false, className = "", label = "Dialog" }) {
  const dialog=useRef(null),wrap=useRef(null),actions=useRef({close,hideClose});
  actions.current={close,hideClose};
  useEffect(()=>{
    const element=dialog.current,previous=document.activeElement,viewport=window.visualViewport;
    if(!dialogStack.length){savedBodyOverflow=document.body.style.overflow;document.body.style.overflow='hidden'}
    dialogStack.push(element);element.focus({preventScroll:true});
    let frame;
    const fit=()=>{
      cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
        if(!wrap.current)return;
        wrap.current.style.height=`${viewport?.height||window.innerHeight}px`;
        wrap.current.style.top=`${viewport?.offsetTop||0}px`;
        const active=document.activeElement;
        if(element.contains(active)&&active.matches('input,textarea,select')){
          const bounds=element.getBoundingClientRect(),field=active.getBoundingClientRect();
          if(field.bottom>bounds.bottom-20)element.scrollTop+=field.bottom-bounds.bottom+20;
          else if(field.top<bounds.top+20)element.scrollTop-=bounds.top+20-field.top;
        }
      });
    };
    const key=event=>{
      if(dialogStack.at(-1)!==element)return;
      if(event.key==='Escape'&&!actions.current.hideClose){event.preventDefault();actions.current.close();return}
      if(event.key!=='Tab')return;
      const nodes=[...element.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(e=>e.getClientRects().length);
      const first=nodes[0],last=nodes.at(-1);
      if(!first){event.preventDefault();element.focus()}
      else if(event.shiftKey&&(document.activeElement===first||document.activeElement===element)){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&(document.activeElement===last||document.activeElement===element)){event.preventDefault();first.focus()}
    };
    viewport?.addEventListener('resize',fit);viewport?.addEventListener('scroll',fit);window.addEventListener('resize',fit);element.addEventListener('focusin',fit);document.addEventListener('keydown',key);fit();
    return()=>{
      cancelAnimationFrame(frame);viewport?.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);window.removeEventListener('resize',fit);element.removeEventListener('focusin',fit);document.removeEventListener('keydown',key);
      dialogStack.splice(dialogStack.indexOf(element),1);
      if(!dialogStack.length)document.body.style.overflow=savedBodyOverflow;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  const content = (
    <div
      ref={wrap} className="modal-wrap"
      onMouseDown={(e) => !hideClose && e.target === e.currentTarget && close()}
    >
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} style={{maxHeight:'100%'}} className={`modal ${wide ? "wide-modal" : ""} ${className}`.trim()}>
        {!hideClose && !hideX ? (
          <button type="button" className={`modal-close ${closeLeft ? "left" : ""}`} aria-label="Close dialog" onClick={close}>
            <X size={18} />
          </button>
        ) : null}
        {children}
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}
function ReservationPanel({booking,table,user,refresh,toast,onSeated}) {
  const [details,setDetails]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function seat(){setBusy(true);setError("");try{await api(`/bookings/${booking.id}/check-in`,{method:"POST",body:"{}"});if(onSeated){setBusy(false);await onSeated(booking);return}await refresh();toast("Guest seated. You can now take the order.")}catch(e){setError(e.message);await refresh().catch(()=>{})}finally{setBusy(false)}}
  return <section className="reservation-arrival" aria-label="Reservation details">
    <span className="eyebrow">{booking.status==='seated'?'GUEST SEATED':'TABLE RESERVATION'}</span>
    <h3>{booking.guestName || 'Customer'} · Table {table.number}</h3>
    <p>{booking.bookingDate} at {bookingTimeLabel(booking.bookingTime)} · {booking.durationMinutes} minutes · {booking.status}</p>
    {details&&<dl><dt>Guests</dt><dd>{booking.guestCount||'Not provided'}</dd><dt>Contact</dt><dd>{booking.customerPhone||'Not provided'}</dd><dt>Notes</dt><dd>{booking.notes||'No notes provided'}</dd></dl>}
    <div className="reservation-actions"><button className="secondary" onClick={()=>setDetails(!details)}>{details?'Hide reservation':'View reservation'}</button>
    {booking.status==='confirmed'&&<button className="primary" disabled={busy||!booking.checkInEligible||!!table.orderId||table.status==='cleaning'} onClick={seat}>{busy?'Seating guest…':onSeated?'Check in & start order':'Check In / Seat Guest'}</button>}</div>
    {booking.status==='confirmed'&&<p>{booking.checkInEligible?'Confirm the arriving customer matches this reservation before seating.':'Check-in opens at the configured reservation time. This booking does not block service before its reserved period.'}</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}
  </section>;
}
async function markTableClean(table){const result=await api(`/tables/${table.id}/status`,{method:'PATCH',body:JSON.stringify({status:'available'})});return result?.status==='reserved'?`Table ${table.number} cleaned · reserved for its upcoming booking`:`Table ${table.number} cleaned · ready for guests`}
const tableSeats=(data,table)=>{const taken=activeTableSessions(data,table.id).reduce((sum,o)=>sum+(Number(o.guestCount)||1),0);return {taken,free:Math.max(0,(Number(table.seats)||0)-taken)}};
const groupStatusLabel=(o)=>!o.items?.length?'No items yet':({new:'Order sent',preparing:'Preparing',ready:'Ready to serve',collected:'On the way',received:'Served',served:'Served',billing_requested:'Bill requested'})[o.status]||o.status;
const seatedGuests=(data,tableId,order)=>{const groups=activeTableSessions(data,tableId),list=groups.length?groups:order?[order]:[];if(!list.length)return '';const n=list.reduce((sum,o)=>sum+(Number(o.guestCount)||1),0);return `${n} guest${n===1?'':'s'} · `;};
// Next confirmed booking for this table within 3 hours; display only, it never locks the table early.
function upcomingBooking(data,tableId){const now=Date.now();return (data.bookings||[]).filter(b=>b.tableId===tableId&&b.status==='confirmed'&&!b.activeNow).map(b=>({...b,start:new Date(`${b.bookingDate}T${String(b.bookingTime).slice(0,5)}:00`).getTime()})).filter(b=>b.start>now&&b.start-now<=3*3600000).sort((a,b)=>a.start-b.start)[0]||null}
const activeTableSessions=(data,tableId)=>data.orders.filter(order=>order.tableId===tableId&&!['completed','cancelled'].includes(order.status));
// Waiter bill shortcut: confirms delivery of rounds the Chef has handed over, then asks Admin for payment.
// Waiter's next step for a dine-in group: confirm delivery of rounds the Chef handed over, then (separately) ask for the bill.
const openForWaiter=(o)=>!!o&&o.orderType!=='parcel'&&o.items?.length>0&&o.paymentStatus!=='paid'&&!['billing_requested','completed','cancelled'].includes(o.status);
const deliveryPending=(o)=>openForWaiter(o)&&o.items.some(i=>i.handoffStatus==='collected');
const billReady=(o)=>openForWaiter(o)&&o.items.every(i=>i.handoffStatus==='received');
const waiterNextAction=(o)=>deliveryPending(o)?{kind:'deliver',label:'Delivered'}:billReady(o)?{kind:'bill',label:'Request bill'}:null;
async function markDelivered(order){
  const pending=[...new Set(order.items.filter(i=>i.handoffStatus==='collected').map(i=>Number(i.batchNo)||1))];
  for(const batchNo of pending)await api(`/orders/${order.id}/batches/${batchNo}/handoff`,{method:'PATCH',body:JSON.stringify({status:'received'})});
}
// Before the bill goes to the counter the waiter confirms whether anything must be handed over as a parcel.
// Returns false when the waiter closes the question without answering (nothing is sent).
async function requestBillFor(order){
 let parcel=!!order.items?.some(i=>i.takeaway);
 if(!parcel){
  const answer=await chooseAction({title:"Any parcel to take away?",message:"Will the guest take anything home as a parcel? The counter will see this on the bill and hand it over.",icon:<Package size={22}/>,choices:[{label:"No parcel",value:"no"},{label:"Yes, parcel",value:"yes",primary:true}]});
  if(answer===null)return false;
  parcel=answer==="yes";
 }
 await api(`/orders/${order.id}/request-bill`,{method:'POST',body:JSON.stringify({parcel})});
 return true;
}
function TableSessionHub({table,data,user,close,refresh,toast,adminMode=false,startNew=false}){
 const sessions=activeTableSessions(data,table.id),seats=tableSeats(data,table);
 const [newFirst,setNewFirst]=useState(!!startNew);
 const [selected,setSelected]=useState(()=>!startNew&&sessions.length===1?sessions[0].id:null),[guestCount,setGuestCount]=useState(''),[guestName,setGuestName]=useState(''),[custom,setCustom]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const requestKey=useRef(null),lock=useRef(false);
 const order=sessions.find(item=>item.id===selected);
 const reservation=(data.bookings||[]).find(b=>b.id===table.activeBookingId)||(data.bookings||[]).find(b=>b.tableId===table.id&&b.status==='confirmed');
 const seated=table.activeBookingId?(data.bookings||[]).find(b=>b.id===table.activeBookingId):null;
 // One request key per guest count + name, so a retried tap never opens a second group.
 async function openGroup(count,name='',bookingId){
  if(lock.current)return;
  const guests=Number(count);
  if(!Number.isInteger(guests)||guests<1||guests>200){setError('Enter 1–200 guests.');return}
  lock.current=true;setBusy(true);setError('');
  const sig=`${guests}|${name.trim()}|${bookingId||''}`;
  if(requestKey.current?.sig!==sig)requestKey.current={sig,key:crypto.randomUUID()};
  try{
   const result=await api(`/tables/${table.id}/sessions`,{method:'POST',body:JSON.stringify({guestCount:guests,guestName:name,bookingId:bookingId||table.activeBookingId||undefined,requestKey:requestKey.current.key})});
   if(!Number.isInteger(result?.id))throw new Error('Unable to read the group response. Refresh before retrying.');
   await refresh();setSelected(result.id);setGuestName('');setGuestCount('');setCustom(false);requestKey.current=null;
   toast(`Group opened · ${guests} guest${guests===1?'':'s'}`);
  }catch(e){setError(e.message);await refresh().catch(()=>{})}finally{lock.current=false;setBusy(false)}
 }
 if(order)return adminMode?<AdminTableDetails key={order.id} table={table} order={order} data={data} user={user} close={()=>setSelected(null)} refresh={refresh} toast={toast}/>:<TableOrderDrawer key={order.id} table={{...table,orderId:order.id,guestName:order.guestName}} data={data} user={user} close={()=>{setNewFirst(false);setSelected(null)}} exit={close} refresh={refresh} toast={toast} freeSeats={seats.free} onNewGroup={!table.activeBookingId&&table.status!=='cleaning'?()=>{setNewFirst(true);setSelected(null)}:null}/>;
 const blockedByReservation=reservation?.status==='confirmed'&&reservation.checkInEligible;
 const canOpen=!adminMode&&table.status!=='cleaning'&&!table.activeBookingId&&!blockedByReservation;
 // With groups already seated, offer only the seats still free; "Other" covers extra chairs.
 const chipCount=sessions.length?Math.min(seats.free,8):Math.min(Math.max(Number(table.seats)||4,2),8);
 const chips=Array.from({length:chipCount},(_,i)=>i+1);
 function renderNewGroup(){
  if(!canOpen)return sessions.length&&table.activeBookingId&&!adminMode?<p className="quick-group-note">This table is held for its seated reservation. Seat new guests at another table.</p>:null;
  return <section className="quick-group" aria-label="Open a customer group">
  <h3>{sessions.length?'Seat a new group':'How many guests?'}</h3>{sessions.length?<small className="quick-group-note">Each group orders and pays separately.{seats.free?'':' All seats are taken — use Other to add chairs.'}</small>:null}
  <div className="guest-chips" role="group" aria-label="Number of guests">{chips.map((n,index)=><button type="button" key={n} className="guest-chip" autoFocus={newFirst&&index===0} disabled={busy} aria-label={`${n} guest${n===1?'':'s'}`} onClick={()=>openGroup(n,guestName)}>{n}</button>)}<button type="button" className={`guest-chip more${custom?' active':''}`} disabled={busy} aria-expanded={custom} onClick={()=>setCustom(!custom)}>{chips.length?`${chips.length+1}+`:'Other'}</button></div>
  {custom&&<form className="quick-group-custom" onSubmit={e=>{e.preventDefault();openGroup(guestCount,guestName)}}><label>Number of guests<input type="number" min="1" max="200" required autoFocus value={guestCount} disabled={busy} onChange={e=>setGuestCount(e.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Opening…':'Open group'}</button></form>}
  <label className="quick-group-name">Group / customer name (optional)<input maxLength={120} value={guestName} disabled={busy} onChange={e=>setGuestName(e.target.value)}/></label>
  <small>{busy?'Opening group…':'Tap the guest count to open the menu.'}</small>
 </section>;
 }
 return <Modal close={close} wide hideClose={busy}><span className="eyebrow">{sessions.length?'CUSTOMER GROUPS':'TABLE SERVICE'}</span><h2>Table {table.number}{sessions.length?` · ${sessions.length} active group${sessions.length===1?'':'s'}`:''}</h2><p>{sessions.length?'Select a group before ordering or billing. Each group pays separately.':`${table.seats} seats · ${table.area}`}</p>
 {sessions.length>0&&<p className="session-capacity" role="status"><Users size={15}/> {seats.taken} of {table.seats} seats taken · {seats.free?`${seats.free} free`:'no seats free'}</p>}
 {(()=>{const list=sessions.length>0&&<section className="session-list" aria-label="Groups at this table"><h3>Groups at this table</h3><div className="session-grid">{sessions.map(item=>{const bill=calculateBill(item,data);return <button type="button" className="secondary session-card" key={item.id} onClick={()=>setSelected(item.id)}><strong>{item.guestName||'Walk-in Guest'} · Group #{item.id}</strong><span>{item.guestCount||1} guest{(item.guestCount||1)===1?'':'s'} · {item.items.reduce((n,i)=>n+Number(i.qty),0)} items{item.items.length?` · ${money(bill.total)}`:''}</span><em className={`session-state ${item.status}`}>{groupStatusLabel(item)}</em><small>{item.paymentStatus==='paid'?'Paid':'Tap to open'}</small></button>})}</div></section>;
  const fresh=renderNewGroup();return newFirst?<>{fresh}{list}</>:<>{list}{fresh}</>})()}
 {!sessions.length&&reservation&&<ReservationPanel booking={reservation} table={table} user={user} refresh={refresh} toast={toast} onSeated={adminMode?null:(booking)=>openGroup(booking.guestCount||1,booking.guestName||'',booking.id)}/>}
 {!adminMode&&!sessions.length&&seated&&<button type="button" className="primary wide quick-start-reserved" disabled={busy} onClick={()=>openGroup(seated.guestCount||1,seated.guestName||'',seated.id)}>{busy?'Opening order…':`Start order · ${seated.guestName||'Reserved guest'} · ${seated.guestCount||1} guest${(seated.guestCount||1)===1?'':'s'}`}</button>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 {!sessions.length&&!table.activeBookingId&&(table.status==='cleaning'||adminMode?<TableStatusControls table={table} refresh={refresh} toast={toast}/>:<details className="table-more"><summary>Table status</summary><TableStatusControls table={table} refresh={refresh} toast={toast}/></details>)}
 </Modal>;
}
function TableDrawer(props){return <TableSessionHub {...props}/>}
function TableOrderDrawer({ table, data, user, close, exit, refresh, toast, onNewGroup, freeSeats = 0 }) {
  const leave = exit || close;
  const reservations=(data.bookings||[]).filter(b=>b.tableId===table.id);
  const reservation=reservations.find(b=>b.id===table.activeBookingId)||reservations.find(b=>b.status==='confirmed'&&b.checkInEligible)||reservations.find(b=>b.status==='confirmed');
  const order = data.orders.find((o) => o.id === table.orderId && !["cancelled","completed"].includes(o.status)),
    [mode, setMode] = useState(order?.items?.length ? "history" : "order"),
    [targetBatch, setTargetBatch] = useState(null),
    [handoffBusy, setHandoffBusy] = useState("");
  const [cancellation,setCancellation]=useState(null),[cancelBusy,setCancelBusy]=useState(false),[cancelError,setCancelError]=useState("");
  const cancelLock=useRef(false);
  const visibleMode=order?mode:"order";
  useEffect(()=>{setMode(order?.items?.length?"history":"order");setTargetBatch(null);setCancellation(null)},[table.orderId]);
  function requestCancellation(item=null,batchNo=null){
    if(!order)return;
    setCancelError("");setCancellation({orderId:order.id,item,batchNo,reason:"",emptyGroup:!item&&order.items.length===0});
  }
  async function confirmCancellation(){
    if(!cancellation||cancelLock.current)return;
    cancelLock.current=true;setCancelBusy(true);setCancelError("");
    try{
      const {orderId,item,batchNo,reason,emptyGroup}=cancellation;
      const result=await api(item?`/orders/${orderId}/items/${item.menuId}?batchNo=${batchNo||item.batchNo||1}`:`/orders/${orderId}/cancel`,{method:item?"DELETE":"POST",body:JSON.stringify({reason,...(emptyGroup?{emptyOnly:true}:{})})});
      if(result?.ok!==true||result.orderId!==orderId||!Number.isInteger(result.remainingCount))throw new Error("Cancellation response was invalid. Refresh the table to check its status before retrying.");
      await refresh();
      setCancellation(null);
      if(result.remainingCount===0)leave();
      toast(result.remainingCount===0?`${emptyGroup?"Group":"Order"} #${orderId} cancelled`:`Item cancelled from Order #${orderId}`);
    }catch(error){setCancelError(error.message||"Unable to cancel. Please try again.")}
    finally{cancelLock.current=false;setCancelBusy(false)}
  }
  async function updateRoundHandoff(batchNo, status) {
    setHandoffBusy(`${batchNo}-${status}`);
    try {
      await api(`/orders/${order.id}/batches/${batchNo}/handoff`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await refresh();
      toast(`Round ${batchNo} of order #${order.id} received at Table ${table.number}`);
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setHandoffBusy("");
    }
  }
  async function requestBillNow() {
    if (handoffBusy) return;
    setHandoffBusy("bill");
    try {
      if (!(await requestBillFor(order))) return;
      await refresh();
      toast(`Bill for Table ${table.number} sent to Admin`);
      leave();
    } catch (e) {
      toast(e.message, "error");
      await refresh().catch(() => {});
    } finally {
      setHandoffBusy("");
    }
  }
  return (
    <Modal close={close} wide>
      <div className="drawer-head">
        <div>
          <span className="eyebrow">TABLE SERVICE</span><button type="button" className="secondary" onClick={close}>All groups</button>{onNewGroup ? <button type="button" className="secondary new-group-btn" onClick={onNewGroup}><Plus size={15}/> New group{freeSeats ? ` · ${freeSeats} free` : ""}</button> : null}
          <h2>Table {table.number}</h2>{order&&<p>{order.guestName||'Walk-in Guest'} · Bill #{billNumber(order)} · {order.guestCount||1} guests</p>}
          <p>
            {table.area} · {table.seats} seats ·{" "}
            <Status status={table.status} />
          </p>
        </div>
        {order && order.status !== "completed" && order.paymentStatus !== "paid" ? (
          <div className="drawer-tabs">
            {order.items.length ? <button
              className={mode === "history" ? "active" : ""}
              onClick={() => setMode("history")}
            >
              View orders
            </button> : null}
            <button
              className={mode === "order" ? "active" : ""}
              onClick={() => { setTargetBatch(null); setMode("order"); }}
            >
              Add new order
            </button>
            {["received", "served", "billing_requested"].includes(order.status) ? (
              <button
                className={mode === "bill" ? "active" : ""}
                onClick={() => setMode("bill")}
              >
                Bill
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {(() => {
        const canCancel = order && order.status==='new' && order.paymentStatus!=='paid' && order.items.every(item=>(item.itemStatus||'new')==='new'&&(item.handoffStatus||'pending')==='pending');
        if (!canCancel && !reservation && order) return null;
        const emptyGroup = canCancel && order.items.length === 0;
        return <>{emptyGroup ? <div className="mistake-group"><p>Opened this table by mistake? Delete the group — no bill number is used and the table frees up.</p><button type="button" className="secondary danger-outline" onClick={()=>requestCancellation()}><Trash2 size={15}/> Delete this group</button></div> : null}
        <details className="table-more"><summary>More options</summary>
      {canCancel && !emptyGroup && <button type="button" className="secondary" onClick={()=>requestCancellation()}>Cancel Order</button>}
      {reservation&&<ReservationPanel booking={reservation} table={table} user={user} refresh={refresh} toast={toast}/>}
      {!order&&!table.activeBookingId&&!(reservation?.status==='confirmed'&&reservation.checkInEligible)&&<TableStatusControls table={table} refresh={refresh} toast={toast} />}
        </details></>;
      })()}
      {cancellation&&<Modal close={()=>!cancelBusy&&setCancellation(null)} hideClose={cancelBusy}><h2>{cancellation.item?'Cancel food item?':cancellation.emptyGroup?'Delete this group?':`Cancel Order #${cancellation.orderId}?`}</h2><p>{cancellation.emptyGroup?'This closes only this empty group. Other groups and reservations will remain unchanged.':cancellation.item?'This removes the selected item from this round.':'This cancels all items in this order.'} Preparation must not have started. Cancellation history will be retained.</p><label>Reason (optional)<textarea maxLength={500} value={cancellation.reason} disabled={cancelBusy} onChange={e=>setCancellation({...cancellation,reason:e.target.value})}/></label>{cancelError&&<p className="form-error" role="alert">{cancelError}</p>}<div className="service-handoff-actions"><button type="button" className="secondary" disabled={cancelBusy} onClick={()=>setCancellation(null)}>{cancellation.emptyGroup?"Keep group":"Keep order"}</button><button type="button" className="primary" disabled={cancelBusy} onClick={confirmCancellation}>{cancelBusy?'Deleting…':cancellation.emptyGroup?'Delete group':'Confirm cancellation'}</button></div></Modal>}
      {(() => {
        const isNewOrder = (order?.status || "new") === "new";
        if (!isNewOrder) return null;
        const unavail = order?.items?.filter((it) => {
          const isNewItem = (it.itemStatus || "new") === "new";
          if (!isNewItem) return false;
          const m = data.menu.find((x) => x.id === it.menuId);
          return !m?.available || it.note?.includes("[NOT AVAILABLE]");
        }) || [];
        if (!unavail.length) return null;
        return (
          <div className="drawer-dish-alert">
            <AlertTriangle size={18} />
            <div className="drawer-dish-alert-body">
              <strong>Kitchen Alert: Item Out of Stock</strong>
              <p>Chef marked <b>{unavail.map(it => data.menu.find(x => x.id === it.menuId)?.name || "Dish").join(", ")}</b> as Not Available / Out of Stock. Please inform the table!</p>
            </div>
            <div className="drawer-dish-alert-actions">
              {unavail.map((it, idx) => {
                const m = data.menu.find(x => x.id === it.menuId);
                return (
                  <button
                    key={`${it.menuId}-${idx}`}
                    type="button"
                    className="drawer-alert-remove-btn"
                    onClick={() => requestCancellation(it, it.batchNo || 1)}
                    title={`Remove ${m?.name || "dish"} from order`}
                  >
                    <X size={12} /> Remove ${m?.name || "item"}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}
      {visibleMode === "order" ? (
        reservation?.status==='confirmed'&&reservation.checkInEligible&&!order ? <p className="reservation-order-lock">Seat the reserved guest above to open the food and drinks menu.</p> : table.status === "cleaning" && !order ? (
          <div className="service-handoff table-cleaning-lock">
            <Clock3 size={34} />
            <span className="eyebrow">TABLE UNAVAILABLE</span>
            <h3>Table {table.number} is under cleaning</h3>
            <p>The food menu is disabled until this table is marked Available or Reserved.</p>
          </div>
        ) : <OrderBuilder
            table={table}
            data={data}
            user={user}
            existing={order}
            targetBatchNo={targetBatch}
            refresh={refresh}
            toast={toast}
            close={leave}
          />
      ) : visibleMode === "history" ? (
        <WaiterOrderRounds requestCancellation={requestCancellation} order={order} data={data} table={table} busy={handoffBusy} confirmRoundReceived={(batchNo) => updateRoundHandoff(batchNo, "received")} requestBill={requestBillNow} addOrder={(b) => { setTargetBatch(b || 1); setMode("order"); }} openBill={() => setMode("bill")} refresh={refresh} toast={toast} />
      ) : visibleMode === "bill" ? (
        <Bill
          table={table}
          order={order}
          data={data}
          refresh={refresh}
          toast={toast}
          close={leave}
        />
      ) : (
        <div className="service-handoff">
          <span className="eyebrow">ORDER HANDOFF</span>
          {order.status === "ready" ? (
            <>
              <ChefHat size={34} />
              <h3>Waiting for kitchen handoff</h3>
              <p>The order is ready. The Chef must confirm that it was collected from the kitchen.</p>
            </>
          ) : order.status === "collected" ? (
            <>
              <Armchair size={34} />
              <h3>Deliver to Table {table.number}</h3>
              <p>The Chef confirmed collection. Confirm after the complete order reaches the guest.</p>
              <button className="primary" disabled={handoffBusy} onClick={() => updateHandoff("received")}>
                {handoffBusy ? "Updating…" : "Order received at table"}
              </button>
            </>
          ) : order.status === "received" ? (
            <>
              <CheckCircle2 size={34} />
              <h3>Order received</h3>
              <p>Would the guest like another order, or is the table ready for billing?</p>
              <div className="service-handoff-actions">
                <button className="secondary" onClick={() => setMode("order")}><Plus size={16} /> More order</button>
                <button className="primary" onClick={() => setMode("bill")}><ReceiptText size={16} /> Complete & billing</button>
              </div>
            </>
          ) : (
            <>
              <Clock3 size={34} />
              <h3>Kitchen is preparing this order</h3>
              <p>The collect action will appear as soon as the chef marks every item ready.</p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
function WaiterOrderRounds({ order, data, table, busy, confirmRoundReceived, addOrder, openBill, requestBill, requestCancellation }) {
  if(!order)return <p role="status">This order is no longer active. Return to Tables to continue.</p>;
  const batches = [...new Set(order.items.map((item) => Number(item.batchNo) || 1))]
    .sort((a, b) => b - a)
    .map((batchNo) => {
      const rawItems = order.items.filter((item) => (Number(item.batchNo) || 1) === batchNo);
      const items = [];
      for (const it of rawItems) {
        const found = items.find((x) => sameOrderLine(x, it));
        if (found) {
          found.qty = (Number(found.qty) || 0) + (Number(it.qty) || 0);
          if (it.note && !found.note?.includes(it.note)) {
            found.note = found.note ? `${found.note} · ${it.note}` : it.note;
          }
        } else {
          items.push({ ...it, qty: Number(it.qty) || 0 });
        }
      }
      const status = items.every((item) => item.itemStatus === "ready")
        ? "ready"
        : items.every((item) => (item.itemStatus || "new") === "new")
          ? "new"
          : "preparing";
      const handoffStatus = items.every((item) => item.handoffStatus === "received")
        ? "received"
        : items.every((item) => ["collected", "received"].includes(item.handoffStatus))
          ? "collected"
          : "pending";
      return { batchNo, items, status, handoffStatus, displayStatus: handoffStatus === "pending" ? status : handoffStatus };
    });
  const allReceived = batches.length > 0 && batches.every((batch) => batch.handoffStatus === "received");
  return (
    <section className="waiter-order-rounds">
      <header>
        <div><span className="eyebrow">TABLE ORDER HISTORY</span><h3>Bill #{billNumber(order)}</h3></div>
        <div className="waiter-history-header-side">
          <small>{batches.length} separate kitchen round{batches.length === 1 ? "" : "s"}</small>
          <button type="button" className="waiter-add-items-btn" onClick={() => addOrder(batches[0]?.status === "new" ? (batches[0]?.batchNo || 1) : (batches.length + 1))}>
            <Plus size={15} /> Add items
          </button>
        </div>
      </header>
      <div className="service-handoff-actions waiter-history-actions">
        {batches[0]?.status === "new" ? (
          <button type="button" className="secondary" onClick={() => addOrder(batches[0]?.batchNo || 1)}>
            <Plus size={16} /> Add items to Round {batches[0]?.batchNo || 1}
          </button>
        ) : null}
        {billReady(order) ? (
          <button type="button" className="primary waiter-request-bill" disabled={!!busy} onClick={requestBill}>
            <ReceiptText size={16} /> {busy === "bill" ? "Sending bill…" : "Request bill"}
          </button>
        ) : null}
        {allReceived ? (
          <button type="button" className="secondary" onClick={openBill}>
            <Printer size={16} /> View bill
          </button>
        ) : null}
      </div>
      <div className="waiter-round-list">
        {batches.map((batch, index) => (
          <article key={batch.batchNo} className={`waiter-round-card ${batch.displayStatus}`}>
            <header>
              <div><b>Round {batch.batchNo}</b><small>{index === 0 ? "Latest order" : "Previous order"}</small></div>
              <Status status={batch.displayStatus}/>
            </header>
            {batch.items.map((item, itemIndex) => {
              const menu = data.menu.find((entry) => entry.id === item.menuId);
              const isNewRound = (batch.status || "new") === "new";
              const isNewOrder = (order.status || "new") === "new";
              const isNewItem = (item.itemStatus || "new") === "new";
              const isUnavail = isNewRound && isNewOrder && isNewItem && (!menu?.available || item.note?.includes("[NOT AVAILABLE]"));
              const canRemove = isNewRound && isNewItem && batch.handoffStatus === "pending";
              return <div className={`waiter-round-line ${isUnavail ? "item-out-of-stock" : ""}`} key={`${item.menuId}-${itemIndex}`}>
                <span>
                  <b>{item.qty}×</b>{menu?.name || "Menu item"}<PortionTag portion={item.portion}/><ChangedCombo line={item} dish={menu}/>
                  {isUnavail ? <strong className="round-unavailable-tag"><AlertTriangle size={11}/> Out of stock</strong> : null}
                </span>
                <div className="waiter-round-line-end">
                  <em>{isUnavail ? "Not Available" : (["collected","received"].includes(item.handoffStatus) ? item.handoffStatus : item.itemStatus || batch.status || "new")}</em>
                  {canRemove ? (
                    <button
                      type="button"
                      className="waiter-item-remove-btn"
                      onClick={() => requestCancellation(item, batch.batchNo)}
                      title={`Remove ${menu?.name || "item"} from order`}
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </div>
              </div>;
            })}
            <div className="waiter-round-handoff">
              <span className={batch.status === "ready" ? "done" : "active"}><ChefHat size={15}/> {batch.status === "ready" ? "Kitchen ready" : "Preparing"}</span>
              <span className={["collected", "received"].includes(batch.handoffStatus) ? "done" : ""}><Package size={15}/> {batch.handoffStatus === "pending" ? "Awaiting collection" : "Collected"}</span>
              <span className={batch.handoffStatus === "received" ? "done" : ""}><Armchair size={15}/> {batch.handoffStatus === "received" ? `Received at Table ${table.number}` : "Awaiting table receipt"}</span>
            </div>
            {batch.status === "new" ? (
              <div className="waiter-round-card-footer">
                <button type="button" className="waiter-round-add-item-btn" onClick={() => addOrder(batch.batchNo)}>
                  <Plus size={13} /> Add items to Round {batch.batchNo}
                </button>
              </div>
            ) : null}
            {batch.handoffStatus === "collected" ? <button className="primary waiter-received-action" disabled={!!busy} onClick={() => confirmRoundReceived(batch.batchNo)}><CheckCircle2 size={16}/>{busy === `${batch.batchNo}-received` ? "Updating…" : `Delivered · Round ${batch.batchNo}`}</button> : null}
          </article>
        ))}
      </div>
    </section>
  );
}
function TableStatusControls({ table, refresh, toast }) {
  const [busy, setBusy] = useState("");
  async function update(status) {
    setBusy(status);
    try {
      const message = status === "available" && table.status === "cleaning" ? await markTableClean(table) : (await api(`/tables/${table.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }), `Table ${table.number} marked ${status}`);
      await refresh();
      toast(message);
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  }
  if (table.status === "cleaning" && !table.orderId) return (
    <div className="cleaning-panel" role="status">
      <span className="eyebrow">NEEDS CLEANING</span>
      <h3>Table {table.number} is being cleaned</h3>
      <p>Guests finished and paid. Mark it clean once the table is reset; it then shows Available, or Reserved if a booking is due.</p>
      <button type="button" className="primary wide" disabled={!!busy} onClick={() => update("available")}><CheckCircle2 size={16}/> {busy === "available" ? "Updating…" : "Cleaning done · Mark clean"}</button>
      <button type="button" className="secondary wide" disabled={!!busy} onClick={() => update("reserved")}>{busy === "reserved" ? "Updating…" : "Cleaned · Hold as reserved"}</button>
    </div>
  );
  return (
    <div className="table-status-controls">

      {["available", "cleaning", "reserved"].map((status) => (
        <button
          key={status}
          className={table.status === status ? "active" : ""}
          disabled={!!table.orderId || busy === status}
          onClick={() => update(status)}
        >
          {status === "available"
            ? "Free / available"
            : status === "cleaning"
              ? "Under cleaning"
              : "Reserved"}
        </button>
      ))}
      {table.orderId ? (
        <small>
          Finalize the bill before releasing or changing this table.
        </small>
      ) : null}
    </div>
  );
}
// In-memory only: cleared on reload, never sent anywhere until the waiter submits.
const orderDrafts = new Map();
function OrderBuilder({ table, data, user, existing, targetBatchNo = null, refresh, toast, close }) {
  const existingBatches = useMemo(() => {
    if (!existing?.items?.length) return [1];
    return [...new Set(existing.items.map((i) => Number(i.batchNo) || 1))].sort((a, b) => a - b);
  }, [existing]);
  const latestBatch = existingBatches[existingBatches.length - 1] || 1;
  const nextNewBatch = latestBatch + 1;
  const latestBatchItems = existing?.items?.filter((i) => (Number(i.batchNo) || 1) === latestBatch) || [];
  const hasItems = existing?.items?.length > 0;
  const latestBatchIsNew = latestBatchItems.length > 0 && latestBatchItems.every((i) => (i.itemStatus || "new") === "new");
  const defaultBatch = targetBatchNo || (!existing?.items?.length ? 1 : latestBatchIsNew ? latestBatch : nextNewBatch);
  const [chosenBatch, setChosenBatch] = useState(defaultBatch);
  const roundLocked = !!existing?.items?.some(item => (Number(item.batchNo) || 1) === chosenBatch && ((item.itemStatus || "new") !== "new" || (item.handoffStatus || "pending") !== "pending"));
  // An unsent selection survives an accidental close, for this user and this group only.
  const draftKey = `${user.companyDatabase || ""}:${user.id}:${table.id}:${existing?.id || "new"}`, sendLock = useRef(false), cartPanel = useRef(null);
  const [cart, setCart] = useState(() => (orderDrafts.get(draftKey) || []).filter((line) => data.menu.some((m) => m.id === line.menuId && m.available))),
    [cat, setCat] = useState("All"),
    [query, setQuery] = useState(""),
    [sending, setSending] = useState(false);
  useEffect(() => { if (cart.length) orderDrafts.set(draftKey, cart); else orderDrafts.delete(draftKey); }, [cart, draftKey]);
  const cartCount = cart.reduce((sum, line) => sum + line.qty, 0), cartTotal = cart.reduce((sum, line) => sum + unitPrice(line, data.menu.find((m) => m.id === line.menuId)) * line.qty, 0), cartValid = cart.every((line) => validCustomPrice(line.customPrice));
  const categories = ["All", ...new Set(liveMenu(data.menu).map((m) => m.category))];
  const visibleMenu = useMemo(() => {
    const q = query.trim().toLowerCase();
    return liveMenu(data.menu).filter((m) => {
      if (user.role === "waiter" && m.isCombo && !m.available) return false;
      const matchCat = cat === "All" || m.category === cat;
      const matchQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.category && m.category.toLowerCase().includes(q));
      return matchCat && matchQuery;
    });
  }, [data.menu, cat, query, user.role]);
  function add(id) {
    setCart((c) => {
      const x = c.find((i) => i.menuId === id);
      return x ? c.filter((i) => i.menuId !== id) : [...c, { menuId: id, qty: 1, note: "" }];
    });
  }
  function qty(id, d) {
    setCart((c) =>
      c
        .map((i) => (i.menuId === id ? { ...i, qty: i.qty + d } : i))
        .filter((i) => i.qty > 0),
    );
  }
  // A dine-in guest can take an item home: it is packed, tagged PARCEL for the kitchen, and stays on this bill.
  function toggleParcel(id) {
    setCart((c) => c.map((i) => (i.menuId === id ? { ...i, takeaway: !i.takeaway } : i)));
  }
  // Portion and/or price for this guest only, e.g. Broasted Chicken "1 piece" at ₹100.
  function customize(id, patch) {
    setCart((c) => c.map((i) => (i.menuId === id ? { ...i, ...patch } : i)));
  }
  async function send() {
    if (!cart.length || roundLocked || sendLock.current || !cartValid) return;
    sendLock.current = true;
    setSending(true);
    try {
      const result = await api(existing ? `/orders/${existing.id}/items` : "/orders", {
        method: "POST",
        body: JSON.stringify(
          existing
            ? { items: cart.map(orderLinePayload), batchNo: chosenBatch, sessionId: existing.id, tableId: table.id }
            : {
                tableId: table.id,
                bookingId: table.activeBookingId || undefined,
                guestName: table.guestName || "Walk-in Guest",
                waiter: user.name.split(" ")[0],
                items: cart.map(orderLinePayload),
              },
        ),
      });
      orderDrafts.delete(draftKey);
      setCart([]);
      await refresh();
      toast(
        data.settings?.directBilling ? `Added to the bill · Table ${table.number}${result?.reopened ? " · bill reopened with the new items" : ""}` : result?.reopened ? `Round ${chosenBatch} sent to kitchen · Table ${table.number} bill reopened with the new items` : hasItems ? `Round ${chosenBatch} sent to kitchen · Table ${table.number}` : `Order sent to kitchen · Table ${table.number}`,
      );
      close();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }
  return (
    <div className="order-builder">
      <div className="order-builder-menu">
        <div className="menu-search-bar">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search menu items…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query ? (
            <button
              type="button"
              className="menu-search-clear"
              onClick={() => setQuery("")}
              title="Clear search"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
        <div className="category-row">
          {categories.map((c) => (
            <button
              className={cat === c ? "active" : ""}
              onClick={() => setCat(c)}
              key={c}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="menu-list">
          {visibleMenu.length ? (
            visibleMenu.map((m) => {
              const quantity = cart.find(item => item.menuId === m.id)?.qty || 0;
              return <div key={m.id} className={`food-quantity-card ${quantity ? "selected-food" : ""} ${!m.available ? "dish-disabled" : ""}`}>
                <button type="button" className="food-product" disabled={!m.available || roundLocked} onClick={()=>quantity ? qty(m.id,1) : add(m.id)} aria-label={`Add ${m.name}`}>
                  <span>{m.imageUrl ? <img src={m.imageUrl} alt=""/> : m.icon}</span>
                  <span className="food-product-copy"><b>{m.name}</b><small>{m.available ? m.category : "Not available"}</small><strong className="bill-amount">{money(m.price)}</strong></span>
                </button>
                <div className="food-quantity-stepper" role="group" aria-label={`${m.name} quantity`}>
                  <button type="button" aria-label={`Decrease ${m.name}`} disabled={!quantity || roundLocked} onClick={()=>qty(m.id,-1)}><Minus size={16}/></button>
                  <output aria-live="polite" aria-label={`${m.name} selected quantity`}>{quantity}</output>
                  <button type="button" aria-label={`Increase ${m.name}`} disabled={!m.available || roundLocked || quantity>=1000} onClick={()=>quantity ? qty(m.id,1) : add(m.id)}><Plus size={16}/></button>
                </div>
              </div>;
            })
          ) : (
            <div className="menu-empty-search">
              <UtensilsCrossed size={24} />
              <p>No dishes found for "{query}"{cat !== "All" ? ` in ${cat}` : ""}</p>
              <div className="menu-empty-actions">
                {cat !== "All" ? (
                  <button type="button" onClick={() => setCat("All")}>
                    Search all categories
                  </button>
                ) : null}
                <button type="button" onClick={() => { setQuery(""); setCat("All"); }}>
                  Clear search
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <aside className="order-cart" ref={cartPanel}>
        <h3>{hasItems ? `Add items to Round ${chosenBatch}` : "New order"}</h3>
        {roundLocked ? <p role="status">Preparation has started. Select a new round to add items.</p> : null}
        <p>
          {hasItems
            ? `Table ${table.number} · Adding items to Round ${chosenBatch}`
            : `Table ${table.number} · tap a dish to add it`}
        </p>
        {hasItems ? (
          <div className="order-round-picker">
            <span>Add to kitchen round:</span>
            <div className="order-round-tabs">
              {existingBatches.map((b) => {
                const bItems = existing.items.filter((i) => (Number(i.batchNo) || 1) === b);
                const isBNew = bItems.length > 0 && bItems.every((i) => (i.itemStatus || "new") === "new");
                if (!isBNew) return null;
                return (
                  <button
                    key={b}
                    type="button"
                    className={chosenBatch === b ? "active" : ""}
                    onClick={() => setChosenBatch(b)}
                  >
                    Round {b} {b === latestBatch ? "(Current)" : ""}
                  </button>
                );
              })}
              <button
                type="button"
                className={chosenBatch === nextNewBatch ? "active" : ""}
                onClick={() => setChosenBatch(nextNewBatch)}
              >
                + New Round ({nextNewBatch})
              </button>
            </div>
          </div>
        ) : null}
        {hasItems ? (
          <div className="existing-order-summary">
            <b>Already ordered</b>
            <span>
              {existing.items.reduce((sum, item) => sum + item.qty, 0)} items ·
              Kitchen: {existing.status}
            </span>
          </div>
        ) : null}
        <div className="cart-lines">
          {cart.length ? (
            cart.map((i) => {
              const m = data.menu.find((x) => x.id === i.menuId);
              const alreadyInRound = existing?.items?.find(
                (ex) => (Number(ex.batchNo) || 1) === chosenBatch && ex.menuId === i.menuId && !!ex.takeaway === !!i.takeaway
              );
              return (
                <div key={i.menuId} className={i.takeaway ? "cart-line-parcel" : undefined}>
                  <div>
                    <b>{m.name}</b>
                    <button type="button" className="parcel-toggle" aria-pressed={!!i.takeaway} onClick={() => toggleParcel(i.menuId)} title="Pack this item for the guest to take away">
                      <Package size={12}/> {i.takeaway ? "Parcel" : "Dine-in"}
                    </button>
                    <small>
                      {money(unitPrice(i, m))} each{String(i.customPrice ?? "").trim() && validCustomPrice(i.customPrice) ? ` (menu ${money(m.price)})` : ""}
                      {alreadyInRound ? ` · (${alreadyInRound.qty} currently in Round ${chosenBatch})` : ""}
                    </small>
                    <LineCustomizer line={i} menuItem={m} menu={data.menu} onChange={(patch) => customize(i.menuId, patch)}/>
                  </div>
                  <span>
                    <button type="button" aria-label={`Remove one ${m.name}`} onClick={() => qty(i.menuId, -1)}>
                      <Minus size={12} />
                    </button>
                    {i.qty}
                    <button type="button" aria-label={`Add one ${m.name}`} onClick={() => qty(i.menuId, 1)}>
                      <Plus size={12} />
                    </button>
                  </span>
                  <strong className="bill-amount">{money(unitPrice(i, m) * i.qty)}</strong>
                </div>
              );
            })
          ) : (
            <div className="cart-empty">
              <UtensilsCrossed />
              <p>
                {hasItems
                  ? "Tap a dish to add extra items"
                  : "No items added yet"}
              </p>
            </div>
          )}
        </div>
        <div className="cart-total">
          <span>{hasItems ? "Additional subtotal" : "Estimated subtotal"}</span>
          <b className="bill-amount">
{money(cartTotal)}
          </b>
        </div>
        <button
          className="primary wide"
          disabled={!cart.length || sending || roundLocked || !cartValid}
          onClick={send}
        >
          {sending
            ? "Sending…"
            : data.settings?.directBilling ? "Add to bill" : "Send to kitchen"}{" "}
          <ChefHat size={16} />
        </button>
      </aside>
      {cart.length ? <div className="order-sticky-bar">
        <button type="button" className="order-sticky-review" onClick={() => cartPanel.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "start" })}><span>{cartCount} item{cartCount === 1 ? "" : "s"} · Review</span><b>{money(cartTotal)}</b></button>
        <button type="button" className="primary" aria-label="Submit this order" disabled={sending || roundLocked || !cartValid} onClick={send}>{sending ? "Sending…" : "Send"} <ChefHat size={16}/></button>
      </div> : null}
    </div>
  );
}
/** True when the waiter said the guest takes a parcel, or any item was marked Parcel. */
const hasParcel = (order) => !!order && (!!order.parcelRequested || !!order.items?.some((i) => i.takeaway));
/** Price per item for an order or cart line: a custom price, else the price stored on the line, else the menu price. */
const unitPrice = (line, menuItem) => {
  const custom = line?.customPrice !== undefined && line?.customPrice !== null && line?.customPrice !== "" ? Number(line.customPrice) : NaN;
  if (Number.isFinite(custom)) return custom;
  const stored = line?.price !== undefined && line?.price !== null && line?.price !== "" ? Number(line.price) : NaN;
  return Number.isFinite(stored) ? stored : Number(menuItem?.price) || 0;
};
const validCustomPrice = (text) => { if (text === undefined || text === null || String(text).trim() === "") return true; const v = Number(text); return Number.isFinite(v) && v >= 0 && v <= 100000 && Math.round(v * 100) === v * 100; };
/** What is sent to the server for one cart line; portion and price only when customised. */
const orderLinePayload = (line) => {
  const portion = String(line.portion || "").trim(), price = line.customPrice;
  return { menuId: line.menuId, qty: line.qty, note: line.note || "", ...(line.takeaway ? { takeaway: true } : {}), ...(portion ? { portion } : {}), ...(price !== undefined && price !== null && String(price).trim() !== "" ? { customPrice: Number(price) } : {}),
    ...(Array.isArray(line.comboItems) && line.comboItems.length ? { comboItems: line.comboItems.map((c) => (c.menuId ? { menuId: c.menuId, quantity: c.quantity } : { name: c.name, quantity: c.quantity })) } : {}) };
};
const comboKey = (items) => (Array.isArray(items) && items.length ? JSON.stringify(items.map((c) => [c.menuId ?? null, c.name, Number(c.quantity)])) : "");
const sameOrderLine = (a, b) => a.menuId === b.menuId && !!a.takeaway === !!b.takeaway && (a.portion || "") === (b.portion || "") && Number(a.price) === Number(b.price) && comboKey(a.comboItems) === comboKey(b.comboItems);
/** What is inside a combo on this line: changed for this order, else the combo's standard contents. */
const comboContents = (line, dish) => (Array.isArray(line?.comboItems) && line.comboItems.length ? line.comboItems : dish?.components || []);
const ChangedCombo = ({ line, dish }) => (Array.isArray(line?.comboItems) && line.comboItems.length ? <ComboContents line={line} dish={dish || { isCombo: true }}/> : null);
const ComboContents = ({ line, dish, className = "" }) => dish?.isCombo ? <small className={`combo-contents ${className}`}>{Array.isArray(line?.comboItems) && line.comboItems.length ? <em className="combo-changed">CHANGED</em> : null}{comboContents(line, dish).map((c) => `${c.quantity}× ${c.name}`).join(" + ")}</small> : null;
const PortionTag = ({ portion }) => (portion ? <em className="portion-tag">{portion}</em> : null);
const PORTION_PRESETS = ["1 piece", "Quarter", "Half", "Full"];
/** Per-line customisation: a portion (e.g. "1 piece") and/or a price per item different from the menu. */
function ComboContentsEditor({ line, menuItem, menu, onChange }) {
  const [pick, setPick] = useState("");
  const rows = comboContents(line, menuItem).map((c) => ({ menuId: c.menuId ?? null, name: c.name, quantity: Number(c.quantity) || 1 }));
  const set = (next) => onChange({ comboItems: next.length ? next : undefined });
  const dishes = liveMenu(menu || []).filter((m) => !m.isCombo).sort((a, b) => a.name.localeCompare(b.name));
  const qty = (index, delta) => set(rows.flatMap((r, i) => i !== index ? [r] : r.quantity + delta < 1 ? [] : [{ ...r, quantity: Math.min(100, r.quantity + delta) }]));
  function add() {
    const dish = dishes.find((d) => String(d.id) === pick);
    if (!dish) return;
    const found = rows.findIndex((r) => r.menuId === dish.id);
    set(found >= 0 ? rows.map((r, i) => (i === found ? { ...r, quantity: Math.min(100, r.quantity + 1) } : r)) : [...rows, { menuId: dish.id, name: dish.name, quantity: 1 }]);
    setPick("");
  }
  const changed = Array.isArray(line.comboItems) && line.comboItems.length;
  return <div className="combo-editor" role="group" aria-label={`What is in ${menuItem?.name || "this combo"}`}>
    <span className="combo-editor-title">In this combo{changed ? <em className="combo-changed">CHANGED FOR THIS ORDER</em> : null}</span>
    <ul>{rows.map((r, i) => <li key={`${r.menuId ?? r.name}-${i}`}>
      <span>{r.name}</span>
      <span className="combo-editor-qty">
        <button type="button" aria-label={`Fewer ${r.name}`} onClick={() => qty(i, -1)}>{r.quantity === 1 ? <Trash2 size={12}/> : <Minus size={12}/>}</button>
        <b>{r.quantity}</b>
        <button type="button" aria-label={`More ${r.name}`} onClick={() => qty(i, 1)}><Plus size={12}/></button>
      </span>
    </li>)}</ul>
    <div className="combo-editor-add">
      <select value={pick} aria-label={`Add an item to ${menuItem?.name || "the combo"}`} onChange={(e) => setPick(e.target.value)}>
        <option value="">Add / swap in an item…</option>
        {dishes.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      <button type="button" disabled={!pick} onClick={add}><Plus size={12}/> Add</button>
    </div>
    {changed ? <button type="button" className="customize-reset" onClick={() => onChange({ comboItems: undefined })}>Reset combo to standard</button> : null}
  </div>;
}
function LineCustomizer({ line, menuItem, menu, onChange }) {
  const customised = !!(String(line.portion || "").trim() || String(line.customPrice ?? "").trim() || (Array.isArray(line.comboItems) && line.comboItems.length));
  const [open, setOpen] = useState(customised);
  const priceText = line.customPrice ?? "", valid = validCustomPrice(priceText);
  if (!open) return <button type="button" className="customize-toggle" onClick={() => setOpen(true)} title={menuItem?.isCombo ? "Change what is in this combo, or its price" : "Change the portion or price of this item"}><SlidersHorizontal size={12}/> Customize</button>;
  return (
    <div className="line-customizer" role="group" aria-label={`Customize ${menuItem?.name || "item"}`}>
      {menuItem?.isCombo ? <ComboContentsEditor line={line} menuItem={menuItem} menu={menu} onChange={onChange}/> : null}
      <div className="portion-chips">{PORTION_PRESETS.map((preset) => <button type="button" key={preset} aria-pressed={line.portion === preset} onClick={() => onChange({ portion: line.portion === preset ? "" : preset })}>{preset}</button>)}</div>
      <label><span>Portion</span><input maxLength={60} value={line.portion || ""} placeholder="e.g. 1 piece" aria-label={`Portion for ${menuItem?.name || "item"}`} onChange={(e) => onChange({ portion: e.target.value })}/></label>
      <label><span>Price per item (₹)</span><input type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={priceText} placeholder={`${Number(menuItem?.price) || 0} (menu)`} aria-label={`Price per item for ${menuItem?.name || "item"}`} aria-invalid={!valid} onChange={(e) => onChange({ customPrice: e.target.value })}/></label>
      {!valid ? <small className="form-error">Enter ₹0 or more, with up to 2 decimals.</small> : null}
      <button type="button" className="customize-reset" onClick={() => { onChange({ portion: "", customPrice: "", comboItems: undefined }); setOpen(false); }}>Reset to menu</button>
    </div>
  );
}
/** Dishes and combos that can still be shown or ordered; archived combos stay only for old bills. */
const liveMenu = (menu) => menu.filter((item) => !item.archivedAt);
function calculateBill(order, data) {
  if (!order) return null;
  const items = order.items.map((i) => ({
      ...i,
      menu: data.menu.find((m) => m.id === i.menuId),
    })),
    subtotal = items.reduce((s, i) => s + unitPrice(i, i.menu) * i.qty, 0),
    // GST charges are temporarily disabled. Retain for later use.
    // tax = (subtotal * data.settings.taxRate) / 100,
    // cgst = (subtotal * data.settings.cgstRate) / 100,
    tax = 0,
    cgst = 0,
    // service = (subtotal * data.settings.serviceCharge) / 100,
    service = 0,
    // Parcel orders, or dine-in orders with items packed to take away.
    parcelCharges = order.orderType === "parcel" || order.items.some((i) => i.takeaway) ? Number(order.parcelCharges) || 0 : 0;
  return { items, subtotal, tax, cgst, service, parcelCharges, total: Math.round((subtotal + parcelCharges) * 100) / 100 };
}
function billNumber(order) {
  return order?.billNumber ?? order?.dailyNumber ?? order?.id;
}
function Bill({ table, order, data, refresh, toast, close }) {
  const bill = useMemo(() => calculateBill(order, data), [order, data]),
    [sending, setSending] = useState(false);
  if (!bill)
    return (
      <div className="empty-state">
        <ReceiptText />
        <h3>No active bill</h3>
        <p>Create an order for this table first.</p>
      </div>
    );
  const ready = ["received", "served", "billing_requested"].includes(order.status);
  async function requestBill() {
    setSending(true);
    try {
      if (!(await requestBillFor(order))) return;
      await refresh();
      toast(`Bill for Table ${table.number} sent to Admin`);
      close();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="bill-layout">
      <BillReceipt table={table} order={order} data={data} bill={bill} />
      <div className="payment-panel waiter-bill-action">
        <span className="eyebrow">WAITER BILLING</span>
        <h2 className="bill-amount">{money(bill.total)}</h2>
        {order.status === "billing_requested" ? (
          <div className="bill-sent-state">
            <CheckCircle2 />
            <h3>Sent to Admin</h3>
            <p>
              Admin has received Table {table.number} and its complete bill.
            </p>
            <p className="bill-reopen-hint">Guest wants more food? Tap <b>Add new order</b> above. It goes to the kitchen, and the bill reopens with the new total.</p>
          </div>
        ) : (
          <>
            <p>
              Payment is handled only by Admin. When service is complete, send
              this bill to the Admin payment desk.
            </p>
            {!ready ? (
              <div className="payment-warning">
                <AlertTriangle size={17} /> Wait until the kitchen marks this
                order ready.
              </div>
            ) : null}
            <button
              className="primary wide send-admin-btn"
              disabled={!ready || sending}
              onClick={requestBill}
            >
              {sending ? (
                "Sending…"
              ) : (
                <>
                  Send to Admin <ArrowRight size={16} />
                </>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
/** Admin-only: removes an unpaid group opened or billed by mistake. The reason is kept in the cancellation history. */
function DeleteGroupButton({ order, refresh, toast, onDone, label = "Delete group" }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function remove() {
    if (reason.trim().length < 3) { setError("Enter a short reason, e.g. “table opened by mistake”."); return; }
    setBusy(true); setError("");
    try {
      await api(`/orders/${order.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: reason.trim(), adminOverride: true }) });
      await refresh();
      toast(`Bill #${billNumber(order)} deleted · its number is free for the next bill`);
      setOpen(false); onDone?.();
    } catch (e) { setError(e.message || "Unable to delete. Please try again."); } finally { setBusy(false); }
  }
  if (order.paymentStatus === "paid" || ["completed", "cancelled"].includes(order.status)) return null;
  return <>
    <button type="button" className="secondary danger-outline delete-group-btn" onClick={() => { setOpen(true); setReason(""); setError(""); }}><Trash2 size={14}/> {label}</button>
    {open ? <Modal close={() => !busy && setOpen(false)} hideClose={busy} className="confirm-dialog">
      <span className="confirm-icon"><AlertTriangle size={22}/></span>
      <h2>Delete bill #{billNumber(order)}?</h2>
      <p>The order and its unpaid bill are removed, the kitchen stops seeing it, and the next bill reuses this bill number. Paid bills can never be deleted.</p>
      <label>Reason<textarea maxLength={500} value={reason} disabled={busy} autoFocus onChange={(e) => setReason(e.target.value)} placeholder="e.g. Table opened by mistake"/></label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="confirm-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setOpen(false)}>Keep it</button><button type="button" className="danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete group"}</button></div>
    </Modal> : null}
  </>;
}
function AdminBillPopup({ order: baseOrder, table, data, refresh, toast, close }) {
  const hasParcel = baseOrder.items.some((i) => i.takeaway) || !!baseOrder.parcelRequested,
    [chargeText, setChargeText] = useState(String(Number(baseOrder.parcelCharges) || 0)),
    chargeValue = chargeText.trim() === "" ? 0 : Number(chargeText),
    chargeValid = !hasParcel || (Number.isFinite(chargeValue) && chargeValue >= 0 && chargeValue <= 100000 && Math.round(chargeValue * 100) === chargeValue * 100),
    order = hasParcel ? { ...baseOrder, parcelCharges: chargeValid ? chargeValue : Number(baseOrder.parcelCharges) || 0 } : baseOrder,
    parcelCount = baseOrder.items.filter((i) => i.takeaway).reduce((sum, i) => sum + Number(i.qty || 0), 0);
  const bill = useMemo(() => calculateBill(order, data), [order, data]),
    [paying, setPaying] = useState(false), [cashAsk, setCashAsk] = useState(false);
  async function finish(method, change = 0) {
    if (!chargeValid) return;
    setPaying(true);
    try {
      await api(`/orders/${order.id}/finalize`, {
        method: "POST",
        body: JSON.stringify({ ...(Array.isArray(method) ? { payments: method } : { paymentMethod: method }), ...(hasParcel ? { parcelCharge: chargeValue } : {}) }),
      });
      await refresh();
      toast(`Bill #${billNumber(order)} payment completed by ${Array.isArray(method) ? paymentLabel({ paymentMethod: "Split", paymentSplit: method }) : method}${change > 0 ? ` · give back ${money(change)}` : ""}`);
      close();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setPaying(false);
    }
  }
  return (
    <Modal close={close} wide>
      <div className="admin-bill-alert">
        <span>
          <Bell size={17} />
        </span>
        <div>
          <b>Payment requested</b>
          <small>Table {table?.number} · Bill #{billNumber(order)} · {order.guestName || "Walk-in Guest"}</small>
        </div>
      </div>
      <div className="bill-layout">
        <BillReceipt table={table} order={order} data={data} bill={bill} />
        <div className="payment-panel">
          <span className="eyebrow">ADMIN PAYMENT DESK</span>
          <div className="admin-table-callout">
            TABLE <b>{table?.number}</b>
          </div>
          <h2 className="bill-amount">{money(bill.total)}</h2>
          {hasParcel ? <div className="takeaway-banner" role="status"><Package size={20}/><div><b>Takeaway — hand over the parcel</b><small>{parcelCount ? `${parcelCount} item${parcelCount === 1 ? "" : "s"} packed to take away` : "The waiter says this guest has a parcel to collect."}</small></div></div> : null}
          {hasParcel ? <label className="parcel-charge-field">
            <span>Parcel charge (₹)</span>
            <input type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={chargeText} disabled={paying} aria-invalid={!chargeValid} onChange={(event) => setChargeText(event.target.value)}/>
            <small className={chargeValid ? "" : "form-error"}>{chargeValid ? (bill.parcelCharges ? `Food ${money(bill.subtotal)} + parcel charge ${money(bill.parcelCharges)}` : "Optional. Leave 0 for no packing charge.") : "Enter an amount of ₹0 or more, with up to 2 decimals."}</small>
          </label> : null}
          <p>
            Confirm how payment was received. Payment closes this group only.
            Other active groups remain at the table.
          </p>
          <button
            className="pay-card"
            disabled={paying || !chargeValid}
            onClick={() => finish("Card / UPI")}
          >
            <CreditCard />
            <span>
              <b>Card / UPI</b>
              <small>Record digital payment</small>
            </span>
            <ArrowRight />
          </button>
          <button
            className="pay-card"
            disabled={paying || !chargeValid}
            onClick={() => setCashAsk(true)}
          >
            <Banknote />
            <span>
              <b>Cash</b>
              <small>Record cash payment</small>
            </span>
            <ArrowRight />
          </button>
          <SplitPayment total={bill.total} disabled={paying || !chargeValid} busy={paying} onPay={finish} />
          {cashAsk ? <CashChangeModal total={bill.total} busy={paying} close={() => setCashAsk(false)} onConfirm={({ change }) => { setCashAsk(false); finish("Cash", change); }}/> : null}
          <DeleteGroupButton order={baseOrder} refresh={refresh} toast={toast} onDone={close} label="Delete this bill (opened by mistake)"/>
        </div>
      </div>
    </Modal>
  );
}

function productionOrders(data, role, history = false) {
  const wantsJuice = role === "juicer";
  return data.orders
    .filter((order) => order.status!=="cancelled" && (history || !["completed", "served", "billing_requested"].includes(order.status)))
    .flatMap((order) => {
      const items = order.items.filter((line) => {
        const menu = data.menu.find((item) => item.id === line.menuId);
        return (isJuiceItem(menu)) === wantsJuice;
      });
      if (!items.length) return [];
      const batchNumbers = [...new Set(items.map((line) => Number(line.batchNo) || 1))].sort((a, b) => a - b);
      return batchNumbers.map((batchNo) => {
        const batchItems = items.filter((line) => (Number(line.batchNo) || 1) === batchNo);
        const allBatchItems = order.items.filter((line) => (Number(line.batchNo) || 1) === batchNo);
        const status = batchItems.every((line) => line.itemStatus === "ready")
          ? "ready"
          : batchItems.every((line) => (line.itemStatus || "new") === "new")
            ? "new"
            : "preparing";
        const handoffStatus = batchItems.every((line) => line.handoffStatus === "received") ? "received" : batchItems.every((line) => ["collected", "received"].includes(line.handoffStatus)) ? "collected" : "pending";
        const roundProductionReady = batchItems.every((line) => line.itemStatus === "ready");
        return { ...order, items: batchItems, batchNo, batchKey: `${order.id}-${batchNo}-${role}`, sourceStatus: order.status, productionStatus: status, status: handoffStatus === "pending" ? status : handoffStatus, handoffStatus, roundProductionReady, department: role };
      });
    })
    .filter((order) => history ? ["collected","received"].includes(order.handoffStatus) : !["collected","received"].includes(order.handoffStatus));
}

// Live queues show the longest-waiting ticket first; history keeps newest first.
const byService = (orders, history) => history ? orders : [...orders].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

function Chef({ data, refresh, user, logout, toast }) {
  const [page, setPage] = useState("overview");
  const active = productionOrders(data, "chef");
  const history = productionOrders(data, "chef", true);
  const waiting = active.filter((order) => order.status === "new"), collectable = active.filter((order) => order.status === "ready");
  const notices = [
    waiting.length && { title: `${waiting.length} new order${waiting.length === 1 ? "" : "s"}`, detail: "Waiting to be started", page: waiting.some((o) => o.orderType !== "parcel") ? "kitchen" : "parcels" },
    collectable.length && { title: `${collectable.length} ready to collect`, detail: "Prepared and awaiting handoff", page: "ready" },
  ].filter(Boolean);
  const navBadges = {
    kitchen: active.filter((order) => order.orderType !== "parcel").length,
    parcels: active.filter((order) => order.orderType === "parcel").length,
  };
  const orders =
    page === "parcels"
      ? active.filter((o) => o.orderType === "parcel")
      : page === "kitchen"
        ? active.filter((o) => o.orderType !== "parcel")
        : active;
  const shown =
    page === "preparation-history" ? history : page === "ready" ? orders.filter((o) => o.status === "ready") : orders;
  if (page === "overview") return <Shell role="chef" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}><StationDashboard role="chef" data={data} user={user} setPage={setPage} tickets={active}/></Shell>;
  /* Temporarily disabled; retain the Chef attendance screen for later.
  if (page === "attendance")
    return (
      <Shell
        role="chef"
        user={user}
        page={page}
        setPage={setPage}
        logout={logout}
        navBadges={navBadges} notices={notices}
      >
        <AttendancePanel user={user} toast={toast} />
      </Shell>
    );
  */
  if (page === "team")
    return (
      <Shell
        role="chef"
        user={user}
        page={page}
        setPage={setPage}
        logout={logout}
        navBadges={navBadges} notices={notices}
      >
        <ChefManagement
          data={data}
          refresh={refresh}
          user={user}
          toast={toast}
        />
      </Shell>
    );
  if (page === "stock-booking")
    return <Shell role="chef" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}><ChefStockBooking data={data} refresh={refresh} user={user} toast={toast}/></Shell>;
  if (page === "dishes")
    return (
      <Shell role="chef" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}>
        <ChefDishes data={data} refresh={refresh} toast={toast} />
      </Shell>
    );
  async function status(id, next, batchNo) {
    await api(`/orders/${id}/items/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: next, batchNo }),
    });
    refresh();
    toast(`Order #${id} marked ${next}`);
  }
  async function collect(id, batchNo) {
    try {
      await api(`/orders/${id}/batches/${batchNo}/handoff`, {
        method: "PATCH",
        body: JSON.stringify({ status: "collected" }),
      });
      await refresh();
      toast(`Round ${batchNo} of order #${id} collected from the kitchen`);
    } catch (error) {
      toast(error.message, "error");
    }
  }
  return (
    <Shell
      role="chef"
      user={user}
      page={page}
      setPage={setPage}
      logout={logout}
      navBadges={navBadges} notices={notices}
    >
      <PageHead
        kicker="LIVE KITCHEN DISPLAY"
        title={
          page === "preparation-history" ? "Preparation History" : page === "ready"
            ? "Ready to Serve"
            : page === "parcels"
              ? "Parcel Queue"
              : "Table Orders"
        }
        sub={`${orders.length} active orders · live socket tracking enabled.`}
      />
      <div className="kitchen-summary">
        <span>
          <i className="new" />
          <b>{orders.filter((o) => o.status === "new").length}</b> New
        </span>
        <span>
          <i className="preparing" />
          <b>{orders.filter((o) => o.status === "preparing").length}</b>{" "}
          Preparing
        </span>
        <span>
          <i className="ready" />
          <b>{orders.filter((o) => o.status === "ready").length}</b> Ready
        </span>
      </div>
      <div className="kitchen-grid">
        {byService(shown, page === "preparation-history").map((o) => (
          <KitchenTicket key={o.batchKey} order={o} data={data} status={status} collect={collect} refresh={refresh} toast={toast} />
        ))}
      </div>
      {!shown.length && (
        <div className="empty-state">
          <CheckCircle2 />
          <h3>Kitchen is clear</h3>
          <p>No orders in this queue right now.</p>
        </div>
      )}
    </Shell>
  );
}

function ChefStockBooking({ data, refresh, user, toast }) {
  const [query,setQuery]=useState(""),[booking,setBooking]=useState(null), inventory=data.inventory||[], requests=data.stockRequests||[], activeRequests=requests.filter((request)=>request.status!=="resolved"), low=inventory.filter((item)=>item.quantity<=item.min), visible=inventory.filter((item)=>`${item.name} ${item.category}`.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>(a.quantity/a.min||0)-(b.quantity/b.min||0));
  return <>
    <PageHead kicker="KITCHEN PROCUREMENT" title="Book Kitchen Stock" sub="Request ingredients before they finish. Admin receives the request immediately."/>
    <div className="stats chef-stock-stats"><Stat icon={AlertTriangle} label="Low / finished" value={low.length} note="Needs kitchen attention" tone="warning"/><Stat icon={Bell} label="Active requests" value={activeRequests.length} note="Pending or ordered by Admin"/><Stat icon={Boxes} label="Ingredients" value={inventory.length} note="Available stock records"/></div>
    {low.length?<section className="chef-low-alert"><AlertTriangle/><div><b>{low.length} ingredient{low.length===1?" is":"s are"} at or below minimum</b><small>Book these items now to avoid interrupting kitchen service.</small></div></section>:null}
    <div className="chef-stock-toolbar"><label><Search/><input value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="Search ingredient or category"/></label><span>{visible.length} stock items</span></div>
    <div className="chef-stock-grid">{visible.map((item)=>{const request=activeRequests.find((entry)=>entry.inventoryId===item.id),ratio=item.min?item.quantity/item.min:2,status=item.quantity===0?"Finished":ratio<=1?"Low":"Available";return <article className={ratio<=1?"low":""} key={item.id}><header><span>{item.category||"Kitchen"}</span><em>{status}</em></header><h2>{item.name}</h2><div className="chef-stock-level"><b>{item.quantity}</b><span>{item.unit}<small>Minimum {item.min} {item.unit}</small></span></div><div className="stock-meter"><i style={{width:`${Math.min(100,ratio*50)}%`}}/></div>{request?<div className={`chef-request-state ${request.status}`}><Bell/><span><b>{request.status}</b><small>{request.requestedQuantity} {item.unit} requested by {request.requestedBy}</small></span></div>:<button className="primary wide" onClick={()=>setBooking(item)}><ShoppingCart/>Book this stock</button>}</article>})}</div>
    {!visible.length?<div className="empty-state"><Search/><h3>No ingredients found</h3></div>:null}
    {booking?<ChefStockRequestModal item={booking} user={user} close={()=>setBooking(null)} refresh={refresh} toast={toast}/>:null}
  </>;
}

function ChefStockRequestModal({ item,user,close,refresh,toast }) {
  const suggested=Math.max(item.min*2-item.quantity,item.min||1),[quantity,setQuantity]=useState(String(suggested)),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function submit(event){event.preventDefault();setBusy(true);setError("");try{await api("/stock-requests",{method:"POST",body:JSON.stringify({inventoryId:item.id,requestedQuantity:Number(quantity),note,requestedBy:user.name})});await refresh();toast(`${item.name} stock request sent to Admin`);close()}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <Modal close={close} hideClose={busy}><div className="master-action-icon"><ShoppingCart/></div><span className="eyebrow">STOCK BOOKING</span><h2>Request {item.name}</h2><p>Current stock is <b>{item.quantity} {item.unit}</b>; the minimum level is <b>{item.min} {item.unit}</b>. Admin will receive this request immediately.</p><form className="modal-form" onSubmit={submit}><label>QUANTITY REQUIRED<input type="number" min="0.01" step="0.01" value={quantity} onChange={(event)=>setQuantity(event.target.value)} required/></label><label>NOTE / REASON<textarea value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Needed for tomorrow's service, supplier preference…"/></label>{error?<div className="form-error">{error}</div>:null}<div className="master-action-buttons"><button type="button" onClick={close} disabled={busy}>Cancel</button><button className="primary" disabled={busy||Number(quantity)<=0}>{busy?"Sending…":"Send request to Admin"}</button></div></form></Modal>;
}

function Juicer({ data, refresh, user, logout, toast }) {
  const [page, setPage] = useState("overview");
  const active = productionOrders(data, "juicer");
  const history = productionOrders(data, "juicer", true);
  const waiting = active.filter((order) => order.status === "new"), collectable = active.filter((order) => order.status === "ready");
  const notices = [
    waiting.length && { title: `${waiting.length} new juice order${waiting.length === 1 ? "" : "s"}`, detail: "Waiting to be started", page: waiting.some((o) => o.orderType !== "parcel") ? "queue" : "parcel-queue" },
    collectable.length && { title: `${collectable.length} ready to collect`, detail: "Prepared and awaiting handoff", page: "ready" },
  ].filter(Boolean);
  const navBadges = {
    queue: active.filter((order) => order.orderType !== "parcel").length,
    "parcel-queue": active.filter((order) => order.orderType === "parcel").length,
  };
  if (page === "overview") return <Shell role="juicer" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}><StationDashboard role="juicer" data={data} user={user} setPage={setPage} tickets={active}/></Shell>;
  // Temporarily disabled; retain the Juicer attendance screen for later:
  // if (page === "attendance") return <Shell role="juicer" user={user} page={page} setPage={setPage} logout={logout}><AttendancePanel user={user} toast={toast}/></Shell>;
  if (page === "juices") return <Shell role="juicer" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}><ChefDishes data={{...data,menu:data.menu.filter(item=>isJuiceItem(item))}} refresh={refresh} toast={toast} juicer/></Shell>;
  const orders = page === "preparation-history" ? history : page === "ready"
    ? active.filter(order => order.status === "ready")
    : page === "parcel-queue"
      ? active.filter(order => order.orderType === "parcel")
      : active.filter(order => order.orderType !== "parcel");
  async function status(id, next, batchNo) {
    await api(`/orders/${id}/items/status`, { method: "PATCH", body: JSON.stringify({ status: next, batchNo }) });
    await refresh();
    toast(`Juice order #${id} marked ${next}`);
  }
  return <Shell role="juicer" user={user} page={page} setPage={setPage} logout={logout} navBadges={navBadges} notices={notices}>
    <PageHead kicker="LIVE JUICE STATION" title={page === "preparation-history" ? "Preparation History" : page === "ready" ? "Ready Juices" : page === "parcel-queue" ? "Parcel Queue" : "Table Orders"} sub={`${orders.length} live juice tickets · tracked separately for tables and parcels.`}/>
    <div className="kitchen-summary"><span><i className="new"/><b>{active.filter(o=>o.status==="new").length}</b> New</span><span><i className="preparing"/><b>{active.filter(o=>o.status==="preparing").length}</b> Preparing</span><span><i className="ready"/><b>{active.filter(o=>o.status==="ready").length}</b> Ready</span></div>
    <div className="kitchen-grid">{byService(orders, page === "preparation-history").map(order=><KitchenTicket key={order.batchKey} order={order} data={data} status={status} departmentLabel="juice items" refresh={refresh} toast={toast}/>)}</div>
    {!orders.length?<div className="empty-state"><CupSoda/><h3>Juice station is clear</h3><p>No juice items in this queue right now.</p></div>:null}
  </Shell>;
}
function ChefDishes({ data, refresh, toast, juicer = false }) {
  const [query, setQuery] = useState("");
  const dishes = data.menu.filter((item) => !item.isCombo && (juicer ? isJuiceItem(item) : !isJuiceItem(item)) && item.name.toLowerCase().includes(query.toLowerCase()));
  // Combos are kitchen-controlled too: a completed combo is hidden from the Waiter's ordering screen.
  const combos = juicer ? [] : liveMenu(data.menu).filter((item) => item.isCombo && item.name.toLowerCase().includes(query.toLowerCase()));
  const card = (item) => <article className={`chef-dish-card ${item.available ? "available" : "completed"}`} key={item.id}>
      <div className="chef-dish-visual">{item.imageUrl ? <img src={item.imageUrl} alt=""/> : <span>{item.icon}</span>}</div>
      <div><small>{item.category}</small><h3>{item.name}</h3><p>{item.isCombo ? (item.components || []).map((c) => `${c.quantity}× ${c.name}`).join(" + ") : item.description || "Kitchen menu item"}</p></div>
      <Status status={item.available ? "available" : "completed"}/>
      {item.available ? <button className="secondary" onClick={() => setAvailability(item, false)}><CheckCircle2 size={15}/> Mark completed</button> : <button className="primary" onClick={() => setAvailability(item, true)}>Make available</button>}
    </article>;
  async function setAvailability(item, available) {
    await api(`/menu/${item.id}/availability`, { method: "PATCH", body: JSON.stringify({ available }) });
    await refresh();
    toast(`${item.name} marked ${available ? "available" : "completed / unavailable"}`);
  }
  return <>
    <PageHead kicker={juicer?"JUICE MENU CONTROL":"KITCHEN MENU CONTROL"} title={juicer?"Juices":"Dishes"} sub={`Mark a completed or sold-out ${juicer?"juice":"dish"} unavailable. Admin and Waiter ordering screens update automatically.`} />
    <div className="dish-control-toolbar"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search dishes…"/><span><b>{dishes.filter((item) => item.available).length}</b> available · <b>{dishes.filter((item) => !item.available).length}</b> completed</span></div>
    <div className="chef-dish-grid">{dishes.map(card)}</div>
    {!dishes.length ? <div className="empty-state"><UtensilsCrossed/><h3>No dishes found</h3></div> : null}
    {combos.length ? <><h2 className="chef-combo-heading">Combo offers <small>{combos.filter((item) => item.available).length} available · {combos.filter((item) => !item.available).length} completed · completed combos are hidden from the Waiter</small></h2>
    <div className="chef-dish-grid">{combos.map(card)}</div></> : null}
  </>;
}
function ChefManagement({ data, refresh, user, toast }) {
  const [editor, setEditor] = useState(null),
    [juicer, setJuicer] = useState(undefined),
    [juicerEditor, setJuicerEditor] = useState(false),
    staff = (data.kitchenStaff || []).filter(x=>x.approvalStatus==="approved"||!x.approvalStatus);
  const loadJuicer = useCallback(() => api("/juicer-login").then(setJuicer).catch((error) => toast(error.message, "error")), [toast]);
  useEffect(() => { loadJuicer(); }, [loadJuicer]);
  async function remove(id) {
    if (!(await confirmAction({title:`Remove ${staff.find((member) => member.id === id)?.name || "this team member"}?`,message:"They will no longer appear in the kitchen team.",confirmLabel:"Remove"}))) return;
    try {
      await api(`/kitchen-staff/${id}`, { method: "DELETE" });
      await refresh();
      toast("Chef removed");
    } catch (e) {
      toast(e.message, "error");
    }
  }
  return (
    <>
      <PageHead
        kicker="HEAD CHEF CONTROL"
        title="Chef Management"
        sub="Submit kitchen staff requests for Admin approval."
        action={<div className="page-actions"><button className="secondary" disabled={!!juicer} onClick={() => setJuicerEditor(true)}><CupSoda size={15}/> {juicer ? "Juicer login created" : "Create Juicer login"}</button><button className="primary" onClick={() => setEditor({})}><Plus size={15}/> Add chef</button></div>}
      />
      <section className="panel juicer-account-panel">
        <div><span className="eyebrow">JUICE STATION ACCESS</span><h3>{juicer ? juicer.name : "No Juicer login yet"}</h3><p>{juicer ? `${juicer.approvalStatus === "pending" ? "Pending Admin approval" : juicer.approvalStatus === "rejected" ? "Rejected by Admin" : juicer.active ? "Active" : "Disabled by Admin"}` : "Create the company’s single Juicer PIN. Admin can edit or disable it from Staff Management."}</p></div>
        <Status status={juicer ? (juicer.approvalStatus === "pending" ? "Pending Approval" : juicer.active ? "active" : "inactive") : "not created"}/>
      </section>
      <StaffRequests requests={data.staffRequests||[]} refresh={refresh} toast={toast}/>
      <div className="stats">
        <Stat
          icon={ChefHat}
          label="Kitchen Team"
          value={staff.length}
          note="Managed by Head Chef"
        />
        <Stat
          icon={CheckCircle2}
          label="Active Chefs"
          value={staff.filter((x) => x.active).length}
          note="Currently employed"
        />
        <Stat icon={Users} label="Linked Chef Logins" value={staff.filter(x=>x.userId).length} note="Managed by Admin" />
      </div>
      <div className="kitchen-team-grid">
        {staff.map((member) => <KitchenMemberCard key={member.id} member={member} />)}
      </div>
      {!staff.length && (
        <div className="empty-state panel">
          <ChefHat />
          <h3>No chefs added yet</h3>
          <p>Add the kitchen team from this Head Chef account.</p>
        </div>
      )}
      {editor && (
        <KitchenStaffEditor
          member={editor.id ? editor : null}
          user={user}
          close={() => setEditor(null)}
          refresh={refresh}
          toast={toast}
        />
      )}
      {juicerEditor && !juicer ? <JuicerLoginEditor close={() => setJuicerEditor(false)} done={async()=>{setJuicerEditor(false);await loadJuicer();await refresh()}} toast={toast}/> : null}
    </>
  );
}
function JuicerLoginEditor({ close, done, toast }) {
  const [form,setForm]=useState({name:"",phone:"",payType:"monthly",payRate:0}),[busy,setBusy]=useState(false);
  async function save(event){event.preventDefault();setBusy(true);try{const result=await api("/juicer-login",{method:"POST",body:JSON.stringify(form)});toast(result.message);await done()}catch(error){toast(error.message, "error")}finally{setBusy(false)}}
  return <Modal close={close}><span className="eyebrow">JUICE STATION LOGIN</span><h2>Create Juicer login</h2><p>Admin approval is required before this account can sign in.</p><form className="modal-form" onSubmit={save}><label>Full name<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><div className="database-preview"><Settings size={17}/><span>Login PIN</span><code>Available to Admin after approval</code></div><div className="form-grid"><label>Phone<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>Salary basis<select value={form.payType} onChange={e=>setForm({...form,payType:e.target.value})}><option value="daily">Daily</option><option value="monthly">Monthly</option></select></label><label>Salary amount<input type="number" min="0" value={form.payRate} onChange={e=>setForm({...form,payRate:e.target.value})}/></label></div><button className="primary wide" disabled={busy||!form.name.trim()}>{busy?"Creating…":"Create Juicer login"}</button></form></Modal>;
}
function KitchenStaffEditor({ member, user, close, refresh, toast }) {
  const [saving, setSaving] = useState(false), saveLock = useRef(false);
  const [form, setForm] = useState({
      name: member?.name || "",
      designation: member?.designation || "Chef",
      phone: member?.phone || "",
      specialization: member?.specialization || "",
      payType: member?.payType || "monthly",
      payRate: member?.payRate || 0,
      joinedOn: member?.joinedOn ? String(member.joinedOn).slice(0, 10) : "",
      notes: member?.notes || "",
      active: member?.active ?? true,
      createdBy: user?.name || "Admin",
    }),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true; setSaving(true);
    setError("");
    try {
      await api(member ? `/kitchen-staff/${member.id}` : "/kitchen-staff", {
        method: member ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      await refresh();
      toast(member ? "Chef updated" : user?.role === "chef" ? "Staff request submitted successfully. Waiting for admin approval." : "Chef added");
      close();
    } catch (e) {
      setError(e.message);
    } finally { saveLock.current = false; setSaving(false); }
  }
  return (
    <Modal close={close}>
      <span className="eyebrow">KITCHEN TEAM</span>
      <h2>{member ? "Edit chef" : "Add a chef"}</h2>
      <p>Chef-submitted staff receive a separate Chef login after Admin approval. The Admin can access the PIN in Staff Accounts.</p>
      <form className="modal-form" onSubmit={save}>
        <label>
          Full name
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            Designation
            <input
              required
              value={form.designation}
              onChange={(e) =>
                setForm({ ...form, designation: e.target.value })
              }
            />
          </label>
          <label>
            Phone
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <label>
            Specialization
            <input
              value={form.specialization}
              onChange={(e) =>
                setForm({ ...form, specialization: e.target.value })
              }
            />
          </label>
          <label>
            Joining date
            <input
              type="date"
              value={form.joinedOn}
              onChange={(e) => setForm({ ...form, joinedOn: e.target.value })}
            />
          </label>
          <label className="choice-field">
            Pay type
            <div className="theme-choice-grid pay-choices">
              {[['daily','Daily'],['monthly','Monthly']].map(([value,label])=><button type="button" key={value} className={form.payType===value?'selected':''} onClick={()=>setForm({...form,payType:value})}>{label}</button>)}
            </div>
          </label>
          <label>
            {form.payType === "daily" ? "Daily salary amount" : "Monthly salary amount"}
            <input
              type="number"
              min="0"
              value={form.payRate}
              onChange={(e) => setForm({ ...form, payRate: e.target.value })}
            />
          </label>
        </div>
        <label>
          Notes
          <textarea
            rows="3"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {member && <label className="toggle-field"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active kitchen employee</label>}
        {error && <div className="form-error">{error}</div>}
        <button className="primary wide" disabled={saving}>
          {saving ? "Saving…" : member ? "Save changes" : "Add chef"}
        </button>
      </form>
    </Modal>
  );
}
function KitchenTicket({ order, data, status, collect, departmentLabel = "food items", refresh, toast }) {
  const table = data.tables.find((t) => t.id === order.tableId),
    isParcel = order.orderType === "parcel",
    [expanded, setExpanded] = useState(false),
    [busyItemId, setBusyItemId] = useState(null),
    actionLock = useRef(false), now = useNow(), waited = Math.max(0, Math.floor((now - new Date(order.createdAt)) / 60000)),
    live = ["new", "preparing"].includes(order.status), urgency = !live ? "" : waited >= 20 ? "late" : waited >= 10 ? "due" : "",
    nextStep = order.status === "new" ? ["preparing", "Start preparing"] : order.status === "preparing" ? ["ready", "Mark ready"] : order.productionStatus === "ready" && order.handoffStatus === "pending" ? ["collected", "Mark collected"] : null,
    [actionBusy, setActionBusy] = useState(false), [actionError, setActionError] = useState("");
  async function advance(next, menuId) {
    if(actionLock.current)return;actionLock.current=true;setActionBusy(true);setActionError("");
    try {await api(next === "collected" ? `/orders/${order.id}/batches/${order.batchNo}/handoff` : `/orders/${order.id}/items/status`, {method:"PATCH",body:JSON.stringify({status:next,batchNo:order.batchNo,...(menuId ? {menuId}: {})})});await refresh();toast(next === "collected" ? "Items collected" : `Items marked ${next}`);}catch(error){setActionError(error.message)}finally{actionLock.current=false;setActionBusy(false)}
  }

  async function markUnavailable(menuItem, item) {
    if (!menuItem?.id) return;
    setBusyItemId(menuItem.id);
    try {
      await api(`/orders/${order.id}/items/${menuItem.id}/unavailable`, {
        method: "POST",
        body: JSON.stringify({ batchNo: order.batchNo }),
      });
      if (refresh) await refresh();
      if (toast) toast(`${menuItem.name} marked Out of Stock · Waiter notified`);
    } catch (err) {
      try {
        await api(`/menu/${menuItem.id}/availability`, {
          method: "PATCH",
          body: JSON.stringify({ available: false }),
        });
        if (refresh) await refresh();
        if (toast) toast(`${menuItem.name} marked Out of Stock`);
      } catch (e2) {
        if (toast) toast(e2.message || err.message, "error");
      }
    } finally {
      setBusyItemId(null);
    }
  }

  return (
    <>
      <article className={`kds-ticket ${order.status} ${urgency} ${isParcel ? "parcel" : ""}`}>
        <button type="button" className={`chef-order-summary ${order.status} ${isParcel ? "parcel" : ""}`} onClick={() => setExpanded(true)}>
          <span className="chef-summary-table">{isParcel ? "PARCEL" : "TABLE"}<b>{isParcel ? `#${billNumber(order)}` : table?.number}</b></span>
          <span className="kds-who">{isParcel ? <strong className="kds-parcel-name">{order.guestName}</strong> : null}<b>Bill #{billNumber(order)} · Round {order.batchNo}</b>{isParcel ? null : <small>{order.guestName} · {order.guestCount||1} guest{(order.guestCount||1)===1?"":"s"}</small>}</span>
          <span className="kds-timer"><Clock3 size={15}/>{waited < 1 ? "Now" : `${waited} min`}{urgency === "late" ? <em>Late</em> : null}</span>
          <Status status={order.status}/>
        </button>
        <ul className="kds-items">{order.items.map((line, index) => {
          const dish = data.menu.find((m) => m.id === line.menuId);
          return <li key={`${line.menuId}-${index}`} className={line.itemStatus || "new"}><b>{line.qty}</b><span>{dish?.name || "Menu item"}<PortionTag portion={line.portion}/>{line.takeaway ? <em className="parcel-tag">PARCEL</em> : null}<ComboContents line={line} dish={dish}/>{line.note ? <small className="kds-note">{line.note}</small> : null}</span>{line.itemStatus === "ready" ? <CheckCircle2 size={18} aria-label="Ready"/> : null}</li>;
        })}</ul>
        {actionError && !expanded ? <p className="form-error" role="alert">{actionError}</p> : null}
        <footer>{nextStep ? <button type="button" className={`kds-action ${nextStep[0]}`} disabled={actionBusy} aria-label={`${nextStep[1]}: order ${order.id} round ${order.batchNo}`} onClick={() => advance(nextStep[0])}>{actionBusy ? "Updating…" : nextStep[1]}</button> : null}<button type="button" className="kds-details" aria-label={`Open details for order ${order.id} round ${order.batchNo}`} onClick={() => setExpanded(true)}>Details</button></footer>
      </article>
      {expanded ? (
        <Modal close={() => setExpanded(false)} closeLeft className="chef-ticket-modal">
          <div className="chef-detail-head">
            <span className={isParcel ? "parcel-label" : "chef-table-number"}>{isParcel ? "PARCEL ORDER" : <>TABLE <b>{table?.number}</b></>}</span>
            <div><small>ORDER / KITCHEN ROUND</small><h2>#{billNumber(order)} · {order.batchNo}</h2></div>
            <div><small>ELAPSED TIME</small><b><Clock3 size={14}/>{elapsed(order.createdAt)}</b></div>
            <Status status={order.status}/>
          </div>
          {isParcel ? <div className="chef-parcel-customer"><small>CUSTOMER</small><b>{order.guestName || "Parcel customer"}</b></div> : null}
          <div className="chef-detail-meta"><span>{isParcel ? `Parcel · Bill #${billNumber(order)}` : `Taken by ${order.waiter}`}</span><span>{order.items.reduce((sum,item)=>sum+item.qty,0)} {departmentLabel}</span></div>
          <div className="ticket-items chef-detail-items">
            <div className="chef-food-columns" aria-hidden="true">
              <span>Food item</span>
              <span>Quantity</span>
              <span>Stock action</span>
            </div>
            {(() => {
              const consolidatedItems = [];
              for (const it of order.items) {
                const found = consolidatedItems.find((x) => sameOrderLine(x, it));
                if (found) {
                  found.qty = (Number(found.qty) || 0) + (Number(it.qty) || 0);
                  if (it.note && !found.note?.includes(it.note)) {
                    found.note = found.note ? `${found.note} · ${it.note}` : it.note;
                  }
                } else {
                  consolidatedItems.push({ ...it, qty: Number(it.qty) || 0 });
                }
              }
              return consolidatedItems.map((i, index) => {
                const m = data.menu.find((x) => x.id === i.menuId);
                const isNewOrder = (order.status || "new") === "new";
                const isNewItem = (i.itemStatus || "new") === "new";
                const isNew = isNewOrder && isNewItem;
                const isUnavailable = isNew && (!m?.available || i.note?.includes("[NOT AVAILABLE]"));
                const canMarkUnavailable = isNew;
                return <div className={`chef-food-line ${isUnavailable ? "dish-out" : ""}`} key={`${i.menuId}-${index}`}>
                  <span className="chef-food-name">
                    {m?.name}<PortionTag portion={i.portion}/>{i.takeaway ? <em className="parcel-tag">PARCEL</em> : null}
                    {m?.isCombo ? <><ComboContents line={i} dish={m}/>{i.note ? <small>{i.note}</small> : null}</> : <small>{i.note}</small>}
                  </span>
                  <strong className="chef-food-quantity"><small>QTY</small>{i.qty}</strong>
                  {canMarkUnavailable ? (
                    m?.available ? (
                      <button
                        type="button"
                        className="chef-item-unavailable-btn"
                        disabled={busyItemId === i.menuId}
                        onClick={() => markUnavailable(m, i)}
                        title={`Mark ${m?.name} out of stock & notify waiter`}
                      >
                        {busyItemId === i.menuId ? "Updating…" : "Not Available"}
                      </button>
                    ) : (
                      <span className="chef-item-unavailable-badge">
                        Out of Stock
                      </span>
                    )
                  ) : (
                    <span className="chef-item-status-badge">
                      {["collected","received"].includes(i.handoffStatus) ? "Collected" : i.itemStatus || "new"}
                    </span>
                  )}
                  {!["collected","received"].includes(i.handoffStatus) && !["completed","billing_requested","served"].includes(order.sourceStatus) ? <button className="secondary" disabled={actionBusy} onClick={()=>advance((i.itemStatus||"new")==="new"?"preparing":i.itemStatus==="preparing"?"ready":"collected",i.menuId)}>{(i.itemStatus||"new")==="new"?"Start preparing":i.itemStatus==="preparing"?"Ready to collect":"Mark as Collected"}</button> : null}
                </div>;
              });
            })()}
          </div>
          {actionError && <p className="form-error" role="alert">{actionError}</p>}
          {order.status === "new" ? <button className="primary wide" disabled={actionBusy} onClick={() => advance("preparing")}>Start preparing <ArrowRight size={15}/></button> : null}
          {order.status === "preparing" ? <button className="ready-btn wide" disabled={actionBusy} onClick={() => advance("ready")}><CheckCircle2 size={16}/> Mark ready for {isParcel?"Admin":"service"}</button> : null}
          {order.productionStatus === "ready" && order.handoffStatus === "pending" ? <button className="ready-btn wide" disabled={actionBusy} onClick={() => advance("collected")}><Package size={16}/> Mark all as Collected</button> : null}
          {["collected","received"].includes(order.handoffStatus) ? <div className="parcel-done"><CheckCircle2 size={16}/> Collected · {isParcel ? "Admin handles customer delivery" : "table receipt is confirmed by the waiter"}</div> : null}
        </Modal>
      ) : null}
    </>
  );
}
