import { useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, PhoneCall, ShieldAlert } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { HealthcareFacilityWithDetails } from '../../types/database';
import { buildDirectionsUrl, formatDistanceKm, isValidCoordinate, NEPAL_DEFAULT_CENTER, NEPAL_DEFAULT_ZOOM, type GeoCoordinates } from '../../utils/geo';
import { sanitizePhoneHref } from '../../utils/facilityUtils';
import { AppLink } from '../ui/Button';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ?? '';

export function isGoogleMapsConfigured(): boolean {
  return MAPS_API_KEY.length > 0;
}

function FacilityAdvancedMarker({
  facility,
  selected,
  onSelect,
}: {
  facility: HealthcareFacilityWithDetails;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const { p3 } = useApp();
  const [markerRef, marker] = useAdvancedMarkerRef();

  const position = {
    lat: facility.latitude as number,
    lng: facility.longitude as number,
  };
  const telHref = sanitizePhoneHref(facility.phone);
  const directionsUrl = buildDirectionsUrl({
    latitude: facility.latitude,
    longitude: facility.longitude,
    name: facility.name,
    address: facility.address,
    municipality: facility.municipality,
    countryCode: facility.country_code,
  });

  const isVerified = facility.verification_status === 'verified';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        title={facility.name}
        onClick={() => onSelect(facility.id)}
      >
        <Pin
          background={facility.emergency_services_verified ? '#b91c1c' : isVerified ? '#0369a1' : '#475569'}
          borderColor="#ffffff"
          glyphColor="#ffffff"
          scale={selected ? 1.25 : 1}
        />
      </AdvancedMarker>
      {selected && marker ? (
        <InfoWindow
          anchor={marker}
          maxWidth={280}
          onCloseClick={() => onSelect('')}
        >
          <div className="space-y-1.5 p-1 text-slate-900">
            <p className="text-sm font-bold leading-snug">{facility.name}</p>
            <p className="text-xs text-slate-600">
              {facility.facility_type} · {facility.municipality}, {facility.district}
            </p>
            {typeof facility.distanceKm === 'number' ? (
              <p className="text-xs font-semibold text-sky-700">
                {formatDistanceKm(facility.distanceKm)}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 pt-1.5">
              <AppLink
                to={`/hospitals/${facility.slug}`}
                className="text-xs font-semibold text-sky-700 underline"
              >
                {p3.directory.viewDetails}
              </AppLink>
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 underline"
              >
                <span>{p3.directory.directions}</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              {telHref ? (
                <a
                  href={telHref}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 underline"
                >
                  <PhoneCall className="h-3 w-3" aria-hidden="true" />
                  <span>{p3.directory.callFacility}</span>
                </a>
              ) : null}
            </div>
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}

export function HospitalMap({
  facilities,
  userLocation = null,
  heightClass = 'h-[460px]',
  defaultZoom,
  region = 'NP',
  selectedId: controlledSelectedId,
  onSelectFacility,
}: {
  facilities: readonly HealthcareFacilityWithDetails[];
  userLocation?: GeoCoordinates | null;
  heightClass?: string;
  defaultZoom?: number;
  region?: string;
  selectedId?: string;
  onSelectFacility?: (id: string) => void;
}) {
  const { language, p3, gmpQuotaExceeded } = useApp();
  const [internalSelectedId, setInternalSelectedId] = useState<string>('');

  const selectedId = controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;
  const setSelectedId = (id: string) => {
    setInternalSelectedId(id);
    onSelectFacility?.(id);
  };

  const mappable = facilities.filter((f) => isValidCoordinate(f.latitude, f.longitude));
  const initialCenter =
    userLocation && isValidCoordinate(userLocation.lat, userLocation.lng)
      ? userLocation
      : mappable.length > 0
        ? { lat: mappable[0].latitude as number, lng: mappable[0].longitude as number }
        : NEPAL_DEFAULT_CENTER;
  const initialZoom =
    defaultZoom ?? (userLocation ? 12 : mappable.length === 1 ? 14 : mappable.length > 1 ? 10 : NEPAL_DEFAULT_ZOOM);

  if (!MAPS_API_KEY || gmpQuotaExceeded) {
    return (
      <div className="rounded-xl border border-border bg-surface p-6 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface-subtle text-ink-muted">
          <MapPin className="h-5 w-5" aria-hidden="true" />
        </span>
        <h3 className="mt-3 text-base font-semibold text-ink">{p3.directory.mapFallbackTitle}</h3>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
          {p3.directory.mapFallbackBody}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className={`relative w-full overflow-hidden rounded-xl border border-border bg-surface-subtle ${heightClass}`}>
        <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language={language} region={region}>
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={initialCenter}
            defaultZoom={initialZoom}
            gestureHandling="cooperative"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="h-full w-full"
          >
            {userLocation && isValidCoordinate(userLocation.lat, userLocation.lng) ? (
              <AdvancedMarker position={userLocation} title="Your temporary location">
                <Pin background="#0f766e" borderColor="#ffffff" glyphColor="#ffffff" scale={0.95} />
              </AdvancedMarker>
            ) : null}

            {mappable.map((facility) => (
              <FacilityAdvancedMarker
                key={facility.id}
                facility={facility}
                selected={selectedId === facility.id}
                onSelect={setSelectedId}
              />
            ))}
          </GoogleMap>
        </APIProvider>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-ink-muted">
        <p className="flex items-start gap-1.5">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>{p3.directory.mapNonEmergencyNote}</span>
        </p>
        {mappable.length === 0 ? (
          <p className="font-medium text-ink-secondary">{p3.directory.noCoordsOnMap}</p>
        ) : null}
      </div>
    </div>
  );
}
