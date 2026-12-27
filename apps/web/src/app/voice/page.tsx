'use client';

import {
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BffApiError, bffFetch } from '@/lib/bff-client';

type GenieState = 'idle' | 'listening' | 'processing' | 'speaking';

interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolTrace?: string[];
}

interface PendingInterrupt {
  confirmationId?: string;
  summary?: string;
  requiresHighValueAck?: boolean;
  totalAmountInr?: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function GenieEmblem({ state }: { state: GenieState }) {
  return (
    <div className="relative flex h-44 w-44 items-center justify-center sm:h-52 sm:w-52">
      {/* Outer reactive ring */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 rounded-full border transition-all duration-500 ${
          state === 'listening'
            ? 'scale-105 animate-ping border-[#C07A58]/50'
            : state === 'speaking'
              ? 'scale-105 animate-pulse border-[#EDE3D8]/40'
              : state === 'processing'
                ? 'animate-spin border-t-[#C07A58] border-r-transparent border-b-[#C07A58]/30 border-l-transparent'
                : 'border-[rgba(242,238,232,0.14)]'
        }`}
      />
      {/* Warm ember aura (never blue/purple) */}
      <div
        aria-hidden="true"
        className={`absolute inset-4 rounded-full transition-all duration-500 ${
          state === 'listening'
            ? 'bg-[#C07A58]/25 blur-xl'
            : state === 'speaking'
              ? 'bg-[#EDE3D8]/20 blur-xl'
              : state === 'processing'
                ? 'bg-[#C07A58]/15 blur-lg'
                : 'bg-[#C07A58]/10 blur-lg'
        }`}
      />
      {/* Inner sculptural culinary flame vessel SVG */}
      <div className="relative flex h-32 w-32 items-center justify-center rounded-full border border-[rgba(242,238,232,0.18)] bg-[#1D1915] shadow-2xl">
        <svg
          width="68"
          height="68"
          viewBox="0 0 68 68"
          fill="none"
          aria-hidden="true"
          className="text-[#C07A58]"
        >
          {/* Steam waves */}
          <path
            d="M22 24c0-5 4-5 4-10"
            stroke="#EDE3D8"
            strokeOpacity={state === 'idle' ? '0.45' : '0.9'}
            strokeWidth="2"
            strokeLinecap="round"
            className={state !== 'idle' ? 'animate-pulse' : ''}
          />
          <path
            d="M34 22c0-6 4-6 4-12"
            stroke="#C07A58"
            strokeWidth="2.2"
            strokeLinecap="round"
            className={state !== 'idle' ? 'animate-pulse' : ''}
          />
          <path
            d="M46 24c0-5-4-5-4-10"
            stroke="#EDE3D8"
            strokeOpacity={state === 'idle' ? '0.45' : '0.9'}
            strokeWidth="2"
            strokeLinecap="round"
            className={state !== 'idle' ? 'animate-pulse' : ''}
          />
          {/* Minimal copper handi silhouette */}
          <path
            d="M14 34h40c0 12-8.5 20-20 20S14 46 14 34Z"
            fill="#C07A58"
            fillOpacity={state === 'speaking' ? '0.28' : '0.16'}
            stroke="#C07A58"
            strokeWidth="2"
          />
          <path d="M10 34h48" stroke="#EDE3D8" strokeWidth="2.2" strokeLinecap="round" />
          {/* Expressive wave mouth line */}
          <path
            d={
              state === 'speaking'
                ? 'M24 44c3-4 6 4 10 0s7 4 10 0'
                : state === 'listening'
                  ? 'M24 44c5 3 15 3 20 0'
                  : 'M26 44h16'
            }
            stroke="#EDE3D8"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}

export default function VoicePage() {
  const [unauth, setUnauth] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [genieState, setGenieState] = useState<GenieState>('idle');
  const [muted, setMuted] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<TranscriptMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Namaste — I am Twiggy Genie. Ask me to find vegetarian spots, check allergens, add dishes, or preview your order. I will never place an order without your explicit approval.',
    },
  ]);
  const [pendingInterrupt, setPendingInterrupt] = useState<PendingInterrupt | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastCommandRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    bffFetch<{ authenticated: boolean }>('/api/auth/me')
      .then((res) => {
        if (!res.authenticated) setUnauth(true);
      })
      .catch(() => setUnauth(true));

    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setGenieState((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setGenieState('idle');
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      utter.pitch = 1.0;
      utter.onstart = () => setGenieState('speaking');
      utter.onend = () => setGenieState('idle');
      utter.onerror = () => setGenieState('idle');
      window.speechSynthesis.speak(utter);
    },
    [muted],
  );

  const ensureThread = async (): Promise<string> => {
    if (threadId) return threadId;
    const created = await bffFetch<{ threadId?: string; id?: string }>('/api/proxy/agent/threads', {
      method: 'POST',
      body: { title: 'Voice Genie Session' },
    });
    const tid = created.threadId ?? created.id;
    if (!tid) throw new Error('Unable to initialize conversation thread');
    setThreadId(tid);
    return tid;
  };

  const sendUtterance = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;

      // Duplicate-command guard (ignore identical speech/submit within 2.5s)
      const now = Date.now();
      if (
        lastCommandRef.current.text.toLowerCase() === text.toLowerCase() &&
        now - lastCommandRef.current.at < 2500
      ) {
        return;
      }
      lastCommandRef.current = { text, at: now };

      setError(null);
      setInputText('');
      stopSpeaking();
      setMessages((prev) => [...prev, { id: `u-${now}`, role: 'user', content: text }]);
      setGenieState('processing');

      try {
        const tid = await ensureThread();
        const res = await bffFetch<{
          status?: string;
          reply?: string;
          assistantMessage?: string;
          interrupt?: PendingInterrupt;
          toolCalls?: Array<{ name?: string }>;
        }>(`/api/proxy/agent/threads/${encodeURIComponent(tid)}/messages`, {
          method: 'POST',
          body: { content: text },
        });

        const reply =
          res.reply ??
          res.assistantMessage ??
          (res.status === 'awaiting_approval'
            ? 'Your order preview is ready. Please review the details and approve explicitly.'
            : 'Done.');

        const toolTrace = (res.toolCalls ?? []).map((t) => t.name).filter(Boolean) as string[];
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', content: reply, toolTrace },
        ]);

        if (res.status === 'awaiting_approval' && res.interrupt) {
          setPendingInterrupt(res.interrupt);
        } else {
          setPendingInterrupt(null);
        }
        speak(reply);
      } catch (err) {
        const msg =
          err instanceof BffApiError
            ? err.status === 401
              ? 'Please sign in to chat with Twiggy Genie.'
              : err.message
            : 'Genie could not process your request right now.';
        setError(msg);
        setGenieState('idle');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threadId, speak, stopSpeaking],
  );

  const startListening = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice recognition is not supported in this browser — use the text input below.');
      return;
    }
    stopSpeaking();
    setError(null);
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const transcript = last?.[0]?.transcript?.trim();
      if (transcript) {
        void sendUtterance(transcript);
      }
    };
    rec.onerror = (e) => {
      setError(
        e.error === 'not-allowed'
          ? 'Microphone permission denied. Allow microphone access or use text input.'
          : `Voice error: ${e.error}`,
      );
      setGenieState('idle');
    };
    rec.onend = () => {
      setGenieState((s) => (s === 'listening' ? 'idle' : s));
    };
    recognitionRef.current = rec;
    setGenieState('listening');
    rec.start();
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setGenieState('idle');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendUtterance(inputText);
  };

  const handleResumeReject = async () => {
    if (!threadId) return;
    setPendingInterrupt(null);
    setGenieState('processing');
    try {
      await bffFetch(`/api/proxy/agent/threads/${encodeURIComponent(threadId)}/resume`, {
        method: 'POST',
        body: { decision: 'reject' },
      });
      const msg = 'Order approval cancelled. Nothing was placed.';
      setMessages((prev) => [...prev, { id: `sys-${Date.now()}`, role: 'assistant', content: msg }]);
      speak(msg);
    } catch {
      setGenieState('idle');
    }
  };

  if (unauth) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 pt-28 text-center">
        <GenieEmblem state="idle" />
        <h1 className="mt-6 text-2xl font-medium text-[#F2EEE8]">Meet Voice Genie</h1>
        <p className="mt-2 text-sm text-[#8E8277]">
          Sign in to start an authenticated voice &amp; chat session backed by LangGraph and MCP.
        </p>
        <LinkButton href="/login" className="mt-5">
          Sign In to Continue
        </LinkButton>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 pt-28 pb-20">
      <div className="flex flex-col items-center text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
          Voice Companion · LangGraph + MCP
        </p>
        <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8] sm:text-4xl">
          Twiggy Genie
        </h1>

        <div className="mt-6">
          <GenieEmblem state={genieState} />
        </div>

        <Badge variant={genieState === 'idle' ? 'neutral' : 'accent'} className="mt-4 uppercase">
          {genieState}
        </Badge>

        {/* Controls */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {genieState === 'listening' ? (
            <Button onClick={stopListening} variant="primary">
              <MicOff className="h-4 w-4" aria-hidden="true" />
              Stop Listening
            </Button>
          ) : (
            <Button
              onClick={startListening}
              disabled={genieState === 'processing' || !speechSupported}
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              {speechSupported ? 'Speak to Genie' : 'Mic Unsupported'}
            </Button>
          )}
          <Button
            variant="outline"
            size="md"
            onClick={stopSpeaking}
            disabled={genieState !== 'speaking'}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            Stop Speaking
          </Button>
          <Button
            variant="ghost"
            size="md"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute voice output' : 'Mute voice output'}
          >
            {muted ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
            {muted ? 'Muted' : 'Audio On'}
          </Button>
        </div>

        {!speechSupported ? (
          <p className="mt-3 text-xs text-[#8E8277]">
            Browser SpeechRecognition is unavailable in this browser. Full text chat uses the exact
            same LangGraph workflow below.
          </p>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      ) : null}

      {/* Pending Human Approval Panel */}
      {pendingInterrupt ? (
        <Card className="mt-6 border-[#C07A58]/60 p-5">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.24em] text-[#C07A58]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Explicit Approval Required
          </p>
          <p className="mt-2 text-sm text-[#F2EEE8]">
            {pendingInterrupt.summary ??
              'Review your exact cart and approve in Checkout before this order can be placed.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <LinkButton href="/cart" size="sm">
              Review &amp; Approve in Cart
            </LinkButton>
            <Button variant="outline" size="sm" onClick={handleResumeReject}>
              Cancel Preview
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Transcript */}
      <Card className="mt-8 p-5">
        <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'ml-8 bg-[#C07A58]/15 text-[#F2EEE8]'
                  : 'mr-8 border border-[rgba(242,238,232,0.1)] bg-[#15120F] text-[#F2EEE8]/90'
              }`}
            >
              <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.24em] text-[#8E8277]">
                {m.role === 'user' ? 'You' : 'Twiggy Genie'}
              </p>
              <p>{m.content}</p>
              {m.toolTrace && m.toolTrace.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.toolTrace.map((t, i) => (
                    <Badge key={`${t}-${i}`} variant="neutral">
                      {t}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex gap-2.5">
          <input
            type="text"
            aria-label="Message Twiggy Genie"
            placeholder='Try: "Find vegetarian restaurants" or "Suggest something under ₹300"'
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            className="h-11 flex-1 rounded-full border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-4 text-sm text-[#F2EEE8] placeholder:text-[#8E8277]/70 focus:border-[#C07A58] focus:outline-none"
          />
          <Button type="submit" disabled={genieState === 'processing' || !inputText.trim()}>
            <Send className="h-4 w-4" aria-hidden="true" />
            Send
          </Button>
        </form>
        <p className="mt-3 text-[11px] text-[#8E8277]">
          Orders can never be placed from speech alone — backend authorization always requires
          explicit human confirmation.
        </p>
      </Card>
    </div>
  );
}
