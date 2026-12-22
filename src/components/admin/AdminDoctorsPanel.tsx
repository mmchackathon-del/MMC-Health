import { useEffect, useState } from 'react';
import { ExternalLink, FileText, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  createSignedDocumentUrl,
  fetchAllDoctorsForAdmin,
  fetchDoctorCredentials,
  reviewDoctorVerificationAsAdmin,
} from '../../lib/doctorAppointmentService';
import type {
  DoctorCredentialRecord,
  DoctorProfileRecord,
  DoctorVerificationRecord,
  DoctorVerificationStatus,
} from '../../types/database';
import { getDoctorVerificationBadgeTone } from '../../utils/appointmentUtils';
import { Button } from '../ui/Button';

export function AdminDoctorsPanel() {
  const { p4, pushToast } = useApp();
  const [doctors, setDoctors] = useState<DoctorProfileRecord[]>([]);
  const [filterStatus, setFilterStatus] = useState<'' | DoctorVerificationStatus>('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [credentials, setCredentials] = useState<DoctorCredentialRecord[]>([]);
  const [note, setNote] = useState('');
  const [acting, setActing] = useState(false);

  const loadDoctors = async () => {
    const res = await fetchAllDoctorsForAdmin();
    if (res.ok && res.data) {
      setDoctors(res.data);
    }
  };

  useEffect(() => {
    void loadDoctors();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setCredentials([]);
      return;
    }
    fetchDoctorCredentials(selectedId).then((res) => {
      setCredentials(res.ok && res.data ? res.data : []);
    });
  }, [selectedId]);

  const filtered = filterStatus
    ? doctors.filter((d) => d.verification_status === filterStatus)
    : doctors;

  const selected = doctors.find((d) => d.user_id === selectedId) ?? null;

  const handleReview = async (
    newStatus: DoctorVerificationStatus,
    actionType: DoctorVerificationRecord['action_type']
  ) => {
    if (!selected) return;
    setActing(true);
    const res = await reviewDoctorVerificationAsAdmin({
      doctorId: selected.user_id,
      newStatus,
      actionType,
      notes: note,
    });
    setActing(false);
    if (!res.ok) {
      pushToast({ title: res.error ?? 'Verification update failed.', tone: 'error' });
      return;
    }
    pushToast({ title: `Doctor marked ${newStatus}.`, tone: 'success' });
    setNote('');
    await loadDoctors();
  };

  const openFile = async (path: string) => {
    const res = await createSignedDocumentUrl('doctor-credentials', path);
    if (res.ok && res.data) {
      window.open(res.data, '_blank', 'noopener,noreferrer');
    } else {
      pushToast({ title: res.error ?? 'Unable to open document.', tone: 'error' });
    }
  };

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <ShieldCheck className="h-5 w-5 text-brand" aria-hidden="true" />
            <span>{p4.adminDoctors.title}</span>
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-ink-muted">{p4.adminDoctors.subtitle}</p>
        </div>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as '' | DoctorVerificationStatus)}
          className="min-h-10 rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
        >
          <option value="">{p4.adminDoctors.filterAll}</option>
          {(['pending', 'under_review', 'verified', 'rejected', 'suspended'] as const).map((s) => (
            <option key={s} value={s}>
              {p4.adminDoctors.statusLabels[s]}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-ink-muted">
          {p4.adminDoctors.emptyList}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            {filtered.map((doc) => (
              <button
                key={doc.user_id}
                type="button"
                onClick={() => setSelectedId(doc.user_id)}
                className={`w-full rounded-xl border p-4 text-left cursor-pointer cc-transition ${
                  selectedId === doc.user_id
                    ? 'border-brand bg-brand-soft/60'
                    : 'border-border bg-surface hover:border-border-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-ink">{doc.full_name}</p>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${getDoctorVerificationBadgeTone(
                      doc.verification_status
                    )}`}
                  >
                    {p4.adminDoctors.statusLabels[doc.verification_status]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  {doc.specialization ?? 'Specialization pending'} · {doc.registration_number ?? 'No license #'}
                </p>
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-surface p-6 lg:col-span-7">
            {!selected ? (
              <p className="text-sm text-ink-muted">Select a doctor profile from the queue to review credentials.</p>
            ) : (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xl font-bold text-ink">{selected.full_name}</h3>
                  <p className="text-sm text-ink-muted">
                    {selected.qualifications ?? '—'} · {selected.hospital_affiliation ?? '—'}
                  </p>
                  <p className="mt-1 font-mono text-xs text-ink-secondary">
                    Registration: {selected.registration_number ?? '—'}
                  </p>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-ink">{p4.adminDoctors.credentialsHeading}</h4>
                  {credentials.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-muted">{p4.adminDoctors.noCredentials}</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {credentials.map((c) => (
                        <li
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3 py-2 text-xs"
                        >
                          <span className="flex items-center gap-2 text-ink">
                            <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
                            <span>
                              {c.title} ({c.credential_number ?? 'No #'})
                            </span>
                          </span>
                          {c.storage_path ? (
                            <button
                              type="button"
                              onClick={() => openFile(c.storage_path as string)}
                              className="inline-flex items-center gap-1 font-medium text-brand hover:underline cursor-pointer"
                            >
                              <span>{p4.adminDoctors.openDocument}</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <label htmlFor="admin-doc-note" className="block text-xs font-medium text-ink-secondary">
                    {p4.adminDoctors.notesLabel}
                  </label>
                  <textarea
                    id="admin-doc-note"
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={p4.adminDoctors.notesPlaceholder}
                    className="mt-1.5 w-full rounded-lg border border-border-strong bg-canvas p-3 text-sm text-ink"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={acting}
                    onClick={() => handleReview('under_review', 'under_review')}
                  >
                    {p4.adminDoctors.markUnderReview}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={acting}
                    onClick={() => handleReview('verified', 'verified')}
                  >
                    {p4.adminDoctors.verifyButton}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={acting}
                    onClick={() => handleReview('under_review', 'info_requested')}
                  >
                    {p4.adminDoctors.requestInfoButton}
                  </Button>
                  <Button
                    type="button"
                    variant="emergency"
                    size="sm"
                    disabled={acting}
                    onClick={() => handleReview('rejected', 'rejected')}
                  >
                    {p4.adminDoctors.rejectButton}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={acting}
                    onClick={() => handleReview('suspended', 'suspended')}
                  >
                    {p4.adminDoctors.suspendButton}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
