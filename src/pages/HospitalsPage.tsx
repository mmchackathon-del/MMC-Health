import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ExternalLink,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  PhoneCall,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchDataSources, fetchHealthcareFacilities } from '../lib/hospitalService';
import type {
  FacilityDataSourceRecord,
  FacilityVerificationStatus,
  HealthcareFacilityWithDetails,
} from '../types/database';
import {
  attachDistances,
  filterFacilities,
  getUniqueFacetOptions,
  paginateItems,
  sanitizeExternalUrl,
  sanitizePhoneHref,
  sortFacilities,
  SUPPORTED_COUNTRIES,
  type FacilitySortOption,
} from '../utils/facilityUtils';
import { buildDirectionsUrl, formatDistanceKm, type GeoCoordinates } from '../utils/geo';
import { AppLink, Button } from '../components/ui/Button';
import { AccessibleModal } from '../components/ui/Overlay';
import { LoadingState } from '../components/ui/Feedback';
import { SupabaseNotice } from '../components/shared/SupabaseNotice';
import { HospitalMap } from '../components/hospitals/HospitalMap';

const PAGE_SIZE = 12;

function getVerificationLabel(status: FacilityVerificationStatus, p3: ReturnType<typeof useApp>['p3']) {
  switch (status) {
    case 'verified':
      return { text: p3.directory.statusVerified, tone: 'text-success' };
    case 'registered':
      return { text: p3.directory.statusRegistered, tone: 'text-brand' };
    case 'disputed':
      return { text: p3.directory.statusDisputed, tone: 'text-warning' };
    default:
      return { text: p3.directory.statusUnverified, tone: 'text-ink-muted' };
  }
}

