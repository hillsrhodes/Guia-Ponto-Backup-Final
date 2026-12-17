/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';
import {
  SOROCABA_REGIONAL_HUBS,
  SorocabaHubPoint,
  findNearestSorocabaHub,
  detectSorocabaUserLocation,
  BrowserGeolocationResult
} from '../utils/sorocabaGeolocation';

export const SOROCABA_DEFAULT_COORDINATES = {
  lat: -23.5505,
  lng: -46.6333,
  zoom: 12,
  label: 'São Paulo - SP (Todo o Brasil)',
  city: 'São Paulo',
  neighborhood: 'Paulista'
};

export const SOROCABA_REGION_BOUNDS = {
  minLat: -33.8,
  maxLat: 5.3,
  minLng: -74.0,
  maxLng: -34.7
};

const STORAGE_KEY = 'guiaponto_national_hub_v1';
const SYNC_EVENT_NAME = 'guiaponto-national-geo-sync';

export function isCoordinateWithinSorocabaBounds(lat: number, lng: number): boolean {
  return (
    lat >= SOROCABA_REGION_BOUNDS.minLat &&
    lat <= SOROCABA_REGION_BOUNDS.maxLat &&
    lng >= SOROCABA_REGION_BOUNDS.minLng &&
    lng <= SOROCABA_REGION_BOUNDS.maxLng
  );
}

export function enforceSorocabaCoordinates(
  lat: number,
  lng: number,
  _forceLock = false
): {
  lat: number;
  lng: number;
  hub: SorocabaHubPoint;
  wasClampedToSorocaba: boolean;
} {
  const { nearestHub } = findNearestSorocabaHub(lat, lng);
  const inBounds = isCoordinateWithinSorocabaBounds(lat, lng);

  if (inBounds) {
    return {
      lat,
      lng,
      hub: nearestHub,
      wasClampedToSorocaba: false
    };
  }

  const defaultHub = SOROCABA_REGIONAL_HUBS[0]; // São Paulo Capital
  return {
    lat: defaultHub.lat,
    lng: defaultHub.lng,
    hub: defaultHub,
    wasClampedToSorocaba: true
  };
}

export interface SorocabaGeoCenterState {
  lat: number;
  lng: number;
  label: string;
  neighborhood: string;
  city: string;
  zoom: number;
  activeHubId: string;
  activeHub: SorocabaHubPoint;
  isGpsActive: boolean;
  isForcedSorocabaCenter: boolean;
  forceLockRegion: boolean;
  source: 'default-national' | 'gps-local' | 'manual-hub';
  statusMessage: string;
}

export interface UseSorocabaGeolocationCenterOptions {
  autoDetectOnMount?: boolean;
  defaultHubId?: string;
  enforceRegionLock?: boolean;
}

/**
 * Custom React Hook for nationwide geolocation centering across Brazil.
 */
