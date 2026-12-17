/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SorocabaHubPoint {
  id: string;
  name: string;
  neighborhood: string;
  city: string;
  label: string;
  lat: number;
  lng: number;
  description: string;
}

export const NATIONAL_BRAZIL_HUBS: SorocabaHubPoint[] = [
  {
    id: 'sorocaba',
    name: 'Sorocaba e Região',
    neighborhood: 'Vila Leão / Centro',
    city: 'Sorocaba',
    label: 'Sorocaba - SP',
    lat: -23.5015,
    lng: -47.4588,
    description: 'Polo regional principal e sede de negócios cadastrados'
  },
  {
    id: 'sao-paulo',
    name: 'São Paulo (Capital)',
    neighborhood: 'Paulista / Centro',
    city: 'São Paulo',
    label: 'São Paulo - SP',
    lat: -23.5505,
    lng: -46.6333,
    description: 'Polo financeiro e comercial nacional'
  },
  {
    id: 'rio-de-janeiro',
    name: 'Rio de Janeiro',
    neighborhood: 'Centro / Copacabana',
    city: 'Rio de Janeiro',
    label: 'Rio de Janeiro - RJ',
    lat: -22.9068,
    lng: -43.1729,
    description: 'Polo turístico, de serviços e comércio'
  },
  {
    id: 'brasilia',
    name: 'Brasília (Distrito Federal)',
    neighborhood: 'Plano Piloto',
    city: 'Brasília',
    label: 'Brasília - DF',
    lat: -15.7975,
    lng: -47.8919,
    description: 'Capital federal e negócios corporativos'
  },
  {
    id: 'belo-horizonte',
    name: 'Belo Horizonte',
    neighborhood: 'Savassi / Centro',
    city: 'Belo Horizonte',
    label: 'Belo Horizonte - MG',
    lat: -19.9167,
    lng: -43.9345,
    description: 'Polo tecnológico e gastronômico de Minas Gerais'
  },
  {
    id: 'curitiba',
    name: 'Curitiba',
    neighborhood: 'Centro Cívico',
    city: 'Curitiba',
    label: 'Curitiba - PR',
    lat: -25.4284,
    lng: -49.2733,
    description: 'Inovação e serviços na Região Sul'
  },
  {
    id: 'salvador',
    name: 'Salvador',
    neighborhood: 'Pituba / Barra',
    city: 'Salvador',
    label: 'Salvador - BA',
    lat: -12.9714,
    lng: -38.5014,
    description: 'Principal polo comercial e turístico do Nordeste'
  },
  {
    id: 'porto-alegre',
    name: 'Porto Alegre',
    neighborhood: 'Moinhos de Vento',
    city: 'Porto Alegre',
    label: 'Porto Alegre - RS',
    lat: -30.0346,
    lng: -51.2177,
    description: 'Polo industrial e de serviços do Sul'
  },
  {
    id: 'recife',
    name: 'Recife',
    neighborhood: 'Boa Viagem / Recife Antigo',
    city: 'Recife',
    label: 'Recife - PE',
    lat: -8.0476,
    lng: -34.8770,
    description: 'Polo de tecnologia, saúde e serviços do Nordeste'
  },
  {
    id: 'goiania',
    name: 'Goiânia',
    neighborhood: 'Setor Bueno / Marista',
    city: 'Goiânia',
    label: 'Goiânia - GO',
    lat: -16.6869,
    lng: -49.2648,
    description: 'Polo comercial e de serviços do Centro-Oeste'
  },
  {
    id: 'florianopolis',
    name: 'Florianópolis',
    neighborhood: 'Centro',
    city: 'Florianópolis',
    label: 'Florianópolis - SC',
    lat: -27.5954,
    lng: -48.5480,
    description: 'Capital de inovação e tecnologia'
  }
];

export const SOROCABA_REGIONAL_HUBS = NATIONAL_BRAZIL_HUBS;

/**
 * Haversine formula to calculate real distance in kilometers between two coordinates.
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c;
  return Math.max(0.2, Math.round(distance * 10) / 10);
}

/**
 * Finds the nearest national hub to a given coordinate pair anywhere in Brazil.
 */
export function findNearestSorocabaHub(lat: number, lng: number): {
  nearestHub: SorocabaHubPoint;
  distanceToHubKm: number;
  isWithinSorocabaRegion: boolean;
} {
  let nearestHub = NATIONAL_BRAZIL_HUBS[0];
  let minDistance = Infinity;

  for (const hub of NATIONAL_BRAZIL_HUBS) {
    const dist = calculateHaversineDistanceKm(lat, lng, hub.lat, hub.lng);
    if (dist < minDistance) {
      minDistance = dist;
      nearestHub = hub;
    }
  }

  return {
    nearestHub,
    distanceToHubKm: minDistance,
    isWithinSorocabaRegion: true // Nationwide operation across Brazil
  };
}

export interface BrowserGeolocationResult {
  lat: number;
  lng: number;
  rawLat: number;
  rawLng: number;
  hub: SorocabaHubPoint;
  nearestHub: SorocabaHubPoint;
  isWithinRegion: boolean;
  source: 'gps-local' | 'gps-national' | 'fallback-national';
  statusMessage: string;
}

/**
 * Uses the browser's HTML5 Geolocation API across Brazil without artificial regional clamping.
 */
export function detectSorocabaUserLocation(): Promise<BrowserGeolocationResult> {
  return new Promise((resolve) => {
    const defaultHub = NATIONAL_BRAZIL_HUBS[1] || NATIONAL_BRAZIL_HUBS[0]; // São Paulo Capital

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({
        lat: defaultHub.lat,
        lng: defaultHub.lng,
        rawLat: defaultHub.lat,
        rawLng: defaultHub.lng,
        hub: defaultHub,
        nearestHub: defaultHub,
        isWithinRegion: true,
        source: 'fallback-national',
        statusMessage: 'Geolocalização nacional ativada (São Paulo - SP · Todo o Brasil)'
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const rawLat = position.coords.latitude;
        const rawLng = position.coords.longitude;
        const { nearestHub } = findNearestSorocabaHub(rawLat, rawLng);

        resolve({
          lat: rawLat,
          lng: rawLng,
          rawLat,
          rawLng,
          hub: nearestHub,
          nearestHub,
          isWithinRegion: true,
          source: 'gps-local',
          statusMessage: `GPS ativo! Localização sincronizada em ${nearestHub.name} (${nearestHub.city}) · Todo o Brasil`
        });
      },
      () => {
        resolve({
          lat: defaultHub.lat,
          lng: defaultHub.lng,
          rawLat: defaultHub.lat,
          rawLng: defaultHub.lng,
          hub: defaultHub,
          nearestHub: defaultHub,
          isWithinRegion: true,
          source: 'fallback-national',
          statusMessage: `Diretório nacional centralizado em ${defaultHub.label}`
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 60000
      }
    );
  });
}

/**
 * Estimates driving time in minutes based on distance.
 */
export function estimateTravelTimeMinutes(distanceKm: number): number {
  return Math.max(2, Math.round(distanceKm * 2.2));
}
