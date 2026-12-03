'use client';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import { Plus, Send, Square, Trash2, Pencil, Copy, RefreshCw, Sun, Moon, Menu, Check, X, Sparkles, Paperclip, ImagePlus, FileText, FileDown } from 'lucide-react';
import { Chat, Msg, listChats, saveChat, removeChat, clearChats } from '@/lib/db';

const WELCOME = "Kung natuklasan mo to'ng website ko atin-atin na lang yun";
const PROMPTS = [
  'Explain how computer networks work, like I am a first-year student',
  'Write a Python function that removes duplicates from a list, with comments',
  'Summarize the causes of the 1986 EDSA Revolution',
  'Translate "Magandang umaga, kumusta ka?" into English and Japanese',
];
const OK_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGES = 4;
const MAX_RAW = 15 * 1024 * 1024;
const uid = () => crypto.randomUUID();
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Resize to max 1600px and re-encode as JPEG so stored history and requests stay small.
async function toDataUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

// Free fallback: reads text in images, in the browser. It does not understand picture content.
async function runOcr(imgs: string[]): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const w = await createWorker('eng');
  try {
    const out: string[] = [];
    for (const u of imgs) { const { data } = await w.recognize(u); out.push(data.text.trim().slice(0, 4000)); }
    return imgs.length > 1 ? out.map((t, i) => `Image ${i + 1}: ${t || '(no text)'}`).join('\n\n') : out[0];
  } finally { await w.terminate(); }
}

const apiText = (m: Msg) => {
  if (m.role !== 'user' || !m.images?.length || m.ocr === undefined) return m.content;
  return m.ocr
    ? `${m.content}\n\n[Text read from the attached image by OCR. The image itself cannot be seen:\n${m.ocr}]`
    : `${m.content}\n\n[An image was attached, but no readable text was found in it, and the image itself cannot be seen.]`;
};

function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--panel)" stroke="var(--line)" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="var(--accent)" strokeWidth="2" />
      <path d="M16 9l2.2 4.8L23 16l-4.8 2.2L16 23l-2.2-4.8L9 16l4.8-2.2z" fill="var(--fg)" />
    </svg>
  );
}

