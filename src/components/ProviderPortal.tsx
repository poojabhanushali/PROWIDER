import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  updateAssignmentStatus,
  type FirestoreAssignmentDoc,
} from '../services/firestoreService';
import { useAuth } from './AuthContext';

export function ProviderPortal() {
  const { user, authReady, signInWithGoogle, signingIn, authError } = useAuth();
  const [assignments, setAssignments] = useState<FirestoreAssignmentDoc[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'assignments'),
        where('providerOwnerUid', '==', user.uid),
        limit(50)
      ),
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

  async function handleStatus(
    assignmentId: string,
    status: 'accepted' | 'rejected' | 'completed'
  ) {
    setBusyId(assignmentId);
    setFeedback(null);
    try {
      await updateAssignmentStatus(
        assignmentId,
        status,
        status === 'rejected' ? 'Outside current capacity' : undefined
      );
      setFeedback(`Assignment updated to ${status}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update assignment.');
    } finally {
      setBusyId(null);
    }
  }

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

      {feedback && (
        <div className="mt-4 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] px-4 py-2.5 text-[13px] text-[#17191F]">
          {feedback}
        </div>
      )}

      <div className="mt-6 space-y-3">
        {assignments.map((item) => (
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
                    className="h-8 px-3 rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-xs font-semibold text-[#FFFFFF]"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleStatus(item.id, 'rejected')}
                    className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#687386]"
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
                  className="h-8 px-3 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-xs font-semibold text-[#17191F]"
                >
                  Mark Completed
                </button>
              )}
            </div>
          </div>
        ))}

        {assignments.length === 0 && (
          <div className="rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-8 text-center text-sm text-[#687386]">
            No leads are assigned to this account yet. An administrator can link your account UID to a provider profile to receive real-time assignments.
          </div>
        )}
      </div>
    </section>
  );
}