export function useSorocabaGeolocationCenter(
  options: UseSorocabaGeolocationCenterOptions = {}
) {
  const {
    autoDetectOnMount = true,
    defaultHubId = 'sao-paulo',
    enforceRegionLock = false
  } = options;

  const initialHub =
    SOROCABA_REGIONAL_HUBS.find((h) => h.id === defaultHubId) ||
    SOROCABA_REGIONAL_HUBS[0];

  const [geoState, setGeoState] = useState<SorocabaGeoCenterState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.lat === 'number' && typeof parsed?.lng === 'number') {
          return parsed;
        }
      }
    } catch {}

    return {
      lat: initialHub.lat,
      lng: initialHub.lng,
      label: initialHub.label,
      neighborhood: initialHub.neighborhood,
      city: initialHub.city,
      zoom: 12,
      activeHubId: initialHub.id,
      activeHub: initialHub,
      isGpsActive: false,
      isForcedSorocabaCenter: false,
      forceLockRegion: enforceRegionLock,
      source: 'default-national',
      statusMessage: `Diretório Nacional · Centralizado em ${initialHub.label}`
    };
  });

  const [isLocating, setIsLocating] = useState<boolean>(false);

  const persistAndBroadcast = useCallback((nextState: SorocabaGeoCenterState) => {
    setGeoState(nextState);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      window.dispatchEvent(
        new CustomEvent(SYNC_EVENT_NAME, { detail: nextState })
      );
    } catch {}
  }, []);

  const forceCenterSorocaba = useCallback(
    (targetHubId = 'sao-paulo') => {
      const targetHub =
        SOROCABA_REGIONAL_HUBS.find((h) => h.id === targetHubId) ||
        SOROCABA_REGIONAL_HUBS[0];

      const nextState: SorocabaGeoCenterState = {
        lat: targetHub.lat,
        lng: targetHub.lng,
        label: targetHub.label,
        neighborhood: targetHub.neighborhood,
        city: targetHub.city,
        zoom: 13,
        activeHubId: targetHub.id,
        activeHub: targetHub,
        isGpsActive: false,
        isForcedSorocabaCenter: true,
        forceLockRegion: false,
        source: 'manual-hub',
        statusMessage: `Localização ajustada para ${targetHub.label} · Todo o Brasil`
      };

      persistAndBroadcast(nextState);
      return targetHub;
    },
    [persistAndBroadcast]
  );

  const selectHub = useCallback(
    (hub: SorocabaHubPoint) => {
      const nextState: SorocabaGeoCenterState = {
        lat: hub.lat,
        lng: hub.lng,
        label: hub.label,
        neighborhood: hub.neighborhood,
        city: hub.city,
        zoom: 13,
        activeHubId: hub.id,
        activeHub: hub,
        isGpsActive: false,
        isForcedSorocabaCenter: true,
        forceLockRegion: false,
        source: 'manual-hub',
        statusMessage: `Região selecionada: ${hub.label}`
      };

      persistAndBroadcast(nextState);
    },
    [persistAndBroadcast]
  );

  const refreshGpsWithSorocabaLock = useCallback(async (): Promise<BrowserGeolocationResult> => {
    setIsLocating(true);
    try {
      const result = await detectSorocabaUserLocation();
      const nextState: SorocabaGeoCenterState = {
        lat: result.lat,
        lng: result.lng,
        label: result.nearestHub.label,
        neighborhood: result.nearestHub.neighborhood,
        city: result.nearestHub.city,
        zoom: 13,
        activeHubId: result.nearestHub.id,
        activeHub: result.nearestHub,
        isGpsActive: true,
        isForcedSorocabaCenter: false,
        forceLockRegion: false,
        source: 'gps-local',
        statusMessage: result.statusMessage
      };

      persistAndBroadcast(nextState);
      return result;
    } finally {
      setIsLocating(false);
    }
  }, [persistAndBroadcast]);

  const setForceLockRegion = useCallback(
    (val: boolean) => {
      persistAndBroadcast({ ...geoState, forceLockRegion: val });
    },
    [geoState, persistAndBroadcast]
  );

  const mapEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${geoState.lng - 0.1}%2C${geoState.lat - 0.1}%2C${geoState.lng + 0.1}%2C${geoState.lat + 0.1}&layer=mapnik&marker=${geoState.lat}%2C${geoState.lng}`;

  const userCoords = {
    lat: geoState.lat,
    lng: geoState.lng,
    label: geoState.label,
    isGpsActive: geoState.isGpsActive
  };

  useEffect(() => {
    const handleSync = (event: Event) => {
      const customEvent = event as CustomEvent<SorocabaGeoCenterState>;
      if (customEvent.detail && typeof customEvent.detail.lat === 'number') {
        setGeoState(customEvent.detail);
      }
    };

    window.addEventListener(SYNC_EVENT_NAME, handleSync as EventListener);
    return () => {
      window.removeEventListener(SYNC_EVENT_NAME, handleSync as EventListener);
    };
  }, []);

  useEffect(() => {
    if (autoDetectOnMount && !localStorage.getItem(STORAGE_KEY)) {
      refreshGpsWithSorocabaLock().catch(() => {});
    }
  }, [autoDetectOnMount, refreshGpsWithSorocabaLock]);

  return {
    ...geoState,
    userCoords,
    mapEmbedUrl,
    setForceLockRegion,
    isLocating,
    regionalHubs: SOROCABA_REGIONAL_HUBS,
    forceCenterSorocaba,
    selectHub,
    refreshGpsWithSorocabaLock
  };
}