function Pre({ children }: { children?: React.ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [ok, setOk] = useState(false);
  return (
    <div className="relative">
      <button className="absolute right-2 top-2 rounded-md bg-white/10 px-2 py-1 text-xs text-white hover:bg-white/20"
        onClick={() => { navigator.clipboard.writeText(ref.current?.innerText || ''); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? 'Copied' : 'Copy'}</button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

export default function Home() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState<{ id: string; url: string }[]>([]);
  const [vision, setVision] = useState(false);
  const [mode, setMode] = useState<'chat' | 'image' | 'video'>('chat');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState('');
  const [dark, setDark] = useState(true);
  const [welcome, setWelcome] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const ctl = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const active = chats.find((c) => c.id === activeId) || null;

  useEffect(() => {
    const t = localStorage.getItem('theme');
    if (t) setDark(t === 'dark');
    listChats().then((l) => { setChats(l); if (l[0]) setActiveId(l[0].id); }).catch(() => setErr('Could not open browser storage. History will not be saved.'));
    fetch('/api/config').then((r) => r.json()).then((d) => setVision(!!d.vision)).catch(() => {});
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [active?.messages.length, busy]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setWelcome(false); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const persist = (c: Chat) => {
    setChats((p) => [c, ...p.filter((x) => x.id !== c.id)].sort((a, b) => b.updated - a.updated));
    saveChat(c).catch(() => {});
  };

  const addFiles = async (list: File[]) => {
    if (!list.length) return;
    const bad = list.filter((f) => !OK_TYPES.includes(f.type) || f.size > MAX_RAW);
    if (bad.length) setErr('Only PNG, JPG, JPEG and WEBP images up to 15 MB are supported.');
    let ok = list.filter((f) => !bad.includes(f));
    const room = MAX_IMAGES - files.length;
    if (ok.length > room) { setErr(`You can attach up to ${MAX_IMAGES} images.`); ok = ok.slice(0, Math.max(room, 0)); }
    try {
      const urls = await Promise.all(ok.map(toDataUrl));
      setFiles((p) => [...p, ...urls.map((url) => ({ id: uid(), url }))]);
    } catch { setErr('Could not read that image. Try a different file.'); }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const f = Array.from(e.clipboardData.files).filter((x) => x.type.startsWith('image/'));
    if (f.length) { e.preventDefault(); addFiles(f); }
  };

  const post = async (url: string, body: any): Promise<string> => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.current!.signal, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    return d.content;
  };

  const send = async (text: string, base?: Msg[], imgs: string[] = [], knownOcr?: string) => {
    text = text.trim();
    if ((!text && !imgs.length) || busy) return;
    setErr('');
    const history = base ?? active?.messages ?? [];
    const question = text || (docFile ? 'Analyze and summarize this document.' : (vision ? 'Describe this image.' : 'Read and explain the text in this image.'));
    const user: Msg = { id: uid(), role: 'user', content: question, ts: Date.now(), images: imgs.length ? imgs : undefined, ocr: knownOcr };
    let chat: Chat = active
      ? { ...active, messages: [...history, user], updated: Date.now() }
      : { id: uid(), title: question.slice(0, 40), messages: [user], updated: Date.now() };
    persist(chat); setActiveId(chat.id); setInput(''); setFiles([]); setBusy(true);
    ctl.current = new AbortController();
    try {
      let reply: string;
      if (docFile) {
        setStatus('Reading and analyzing your document...');
        const form = new FormData(); form.append('file', docFile); form.append('question', question);
        const res = await fetch('/api/document', { method: 'POST', body: form, signal: ctl.current!.signal });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Document analysis failed (${res.status})`);
        reply = data.content;
        setDocFile(null);
      } else if (mode === 'image') {
        setStatus('Generating image with Nano Banana...');
        const res = await fetch('/api/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: question }), signal: ctl.current!.signal });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || 'Image generation failed.');
        reply = `![Generated image](${data.url})`;
      } else if (mode === 'video') {
        setStatus('Generating video... this can take a few minutes.');
        const res = await fetch('/api/video', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: question }), signal: ctl.current!.signal });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || 'Video generation failed.');
        reply = `[Open generated video](${data.url})`;
      } else if (imgs.length && vision) {
        setStatus('Looking at the image...');
        reply = await post('/api/vision', { messages: chat.messages.map((m) => ({ role: m.role, content: m.content })), images: imgs });
      } else {
        if (imgs.length && user.ocr === undefined) {
          setStatus('Reading text from the image...');
          user.ocr = await runOcr(imgs);
          if (ctl.current?.signal.aborted) return;
          chat = { ...chat, messages: [...history, user] };
          persist(chat);
        }
        setStatus('');
        reply = await post('/api/chat', { messages: chat.messages.map((m) => ({ role: m.role, content: apiText(m) })) });
      }
      chat = { ...chat, messages: [...chat.messages, { id: uid(), role: 'assistant', content: reply, ts: Date.now() }], updated: Date.now() };
      persist(chat);
    } catch (e: any) {
      if (e?.name !== 'AbortError') setErr(e?.message || 'Something went wrong.');
    } finally { setBusy(false); setStatus(''); ctl.current = null; }
  };

  const exportFile = async (content: string, format: 'pdf' | 'docx' | 'xlsx') => {
    try {
      setErr('');
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, format, title: 'ai-ni-ralph-output' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ai-ni-ralph-output.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErr(e?.message || 'Could not export this response.');
    }
  };

  const regenerate = () => {
    if (!active) return;
    const m = active.messages;
    const trimmed = m[m.length - 1]?.role === 'assistant' ? m.slice(0, -1) : m;
    const u = trimmed[trimmed.length - 1];
    if (u?.role === 'user') send(u.content, trimmed.slice(0, -1), u.images || [], u.ocr);
  };
  const copy = (id: string, text: string) => { navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(''), 1500); };
  const newChat = () => { setActiveId(null); setErr(''); setFiles([]); setDocFile(null); setMode('chat'); setNavOpen(false); };
  const del = (id: string) => { removeChat(id).catch(() => {}); setChats((p) => p.filter((c) => c.id !== id)); if (activeId === id) setActiveId(null); };
  const clearAll = () => { if (confirm('Delete all conversations? This cannot be undone.')) { clearChats().catch(() => {}); setChats([]); setActiveId(null); } };
  const rename = (c: Chat, title: string) => { setRenaming(null); if (title.trim()) persist({ ...c, title: title.trim(), updated: c.updated }); };
  const canSend = !!input.trim() || files.length > 0 || !!docFile;

  return (
    <div className="flex h-dvh overflow-hidden"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(Array.from(e.dataTransfer.files)); }}>
      {navOpen && <div className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={() => setNavOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-[18rem] max-w-[85vw] flex-col border-r border-line bg-panel transition-transform md:static md:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="safe-t flex items-center gap-2 p-4"><Logo /><span className="font-semibold tracking-tight">AI ni Ralph</span></div>
        <button onClick={newChat} className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-sm hover:bg-bg"><Plus size={16} /> New chat</button>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Conversations">
          {chats.length === 0 && <p className="px-3 py-4 text-sm text-muted">Your conversations will appear here.</p>}
          {chats.map((c) => (
            <div key={c.id} className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm ${c.id === activeId ? 'bg-bg' : 'hover:bg-bg'}`}>
              {renaming === c.id ? (
                <input autoFocus defaultValue={c.title} className="min-w-0 flex-1 rounded border border-line bg-bg px-1 py-0.5"
                  onBlur={(e) => rename(c, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') rename(c, e.currentTarget.value); if (e.key === 'Escape') setRenaming(null); }} />
              ) : (
                <button className="min-w-0 flex-1 truncate py-1 text-left" onClick={() => { setActiveId(c.id); setNavOpen(false); }}>{c.title}</button>
              )}
              <button aria-label="Rename" className="p-2 text-muted hover:text-fg md:p-1 md:opacity-0 md:group-hover:opacity-100" onClick={() => setRenaming(c.id)}><Pencil size={15} /></button>
              <button aria-label="Delete" className="p-2 text-muted hover:text-red-500 md:p-1 md:opacity-0 md:group-hover:opacity-100" onClick={() => del(c.id)}><Trash2 size={15} /></button>
            </div>
          ))}
        </nav>
        <div className="space-y-1 border-t border-line p-3 text-sm" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          {chats.length > 0 && <button onClick={clearAll} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-muted hover:bg-bg hover:text-fg"><Trash2 size={15} /> Clear history</button>}
          <button onClick={() => setDark(!dark)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-muted hover:bg-bg hover:text-fg">{dark ? <Sun size={15} /> : <Moon size={15} />} {dark ? 'Light theme' : 'Dark theme'}</button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="safe-t flex items-center gap-2 border-b border-line px-3 pb-2 md:hidden">
          <button aria-label="Open menu" onClick={() => setNavOpen(true)} className="p-2"><Menu size={22} /></button>
          <Logo size={22} /><span className="text-sm font-medium">AI ni Ralph</span>
          <button aria-label="New chat" onClick={newChat} className="ml-auto p-2"><Plus size={22} /></button>
        </header>
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {!active ? (
              <div className="pt-[8vh] text-center md:pt-[12vh]">
                <div className="mb-4 flex justify-center"><Logo size={48} /></div>
                <h1 className="text-3xl font-semibold tracking-tight">AI ni Ralph</h1>
                <p className="mt-2 text-muted">Ask anything. Write, study, translate, code, or attach an image.</p>
                <div className="mt-8 grid gap-2 sm:grid-cols-2">
                  {PROMPTS.map((p) => (
                    <button key={p} onClick={() => send(p)} className="rounded-xl border border-line bg-panel p-3 text-left text-sm hover:border-accent">{p}</button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {active.messages.map((m, i) => m.role === 'user' ? (
                  <div key={m.id} className="flex flex-col items-end">
                    {m.images && <div className="mb-1 flex flex-wrap justify-end gap-2">{m.images.map((u, k) => <img key={k} src={u} alt="Attached image" className="h-28 w-auto max-w-[70vw] rounded-xl border border-line object-cover" />)}</div>}
                    <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl bg-accent px-4 py-2.5 text-accent-fg">{m.content}</div>
                    <span className="mt-1 text-xs text-muted">{time(m.ts)}</span>
                  </div>
                ) : (
                  <div key={m.id}>
                    <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ pre: Pre }}>{m.content}</ReactMarkdown></div>
                    <div className="mt-1 flex items-center gap-4 text-xs text-muted">
                      <span>{time(m.ts)}</span>
                      <button className="flex items-center gap-1 py-1 hover:text-fg" onClick={() => copy(m.id, m.content)}>{copied === m.id ? <Check size={13} /> : <Copy size={13} />} {copied === m.id ? 'Copied' : 'Copy'}</button>
                      <button className="flex items-center gap-1 py-1 hover:text-fg" onClick={() => exportFile(m.content, 'pdf')}><FileDown size={13} /> PDF</button>
                      <button className="flex items-center gap-1 py-1 hover:text-fg" onClick={() => exportFile(m.content, 'docx')}><FileDown size={13} /> Word</button>
                      <button className="flex items-center gap-1 py-1 hover:text-fg" onClick={() => exportFile(m.content, 'xlsx')}><FileDown size={13} /> Excel</button>
                      {i === active.messages.length - 1 && !busy && <button className="flex items-center gap-1 py-1 hover:text-fg" onClick={regenerate}><RefreshCw size={13} /> Regenerate</button>}
                    </div>
                  </div>
                ))}
                {busy && <div className="flex items-center gap-2 py-2 text-sm text-muted" aria-label="Working"><span className="flex gap-1"><span className="dot h-2 w-2 rounded-full bg-muted" /><span className="dot h-2 w-2 rounded-full bg-muted" /><span className="dot h-2 w-2 rounded-full bg-muted" /></span>{status}</div>}
              </div>
            )}
            {err && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">
                <span className="flex-1">{err}</span>
                {active?.messages.at(-1)?.role === 'user' && !busy && <button className="underline" onClick={regenerate}>Retry</button>}
                <button aria-label="Dismiss" onClick={() => setErr('')}><X size={16} /></button>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>
        <div className="safe-b mx-auto w-full max-w-3xl px-3 sm:px-4">
          {files.length > 0 && (
            <div className="mb-2">
              <div className="flex gap-2 overflow-x-auto pb-1">
                {files.map((f) => (
                  <div key={f.id} className="relative shrink-0">
                    <img src={f.url} alt="Attachment preview" className="h-16 w-16 rounded-lg border border-line object-cover" />
                    <button aria-label="Remove image" onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))} className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-fg text-bg"><X size={13} /></button>
                  </div>
                ))}
              </div>
              {!vision && <p className="text-xs text-muted">Only text inside the image will be read. Describing pictures needs an image service to be set up.</p>}
            </div>
          )}
          {docFile && <div className="mb-2 flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm"><FileText size={16} /><span className="min-w-0 flex-1 truncate">{docFile.name}</span><button aria-label="Remove document" onClick={() => setDocFile(null)}><X size={15} /></button></div>}
          <div className="flex items-end gap-1 rounded-2xl border border-line bg-panel p-2 focus-within:border-accent">
            <input ref={fileRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
            <input ref={docRef} type="file" hidden accept=".pdf,.docx,.xlsx,.xls,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/plain" onChange={(e) => { setDocFile(e.target.files?.[0] || null); e.target.value = ''; }} />
            <button aria-label="Attach image" title="Attach image" onClick={() => fileRef.current?.click()} disabled={files.length >= MAX_IMAGES || !!docFile} className="rounded-xl p-2.5 text-muted hover:text-fg disabled:opacity-40"><Paperclip size={20} /></button>
            <button aria-label="Attach PDF, Word, or Excel document" title="Attach PDF / Word / Excel / TXT" onClick={() => docRef.current?.click()} disabled={files.length > 0} className="rounded-xl p-2.5 text-muted hover:text-fg disabled:opacity-40"><FileText size={20} /></button>
            <select aria-label="Generation mode" value={mode} onChange={(e) => setMode(e.target.value as 'chat' | 'image' | 'video')} className="max-w-[94px] rounded-lg border border-line bg-bg px-1 py-2 text-xs">
              <option value="chat">Chat</option><option value="image">Image</option><option value="video">Video</option>
            </select>
            <textarea value={input} rows={1} placeholder="Message AI ni Ralph" aria-label="Message" onPaste={onPaste}
              className="max-h-40 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 outline-none"
              onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(input, undefined, files.map((f) => f.url)); }
              }} />
            {busy
              ? <button aria-label="Stop generating" onClick={() => ctl.current?.abort()} className="rounded-xl bg-fg p-2.5 text-bg"><Square size={18} /></button>
              : <button aria-label="Send" disabled={!canSend} onClick={() => send(input, undefined, files.map((f) => f.url))} className="rounded-xl bg-accent p-2.5 text-accent-fg disabled:opacity-40"><Send size={18} /></button>}
          </div>
        </div>
      </main>

      {drag && (
        <div className="fade pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-panel px-8 py-6 text-lg"><ImagePlus /> Drop images to attach</div>
        </div>
      )}
      {welcome && (
        <div className="fade fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Welcome">
          <div className="pop w-full max-w-sm rounded-2xl border border-line bg-panel p-6 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent/15 text-accent"><Sparkles size={22} /></div>
            <p className="text-lg font-medium leading-snug">{WELCOME}</p>
            <button autoFocus onClick={() => setWelcome(false)} className="mt-6 w-full rounded-xl bg-accent py-3 font-medium text-accent-fg">Okay, gets!</button>
          </div>
        </div>
      )}
    </div>
  );
}