export function HospitalsPage() {
  const { p3, language } = useApp();
  const [countryCode, setCountryCode] = useState<string>('NP');
  const [loading, setLoading] = useState<boolean>(true);
  const [facilities, setFacilities] = useState<HealthcareFacilityWithDetails[]>([]);
  const [dataSources, setDataSources] = useState<FacilityDataSourceRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

  // Filter states
  const [query, setQuery] = useState('');
  const [province, setProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [facilityType, setFacilityType] = useState('');
  const [service, setService] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [emergencyVerifiedOnly, setEmergencyVerifiedOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<FacilitySortOption>('name_asc');
  const [page, setPage] = useState(1);

  // Ephemeral browser geolocation (never saved to DB or localStorage)
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [userLocation, setUserLocation] = useState<GeoCoordinates | null>(null);
  const [locationError, setLocationError] = useState('');
  const [selectedMapId, setSelectedMapId] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([fetchHealthcareFacilities(), fetchDataSources()])
      .then(([facRes, srcRes]) => {
        if (!active) return;
        if (facRes.ok && facRes.data) {
          setFacilities(facRes.data);
          setErrorMsg('');
          setSchemaPending(false);
        } else if (facRes.code === 'schema_pending') {
          setFacilities([]);
          setErrorMsg('');
          setSchemaPending(true);
        } else if (facRes.code !== 'not_configured') {
          setErrorMsg(facRes.error ?? 'Unable to load facilities.');
          setSchemaPending(false);
        }
        if (srcRes.ok && srcRes.data) {
          setDataSources(srcRes.data);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedCountry = SUPPORTED_COUNTRIES.find((c) => c.code === countryCode) ?? SUPPORTED_COUNTRIES[0];
  const withDistances = useMemo(
    () => attachDistances(facilities, userLocation),
    [facilities, userLocation]
  );

  const facets = useMemo(() => {
    const inCountry = withDistances.filter((f) => f.country_code.toUpperCase() === countryCode);
    return getUniqueFacetOptions(inCountry);
  }, [withDistances, countryCode]);

  const filteredSorted = useMemo(() => {
    const filtered = filterFacilities(withDistances, {
      query,
      countryCode,
      province,
      district,
      municipality,
      facilityType,
      service,
      specialization,
      emergencyVerifiedOnly,
      verifiedOnly,
    });
    return sortFacilities(filtered, sortBy);
  }, [
    withDistances,
    query,
    countryCode,
    province,
    district,
    municipality,
    facilityType,
    service,
    specialization,
    emergencyVerifiedOnly,
    verifiedOnly,
    sortBy,
  ]);

  const paginated = useMemo(
    () => paginateItems(filteredSorted, page, PAGE_SIZE),
    [filteredSorted, page]
  );

  const lastSyncedText = useMemo(() => {
    const dates = dataSources
      .map((s) => s.last_synced_at)
      .filter((d): d is string => Boolean(d))
      .sort()
      .reverse();
    if (dates.length === 0) return p3.directory.notSyncedYet;
    return new Date(dates[0]).toLocaleDateString(language === 'ne' ? 'ne-NP' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, [dataSources, language, p3.directory.notSyncedYet]);

  const hasActiveFilters = Boolean(
    query || province || district || municipality || facilityType || service || specialization || emergencyVerifiedOnly || verifiedOnly
  );

  const resetFilters = () => {
    setQuery('');
    setProvince('');
    setDistrict('');
    setMunicipality('');
    setFacilityType('');
    setService('');
    setSpecialization('');
    setEmergencyVerifiedOnly(false);
    setVerifiedOnly(false);
    setPage(1);
  };

  const handleRequestLocation = () => {
    setLocationModalOpen(false);
    setLocationError('');
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError(p3.directory.locationUnsupportedError);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setSortBy('distance');
        setPage(1);
      },
      () => {
        setLocationError(p3.directory.locationDeniedError);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <header className="flex flex-col gap-5 border-b border-border pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-brand">{p3.directory.eyebrow}</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {p3.directory.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-ink-muted">{p3.directory.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {userLocation ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => {
                setUserLocation(null);
                if (sortBy === 'distance') setSortBy('name_asc');
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>{p3.directory.clearLocation}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => setLocationModalOpen(true)}
            >
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
              <span>{p3.directory.useMyLocation}</span>
            </Button>
          )}
          <AppLink to="/emergency" variant="emergency" size="md">
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
            <span>102</span>
          </AppLink>
        </div>
      </header>

      <div className="mt-6 space-y-4">
        <SupabaseNotice compact />

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-3xl">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
              <span>{p3.directory.dataSourceTitle}</span>
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              {p3.directory.dataSourceBody}
            </p>
            <p className="mt-1.5 text-xs text-ink-muted">
              {p3.directory.coverageNote} · <span className="font-medium text-ink">{p3.directory.lastUpdatedLabel}</span> {lastSyncedText}
            </p>
          </div>
          {selectedCountry.registryUrl ? (
            <a
              href={selectedCountry.registryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3.5 text-sm font-medium text-ink hover:bg-surface-subtle cc-transition"
            >
              <span>{p3.directory.dataSourceLinkLabel}</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>

      {locationError ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{locationError}</span>
        </div>
      ) : null}

      {userLocation ? (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-xl border border-teal/35 bg-teal-soft px-4 py-3 text-sm text-ink"
        >
          <LocateFixed className="h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
          <span>{p3.directory.locationActiveLabel}</span>
        </div>
      ) : null}

      {schemaPending ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-brand/30 bg-brand-soft p-4 text-sm text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>
            {language === 'ne'
              ? 'जडान गरिएको Supabase डाटाबेसमा चरण ३ अस्पताल निर्देशिका तालिकाहरू अझै सेटअप भएका छैनन्। अधिकृत सुविधाहरू प्रकाशित गर्न प्रशासन कन्सोल प्रयोग गर्नुहोस्।'
              : 'The Phase 3 hospital directory tables are not initialized on the connected database yet. Once migration 0002_phase3_hospitals_emergency.sql is applied, verified registry records will appear here.'}
          </span>
        </div>
      ) : null}

      {errorMsg ? (
        <div role="alert" className="mt-4 rounded-xl border border-emergency/35 bg-emergency-soft p-4 text-sm text-ink">
          {errorMsg}
        </div>
      ) : null}

      {/* Filter & Search Bar */}
      <section aria-label={p3.directory.searchLabel} className="mt-6 rounded-xl border border-border bg-surface p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label htmlFor="hospital-search" className="block text-xs font-semibold text-ink-secondary">
              {p3.directory.searchLabel}
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input
                id="hospital-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={p3.directory.searchPlaceholder}
                className="min-h-11 w-full rounded-lg border border-border-strong bg-canvas pl-10 pr-3 text-sm text-ink"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="hospital-country" className="block text-xs font-semibold text-ink-secondary">
              {p3.directory.countryLabel}
            </label>
            <select
              id="hospital-country"
              value={countryCode}
              onChange={(e) => {
                setCountryCode(e.target.value);
                resetFilters();
              }}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
            >
              {SUPPORTED_COUNTRIES.map((country) => (
                <option key={country.code} value={country.code}>
                  {language === 'ne' ? country.nameNe : country.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="hospital-sort" className="block text-xs font-semibold text-ink-secondary">
              {p3.directory.sortLabel}
            </label>
            <select
              id="hospital-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as FacilitySortOption);
                setPage(1);
              }}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
            >
              <option value="name_asc">{p3.directory.sortNameAsc}</option>
              <option value="name_desc">{p3.directory.sortNameDesc}</option>
              <option value="distance" disabled={!userLocation}>
                {p3.directory.sortDistance}
              </option>
              <option value="recently_verified">{p3.directory.sortRecentlyVerified}</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {[
            { id: 'prov', label: p3.directory.provinceLabel, value: province, set: setProvince, opts: facets.provinces },
            { id: 'dist', label: p3.directory.districtLabel, value: district, set: setDistrict, opts: facets.districts },
            { id: 'muni', label: p3.directory.municipalityLabel, value: municipality, set: setMunicipality, opts: facets.municipalities },
            { id: 'type', label: p3.directory.facilityTypeLabel, value: facilityType, set: setFacilityType, opts: facets.types },
            { id: 'svc', label: p3.directory.serviceLabel, value: service, set: setService, opts: facets.services },
            { id: 'spec', label: p3.directory.specializationLabel, value: specialization, set: setSpecialization, opts: facets.specializations },
          ].map((f) => (
            <div key={f.id}>
              <label htmlFor={`filter-${f.id}`} className="block text-xs font-medium text-ink-muted">
                {f.label}
              </label>
              <select
                id={`filter-${f.id}`}
                value={f.value}
                onChange={(e) => {
                  f.set(e.target.value);
                  setPage(1);
                }}
                disabled={f.opts.length === 0}
                className="mt-1 min-h-10 w-full rounded-lg border border-border bg-canvas px-2.5 text-sm text-ink disabled:opacity-55"
              >
                <option value="">{p3.directory.allOption}</option>
                {f.opts.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-4 text-sm text-ink">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={emergencyVerifiedOnly}
                onChange={(e) => {
                  setEmergencyVerifiedOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 accent-brand"
              />
              <span>{p3.directory.emergencyVerifiedOnly}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => {
                  setVerifiedOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 accent-brand"
              />
              <span>{p3.directory.verifiedOnly}</span>
            </label>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-sm font-medium text-brand hover:underline cursor-pointer"
              >
                {p3.directory.clearFilters}
              </button>
            ) : null}
          </div>

          <div className="inline-flex rounded-lg border border-border-strong bg-canvas p-1" role="group" aria-label="View mode">
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium cursor-pointer cc-transition ${
                viewMode === 'list' ? 'bg-brand text-on-brand' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              <List className="h-4 w-4" aria-hidden="true" />
              <span>{p3.directory.listView}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'map'}
              onClick={() => setViewMode('map')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium cursor-pointer cc-transition ${
                viewMode === 'map' ? 'bg-brand text-on-brand' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              <span>{p3.directory.mapView}</span>
            </button>
          </div>
        </div>
      </section>

      <p className="mt-4 text-xs text-ink-muted">{p3.directory.openHoursDisclaimer}</p>

      {/* Main content area */}
      <div className="mt-6">
        {countryCode !== 'NP' ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center">
            <Building2 className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">{p3.directory.countryNotConfiguredTitle}</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-ink-muted">
              {p3.directory.countryNotConfiguredBody}
            </p>
          </div>
        ) : loading ? (
          <LoadingState label="Loading healthcare facilities..." />
        ) : viewMode === 'map' ? (
          <HospitalMap
            facilities={filteredSorted}
            userLocation={userLocation}
            selectedId={selectedMapId}
            onSelectFacility={setSelectedMapId}
          />
        ) : filteredSorted.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center sm:p-10">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Building2 className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-ink">{p3.directory.emptyTitle}</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              {hasActiveFilters ? p3.directory.emptyFilteredBody : p3.directory.emptyBody}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {hasActiveFilters ? (
                <Button type="button" variant="outline" size="md" onClick={resetFilters}>
                  {p3.directory.clearFilters}
                </Button>
              ) : null}
              <Button type="button" variant="outline" size="md" onClick={() => setViewMode('map')}>
                <MapIcon className="h-4 w-4" aria-hidden="true" />
                <span>{p3.directory.mapView}</span>
              </Button>
              <AppLink to="/dashboard/admin" variant="primary" size="md">
                {p3.directory.emptyAdminCta}
              </AppLink>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm font-medium text-ink-secondary tabular-nums">
              {paginated.total} {p3.directory.resultsCount}
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {paginated.items.map((facility) => {
                const badge = getVerificationLabel(facility.verification_status, p3);
                const telHref = sanitizePhoneHref(facility.phone);
                const webHref = sanitizeExternalUrl(facility.official_website);
                const directionsUrl = buildDirectionsUrl({
                  latitude: facility.latitude,
                  longitude: facility.longitude,
                  name: facility.name,
                  address: facility.address,
                  municipality: facility.municipality,
                  countryCode: facility.country_code,
                });

                return (
                  <article
                    key={facility.id}
                    className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-brand">{facility.facility_type}</span>
                        <span className={`inline-flex items-center gap-1 font-medium ${badge.tone}`}>
                          {facility.verification_status === 'verified' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : null}
                          <span>{badge.text}</span>
                        </span>
                      </div>

                      <h3 className="mt-2 font-display text-lg font-bold text-ink">
                        <AppLink to={`/hospitals/${facility.slug}`} className="hover:text-brand hover:underline">
                          {facility.name}
                        </AppLink>
                      </h3>

                      <p className="mt-1.5 flex items-start gap-1.5 text-sm text-ink-muted">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                        <span>
                          {[facility.address, facility.municipality, facility.district, facility.province]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </p>

                      {typeof facility.distanceKm === 'number' ? (
                        <p className="mt-1.5 text-xs font-semibold text-teal tabular-nums">
                          {formatDistanceKm(facility.distanceKm)}
                        </p>
                      ) : null}

                      <div className="mt-3 space-y-1 text-xs text-ink-muted">
                        <p>
                          <span className="font-medium text-ink-secondary">Phone:</span>{' '}
                          {facility.phone ?? p3.directory.unavailable}
                        </p>
                        <p>
                          <span className="font-medium text-ink-secondary">Website:</span>{' '}
                          {webHref ? (
                            <a href={webHref} target="_blank" rel="noopener noreferrer" className="text-brand underline">
                              {webHref}
                            </a>
                          ) : (
                            p3.directory.unavailable
                          )}
                        </p>
                        {facility.emergency_services_verified ? (
                          <p className="font-semibold text-emergency">{p3.directory.emergencyVerifiedBadge}</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                      <AppLink to={`/hospitals/${facility.slug}`} variant="primary" size="sm">
                        {p3.directory.viewDetails}
                      </AppLink>
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3 text-sm font-medium text-ink hover:bg-surface-subtle cc-transition"
                      >
                        <span>{p3.directory.directions}</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                      {telHref ? (
                        <a
                          href={telHref}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3 text-sm font-medium text-success hover:bg-surface-subtle cc-transition"
                        >
                          <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{p3.directory.callFacility}</span>
                        </a>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>

            {paginated.totalPages > 1 ? (
              <div className="mt-8 flex items-center justify-center gap-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={paginated.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {p3.directory.previousPage}
                </Button>
                <span className="text-sm text-ink-secondary tabular-nums">
                  {p3.directory.pageOf} {paginated.page} / {paginated.totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={paginated.page >= paginated.totalPages}
                  onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
                >
                  {p3.directory.nextPage}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Geolocation permission explanation modal */}
      <AccessibleModal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        title={p3.directory.locationExplainTitle}
      >
        <p className="text-sm leading-relaxed text-ink-secondary">{p3.directory.locationExplainBody}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" size="md" onClick={() => setLocationModalOpen(false)}>
            {p3.directory.locationCancelButton}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={handleRequestLocation}>
            {p3.directory.locationAllowButton}
          </Button>
        </div>
      </AccessibleModal>
    </div>
  );
}
