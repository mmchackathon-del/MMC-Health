import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  MapPin,
  Search,
  ShieldCheck,
  Stethoscope,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchVerifiedDoctors } from '../lib/doctorAppointmentService';
import type { ConsultationMethod, DoctorProfileRecord } from '../types/database';
import { filterDoctors, getDoctorFacetOptions } from '../utils/appointmentUtils';
import { sanitizeExternalUrl } from '../utils/facilityUtils';
import { getInitials } from '../utils/authValidation';
import { AppLink, Button } from '../components/ui/Button';
import { LoadingState } from '../components/ui/Feedback';
import { SupabaseNotice } from '../components/shared/SupabaseNotice';

export function DoctorsPage() {
  const { p4 } = useApp();
  const [loading, setLoading] = useState(true);
  const [doctors, setDoctors] = useState<DoctorProfileRecord[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [query, setQuery] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [hospital, setHospital] = useState('');
  const [location, setLocation] = useState('');
  const [method, setMethod] = useState<'' | ConsultationMethod>('');
  const [availableOnly, setAvailableOnly] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchVerifiedDoctors()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setDoctors(res.data);
          setSchemaPending(false);
          setErrorMsg('');
        } else if (res.code === 'schema_pending') {
          setDoctors([]);
          setSchemaPending(true);
          setErrorMsg('');
        } else if (res.code !== 'not_configured') {
          setDoctors([]);
          setErrorMsg(res.error ?? 'Unable to load doctors.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const facets = useMemo(() => getDoctorFacetOptions(doctors), [doctors]);
  const filtered = useMemo(
    () =>
      filterDoctors(doctors, {
        query,
        specialization,
        hospital,
        location,
        method,
        availableOnly,
      }),
    [doctors, query, specialization, hospital, location, method, availableOnly]
  );

  const hasFilters = Boolean(query || specialization || hospital || location || method || availableOnly);

  const resetFilters = () => {
    setQuery('');
    setSpecialization('');
    setHospital('');
    setLocation('');
    setMethod('');
    setAvailableOnly(false);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <header className="flex flex-col gap-5 border-b border-border pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-teal">{p4.directory.eyebrow}</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {p4.directory.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-ink-muted">{p4.directory.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <AppLink to="/appointments" variant="outline" size="md">
            <Calendar className="h-4 w-4" aria-hidden="true" />
            <span>{p4.directory.myAppointmentsCta}</span>
          </AppLink>
          <AppLink to="/register" variant="primary" size="md">
            <Stethoscope className="h-4 w-4" aria-hidden="true" />
            <span>{p4.directory.doctorRegisterCta}</span>
          </AppLink>
        </div>
      </header>

      <div className="mt-6 space-y-4">
        <SupabaseNotice compact />

        {schemaPending ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-brand/30 bg-brand-soft p-4 text-sm text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>{p4.directory.schemaPendingNotice}</span>
          </div>
        ) : null}

        {errorMsg ? (
          <div role="alert" className="rounded-xl border border-emergency/35 bg-emergency-soft p-4 text-sm text-ink">
            {errorMsg}
          </div>
        ) : null}
      </div>

      {/* Filters */}
      <section aria-label={p4.directory.searchLabel} className="mt-6 rounded-xl border border-border bg-surface p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label htmlFor="doctor-search" className="block text-xs font-semibold text-ink-secondary">
              {p4.directory.searchLabel}
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input
                id="doctor-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={p4.directory.searchPlaceholder}
                className="min-h-11 w-full rounded-lg border border-border-strong bg-canvas pl-10 pr-3 text-sm text-ink"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="doctor-spec" className="block text-xs font-semibold text-ink-secondary">
              {p4.directory.specializationLabel}
            </label>
            <select
              id="doctor-spec"
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              disabled={facets.specializations.length === 0}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted"
            >
              <option value="">{p4.directory.allOption}</option>
              {facets.specializations.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="doctor-method" className="block text-xs font-semibold text-ink-secondary">
              {p4.directory.methodLabel}
            </label>
            <select
              id="doctor-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as '' | ConsultationMethod)}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
            >
              <option value="">{p4.directory.allOption}</option>
              <option value="in_person">{p4.directory.methodInPerson}</option>
              <option value="remote">{p4.directory.methodRemote}</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="doctor-hosp" className="block text-xs font-semibold text-ink-secondary">
              {p4.directory.hospitalLabel}
            </label>
            <select
              id="doctor-hosp"
              value={hospital}
              onChange={(e) => setHospital(e.target.value)}
              disabled={facets.hospitals.length === 0}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted"
            >
              <option value="">{p4.directory.allOption}</option>
              {facets.hospitals.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="doctor-loc" className="block text-xs font-semibold text-ink-secondary">
              {p4.directory.locationLabel}
            </label>
            <select
              id="doctor-loc"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              disabled={facets.locations.length === 0}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted"
            >
              <option value="">{p4.directory.allOption}</option>
              {facets.locations.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              <span>{p4.directory.availableOnlyLabel}</span>
            </label>
          </div>
        </div>

        {hasFilters ? (
          <div className="mt-4 border-t border-border pt-3">
            <button
              type="button"
              onClick={resetFilters}
              className="text-sm font-medium text-brand hover:underline cursor-pointer"
            >
              {p4.directory.clearFilters}
            </button>
          </div>
        ) : null}
      </section>

      {/* Results */}
      <div className="mt-6">
        {loading ? (
          <LoadingState label="Loading verified doctors..." />
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center sm:p-10">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-soft text-teal">
              <Stethoscope className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-ink">{p4.directory.emptyTitle}</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              {hasFilters ? p4.directory.emptyFilteredBody : p4.directory.emptyBody}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {hasFilters ? (
                <Button type="button" variant="outline" size="md" onClick={resetFilters}>
                  {p4.directory.clearFilters}
                </Button>
              ) : null}
              <AppLink to="/hospitals" variant="outline" size="md">
                <Building2 className="h-4 w-4" aria-hidden="true" />
                <span>Hospitals</span>
              </AppLink>
              <AppLink to="/register" variant="primary" size="md">
                {p4.directory.doctorRegisterCta}
              </AppLink>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm font-medium text-ink-secondary tabular-nums">
              {filtered.length} {p4.directory.resultsCount}
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((doc) => {
                const slug = doc.slug || doc.user_id;
                const photoUrl = sanitizeExternalUrl(doc.photo_url);
                const methods = doc.consultation_methods ?? ['in_person'];
                const locationText = [doc.municipality, doc.district, doc.province]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <article
                    key={doc.user_id}
                    className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5"
                  >
                    <div>
                      <div className="flex items-start gap-3.5">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-teal-soft font-semibold text-teal">
                          {photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={doc.full_name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span>{getInitials(doc.full_name)}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{p4.directory.verifiedBadge}</span>
                          </span>
                          <h2 className="mt-1 truncate font-display text-lg font-bold text-ink">
                            {doc.full_name}
                          </h2>
                          <p className="text-sm font-medium text-brand">
                            {doc.specialization ?? 'General Practitioner'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-1.5 text-xs text-ink-muted">
                        {doc.hospital_affiliation ? (
                          <p className="flex items-start gap-1.5">
                            <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{doc.hospital_affiliation}</span>
                          </p>
                        ) : null}
                        {locationText ? (
                          <p className="flex items-start gap-1.5">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{locationText}</span>
                          </p>
                        ) : null}
                        <p className="flex flex-wrap items-center gap-2 pt-1 text-ink-secondary">
                          {methods.includes('in_person') ? <span>{p4.directory.methodInPerson}</span> : null}
                          {methods.includes('remote') ? (
                            <span className="inline-flex items-center gap-1">
                              <Video className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                              <span>Remote (Phase 7 video)</span>
                            </span>
                          ) : null}
                        </p>
                        <p className="font-medium text-ink tabular-nums">
                          {typeof doc.consultation_fee_npr === 'number'
                            ? `${p4.directory.feePrefix} ${doc.consultation_fee_npr}`
                            : p4.directory.feeUnavailable}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
                      <AppLink to={`/doctors/${slug}`} variant="primary" size="sm">
                        {p4.directory.bookShortcut}
                      </AppLink>
                      <AppLink to={`/doctors/${slug}`} variant="outline" size="sm">
                        {p4.directory.viewProfile}
                      </AppLink>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
