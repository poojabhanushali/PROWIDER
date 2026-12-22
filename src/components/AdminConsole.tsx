import { collection, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AVAILABLE_CITIES, SERVICE_RULES, type ServiceId } from '../data/platformData';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  createAndAllocateLeadAsAdmin,
  getCurrentPeriod,
  retryNotificationJob,
  seedInitialCatalog,
  updateProviderStatus,
  type FirestoreAuditLogDoc,
  type FirestoreLeadDoc,
  type FirestoreNotificationDoc,
  type FirestoreProviderDoc,
  type FirestoreQuotaDoc,
} from '../services/firestoreService';
import { useAuth } from './AuthContext';

type AdminTab = 'overview' | 'leads' | 'providers' | 'payments' | 'notifications' | 'test-tools' | 'audit';

interface AdminConsoleProps {
  initialTab?: AdminTab;
}

interface PaymentDoc {
  id: string;
  providerId: string;
  amount: number;
  currency: string;
  status: string;
  externalReference: string;
  createdAt?: Timestamp;
}

interface AdminMetrics {
  totalLeads: number;
  allocatedLeads: number;
  pendingLeads: number;
  totalProviders: number;
  activeProviders: number;
  totalAssignments: number;
  pendingNotifications: number;
  successfulPayments: number;
  pendingPayments: number;
  revenue: number;
}

const PAGE_SIZE = 10;

