export interface LatLng {
  lat: number;
  lon: number;
}

export interface Place extends LatLng {
  label: string;
  subtitle?: string;
  kind?: 'address' | 'street' | 'city' | 'poi';
}

export interface FavoritePlace {
  id: string;
  name: string;
  preset: 'home' | 'work' | 'custom';
  place: Place;
}

export interface RecentRoute {
  id: string;
  origin: Place;
  destination: Place;
  waypoints: Place[];
  savedAt: number;
}

export interface RadarFrame {
  time: number;
  path: string;
  tileUrl: string;
}

export interface DepartureWindowSlot {
  departureMs: number;
  departureLabel: string;
  dayTag: string;
  safetyScore: number;
  overallRisk: RiskLevel;
  maxCrosswindGustKmh: number;
  maxGustKmh: number;
  maxRainProb: number;
  isBest: boolean;
  isSelected: boolean;
}

export type TimeMode = 'now' | 'depart_at' | 'arrive_by';

export type WindSensitivity = 'prudent' | 'balanced' | 'experienced';

/** Ordered from most frequent wind markers to least frequent */
export type WindMarkerDensity = 'very_high' | 'high' | 'medium' | 'alerts_only';

export interface RoutePreferences {
  avoidHighways: boolean;
  avoidTolls: boolean;
  timeMode: TimeMode;
  /** Local ISO string YYYY-MM-DDTHH:mm (used when timeMode !== 'now') */
  targetTime: string;
  windProfile: WindSensitivity;
  windDensity: WindMarkerDensity;
}

export type RiskLevel = 'safe' | 'caution' | 'high' | 'danger';

export type RelativeWindType =
  | 'Calma'
  | 'En contra'
  | 'A favor'
  | 'Lateral izq.'
  | 'Lateral der.';

export interface Maneuver {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  location: LatLng;
  shapeIndex: number;
  type: number;
}

export interface RawRoute {
  id: string;
  provider: 'valhalla' | 'osrm';
  profileTag: string;
  avoidedHighways: boolean;
  distanceKm: number;
  durationMin: number;
  /** GeoJSON order: [lon, lat] */
  coordinates: [number, number][];
  maneuvers: Maneuver[];
}

export interface WindSample {
  index: number;
  coordIndex: number;
  distanceFromStartKm: number;
  etaMs: number;
  etaLabel: string;
  lat: number;
  lon: number;
  /** Direction motorcycle is traveling (0=N, 90=E, 180=S, 270=W) */
  roadBearingDeg: number;
  /** Sustained wind speed at 10m (km/h) */
  windSpeedKmh: number;
  /** Wind gusts at 10m (km/h) */
  windGustKmh: number;
  /** Meteorological wind direction: degrees FROM which wind blows */
  windFromDeg: number;
  /** Direction wind blows TOWARD (windFromDeg + 180) % 360 */
  windToDeg: number;
  /** Sustained crosswind component (km/h) */
  crosswindKmh: number;
  /** Crosswind gust component (km/h) */
  crosswindGustKmh: number;
  /** Headwind (+ against rider, - tailwind) */
  headwindKmh: number;
  relativeWindLabel: RelativeWindType;
  temperatureC: number;
  apparentTempC: number;
  /** Effective wind chill felt on motorcycle at estimated road speed */
  motoWindChillC: number;
  precipitationMm: number;
  precipitationProb: number;
  weatherCode: number;
  riskLevel: RiskLevel;
  /** 0 = calm, 100 = extreme danger */
  riskScore: number;
}

export interface RouteSegment {
  startCoordIndex: number;
  endCoordIndex: number;
  coordinates: [number, number][];
  sample: WindSample;
  riskLevel: RiskLevel;
}

export interface AnalyzedRoute extends RawRoute {
  name: string;
  departureMs: number;
  arrivalMs: number;
  departureLabel: string;
  arrivalLabel: string;
  departureInPast: boolean;
  samples: WindSample[];
  segments: RouteSegment[];
  /** 0 (peligrosa) .. 100 (condiciones ideales en moto) */
  safetyScore: number;
  overallRisk: RiskLevel;
  maxGustKmh: number;
  maxCrosswindGustKmh: number;
  avgWindKmh: number;
  maxRainProb: number;
  maxRainMm: number;
  minTempC: number;
  minMotoChillC: number;
  isWindOptimal: boolean;
  isFastest: boolean;
  warnings: string[];
}
