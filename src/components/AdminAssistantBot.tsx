import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  X,
  Send,
  Trash2,
  ArrowUpRight,
  Building2,
  RefreshCw,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  adminApi,
  AdminBotHistoryItem,
  AdminBotMatchedClient,
  AdminBotSuggestedSection,
  AdminOverviewPayload,
} from '../services/adminApi';

interface AdminAssistantBotProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  adminName: string;
  summary?: AdminOverviewPayload['summary'];
  onInspectClient: (businessId: string) => void;
  onNavigateSection: (
    section: 'overview' | 'clients' | 'subscriptions' | 'reports' | 'support' | 'compliance'
  ) => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  matchedClients?: AdminBotMatchedClient[];
  suggestedSection?: AdminBotSuggestedSection;
  followUps?: string[];
  error?: boolean;
  retryQuestion?: string;
}

const SECTION_LABELS: Record<Exclude<AdminBotSuggestedSection, 'none'>, string> = {
  overview: 'Overview',
  clients: 'Clients Directory',
  subscriptions: 'Subscriptions & Payments',
  reports: 'Plan & GST Reports',
  support: 'Support Desk',
  compliance: 'Compliance & Broadcasts',
};

const STARTER_QUESTIONS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Expired clients count & details',
    prompt: 'Expired aana clients evlo peru irukanga? Avanga name, mobile, plan and expiry details sollu.',
  },
  {
    label: 'Revenue & 18% GST breakdown',
    prompt: 'Total revenue evlo vanthuruku? Plan-wise clients count, taxable value and 18% GST split sollu.',
  },
  {
    label: 'Recent payments ledger',
    prompt: 'Recent payment transactions list, method, amount and receipt details kaatu.',
  },
  {
    label: 'Expiring within 7 days',
    prompt: 'Next 7 days-la expire aaga pora clients yaaru? Avanga mobile number and renewal amount sollu.',
  },
  {
    label: 'Open & urgent support tickets',
    prompt: 'Open and urgent support tickets evlo iruku? Client name and issue summary sollu.',
  },
  {
    label: 'Pending KYC & fraud alerts',
    prompt: 'Pending verification businesses and open fraud alerts iruka? Full details sollu.',
  },
];

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function formatInrShort(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedReplyText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-700 tabular-nums">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^#{1,3}\s+/.test(line)) {
          return (
            <div key={idx} className="pt-1 text-xs font-bold tracking-tight text-slate-900">
              {renderInlineBold(line.replace(/^#{1,3}\s+/, ''))}
            </div>
          );
        }

        if (/^[-•*]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
              <span className="min-w-0 flex-1">{renderInlineBold(line.replace(/^[-•*]\s+/, ''))}</span>
            </div>
          );
        }

        const numbered = line.match(/^(\d+)[.)]\s+(.*)$/);
        if (numbered) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="shrink-0 font-mono text-xs font-semibold text-slate-500">
                {numbered[1]}.
              </span>
              <span className="min-w-0 flex-1">{renderInlineBold(numbered[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export const AdminAssistantBot: React.FC<AdminAssistantBotProps> = ({
  isOpen,
  onOpen,
  onClose,
  adminName,
  summary,
  onInspectClient,
  onNavigateSection,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [gstRate, setGstRate] = useState<number>(18);
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, isOpen]);

  const sendQuestion = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || sending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: question,
      timestamp: new Date().toISOString(),
    };

    const historyPayload: AdminBotHistoryItem[] = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await adminApi.askBot({
        question,
        history: historyPayload,
        gstRate,
      });

      const assistantMsg: ChatMessage = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: res.answer,
        timestamp: res.generatedAt || new Date().toISOString(),
        matchedClients: res.matchedClients || [],
        suggestedSection: res.suggestedSection || 'none',
        followUps: res.followUps || [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const errMsg: ChatMessage = {
        id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: err?.message || 'Unable to fetch an answer right now. Please try again.',
        timestamp: new Date().toISOString(),
        error: true,
        retryQuestion: question,
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <>
      {/* Floating Launcher Button (visible on Desktop Admin Web & Android Admin App) */}
      {!isOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open Admin Assistant Bot"
          className="fixed bottom-5 right-5 z-30 inline-flex h-12 items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-4 text-sm font-semibold text-white shadow-lg transition-transform hover:bg-slate-800 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 whitespace-nowrap"
        >
          <Bot className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>Admin Bot</span>
        </button>
      )}

      {/* Slide-Over Chat Drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
          role="dialog"
          aria-modal="true"
          aria-label="Nexaura Admin Assistant"
        >
          <div className="flex-1" onClick={onClose} aria-hidden="true" />
          <section className="flex h-full w-full max-w-[440px] flex-col border-l border-slate-200 bg-white shadow-2xl">
            {/* Header */}
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
                  <Bot className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold tracking-tight text-slate-900">
                    Admin Assistant
                  </h2>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span>Clients</span>
                    <span aria-hidden="true">·</span>
                    <span>Payments</span>
                    <span aria-hidden="true">·</span>
                    <span>GST</span>
                    <span aria-hidden="true">·</span>
                    <span>Tickets</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <label className="sr-only" htmlFor="admin-bot-gst-rate">
                  GST Rate
                </label>
                <select
                  id="admin-bot-gst-rate"
                  value={gstRate}
                  onChange={(e) => setGstRate(Number(e.target.value))}
                  title="GST rate used for inclusive tax calculations"
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 tabular-nums focus:border-slate-900 focus:outline-none"
                >
                  <option value={18}>18% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={5}>5% GST</option>
                  <option value={0}>0% GST</option>
                </select>

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Admin Assistant"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Compact Live Context Strip (Unboxed Tabular Metadata) */}
            {summary && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-medium text-slate-600 tabular-nums">
                <span>
                  <strong className="font-semibold text-slate-900">{summary.totalClients}</strong> Clients
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className={summary.expiredSubscriptions > 0 ? 'text-rose-700' : ''}>
                  <strong className="font-semibold">{summary.expiredSubscriptions}</strong> Expired
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-slate-900">{formatInrShort(summary.totalRevenueInr)}</strong> Rev
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-slate-900">
                    {summary.openTicketsCount + summary.inProgressTicketsCount}
                  </strong>{' '}
                  Open Tickets
                </span>
              </div>
            )}

            {/* Chat Feed */}
            <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <p className="text-sm font-semibold text-slate-900">
                      Vanakkam, {adminName.split(' ')[0]}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Ask anything in English, Tamil, or Tanglish about live clients, expired or expiring
                      subscriptions, payment history, plan-wise revenue, GST calculations, support tickets,
                      or compliance alerts.
                    </p>
                  </div>

                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-500">Quick Questions</div>
                    <div className="grid grid-cols-1 gap-2">
                      {STARTER_QUESTIONS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => void sendQuestion(item.prompt)}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50"
                        >
                          <span className="min-w-0 truncate">{item.label}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[85%] rounded-xl bg-slate-900 px-3.5 py-2.5 text-[13px] leading-relaxed text-white">
                        {msg.text}
                      </div>
                    ) : msg.error ? (
                      <div className="w-full rounded-xl border border-rose-200 bg-rose-50 p-3.5">
                        <div className="flex items-start gap-2 text-xs font-medium text-rose-800">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                          <span>{msg.text}</span>
                        </div>
                        {msg.retryQuestion && (
                          <button
                            type="button"
                            onClick={() => void sendQuestion(msg.retryQuestion!)}
                            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Retry
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="w-full rounded-xl border border-slate-200 bg-white p-3.5">
                        <FormattedReplyText text={msg.text} />

                        {/* Matched Client Quick-Inspect Actions */}
                        {msg.matchedClients && msg.matchedClients.length > 0 && (
                          <div className="mt-3 border-t border-slate-100 pt-2.5">
                            <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
                              Inspect Client
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.matchedClients.map((client) => (
                                <button
                                  key={client.businessId}
                                  type="button"
                                  onClick={() => {
                                    onInspectClient(client.businessId);
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-slate-300 hover:bg-slate-100"
                                >
                                  <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                  <span className="max-w-[180px] truncate">{client.businessName}</span>
                                  <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-400" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Footer row: Section jump + Copy */}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                          <div className="flex items-center gap-2">
                            {msg.suggestedSection && msg.suggestedSection !== 'none' && (
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigateSection(msg.suggestedSection as Exclude<AdminBotSuggestedSection, 'none'>);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                Open {SECTION_LABELS[msg.suggestedSection]}
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>

                        {/* Follow-up Prompts */}
                        {msg.followUps && msg.followUps.length > 0 && (
                          <div className="mt-2.5 flex flex-col gap-1.5 border-t border-slate-100 pt-2.5">
                            {msg.followUps.map((fq) => (
                              <button
                                key={fq}
                                type="button"
                                disabled={sending}
                                onClick={() => void sendQuestion(fq)}
                                className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              >
                                {fq}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <span className="mt-1 px-1 text-[10px] text-slate-400 tabular-nums">
                      {formatTime(msg.timestamp)}
                    </span>
                  </div>
                ))
              )}

              {sending && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="space-y-2">
                    <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200" />
                    <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
                    <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
                  </div>
                  <div className="mt-2 text-[11px] text-slate-500">Checking live Admin records...</div>
                </div>
              )}
            </div>

            {/* Composer */}
            <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3">
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  maxLength={1000}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendQuestion(input);
                    }
                  }}
                  placeholder="Ask about clients, expired count, payments, GST..."
                  className="max-h-28 min-h-[44px] flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Send question"
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Ask</span>
                </button>
              </div>
              {input.length > 800 && (
                <div className="mt-1 text-right font-mono text-[10px] text-slate-500 tabular-nums">
                  {input.length}/1000
                </div>
              )}
            </form>
          </section>
        </div>
      )}
    </>
  );
};