export function AdminConsole({ initialTab = 'overview' }: AdminConsoleProps) {
  const { user, authReady, isAdmin, signInWithGoogle, signingIn, authError } = useAuth();
  const [tab, setTab] = useState<AdminTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const [providers, setProviders] = useState<FirestoreProviderDoc[]>([]);
  const [leads, setLeads] = useState<FirestoreLeadDoc[]>([]);
  const [quotas, setQuotas] = useState<FirestoreQuotaDoc[]>([]);
  const [notifications, setNotifications] = useState<FirestoreNotificationDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<FirestoreAuditLogDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leadFilter, setLeadFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [leadPage, setLeadPage] = useState(1);
  const [selectedLead, setSelectedLead] = useState<FirestoreLeadDoc | null>(null);
  const [linkEmails, setLinkEmails] = useState<Record<string, string>>({});
  const [sseConnected, setSseConnected] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  async function adminFetch(path: string, init: RequestInit = {}): Promise<any> {
    if (!user) throw new Error('Admin authentication required.');
    const token = await user.getIdToken();
    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
    return data;
  }

  async function loadMetrics() {
    try {
      const data = await adminFetch('/api/admin/metrics');
      setMetrics(data.metrics as AdminMetrics);
      setMetricsError(null);
    } catch (err) {
      setMetricsError(err instanceof Error ? err.message : 'Unable to load metrics.');
    }
  }

  useEffect(() => {
    if (!authReady || !isAdmin || !user) return;
    const period = getCurrentPeriod();

    const unsubs = [
      onSnapshot(
        query(collection(db, 'providers'), limit(50)),
        (snap) => setProviders(snap.docs.map((d) => d.data() as FirestoreProviderDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'providers')
      ),
      onSnapshot(
        query(collection(db, 'leads'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setLeads(snap.docs.map((d) => d.data() as FirestoreLeadDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'leads')
      ),
      onSnapshot(
        query(collection(db, 'monthlyQuotas'), where('period', '==', period), limit(50)),
        (snap) => setQuotas(snap.docs.map((d) => d.data() as FirestoreQuotaDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'monthlyQuotas')
      ),
      onSnapshot(
        query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => setNotifications(snap.docs.map((d) => d.data() as FirestoreNotificationDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      ),
      onSnapshot(
        query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(30)),
        (snap) => setAuditLogs(snap.docs.map((d) => d.data() as FirestoreAuditLogDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
      ),
      onSnapshot(
        query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => setPayments(snap.docs.map((d) => d.data() as PaymentDoc)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'payments')
      ),
    ];

    void loadMetrics();

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, isAdmin, user]);

  useEffect(() => {
    if (!authReady || !isAdmin || !user) return;
    let cancelled = false;
    let es: EventSource | null = null;
    void (async () => {
      try {
        const token = await user.getIdToken();
        if (cancelled) return;
        es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
        es.addEventListener('connected', () => setSseConnected(true));
        es.onerror = () => setSseConnected(false);
      } catch {
        setSseConnected(false);
      }
    })();
    return () => {
      cancelled = true;
      es?.close();
    };
  }, [authReady, isAdmin, user]);

  useEffect(() => {
    setLeadPage(1);
  }, [leadFilter, searchQuery, dateFrom, dateTo, sortOrder]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;

    return leads
      .filter((lead) => {
        const matchesStatus = leadFilter === 'all' || lead.allocationStatus === leadFilter;
        const matchesSearch =
          !q ||
          lead.customerName.toLowerCase().includes(q) ||
          lead.normalizedMobile.includes(q) ||
          lead.city.toLowerCase().includes(q) ||
          lead.serviceId.toLowerCase().includes(q);
        const createdMs = lead.createdAt?.toMillis?.() ?? null;
        const matchesFrom = fromMs === null || (createdMs !== null && createdMs >= fromMs);
        const matchesTo = toMs === null || (createdMs !== null && createdMs <= toMs);
        return matchesStatus && matchesSearch && matchesFrom && matchesTo;
      })
      .sort((a, b) => {
        const am = a.createdAt?.toMillis?.() ?? 0;
        const bm = b.createdAt?.toMillis?.() ?? 0;
        return sortOrder === 'desc' ? bm - am : am - bm;
      });
  }, [leads, leadFilter, searchQuery, dateFrom, dateTo, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE));
  const safePage = Math.min(leadPage, pageCount);
  const pagedLeads = filteredLeads.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (!authReady) {
    return (
      <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 text-sm text-[#687386]">
        Checking authentication...
      </section>
    );
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-20">
        <div className="max-w-md mx-auto rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-6">
          <h1 className="font-display text-xl font-bold text-[#17191F] mb-2">Admin Console</h1>
          <p className="text-sm text-[#687386] mb-5">
            Sign in with your verified administrator Google account to manage providers, leads,
            quotas, notifications, and protected test tools.
          </p>
          {authError && <p className="text-xs text-[#D94B4B] mb-3">{authError}</p>}
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full h-10 rounded-md bg-[#5558E8] hover:bg-[#4548CF] disabled:opacity-60 text-sm font-semibold text-[#FFFFFF]"
          >
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-20">
        <div className="max-w-md mx-auto rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-6">
          <h1 className="font-display text-lg font-semibold text-[#17191F] mb-2">
            Administrator access required
          </h1>
          <p className="text-sm text-[#687386]">
            Signed in as <span className="font-medium text-[#17191F]">{user.email}</span>. This
            account does not have administrator permissions for the operations console.
          </p>
        </div>
      </section>
    );
  }

  const quotaMap = new Map(quotas.map((q) => [q.providerId, q]));
  const allocatedCount = metrics?.allocatedLeads ?? leads.filter((l) => l.allocationStatus === 'allocated').length;
  const pendingCount = metrics?.pendingLeads ?? leads.filter((l) => l.allocationStatus === 'pending_allocation').length;
  const activeProviders = metrics?.activeProviders ?? providers.filter((p) => p.isActive && p.verificationStatus === 'approved').length;

  async function handleSeed() {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await seedInitialCatalog();
      setStatusMessage(res.message);
      await loadMetrics();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Seed failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleProvider(provider: FirestoreProviderDoc) {
    setBusy(true);
    setStatusMessage(null);
    try {
      await updateProviderStatus(provider.id, { isActive: !provider.isActive });
      setStatusMessage(`Updated ${provider.businessName} status.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExtendSubscription(providerId: string) {
    setBusy(true);
    setStatusMessage(null);
    try {
      const data = await adminFetch('/api/admin/extend-subscription', {
        method: 'POST',
        body: JSON.stringify({ providerId, days: 30 }),
      });
      setStatusMessage(`Extended ${providerId} subscription to ${data.result.subscriptionExpiresAt}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Subscription update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkProvider(providerId: string) {
    const email = linkEmails[providerId]?.trim();
    if (!email) {
      setStatusMessage('Enter the provider account email first.');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const data = await adminFetch('/api/admin/link-provider', {
        method: 'POST',
        body: JSON.stringify({ providerId, email }),
      });
      setStatusMessage(`Linked ${providerId} to ${data.result.email}.`);
      setLinkEmails((prev) => ({ ...prev, [providerId]: '' }));
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Provider linking failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcile() {
    setBusy(true);
    setStatusMessage(null);
    try {
      const data = await adminFetch('/api/admin/reconcile', { method: 'POST' });
      setStatusMessage(
        `Reconciled ${data.result.scanned} pending lead(s): ${data.result.allocated} allocated, ${data.result.pending} still pending, ${data.result.errors} error(s).`
      );
      await loadMetrics();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryNotification(id: string) {
    setBusy(true);
    try {
      await retryNotificationJob(id);
      setStatusMessage(`Queued notification ${id} for retry by the email worker.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportLeads() {
    const header = ['id', 'customerName', 'normalizedMobile', 'city', 'serviceId', 'status', 'allocationStatus', 'assignedProviderIds', 'createdAt'];
    const rows = filteredLeads.map((lead) =>
      [
        lead.id,
        lead.customerName,
        lead.normalizedMobile,
        lead.city,
        lead.serviceId,
        lead.status,
        lead.allocationStatus,
        lead.assignedProviderIds.join('|'),
        lead.createdAt?.toDate?.().toISOString?.() ?? '',
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `prowider-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkGenerate(count: number, serviceId: ServiceId) {
    setBusy(true);
    setTestResult(null);
    let allocated = 0;
    let pending = 0;
    let duplicates = 0;
    let failed = 0;
    const base = Math.floor(Date.now() / 1000) % 1_000_000;
    const start = performance.now();

    for (let i = 0; i < count; i += 1) {
      const suffix = String((base + i) % 1_000_000).padStart(6, '0');
      const mobile = `9999${suffix}`;
      try {
        const res = await createAndAllocateLeadAsAdmin({
          customerName: `Test Lead ${i + 1}`,
          normalizedMobile: mobile,
          city: 'Surat',
          serviceId,
          description: `Automated admin test enquiry #${i + 1} for ${serviceId}.`,
          isTestRecord: true,
        });
        if (res.status === 'allocated') allocated += 1;
        else if (res.status === 'pending_allocation') pending += 1;
        else duplicates += 1;
      } catch {
        failed += 1;
      }
    }

    const ms = Math.round(performance.now() - start);
    setTestResult(
      `Executed ${count} ${serviceId} lead(s) in ${ms}ms — Allocated: ${allocated}, Pending: ${pending}, Duplicate: ${duplicates}, Errors: ${failed}.`
    );
    setBusy(false);
  }

  async function handleTestSubscribe() {
    setBusy(true);
    setTestResult(null);
    try {
      const token = await user!.getIdToken();
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ providerId: 'p1', amount: 4999, currency: 'INR' }),
      });
      const data = await res.json();
      setTestResult(`POST /api/subscribe -> HTTP ${res.status}: ${JSON.stringify(data)}`);
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestInvalidWebhook() {
    setBusy(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/webhook/payment-success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-signature': 'invalid_hex_sig' },
        body: JSON.stringify({ eventId: `evt_${Date.now()}`, paymentId: 'pay_test', providerId: 'p1' }),
      });
      const data = await res.json();
      setTestResult(`POST /api/webhook/payment-success (bad sig) -> HTTP ${res.status}: ${JSON.stringify(data)}`);
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'leads', label: 'Leads' },
    { id: 'providers', label: 'Providers' },
    { id: 'payments', label: 'Payments' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'test-tools', label: 'Test Tools' },
    { id: 'audit', label: 'Audit Logs' },
  ];

  const metricCards = [
    { label: 'Total Leads', value: metrics?.totalLeads ?? leads.length, tone: 'text-[#17191F]' },
    { label: 'Allocated', value: allocatedCount, tone: 'text-[#16865B]' },
    { label: 'Pending Allocation', value: pendingCount, tone: 'text-[#D99A2B]' },
    { label: 'Active Providers', value: activeProviders, tone: 'text-[#17191F]' },
    { label: 'Assignments', value: metrics?.totalAssignments ?? '—', tone: 'text-[#17191F]' },
    { label: 'Revenue', value: metrics ? `${metrics.revenue}` : '—', tone: 'text-[#17191F]' },
    { label: 'Pending Payments', value: metrics?.pendingPayments ?? '—', tone: 'text-[#D99A2B]' },
    { label: 'Pending Emails', value: metrics?.pendingNotifications ?? '—', tone: 'text-[#D99A2B]' },
  ];

  return (
    <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E7E9EF]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#687386] mb-1">
            Operations Console
          </p>
          <h1 className="font-display text-2xl font-bold text-[#17191F]">Admin Dashboard</h1>
          <p className="text-[13px] text-[#687386] mt-0.5">
            Period {getCurrentPeriod()} · Live Firestore sync · Stream: {sseConnected ? 'connected' : 'standby'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleReconcile()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[13px] font-semibold text-[#17191F] disabled:opacity-60"
          >
            <RefreshCw className="w-4 h-4 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
            <span>Reconcile Pending</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeed()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[13px] font-semibold text-[#17191F] disabled:opacity-60"
          >
            <ShieldCheck className="w-4 h-4 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
            <span>Seed Catalog</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="mt-4 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-4 py-2.5 text-[13px] text-[#17191F]">
          {statusMessage}
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-1 border-b border-[#E7E9EF]">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors ${
              tab === item.id
                ? 'border-[#5558E8] text-[#17191F]'
                : 'border-transparent text-[#687386] hover:text-[#17191F]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="mt-6 space-y-6">
          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E7E9EF]">
            {metricCards.map((card) => (
              <div key={card.label} className="p-4 sm:p-5">
                <p className="text-xs font-medium text-[#687386]">{card.label}</p>
                <p className={`font-display text-2xl font-bold tabular-nums mt-1 ${card.tone}`}>{card.value}</p>
              </div>
            ))}
          </div>
          {metricsError && (
            <div className="rounded-lg border border-[#EED39B] bg-[#FDF4E3] p-4 text-sm text-[#845A10]">
              {metricsError}
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void loadMetrics()}
              className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F]"
            >
              Refresh metrics
            </button>
          </div>
        </div>
      )}

      {tab === 'leads' && (
        <div className="mt-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, mobile, city, service..."
              className="lg:col-span-2 h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
            />
            <select
              value={leadFilter}
              onChange={(e) => setLeadFilter(e.target.value)}
              className="h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
            >
              <option value="all">All statuses</option>
              <option value="allocated">Allocated</option>
              <option value="pending_allocation">Pending allocation</option>
              <option value="allocation_failed">Allocation failed</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
              className="h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              className="h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="flex-1 h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[13px] font-semibold text-[#17191F]"
              >
                {sortOrder === 'desc' ? 'Newest' : 'Oldest'}
              </button>
              <button
                type="button"
                onClick={handleExportLeads}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[13px] font-semibold text-[#17191F]"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                CSV
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#F7F8FA] border-b border-[#E7E9EF] text-[11px] uppercase tracking-[0.04em] text-[#687386]">
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Mobile</th>
                  <th className="py-2.5 px-4">Service</th>
                  <th className="py-2.5 px-4">City</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Providers / Reason</th>
                  <th className="py-2.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E9EF]">
                {pagedLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-[#F7F8FA]">
                    <td className="py-3 px-4 font-semibold text-[#17191F]">{lead.customerName}</td>
                    <td className="py-3 px-4 tabular-nums text-[#687386]">{lead.normalizedMobile}</td>
                    <td className="py-3 px-4 text-[#17191F]">{lead.serviceId}</td>
                    <td className="py-3 px-4 text-[#687386]">{lead.city}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          lead.allocationStatus === 'allocated' ? 'text-[#16865B]' : 'text-[#D99A2B]'
                        }`}
                      >
                        {lead.allocationStatus === 'allocated' ? 'Allocated' : 'Pending'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#687386]">
                      {lead.assignedProviderIds.length > 0
                        ? lead.assignedProviderIds.join(', ')
                        : lead.allocationReason || 'Awaiting allocation'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLead(selectedLead?.id === lead.id ? null : lead)}
                        className="h-7 px-2.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F]"
                      >
                        {selectedLead?.id === lead.id ? 'Hide' : 'View'}
                      </button>
                    </td>
                  </tr>
                ))}
                {pagedLeads.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-[#687386]">
                      No leads found matching current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {selectedLead && (
            <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-5 text-[13px]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="font-display text-base font-semibold text-[#17191F]">Lead {selectedLead.id}</h2>
                <button type="button" onClick={() => setSelectedLead(null)} className="text-xs font-semibold text-[#687386] hover:text-[#17191F]">Close</button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[#687386]">
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">Customer</dt><dd className="text-[#17191F] font-medium">{selectedLead.customerName}</dd></div>
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">Mobile</dt><dd className="text-[#17191F] tabular-nums">{selectedLead.normalizedMobile}</dd></div>
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">City</dt><dd className="text-[#17191F]">{selectedLead.city}</dd></div>
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">Service</dt><dd className="text-[#17191F]">{selectedLead.serviceId}</dd></div>
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">Status</dt><dd className="text-[#17191F]">{selectedLead.status} · {selectedLead.allocationStatus}</dd></div>
                <div><dt className="text-[11px] uppercase tracking-[0.04em]">Assigned providers</dt><dd className="text-[#17191F]">{selectedLead.assignedProviderIds.join(', ') || 'None'}</dd></div>
                <div className="sm:col-span-2"><dt className="text-[11px] uppercase tracking-[0.04em]">Requirement</dt><dd className="text-[#17191F]">{selectedLead.description}</dd></div>
                {selectedLead.allocationReason && (
                  <div className="sm:col-span-2"><dt className="text-[11px] uppercase tracking-[0.04em]">Allocation reason</dt><dd className="text-[#D99A2B]">{selectedLead.allocationReason}</dd></div>
                )}
              </dl>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 text-[13px] text-[#687386]">
            <span className="tabular-nums">
              {filteredLeads.length} lead(s) · page {safePage} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setLeadPage((p) => Math.max(1, p - 1))}
                className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= pageCount}
                onClick={() => setLeadPage((p) => Math.min(pageCount, p + 1))}
                className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'providers' && (
        <div className="mt-6 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F7F8FA] border-b border-[#E7E9EF] text-[11px] uppercase tracking-[0.04em] text-[#687386]">
                <th className="py-2.5 px-4">Provider</th>
                <th className="py-2.5 px-4">Services</th>
                <th className="py-2.5 px-4">Cities</th>
                <th className="py-2.5 px-4">Quota</th>
                <th className="py-2.5 px-4">Subscription</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E9EF]">
              {providers.map((provider) => {
                const quota = quotaMap.get(provider.id);
                const used = quota?.leadsReceived ?? 0;
                return (
                  <tr key={provider.id} className="hover:bg-[#F7F8FA] align-top">
                    <td className="py-3 px-4 font-semibold text-[#17191F]">{provider.businessName}</td>
                    <td className="py-3 px-4 text-[#687386]">{provider.serviceIds.join(', ')}</td>
                    <td className="py-3 px-4 text-[#687386]">{provider.cities.join(', ')}</td>
                    <td className="py-3 px-4 tabular-nums font-medium text-[#17191F]">
                      {used}/{provider.monthlyQuota}
                    </td>
                    <td className="py-3 px-4 text-[#687386]">
                      <div>{provider.subscriptionStatus}</div>
                      <div className="text-[11px] text-[#929AAA]">
                        {provider.subscriptionExpiresAt
                          ? `Expires ${provider.subscriptionExpiresAt.toDate().toLocaleDateString()}`
                          : 'No expiry'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-[#687386]">
                      {provider.isActive ? 'Active' : 'Inactive'} · {provider.verificationStatus}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col items-end gap-2">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleProvider(provider)}
                            className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
                          >
                            {provider.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleExtendSubscription(provider.id)}
                            className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
                          >
                            +30 days
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="email"
                            value={linkEmails[provider.id] ?? ''}
                            onChange={(e) =>
                              setLinkEmails((prev) => ({ ...prev, [provider.id]: e.target.value }))
                            }
                            placeholder="owner@email.com"
                            className="h-8 w-40 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-2 text-xs text-[#17191F]"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleLinkProvider(provider.id)}
                            className="h-8 px-3 rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-xs font-semibold text-[#FFFFFF] disabled:opacity-60"
                          >
                            Link
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payments' && (
        <div className="mt-6 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F7F8FA] border-b border-[#E7E9EF] text-[11px] uppercase tracking-[0.04em] text-[#687386]">
                <th className="py-2.5 px-4">Payment</th>
                <th className="py-2.5 px-4">Provider</th>
                <th className="py-2.5 px-4">Amount</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E9EF]">
              {payments.map((payment) => (
                <tr key={payment.id} className="hover:bg-[#F7F8FA]">
                  <td className="py-3 px-4 font-mono text-xs text-[#17191F]">{payment.id}</td>
                  <td className="py-3 px-4 text-[#687386]">{payment.providerId}</td>
                  <td className="py-3 px-4 tabular-nums text-[#17191F]">
                    {payment.currency} {payment.amount}
                  </td>
                  <td className="py-3 px-4 text-xs font-semibold text-[#687386]">{payment.status}</td>
                  <td className="py-3 px-4 font-mono text-xs text-[#929AAA]">{payment.externalReference}</td>
                </tr>
              ))}
              {payments.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#687386]">
                    No payments recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="mt-6 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F7F8FA] border-b border-[#E7E9EF] text-[11px] uppercase tracking-[0.04em] text-[#687386]">
                <th className="py-2.5 px-4">Assignment</th>
                <th className="py-2.5 px-4">Provider</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Attempts</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E9EF]">
              {notifications.map((n) => (
                <tr key={n.id} className="hover:bg-[#F7F8FA]">
                  <td className="py-3 px-4 text-[#17191F]">{n.assignmentId}</td>
                  <td className="py-3 px-4 text-[#687386]">{n.providerId}</td>
                  <td className="py-3 px-4 text-xs font-semibold text-[#687386]">{n.status}</td>
                  <td className="py-3 px-4 tabular-nums text-[#687386]">{n.attempts}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRetryNotification(n.id)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F]"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
                      <span>Queue retry</span>
                    </button>
                  </td>
                </tr>
              ))}
              {notifications.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#687386]">
                    No notification jobs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'test-tools' && (
        <div className="mt-6 space-y-5">
          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-5">
            <h2 className="font-display text-base font-semibold text-[#17191F] mb-1">
              Lead Allocation Tests (Admin Protected)
            </h2>
            <p className="text-[13px] text-[#687386] mb-4">
              Creates clearly flagged test records ({AVAILABLE_CITIES[0]}) and runs atomic Firestore
              allocation transactions across {SERVICE_RULES.length} configured services.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBulkGenerate(1, 'service-1')}
                className="h-9 px-3.5 rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-xs font-semibold text-[#FFFFFF] disabled:opacity-60"
              >
                Generate 1 Service 1 Lead
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBulkGenerate(10, 'service-1')}
                className="h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
              >
                Generate 10 Leads
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBulkGenerate(1, 'service-3')}
                className="h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
              >
                Generate 1 Service 3 Lead
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-5">
            <h2 className="font-display text-base font-semibold text-[#17191F] mb-1">
              Subscription & Webhook Security Probes
            </h2>
            <p className="text-[13px] text-[#687386] mb-4">
              Verifies authenticated subscription intent creation and raw-body HMAC-SHA256 rejection
              on invalid signatures.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestSubscribe()}
                className="h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
              >
                Test POST /api/subscribe
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestInvalidWebhook()}
                className="h-9 px-3.5 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
              >
                Test Invalid Webhook Signature
              </button>
            </div>
          </div>

          {testResult && (
            <div className="rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-4 py-3 text-xs text-[#17191F] break-words font-mono">
              {testResult}
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="mt-6 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] divide-y divide-[#E7E9EF]">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[13px]">
              <div>
                <span className="font-semibold text-[#17191F]">{log.action}</span>
                <span className="text-[#687386]"> · {log.summary}</span>
              </div>
              <span className="text-xs text-[#929AAA] shrink-0">{log.entityId}</span>
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="py-8 px-4 text-center text-sm text-[#687386]">
              No audit log entries recorded yet.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
