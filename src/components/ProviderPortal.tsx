import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { type FirestoreAssignmentDoc } from '../services/firestoreService';
import { useAuth } from './AuthContext';

interface ProviderSummary {
  providerId: string;
  businessName: string;
  email: string;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  monthlyQuota: number;
  period: string;
  leadsReceived: number;
  remainingQuota: number;
  totalAssignments: number;
}

export function ProviderPortal() {
  const { user, authReady, signInWithGoogle, signingIn, authError } = useAuth();
  const [assignments, setAssignments] = useState<FirestoreAssignmentDoc[]>([]);
  const [summary, setSummary] = useState<ProviderSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  async function loadSummary() {
    if (!user) return;
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/provider/summary', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setSummary(data.summary as ProviderSummary);
      } else {
        setSummary(null);
        setSummaryError(data.error || 'Unable to load provider summary.');
      }
    } catch {
      setSummaryError('Unable to load provider summary.');
    }
  }

  useEffect(() => {
    if (!authReady || !user) return;
    void loadSummary();
    const unsub = onSnapshot(
      query(collection(db, 'assignments'), where('providerOwnerUid', '==', user.uid), limit(50)),
      (snap) => setAssignments(snap.docs.map((d) => d.data() as FirestoreAssignmentDoc)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'assignments')
    );
    return unsub;
  }, [authReady, user]);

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
          <h1 className="font-display text-xl font-bold text-[#17191F] mb-2">Provider Portal</h1>
          <p className="text-sm text-[#687386] mb-5">
            Sign in with your Google account to view leads explicitly assigned to your provider
            profile. Cross-provider access is blocked by Firestore security rules.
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

  async function handleStatus(assignmentId: string, status: 'accepted' | 'rejected' | 'completed') {
    if (!user) return;
    setBusyId(assignmentId);
    setFeedback(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/assignments/${encodeURIComponent(assignmentId)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          status,
          ...(status === 'rejected' ? { rejectionReason: 'Outside current capacity' } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || 'Unable to update assignment.');
        return;
      }
      setFeedback(
        data.replacementProviderId
          ? `Assignment rejected. Replacement provider ${data.replacementProviderId} assigned.`
          : `Assignment updated to ${status}.`
      );
      await loadSummary();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update assignment.');
    } finally {
      setBusyId(null);
    }
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredAssignments = assignments.filter((item) => {
    const matchesStatus = statusFilter === 'all' || item.assignmentStatus === statusFilter;
    const matchesSearch =
      !normalizedSearch ||
      item.customerName.toLowerCase().includes(normalizedSearch) ||
      item.normalizedMobile.includes(normalizedSearch) ||
      item.city.toLowerCase().includes(normalizedSearch) ||
      item.serviceId.toLowerCase().includes(normalizedSearch);
    return matchesStatus && matchesSearch;
  });

  return (
    <section className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-10">
      <div className="pb-6 border-b border-[#E7E9EF]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#687386] mb-1">
          Provider Workspace
        </p>
        <h1 className="font-display text-2xl font-bold text-[#17191F]">Assigned Leads</h1>
        <p className="text-[13px] text-[#687386] mt-0.5">
          Signed in as {user.email} · Showing strictly your authorized assignments
        </p>
      </div>

      {summary && (
        <div className="mt-5 rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E7E9EF]">
          <div className="p-4">
            <p className="text-xs font-medium text-[#687386]">Quota ({summary.period})</p>
            <p className="font-display text-xl font-bold tabular-nums text-[#17191F] mt-1">
              {summary.leadsReceived}/{summary.monthlyQuota}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#687386]">Remaining</p>
            <p className="font-display text-xl font-bold tabular-nums text-[#16865B] mt-1">
              {summary.remainingQuota}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#687386]">Subscription</p>
            <p className="text-sm font-semibold text-[#17191F] mt-1.5">{summary.subscriptionStatus}</p>
            <p className="text-[11px] text-[#929AAA]">
              {summary.subscriptionExpiresAt
                ? `Expires ${new Date(summary.subscriptionExpiresAt).toLocaleDateString()}`
                : 'No expiry configured'}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs font-medium text-[#687386]">Assignments</p>
            <p className="font-display text-xl font-bold tabular-nums text-[#17191F] mt-1">
              {summary.totalAssignments}
            </p>
          </div>
        </div>
      )}

      {summaryError && (
        <div className="mt-4 rounded-md border border-[#EED39B] bg-[#FDF4E3] px-4 py-2.5 text-[13px] text-[#845A10]">
          {summaryError}
        </div>
      )}

      {feedback && (
        <div className="mt-4 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-4 py-2.5 text-[13px] text-[#17191F]">
          {feedback}
        </div>
      )}

      <div className="mt-6 flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search customer, mobile, city, or service..."
          className="flex-1 h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-3 text-[13px] text-[#17191F]"
        >
          <option value="all">All statuses</option>
          <option value="assigned">Assigned</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
          <option value="completed">Completed</option>
          <option value="replaced">Replaced</option>
        </select>
      </div>

      <div className="mt-4 space-y-3">
        {filteredAssignments.map((item) => (
          <div
            key={item.id}
            className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-[#17191F]">{item.customerName}</span>
                <span className="text-[#687386]">· {item.serviceId}</span>
                <span className="text-[#687386]">· {item.city}</span>
              </div>
              <p className="text-[13px] text-[#687386] mt-1">{item.description}</p>
              <p className="text-xs text-[#929AAA] mt-1.5 tabular-nums">
                Mobile: {item.normalizedMobile} · Role: {item.roleType} · Status: {item.assignmentStatus}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {item.assignmentStatus === 'assigned' && (
                <>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleStatus(item.id, 'accepted')}
                    className="h-8 px-3 rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-xs font-semibold text-[#FFFFFF] disabled:opacity-60"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleStatus(item.id, 'rejected')}
                    className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#687386] disabled:opacity-60"
                  >
                    Reject
                  </button>
                </>
              )}
              {item.assignmentStatus === 'accepted' && (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleStatus(item.id, 'completed')}
                  className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F] disabled:opacity-60"
                >
                  Mark Completed
                </button>
              )}
            </div>
          </div>
        ))}

        {filteredAssignments.length === 0 && (
          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-8 text-center text-sm text-[#687386]">
            No leads are assigned to this account yet. An administrator can link your account to a provider profile to receive assignments.
          </div>
        )}
      </div>
    </section>
  );
}
