// Local defaults used instantly on first paint and whenever Supabase is unavailable.
// They mirror the seed rows in supabase/schema.sql.

export const DEFAULT_SPECS = [
  {
    anchor: 'lidar',
    title: 'Solid-State LiDAR Dome',
    description:
      '360° flash LiDAR fused with dual global-shutter cameras for centimetre-accurate mapping in GPS-denied spaces.',
    metric_value: '±2 cm',
    metric_label: 'Point accuracy',
    sort_order: 1,
  },
  {
    anchor: 'core',
    title: 'AI Compute Core',
    description:
      'Edge inference module running defect detection, SLAM and obstacle avoidance on-board with no cloud round-trip.',
    metric_value: '275 TOPS',
    metric_label: 'Edge inference',
    sort_order: 2,
  },
  {
    anchor: 'battery',
    title: 'Solid-State Power Cell',
    description:
      'Hot-swappable semi-solid-state pack with thermal isolation and a 1,500-cycle rated lifetime.',
    metric_value: '52 min',
    metric_label: 'Flight endurance',
    sort_order: 3,
  },
]

export const SPEC_ANCHORS = ['lidar', 'core', 'battery']

// PBR targets for the chassis material. HardwareModel eases between them.
export const FINISHES = [
  {
    id: 'stealth',
    name: 'Stealth Matte Black',
    swatch: 'linear-gradient(135deg, #3f3f46 0%, #18181b 55%, #09090b 100%)',
    color: '#1c1c20',
    metalness: 0.55,
    roughness: 0.62,
    clearcoat: 0.15,
    clearcoatRoughness: 0.6,
  },
  {
    id: 'titanium',
    name: 'Raw Titanium',
    swatch: 'linear-gradient(135deg, #e4e4e7 0%, #a1a1aa 45%, #52525b 100%)',
    color: '#9a9ca1',
    metalness: 1,
    roughness: 0.3,
    clearcoat: 0.55,
    clearcoatRoughness: 0.25,
  },
  {
    id: 'amber',
    name: 'Solar Amber',
    swatch: 'linear-gradient(135deg, #fcd34d 0%, #f59e0b 45%, #92400e 100%)',
    color: '#c26a12',
    metalness: 0.85,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  },
]

export const PROJECT_TYPES = [
  'Infrastructure Inspection',
  'Industrial Facility Monitoring',
  'Energy & Utilities',
  'Research & Academia',
  'Public Safety',
  'Other',
]

// Scroll narrative phases, as fractions of total scroll progress.
export const PHASES = [
  { id: 'hero', label: 'Reveal', start: 0, end: 0.2 },
  { id: 'material', label: 'Orbit', start: 0.2, end: 0.45 },
  { id: 'explode', label: 'Explode', start: 0.45, end: 0.75 },
  { id: 'specs', label: 'Specs', start: 0.75, end: 0.9 },
  { id: 'cta', label: 'Assemble', start: 0.9, end: 1.0001 },
]

// Inspect-mode backdrops. Everything except "studio" is a real 360° HDR photograph
// (Poly Haven, CC0) used both as the visible background and as the light source.
export const BACKDROPS = [
  { id: 'studio', label: 'Studio', hint: 'Dark product studio' },
  { id: 'hangar', label: 'Hangar', hint: 'Industrial warehouse' },
  { id: 'bridge', label: 'Bridge', hint: 'Outdoor inspection site' },
  { id: 'workshop', label: 'Workshop', hint: 'Engineering workshop' },
]
